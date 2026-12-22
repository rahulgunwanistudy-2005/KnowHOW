import api, { route } from "@forge/api";
import { z } from "zod";
import {
  confluenceText,
  type Document,
  type Issue,
  type IssueSource,
  type KnowledgeSource,
  type Mode,
  type Passage,
} from "@knowhow/engine";
import {
  issueKey,
  projectKey,
  type Component,
  type Settings,
} from "../shared/contracts";

const fields =
  "summary,description,created,updated,resolutiondate,resolution,status,statuscategorychangedate,assignee,reporter,project,issuelinks,priority,issuetype,labels";
const person = z
  .object({ accountId: z.string(), displayName: z.string().optional() })
  .nullish();
const item = z.object({
  key: issueKey,
  fields: z.object({
    summary: z.string(),
    description: z.unknown().optional(),
    created: z.iso.datetime({ offset: true }).or(z.string()),
    updated: z.string().optional(),
    resolutiondate: z.string().nullish(),
    status: z
      .object({ statusCategory: z.object({ key: z.string() }).optional() })
      .optional(),
    statuscategorychangedate: z.string().nullish(),
    resolution: z
      .object({ name: z.string(), description: z.string().nullish() })
      .nullish(),
    assignee: person,
    reporter: person,
    project: z.object({ key: projectKey }),
    labels: z.array(z.string()).default([]),
    priority: z.object({ name: z.string() }).nullish(),
    issuetype: z.object({ name: z.string() }).nullish(),
    issuelinks: z
      .array(
        z.object({
          type: z.object({
            name: z.string(),
            inward: z.string(),
            outward: z.string(),
          }),
          inwardIssue: z.object({ key: issueKey }).optional(),
          outwardIssue: z.object({ key: issueKey }).optional(),
        }),
      )
      .default([]),
  }),
});
type JiraItem = z.infer<typeof item>;

export function resolvedOn(fields: JiraItem["fields"]): string | undefined {
  return (
    fields.resolutiondate ??
    (fields.status?.statusCategory?.key === "done"
      ? (fields.statuscategorychangedate ?? fields.updated)
      : undefined)
  );
}
const comment = z.object({
  id: z.string(),
  author: person,
  updateAuthor: person,
  created: z.string(),
  updated: z.string().optional(),
  body: z.unknown(),
});
const change = z.object({
  created: z.string(),
  author: person,
  items: z.array(
    z.object({
      field: z.string(),
      from: z.string().nullish(),
      fromString: z.string().nullish(),
      to: z.string().nullish(),
    }),
  ),
});
const page = z.object({
  id: z.string(),
  title: z.string(),
  spaceId: z.string().optional(),
  createdAt: z.string().optional(),
  version: z.object({
    number: z.number().int(),
    createdAt: z.string(),
    authorId: z.string(),
  }),
  // Confluence sends an empty body unless a format is requested.
  body: z
    .object({ storage: z.object({ value: z.string() }).optional() })
    .optional(),
});
const responseHeaders = { Accept: "application/json" };
const writeHeaders = { ...responseHeaders, "Content-Type": "application/json" };
// `code` spans become Jira code marks. adfText turns them back into backticks.
const adf = (value: string) => ({
  type: "doc",
  version: 1,
  content: value
    .split("\n")
    .filter(Boolean)
    .map((line) => ({
      type: "paragraph",
      content: line
        .split(/(`[^`]+`)/)
        .filter(Boolean)
        .map((text) =>
          /^`[^`]+`$/.test(text)
            ? {
                type: "text",
                text: text.slice(1, -1),
                marks: [{ type: "code" }],
              }
            : { type: "text", text },
        ),
    })),
});
type User = ReturnType<typeof api.asUser>;

export class AtlassianError extends Error {
  constructor(
    readonly status: number,
    operation: string,
  ) {
    super(`${operation} failed (HTTP ${status}).`);
  }
}

async function json<T>(
  response: { ok: boolean; status: number; json(): Promise<unknown> },
  schema: z.ZodType<T>,
  op: string,
): Promise<T> {
  if (!response.ok) throw new AtlassianError(response.status, op);
  return schema.parse(await response.json());
}

function adfText(input: unknown): string {
  if (typeof input === "string") return input;
  if (!input || typeof input !== "object") return "";
  const adf = input as {
    type?: string;
    text?: string;
    attrs?: { url?: string };
    marks?: { type?: string; attrs?: { href?: string } }[];
    content?: unknown[];
  };
  const content = adf.content?.map(adfText).join("") ?? "";
  if (adf.type === "text") {
    const text = adf.text ?? "";
    const code = adf.marks?.some(({ type }) => type === "code")
      ? `\`${text}\``
      : text;
    const link = adf.marks?.find(({ type }) => type === "link")?.attrs?.href;
    return link ? `${code} (${link})` : code;
  }
  if (adf.type === "codeBlock") return `\n\`\`\`\n${content}\n\`\`\`\n`;
  if (adf.type === "inlineCard") return adf.attrs?.url ?? "";
  return /^(paragraph|heading|hardBreak|listItem|tableRow)$/.test(
    adf.type ?? "",
  )
    ? `${content}\n`
    : content;
}

const at = (value: string) => new Date(value).toISOString();
const older = (left: string, right: string) =>
  Date.parse(left) <= Date.parse(right);
const jqlString = (value: string) => JSON.stringify(value);

async function collect<T>(
  values: T[],
  work: (entry: T) => Promise<void>,
  size = 5,
) {
  for (let offset = 0; offset < values.length; offset += size) {
    await Promise.all(values.slice(offset, offset + size).map(work));
  }
}

export class Atlassian implements IssueSource, KnowledgeSource {
  private readonly user: User;
  constructor(
    private readonly settings: Settings,
    accountId?: string,
  ) {
    this.user = accountId ? api.asUser(accountId) : api.asUser();
  }

  async get(key: string) {
    return json(
      await this.user.requestJira(
        route`/rest/api/3/issue/${issueKey.parse(key)}?fields=${fields}`,
        { headers: responseHeaders },
      ),
      item,
      "Read Jira issue",
    );
  }

  private async changelog(key: string) {
    const changes: z.infer<typeof change>[] = [];
    for (let start = 0; start < 500;) {
      const response = await json(
        await this.user.requestJira(
          route`/rest/api/3/issue/${key}/changelog?startAt=${start}&maxResults=100`,
        ),
        z.object({
          values: z.array(change),
          isLast: z.boolean().optional(),
          total: z.number(),
        }),
        "Read Jira history",
      );
      changes.push(...response.values);
      start += response.values.length;
      if (response.isLast || start >= response.total || !response.values.length)
        return { changes, truncated: false };
    }
    return { changes, truncated: true };
  }

  private async comments(key: string) {
    const comments: z.infer<typeof comment>[] = [];
    for (let start = 0; start < 100;) {
      const response = await json(
        await this.user.requestJira(
          route`/rest/api/3/issue/${key}/comment?startAt=${start}&maxResults=50&orderBy=-created`,
        ),
        z.object({ comments: z.array(comment), total: z.number() }),
        "Read Jira comments",
      );
      comments.push(...response.comments);
      start += response.comments.length;
      if (start >= response.total || !response.comments.length)
        return { comments, truncated: false };
    }
    return { comments, truncated: true };
  }

  private textAt(
    entry: JiraItem,
    changes: z.infer<typeof change>[],
    cutoff: string,
    field: "description" | "summary",
  ) {
    const latest = adfText(entry.fields[field]).trim();
    const edits = changes
      .filter(({ created }) => !older(created, cutoff))
      .sort((a, b) => Date.parse(a.created) - Date.parse(b.created))
      .flatMap(({ items }) =>
        items.filter((item) => item.field.toLowerCase() === field),
      );
    if (!edits.length) return { text: latest, uncertain: false };
    const first = edits[0];
    if (typeof first.fromString === "string")
      return { text: first.fromString, uncertain: false };
    return first.from === null
      ? { text: "", uncertain: false }
      : { text: "", uncertain: true };
  }

  private async linkedPostmortems(
    key: string,
    description: string,
    opened: string,
  ) {
    if (!this.settings.spaces.length) return [];
    const [links, site] = await Promise.all([
      json(
        await this.user.requestJira(route`/rest/api/3/issue/${key}/remotelink`),
        z.array(z.object({ object: z.object({ url: z.string() }) })),
        "Read Jira issue links",
      ),
      json(
        await this.user.requestJira(route`/rest/api/3/serverInfo`),
        z.object({ baseUrl: z.url() }),
        "Read Jira site URL",
      ),
    ]);
    const urls = [
      ...links.map((link) => link.object.url),
      ...(description.match(/https:\/\/[^\s)>]+\/wiki\/[^\s)>]+/g) ?? []),
    ];
    const allowedOrigin = new URL(site.baseUrl).origin;
    const ids = new Set<string>();
    for (const value of urls) {
      const url = URL.canParse(value) ? new URL(value) : undefined;
      if (
        !url ||
        url.origin !== allowedOrigin ||
        !url.pathname.startsWith("/wiki/")
      )
        continue;
      const id =
        url.pathname.match(/\/pages\/(\d+)(?:\/|$)/)?.[1] ??
        url.searchParams.get("pageId");
      if (id && /^\d{1,30}$/.test(id)) ids.add(id);
    }
    const results = await Promise.all(
      [...ids].slice(0, 8).map(async (id): Promise<Passage | null> => {
        const response = await this.user.requestConfluence(
          route`/wiki/api/v2/pages/${id}?body-format=storage`,
        );
        if ([401, 403, 404].includes(response.status)) return null;
        const record = await json(
          response,
          page,
          "Read linked Confluence postmortem",
        );
        if (
          !record.createdAt ||
          older(record.createdAt, opened) ||
          !this.settings.spaces.includes(record.spaceId ?? "")
        )
          return null;
        const text = confluenceText(
          record.body?.storage?.value ?? "",
          record.title,
        );
        return text
          ? {
              id: `postmortem-${record.id}`,
              ref: record.id,
              title: record.title,
              text: text.slice(0, 3600),
              author: record.version.authorId,
              at: at(record.createdAt),
              url: `/wiki/pages/viewpage.action?pageId=${record.id}`,
            }
          : null;
      }),
    );
    return results.filter((entry): entry is Passage => entry !== null);
  }

  async issue(key: string): Promise<Issue> {
    const entry = await this.get(key);
    const field = entry.fields;
    const resolvedAt = resolvedOn(field);
    if (!resolvedAt)
      throw new Error("Only resolved issues can be used as drills.");
    const [{ changes, truncated }, thread] = await Promise.all([
      this.changelog(key),
      this.comments(key),
    ]);
    const afterResolution = changes
      .filter(({ created }) => !older(created, resolvedAt))
      .sort((a, b) => Date.parse(a.created) - Date.parse(b.created));
    const assignment = afterResolution.flatMap(({ items }) =>
      items.filter(({ field }) => field.toLowerCase() === "assignee"),
    )[0];
    const resolverId = assignment ? assignment.from : field.assignee?.accountId;
    const resolverName = assignment
      ? assignment.fromString
      : field.assignee?.displayName;
    const resolutionChange = changes.find(
      ({ created, items }) =>
        Math.abs(Date.parse(created) - Date.parse(resolvedAt)) < 3000 &&
        items.some(({ field }) => field.toLowerCase() === "resolution"),
    );
    const opened = Date.parse(field.created);
    const resolved = Date.parse(resolvedAt);
    const resolution: Passage[] = thread.comments
      .filter(
        (entry) =>
          entry.author?.accountId === resolverId ||
          Date.parse(entry.created) >= opened + 0.3 * (resolved - opened),
      )
      .flatMap((entry) => {
        const text = adfText(entry.body).trim();
        return text
          ? [
              {
                id: `comment-${entry.id}`,
                ref: `${key}/comment/${entry.id}`,
                title: "Resolution comment",
                text: text.slice(0, 3600),
                author: entry.author?.accountId ?? "",
                authorName: entry.author?.displayName,
                at: at(entry.created),
                url: `/browse/${key}?focusedCommentId=${entry.id}`,
              },
            ]
          : [];
      });
    if (field.resolution?.description?.trim()) {
      resolution.push({
        id: `resolution-${key}`,
        ref: key,
        title: "Resolution",
        text: field.resolution.description,
        author: resolverId ?? resolutionChange?.author?.accountId ?? "",
        at: at(resolvedAt),
        url: `/browse/${key}`,
      });
    }
    let postmortems: Passage[] = [];
    const inputWarnings: string[] = [];
    try {
      postmortems = await this.linkedPostmortems(
        key,
        [
          adfText(field.description),
          ...resolution.map((source) => source.text),
        ].join("\n"),
        field.created,
      );
    } catch (error) {
      if (
        !(error instanceof AtlassianError) ||
        ![401, 403, 404].includes(error.status)
      )
        throw error;
      inputWarnings.push("Linked postmortems were unavailable.");
    }
    const description = this.textAt(
      entry,
      changes,
      field.created,
      "description",
    );
    const openingTitle = this.textAt(entry, changes, field.created, "summary");
    return {
      key: entry.key,
      project: field.project.key,
      title: field.summary,
      openingTitle: truncated ? "" : openingTitle.text,
      description: truncated ? "" : description.text,
      at: at(field.created),
      resolvedAt: at(resolvedAt),
      resolver: resolverId ?? resolutionChange?.author?.accountId ?? "",
      resolverName: resolverName ?? resolutionChange?.author?.displayName,
      relatedKeys: field.issuelinks
        .filter(({ type }) =>
          /duplicate|clone|cause/i.test(
            `${type.name} ${type.inward} ${type.outward}`,
          ),
        )
        .flatMap(({ inwardIssue, outwardIssue }) =>
          [inwardIssue?.key, outwardIssue?.key].filter(
            (value): value is string => Boolean(value),
          ),
        ),
      answerPageIds: postmortems.map(({ ref }) => ref),
      resolution: [
        ...resolution.slice(0, 30 - postmortems.length),
        ...postmortems,
      ],
      warnings: [
        ...inputWarnings,
        ...(truncated || description.uncertain || openingTitle.uncertain
          ? [
              "Some opening issue text was unavailable and was excluded from the backup prompt.",
            ]
          : []),
        ...(thread.truncated || resolution.length > 30
          ? ["The resolution thread reached the extraction limit."]
          : []),
      ],
    };
  }

  private async search(jql: string, cap: number) {
    const all: JiraItem[] = [];
    let nextPageToken: string | undefined;
    do {
      const response = await json(
        await this.user.requestJira(route`/rest/api/3/search/jql`, {
          method: "POST",
          headers: writeHeaders,
          body: JSON.stringify({
            jql,
            fields: fields.split(","),
            maxResults: Math.min(50, cap - all.length),
            nextPageToken,
          }),
        }),
        z.object({
          issues: z.array(item),
          nextPageToken: z.string().optional(),
        }),
        "Search Jira",
      );
      if (!response.issues.length || response.nextPageToken === nextPageToken) {
        all.push(...response.issues);
        return { all, truncated: false };
      }
      all.push(...response.issues);
      nextPageToken = response.nextPageToken;
    } while (nextPageToken && all.length < cap);
    return { all, truncated: Boolean(nextPageToken) };
  }

  async candidates(component: Component) {
    const label = component.label
      ? ` AND labels = ${jqlString(component.label)}`
      : "";
    const { all } = await this.search(
      `project = ${jqlString(component.project)}${label} AND (resolution IS NOT EMPTY OR statusCategory = Done) ORDER BY priority DESC, resolved DESC`,
      30,
    );
    const output: {
      key: string;
      title: string;
      rank: number;
      reason: string;
    }[] = [];
    await collect(all, async (entry) => {
      const thread = await this.comments(entry.key);
      const resolution = Date.parse(resolvedOn(entry.fields) ?? "");
      const substantive = thread.comments.some((comment) => {
        const text = adfText(comment.body);
        return (
          /\`\`\`|https?:\/\/[^\s]+\/wiki\//.test(text) ||
          (text.length >= 200 &&
            comment.author?.accountId === entry.fields.assignee?.accountId &&
            Math.abs(Date.parse(comment.created) - resolution) <= 3 * 86400_000)
        );
      });
      if (!substantive) return;
      const type = entry.fields.issuetype?.name ?? "Resolved issue";
      const priority = entry.fields.priority?.name ?? "";
      const rank =
        (/incident|bug/i.test(type) ? 8 : 0) +
        (/highest|critical|blocker|high/i.test(priority) ? 4 : 0) +
        entry.fields.issuelinks.length;
      output.push({
        key: entry.key,
        title: entry.fields.summary,
        rank,
        reason: [type, priority, "substantive resolution"]
          .filter(Boolean)
          .join(" · "),
      });
    });
    return output.sort((a, b) => b.rank - a.rank || a.key.localeCompare(b.key));
  }

  async documents(issue: Issue, mode: Mode) {
    const cutoff = mode === "at_t0" ? issue.at : new Date().toISOString();
    const exclusions = new Set([issue.key, ...issue.relatedKeys]);
    const historical = mode === "at_t0";
    const records: Document[] = [];
    const warnings = new Set<string>();
    const { all, truncated } = await this.search(
      `project = ${jqlString(issue.project)}${historical ? ` AND created < ${jqlString(cutoff.slice(0, 10))}` : ""} ORDER BY updated DESC`,
      100,
    );
    // Jira JQL accepts minute precision. Include the boundary day, then filter timestamps in code.
    if (historical) {
      const boundary = cutoff.slice(0, 10);
      const recent = await this.search(
        `project = ${jqlString(issue.project)} AND created >= ${jqlString(boundary)} ORDER BY created ASC`,
        60,
      );
      all.push(
        ...recent.all.filter(({ fields }) => older(fields.created, cutoff)),
      );
      if (recent.truncated)
        warnings.add("The Jira boundary-day search reached its issue limit.");
    }
    if (truncated) warnings.add("The Jira snapshot reached its issue limit.");
    await collect(
      [...new Map(all.map((issue) => [issue.key, issue])).values()].filter(
        ({ key, fields }) =>
          !exclusions.has(key) &&
          !fields.labels.includes("knowhow-capture-task") &&
          older(fields.created, cutoff),
      ),
      async (entry) => {
        const field = entry.fields;
        const key = entry.key;
        let description = adfText(field.description).trim();
        let title = field.summary;
        if (historical && field.updated && !older(field.updated, cutoff)) {
          const { changes, truncated } = await this.changelog(key);
          const old = this.textAt(entry, changes, cutoff, "description");
          const oldTitle = this.textAt(entry, changes, cutoff, "summary");
          title = truncated || oldTitle.uncertain ? key : oldTitle.text;
          if (oldTitle.uncertain)
            warnings.add(
              "Some historical Jira summaries were unavailable and were excluded.",
            );
          if (old.uncertain || truncated) {
            warnings.add(
              "Some historical Jira descriptions were unavailable and were excluded.",
            );
            description = "";
          } else description = old.text;
        }
        if (description)
          records.push({
            id: `description-${key}`,
            ref: key,
            issueKey: key,
            title,
            text: description.slice(0, 10000),
            author: field.reporter?.accountId ?? "",
            authorName: field.reporter?.displayName,
            at: at(field.created),
            source: "jira_description",
            url: `/browse/${key}`,
          });
        const thread = await this.comments(key);
        if (thread.truncated)
          warnings.add("Some Jira threads reached the comment limit.");
        for (const entry of thread.comments) {
          const lastEdited = entry.updated ?? entry.created;
          if (
            !older(entry.created, cutoff) ||
            (historical && !older(lastEdited, cutoff))
          )
            continue;
          const text = adfText(entry.body).trim();
          if (text)
            records.push({
              id: `comment-${entry.id}`,
              ref: `${key}/comment/${entry.id}`,
              issueKey: key,
              title,
              text: text.slice(0, 10000),
              author: entry.author?.accountId ?? "",
              authorName: entry.author?.displayName,
              at: at(entry.created),
              source: "jira_comment",
              url: `/browse/${key}?focusedCommentId=${entry.id}`,
            });
        }
      },
    );
    await collect(
      this.settings.spaces,
      async (space) => {
        try {
          const pages = await json(
            await this.user.requestConfluence(
              route`/wiki/api/v2/spaces/${space}/pages?limit=40&sort=-modified-date`,
            ),
            z.object({
              results: z.array(page),
              _links: z.object({ next: z.string().optional() }).optional(),
            }),
            "List Confluence pages",
          );
          if (pages._links?.next)
            warnings.add("A Confluence space reached the page limit.");
          await collect(
            pages.results,
            async (entry) => {
              let version = entry.version.number;
              if (historical && !older(entry.version.createdAt, cutoff)) {
                const history = await json(
                  await this.user.requestConfluence(
                    route`/wiki/api/v2/pages/${entry.id}/versions?limit=100`,
                  ),
                  z.object({
                    results: z.array(page.shape.version),
                    _links: z
                      .object({ next: z.string().optional() })
                      .optional(),
                  }),
                  "List Confluence history",
                );
                const match = history.results
                  .filter(({ createdAt }) => older(createdAt, cutoff))
                  .sort((a, b) => b.number - a.number)[0];
                if (!match) {
                  if (history._links?.next)
                    warnings.add(
                      "A Confluence version list reached its limit.",
                    );
                  return;
                }
                version = match.number;
              }
              const full = await json(
                await this.user.requestConfluence(
                  route`/wiki/api/v2/pages/${entry.id}?version=${version}&body-format=storage`,
                ),
                page,
                "Read Confluence page",
              );
              if (
                full.version.number !== version ||
                !older(full.version.createdAt, cutoff)
              ) {
                warnings.add(
                  "A Confluence response returned a different version and was excluded.",
                );
                return;
              }
              const text = full.body?.storage?.value ?? "";
              if (text)
                records.push({
                  id: `page-${full.id}-v${version}`,
                  ref: full.id,
                  title: full.title,
                  text: text.slice(0, 20000),
                  author: full.version.authorId,
                  at: at(full.version.createdAt),
                  version,
                  source: "confluence",
                  url: `/wiki/pages/viewpage.action?pageId=${full.id}`,
                });
            },
            3,
          );
        } catch (error) {
          if (
            !(error instanceof AtlassianError) ||
            ![401, 403, 404].includes(error.status)
          )
            throw error;
          warnings.add(
            "A configured Confluence space is unavailable. Jira documents remain included.",
          );
        }
      },
      1,
    );
    const ordered = records.sort(
      (a, b) =>
        a.source.localeCompare(b.source) ||
        b.at.localeCompare(a.at) ||
        a.id.localeCompare(b.id),
    );
    if (ordered.length > 300)
      warnings.add("The snapshot reached the 300-document limit.");
    return { records: ordered.slice(0, 300), warnings: [...warnings] };
  }

  async admin() {
    const response = await this.user.requestJira(
      route`/rest/api/3/mypermissions?permissions=ADMINISTER`,
    );
    const result = await json(
      response,
      z.object({
        permissions: z.object({
          ADMINISTER: z.object({ havePermission: z.boolean() }).optional(),
        }),
      }),
      "Check Jira admin permission",
    );
    return result.permissions.ADMINISTER?.havePermission ?? false;
  }

  /** Projects this person can create issues in, and spaces by home page title. */
  async setupOptions() {
    const { values } = await json(
      await this.user.requestJira(
        route`/rest/api/3/project/search?maxResults=50&action=create&orderBy=name`,
      ),
      z.object({
        values: z.array(z.object({ key: z.string(), name: z.string() })),
      }),
      "List Jira projects",
    );
    let spaces: { id: string; name: string }[] = [];
    try {
      // Top-level pages name their space, so no extra Confluence scope is needed.
      const homes = new Map<string, string>();
      let cursor = "";
      for (let page = 0; page < 6; page += 1) {
        const response = await json(
          await this.user.requestConfluence(
            cursor
              ? route`/wiki/api/v2/pages?limit=250&status=current&sort=id&cursor=${cursor}`
              : route`/wiki/api/v2/pages?limit=250&status=current&sort=id`,
          ),
          z.object({
            results: z.array(
              z.object({
                title: z.string(),
                spaceId: z.string(),
                parentId: z.string().nullish(),
                _links: z.object({ webui: z.string() }),
              }),
            ),
            _links: z.object({ next: z.string().optional() }).optional(),
          }),
          "List Confluence spaces",
        );
        for (const { spaceId, parentId, title, _links } of response.results) {
          const key = /^\/spaces\/([^/]+)/.exec(_links.webui)?.[1];
          // Personal spaces and the company hub start with "~".
          if (key && !key.startsWith("~") && !parentId && !homes.has(spaceId))
            homes.set(spaceId, `${title} (${key})`);
        }
        const next = response._links?.next;
        cursor = next
          ? (new URL(next, "https://site.invalid").searchParams.get("cursor") ??
            "")
          : "";
        if (!cursor) break;
      }
      spaces = [...homes].slice(0, 50).map(([id, name]) => ({ id, name }));
    } catch {
      // Confluence is optional. Runbooks then become Jira issues.
    }
    return {
      projects: values
        .filter(({ key }) => projectKey.safeParse(key).success)
        .map(({ key, name }) => ({ key, name })),
      spaces,
    };
  }

  /** The admin's issue type when the project has it, otherwise a plain task. */
  async issueType(project: string) {
    const { issueTypes } = await json(
      await this.user.requestJira(
        route`/rest/api/3/issue/createmeta/${projectKey.parse(project)}/issuetypes?maxResults=50`,
      ),
      z.object({
        issueTypes: z.array(
          z.object({
            id: z.string(),
            name: z.string(),
            subtask: z.boolean(),
            hierarchyLevel: z.number().optional(),
          }),
        ),
      }),
      "Read Jira issue types",
    );
    const usable = issueTypes.filter(
      ({ subtask, hierarchyLevel }) => !subtask && (hierarchyLevel ?? 0) === 0,
    );
    const choice =
      usable.find(({ id }) => id === this.settings.taskType) ??
      usable.find(({ name }) => /^task$/i.test(name)) ??
      usable[0];
    if (!choice)
      throw new Error("This Jira project has no issue type you can create.");
    return choice.id;
  }

  async createIssue(input: {
    project: string;
    type: string;
    summary: string;
    text: string;
    label: string;
    extraLabel?: string;
    assignee?: string;
  }) {
    const send = (assignee?: string) =>
      this.user.requestJira(route`/rest/api/3/issue`, {
        method: "POST",
        headers: writeHeaders,
        body: JSON.stringify({
          fields: {
            project: { key: input.project },
            issuetype: { id: input.type },
            summary: input.summary.slice(0, 240),
            labels: input.extraLabel
              ? [input.label, input.extraLabel]
              : [input.label],
            ...(assignee ? { assignee: { accountId: assignee } } : {}),
            description: adf(input.text),
          },
        }),
      });
    let response = await send(input.assignee);
    // Some projects refuse this assignee. The issue is still worth creating.
    if (response.status === 400 && input.assignee) response = await send();
    return json(response, z.object({ key: issueKey }), "Create Jira issue");
  }

  async addComment(issue: string, text: string) {
    const response = await this.user.requestJira(
      route`/rest/api/3/issue/${issueKey.parse(issue)}/comment`,
      {
        method: "POST",
        headers: writeHeaders,
        body: JSON.stringify({ body: adf(text) }),
      },
    );
    return json(
      response,
      z.object({ id: z.string() }),
      "Add resolution comment",
    );
  }

  async resolve(issue: string) {
    const key = issueKey.parse(issue);
    const entry = await this.get(key);
    if (resolvedOn(entry.fields)) return key;
    const response = await this.user.requestJira(
      route`/rest/api/3/issue/${key}/transitions`,
    );
    const { transitions } = await json(
      response,
      z.object({
        transitions: z.array(
          z.object({
            id: z.string(),
            to: z.object({ statusCategory: z.object({ key: z.string() }) }),
          }),
        ),
      }),
      "Read Jira transitions",
    );
    const done = transitions.find(({ to }) => to.statusCategory.key === "done");
    if (!done)
      throw new Error(
        "The demo project needs an available transition to a Done status.",
      );
    const write = await this.user.requestJira(
      route`/rest/api/3/issue/${key}/transitions`,
      {
        method: "POST",
        headers: writeHeaders,
        body: JSON.stringify({ transition: { id: done.id } }),
      },
    );
    if (!write.ok)
      throw new AtlassianError(write.status, "Resolve Jira fixture issue");
    return key;
  }

  async capturedDocument(receipt: string): Promise<Document> {
    if (receipt.startsWith("wiki:")) {
      const id = z
        .string()
        .regex(/^\d{1,30}$/)
        .parse(receipt.slice(5));
      const full = await json(
        await this.user.requestConfluence(
          route`/wiki/api/v2/pages/${id}?body-format=storage`,
        ),
        page,
        "Read captured note",
      );
      return {
        id: `page-${full.id}-v${full.version.number}`,
        ref: full.id,
        title: full.title,
        text: full.body?.storage?.value ?? "",
        author: full.version.authorId,
        at: at(full.version.createdAt),
        source: "confluence",
        version: full.version.number,
        url: `/wiki/pages/viewpage.action?pageId=${full.id}`,
      };
    }
    const entry = await this.get(issueKey.parse(receipt));
    return {
      id: `description-${entry.key}`,
      ref: entry.key,
      title: entry.fields.summary,
      issueKey: entry.key,
      text: adfText(entry.fields.description),
      author: entry.fields.reporter?.accountId ?? "",
      authorName: entry.fields.reporter?.displayName,
      at: at(entry.fields.created),
      source: "jira_description",
      url: `/browse/${entry.key}`,
    };
  }

  async capturePage(
    space: string,
    title: string,
    answer: string,
    provenance: string,
  ) {
    const escape = (value: string) =>
      value
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replace(/`([^`\n]+)`/g, "<code>$1</code>");
    const body = `<p>${escape(answer).replaceAll("\n", "<br />")}</p><p>${escape(provenance)}</p>`;
    const response = await this.user.requestConfluence(
      route`/wiki/api/v2/pages`,
      {
        method: "POST",
        headers: writeHeaders,
        body: JSON.stringify({
          spaceId: space,
          status: "current",
          title,
          body: { representation: "storage", value: body },
        }),
      },
    );
    return json(
      response,
      z.object({ id: z.string() }),
      "Create Confluence capture page",
    );
  }
}
