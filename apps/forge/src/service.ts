import { Queue } from "@forge/events";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  extractFacts,
  answerKeyError,
  runExam,
  snapshot,
  type Chunk,
  type FactLocation,
  type Issue,
  type LlmClient,
  type Trial,
} from "@knowhow/engine";
import {
  captureSchema,
  confirmSchema,
  examId,
  issueKey,
  projectKey,
  seedSchema,
  settingsSchema,
  startSchema,
  type Briefing,
  type Component,
  type Dashboard,
  type Exam,
  type Settings,
  type SetupProgress,
} from "../shared/contracts";
import {
  demoAnswerKey,
  demoComponents,
  demoFixtures,
  demoIncident,
  demoThread,
  demoWriter,
} from "../shared/fixtures";
import {
  forViewer,
  restartExam,
  scorecard,
  summarise,
} from "../shared/presentation";
import { Atlassian, AtlassianError, resolvedOn } from "./atlassian";
import {
  ContinueLater,
  freeModel,
  freeModelReady,
  freeModels,
} from "./free-model";
import { forgeModel } from "./model";
import { progressToken, publishProgress } from "./progress";
import {
  get,
  insert,
  list,
  overview,
  replace,
  save,
  settings,
  trialCheckpoints,
  updateExam,
  usageToday,
} from "./storage";

const queue = new Queue({ key: "knowhow-drills" });
const jobSchema = z.object({
  owner: z.string().min(1).max(120),
  id: examId,
  phase: z.enum(["extract", "drill", "seed"]),
  attempt: examId,
  project: projectKey.optional(),
  space: seedSchema.shape.space,
  // Jobs in one group run one at a time.
  group: examId.optional(),
  part: z.number().int().min(0).max(8).optional(),
});
type Job = z.infer<typeof jobSchema>;
type StoredExam = Exam & { attempt: string };
type Checkpoints = { chunks: Chunk[]; today: Chunk[]; warnings: string[] };
type Audit = Dashboard["audit"][number] & { receipt?: string };
/** Fictional demo people, by the Jira comment or issue they "wrote". */
type Cast = Record<string, { id: string; name: string }>;
const fictional = (id: string) => id.startsWith("demo:");
type TaskLink = { owner: string; id: string; factId: string; text: string };
// Our own daily cap, and Atlassian's hourly Forge LLM quota.
const outOfTokens = (error: unknown) =>
  error instanceof Error &&
  "code" in error &&
  ["KNOWHOW_DAILY_CAP", "FORGE_LLMS_USAGE_QUOTA_EXCEEDED"].includes(
    String(error.code),
  );
const clock = () => new Date().toISOString();

function safeMessage(error: unknown) {
  if (error instanceof z.ZodError) {
    const [issue] = error.issues;
    return `A response had an unexpected format${issue?.path.length ? ` at ${issue.path.join(".")}` : ""}. Try again.`;
  }
  return error instanceof Error
    ? error.message.slice(0, 400)
    : "Forge did not complete the request.";
}

async function enqueue(job: Job) {
  try {
    await queue.push({
      body: job,
      concurrency: { key: job.group ?? job.id, limit: 1 },
    });
  } catch (error) {
    if (job.phase !== "seed") {
      await updateExam(job.owner, job.id, (exam) => ({
        ...exam,
        status: "failed",
        error: "The queue did not acknowledge the request. Retry this drill.",
      }));
    }
    throw error;
  }
}

function componentFor(
  entry: Awaited<ReturnType<Atlassian["get"]>>,
  configured: Component[],
  explicit?: string,
) {
  const matching = configured.filter(
    ({ project }) => project === entry.fields.project.key,
  );
  if (explicit) {
    const value = matching.find(({ id }) => id === explicit);
    if (value && (!value.label || entry.fields.labels.includes(value.label)))
      return value;
    if (explicit !== `project:${entry.fields.project.key}`)
      throw new Error("The issue does not belong to the selected component.");
  }
  return (
    matching.find(
      ({ label }) => label && entry.fields.labels.includes(label),
    ) ??
    matching.find(({ label }) => !label) ?? {
      id: `project:${entry.fields.project.key}`,
      project: entry.fields.project.key,
      name: entry.fields.project.key,
    }
  );
}

async function authorized(owner: string, id: string) {
  const row = await get<StoredExam>(owner, "exam", examId.parse(id));
  if (!row) throw new Error("Drill unavailable for this account.");
  await new Atlassian(await settings()).get(row.value.issueKey);
  return row.value;
}

export async function dashboard(owner: string): Promise<Dashboard> {
  const [config, rows, usedToday, audit, setup] = await Promise.all([
    settings(),
    overview(owner),
    usageToday(),
    list<Audit>(owner, "audit", 10),
    get<SetupProgress>(owner, "setup", "main"),
  ]);
  const atlassian = new Atlassian(config);
  const exams: Exam[] = [];
  const batch = rows.slice(0, 30);
  for (let index = 0; index < batch.length; index += 6) {
    const readable = await Promise.all(
      batch.slice(index, index + 6).map(async ({ value }) => {
        try {
          await atlassian.get(value.issueKey);
          return value;
        } catch (error) {
          if (
            error instanceof AtlassianError &&
            [401, 403, 404].includes(error.status)
          )
            return null;
          throw error;
        }
      }),
    );
    exams.push(...readable.filter((value): value is Exam => value !== null));
  }
  const components = new Map(
    config.components.map((component) => [component.id, component]),
  );
  for (const exam of exams) {
    if (components.has(exam.componentId)) continue;
    const project = exam.issue?.project ?? exam.issueKey.split("-")[0];
    components.set(exam.componentId, {
      id: exam.componentId,
      project,
      name: project,
    });
  }
  const cards = [...components.values()]
    .map((component) => {
      const reports = exams.filter(
        ({ componentId }) => componentId === component.id,
      );
      return scorecard(
        component,
        reports.map(summarise),
        reports,
        config.threshold,
      );
    })
    .sort((a, b) => (a.readiness ?? 2) - (b.readiness ?? 2));
  return {
    settings: config,
    cards,
    usedToday,
    fallbackReady: freeModelReady(),
    demo: false,
    setup: setup?.value,
    audit: audit.map(({ value }) => value),
    isAdmin: await atlassian.admin(),
  };
}

export async function exam(owner: string, id: string) {
  return forViewer(await authorized(owner, id), (await settings()).showNames);
}

export async function subscribe(owner: string, id: string) {
  await authorized(owner, id);
  return progressToken(owner, id);
}

export async function candidates(id: string) {
  const config = await settings();
  const project = id.startsWith("project:")
    ? projectKey.safeParse(id.slice(8))
    : null;
  const component =
    config.components.find((entry) => entry.id === id) ??
    (project?.success
      ? { id, project: project.data, name: project.data }
      : undefined);
  if (!component) throw new Error("Component unavailable.");
  return new Atlassian(config).candidates(component);
}

export async function issueContext(owner: string, key: string) {
  const lookup = issueKey.parse(key);
  const config = await settings();
  const issue = await new Atlassian(config).get(lookup);
  const rows = await overview(owner);
  const task = await get<TaskLink>("site", "task", lookup);
  const capture =
    task &&
    (task.value.owner === owner || issue.fields.assignee?.accountId === owner)
      ? task.value
      : undefined;
  const latest = rows.find(({ value }) => value.issueKey === lookup)?.value;
  const resolved = Boolean(resolvedOn(issue.fields));
  return {
    resolved,
    exam: latest && summarise(latest),
    capture,
    briefing:
      resolved || capture
        ? undefined
        : await briefing(
            componentFor(issue, config.components),
            rows.map(({ value }) => value),
            config,
          ),
  };
}

/** What earlier drills on the same component say about an open issue. */
async function briefing(
  component: Component,
  rows: Exam[],
  config: Settings,
): Promise<Briefing | undefined> {
  const client = new Atlassian(config);
  const related = rows
    .filter(({ componentId, result }) => componentId === component.id && result)
    .slice(0, 6);
  const visible: Exam[] = [];
  for (const exam of related) {
    try {
      await client.get(exam.issueKey);
      visible.push(exam);
    } catch (error) {
      if (
        !(error instanceof AtlassianError) ||
        ![401, 403, 404].includes(error.status)
      )
        throw error;
    }
  }
  const card = scorecard(
    component,
    visible.map(summarise),
    visible,
    config.threshold,
  );
  if (card.readiness === null) return undefined;
  const facts = card.survival.flatMap(({ id, facts }) =>
    facts.map((fact) => ({
      text: fact.text,
      recovered: fact.recovered,
      examId: id,
      issueKey: visible.find((exam) => exam.id === id)?.issueKey ?? "",
    })),
  );
  return {
    component: component.name,
    readiness: card.readiness,
    threshold: config.threshold,
    busFactor: card.busFactor,
    lost: facts
      .filter(({ recovered }) => !recovered)
      .map(({ text, examId, issueKey }) => ({ text, examId, issueKey })),
    recovered: facts.filter(({ recovered }) => recovered).length,
  };
}

export async function start(owner: string, input: unknown) {
  const value = startSchema.parse(input);
  const config = await settings();
  const entry = await new Atlassian(config).get(value.issueKey);
  if (!resolvedOn(entry.fields))
    throw new Error("Resolve this issue before running a drill.");
  const component = componentFor(entry, config.components, value.componentId);
  const id = randomUUID();
  const attempt = randomUUID();
  const stored: StoredExam = {
    id,
    attempt,
    componentId: component.id,
    issueKey: entry.key,
    mode: value.mode,
    countExpert: value.countExpert,
    status: "extracting",
    stage: "Extracting answer key",
    startedAt: clock(),
    updatedAt: clock(),
    facts: [],
    warnings: [],
    trend: [],
  };
  await insert(owner, "exam", id, stored);
  await enqueue({ owner, id, attempt, phase: "extract" });
  return { id };
}

export async function confirm(owner: string, input: unknown) {
  const { id, facts } = confirmSchema.parse(input);
  await authorized(owner, id);
  const attempt = randomUUID();
  const updated = await updateExam(owner, id, (value) => {
    if (value.status !== "confirm" || !value.issue)
      throw new Error("This answer key cannot be confirmed.");
    for (const fact of facts) {
      const error = answerKeyError(fact, value.issue.resolution);
      if (error) throw new Error(error);
    }
    return {
      ...value,
      facts,
      confirmedAt: clock(),
      status: "queued",
      stage: "Queued",
      provider: undefined,
      attempt,
    };
  });
  await enqueue({ owner, id, attempt, phase: "drill" });
  return forViewer(updated, (await settings()).showNames);
}

export async function rerun(owner: string, id: string) {
  await authorized(owner, id);
  const attempt = randomUUID();
  const updated = await updateExam(owner, id, (exam) => {
    const stale = Date.now() - Date.parse(exam.updatedAt) > 910_000;
    if (!stale && !["complete", "failed"].includes(exam.status))
      throw new Error("This drill is already in progress.");
    return { ...restartExam(exam, clock()), attempt };
  });
  const phase = updated.confirmedAt ? "drill" : "extract";
  await enqueue({ owner, id, attempt, phase });
  return forViewer(updated, (await settings()).showNames);
}

async function auditWrite(
  owner: string,
  id: string,
  action: string,
  target: string,
  write: () => Promise<string>,
) {
  const item: Audit = { action, target, at: clock(), status: "pending" };
  if (!(await insert(owner, "audit", id, item))) {
    const previous = await get<Audit>(owner, "audit", id);
    if (previous?.value.receipt && previous.value.status === "done")
      return previous.value.receipt;
    if (
      previous?.value.status !== "failed" ||
      !(await replace(owner, "audit", id, previous.revision, item))
    ) {
      throw new Error(
        "A previous write has no receipt. Verify its result on the site before retrying.",
      );
    }
  }
  let receipt: string;
  try {
    receipt = await write();
  } catch (error) {
    if (
      error instanceof AtlassianError &&
      error.status >= 400 &&
      error.status < 500
    ) {
      await save(owner, "audit", id, { ...item, status: "failed" });
    }
    throw error;
  }
  await save(owner, "audit", id, { ...item, status: "done", receipt });
  return receipt;
}

export async function capture(owner: string, input: unknown, taskKey?: string) {
  const { id, factId, answer } = captureSchema.parse(input);
  const config = await settings();
  const atlassian = new Atlassian(config);
  let writerOwner = owner;
  if (taskKey) {
    const checked = await issueContext(owner, taskKey);
    if (checked.capture?.id !== id || checked.capture.factId !== factId)
      throw new Error("This capture task is unavailable.");
    writerOwner = checked.capture.owner;
  }
  const drill = taskKey
    ? (await get<Exam>(writerOwner, "exam", id))?.value
    : await authorized(owner, id);
  const fact = drill?.facts.find((entry) => entry.id === factId);
  if (!drill?.result || !fact)
    throw new Error("Complete the drill before capturing a fact.");
  const title = `Recovery note for ${drill.issue?.title ?? drill.issueKey}`;
  const source = `Captured via KNOWHOW ZERO on ${clock().slice(0, 10)}. Source issue ${drill.issueKey}.`;
  const receipt = await auditWrite(
    writerOwner,
    `${id}:${factId}:capture`,
    "Write recovery note",
    drill.issueKey,
    async () => {
      if (config.spaces.length)
        return `wiki:${(await atlassian.capturePage(config.spaces[0], `${title} (${id.slice(0, 8)}-${factId})`, answer, source)).id}`;
      const project = drill.issue?.project ?? drill.issueKey.split("-")[0];
      return (
        await atlassian.createIssue({
          project,
          type: await atlassian.issueType(project),
          summary: title,
          label: "knowhow-runbook",
          text: `${answer}\n\n${source}`,
        })
      ).key;
    },
  );
  return taskKey ? { receipt } : forViewer(drill, config.showNames);
}

export async function createCaptureTask(
  owner: string,
  id: string,
  factId: string,
) {
  const drill = await authorized(owner, id);
  const fact = drill.facts.find((entry) => entry.id === factId);
  const config = await settings();
  if (!fact || !drill.result) throw new Error("Fact unavailable.");
  const knowers =
    drill.result.locations.find((entry) => entry.factId === factId)?.knowers ??
    [];
  const strongest =
    knowers.find(({ id }) => id === drill.issue?.resolver) ?? knowers[0];
  const task = await auditWrite(
    owner,
    `${id}:${factId}:task`,
    "Create Jira capture task",
    drill.issueKey,
    async () => {
      const client = new Atlassian(config);
      const project = drill.issue?.project ?? drill.issueKey.split("-")[0];
      return (
        await client.createIssue({
          project,
          type: await client.issueType(project),
          summary: `Capture: ${fact.text}`,
          text: `${fact.text}\n\nSource /browse/${drill.issueKey}\n\nRecord the missing guidance to support recovery of this component.`,
          label: "knowhow-capture-task",
          assignee:
            strongest && !fictional(strongest.id) ? strongest.id : owner,
        })
      ).key;
    },
  );
  await save("site", "task", task, {
    owner,
    id,
    factId,
    text: fact.text,
  } satisfies TaskLink);
  const updated = await updateExam(owner, id, (value) => ({
    ...value,
    captureTasks: { ...value.captureTasks, [factId]: task },
  }));
  return forViewer(updated, config.showNames);
}

export async function saveSettings(input: unknown) {
  const config = settingsSchema.parse(input);
  if (!(await new Atlassian(config).admin()))
    throw new Error("Jira administrator permission is required.");
  await save("site", "settings", "main", config);
}

export async function setupOptions() {
  const client = new Atlassian(await settings());
  if (!(await client.admin()))
    throw new Error("Jira administrator permission is required.");
  return client.setupOptions();
}

export async function seed(owner: string, raw: unknown) {
  const { project, space, allowFree } = seedSchema.parse(raw);
  const config = await settings();
  if (!(await new Atlassian(config).admin()))
    throw new Error("Jira administrator permission is required.");
  await save("site", "settings", "main", {
    ...config,
    fallback: config.fallback || allowFree,
  });
  const id = randomUUID();
  await save<SetupProgress>(owner, "setup", "main", {
    status: "running",
    stage: "Starting",
  });
  try {
    await enqueue({ owner, id, phase: "seed", attempt: id, project, space });
  } catch (error) {
    await save<SetupProgress>(owner, "setup", "main", {
      status: "failed",
      stage: "Starting",
      error: "The queue did not accept the setup job. Try again.",
    });
    throw error;
  }
}

function withCast<T extends { ref: string; author: string }>(
  passages: T[],
  cast: Cast,
): T[] {
  return passages.map((passage) => {
    const person = cast[passage.ref];
    return person
      ? { ...passage, author: person.id, authorName: person.name }
      : passage;
  });
}

function castIssue(issue: Issue, cast: Cast): Issue {
  const resolver = cast[issue.key];
  return {
    ...issue,
    ...(resolver ? { resolver: resolver.id, resolverName: resolver.name } : {}),
    resolution: withCast(issue.resolution, cast),
  };
}

async function castFor(owner: string, project: string): Promise<Cast> {
  return (await get<Cast>(owner, "cast", project))?.value ?? {};
}

async function seedJob(job: Job) {
  const { owner } = job;
  const project = projectKey.parse(job.project);
  const report = (stage: string) =>
    save<SetupProgress>(owner, "setup", "main", { status: "running", stage });
  const config = await settings();
  const client = new Atlassian(config, owner);
  const type = await client.issueType(project);
  const fixture = demoFixtures();
  const components = demoComponents.map((component) => ({
    ...component,
    id: `demo:${project}:${component.id}`,
    project,
  }));
  const latestPages = fixture.docs.filter(
    ({ ref, version }) => ref.startsWith("runbook-") && version === 2,
  );
  await report("Writing the runbooks");
  const cast = await castFor(owner, project);
  for (const page of latestPages) {
    const receipt = await auditWrite(
      owner,
      `seed:${project}:${page.id}`,
      "Seed recovery runbook",
      project,
      async () => {
        const text = page.text
          .replace(/<[^>]+>/g, "\n")
          .replace(/\n{2,}/g, "\n")
          .trim();
        if (job.space) {
          return `wiki:${
            (
              await client.capturePage(
                job.space,
                `Kestrel · ${project} · ${page.title}`,
                text,
                "Synthetic Kestrel Payments fixture.",
              )
            ).id
          }`;
        }
        return (
          await client.createIssue({
            project,
            type,
            label: "knowhow-runbook",
            summary: page.title,
            text,
          })
        ).key;
      },
    );
    cast[receipt.replace(/^wiki:/, "")] = demoWriter(page);
  }
  // Search the space only now that it has accepted a page.
  const current = await settings();
  if (job.space && !current.spaces.includes(job.space))
    await save("site", "settings", "main", {
      ...current,
      spaces: [job.space, ...current.spaces].slice(0, 8),
    });
  const keys: { key: string; fixtureKey: string; component: Component }[] = [];
  for (const { issue, componentId } of fixture.issues) {
    const component = components.find(({ id }) =>
      id.endsWith(`:${componentId}`),
    )!;
    await report(`Recording the ${component.name} incident and its fix`);
    const seedId = `seed:${project}:${issue.key}`;
    const key = await auditWrite(
      owner,
      seedId,
      "Seed Jira issue",
      project,
      async () =>
        (
          await client.createIssue({
            project,
            type,
            label: "knowhow-demo",
            extraLabel: component.label,
            summary: issue.title,
            text: issue.description,
            // Comments by the assignee always count as the fix record.
            assignee: owner,
          })
        ).key,
    );
    const thread = demoThread(issue.key);
    cast[key] = thread[0].author;
    for (const [index, { author, text }] of thread.entries()) {
      const comment = await auditWrite(
        owner,
        `${seedId}:fix:${index}`,
        "Write fictional fix record",
        key,
        async () => (await client.addComment(key, text)).id,
      );
      cast[`${key}/comment/${comment}`] = author;
    }
    await auditWrite(
      owner,
      `${seedId}:done`,
      "Resolve synthetic issue",
      key,
      () => client.resolve(key),
    );
    keys.push({ key, fixtureKey: issue.key, component });
  }
  await save(owner, "cast", project, cast);
  await auditWrite(
    owner,
    `seed:${project}:incident`,
    "Seed open incident",
    project,
    async () =>
      (
        await client.createIssue({
          project,
          type,
          label: "knowhow-demo",
          extraLabel: demoIncident.label,
          assignee: owner,
          summary: demoIncident.title,
          text: demoIncident.description,
        })
      ).key,
  );
  const ids = new Set(components.map(({ id }) => id));
  const latest = await settings();
  await save("site", "settings", "main", {
    ...latest,
    components: [
      ...latest.components.filter(({ id }) => !ids.has(id)),
      ...components,
    ],
  });
  await report("Starting the drills");
  const known = new Map(
    (await overview(owner)).map(({ value }) => [value.issueKey, value]),
  );
  for (const { key, fixtureKey, component } of keys) {
    const previous = known.get(key);
    if (previous?.status === "failed" && previous.confirmedAt) {
      const attempt = randomUUID();
      await updateExam(owner, previous.id, (exam) => ({
        ...restartExam(exam, clock()),
        attempt,
      }));
      await enqueue({
        owner,
        id: previous.id,
        attempt,
        phase: "drill",
        group: job.id,
      });
    }
    if (previous) continue;
    const issue = castIssue(await client.issue(key), cast);
    const facts = issue.resolution
      .map((source) => demoAnswerKey(fixtureKey, source))
      .find((facts) =>
        facts.every((fact) => !answerKeyError(fact, issue.resolution)),
      );
    if (!facts)
      throw new Error(`The fix record on ${key} was not saved as written.`);
    const id = randomUUID();
    const attempt = randomUUID();
    await insert<StoredExam>(owner, "exam", id, {
      id,
      attempt,
      componentId: component.id,
      issueKey: key,
      issue,
      facts,
      confirmedAt: clock(),
      extractor: "supplied with the demo",
      mode: "today",
      countExpert: true,
      status: "queued",
      stage: "Queued",
      startedAt: clock(),
      updatedAt: clock(),
      warnings: issue.warnings ?? [],
      trend: [],
    });
    await enqueue({ owner, id, attempt, phase: "drill", group: job.id });
  }
  await save<SetupProgress>(owner, "setup", "main", {
    status: "done",
    stage: "Demo company ready",
  });
}

export async function consume(event: { body: unknown }) {
  // Forge stops the job at 900 seconds. Leave time for one last call and its checkpoint.
  const deadline = Date.now() + 780_000;
  const job = jobSchema.parse(event.body);
  const { owner, id, attempt, phase } = job;
  if (phase === "seed") {
    try {
      await seedJob(job);
    } catch (error) {
      console.error(
        JSON.stringify({ stage: "seed", error: safeMessage(error) }),
      );
      await save<SetupProgress>(owner, "setup", "main", {
        status: "failed",
        stage: "Setup stopped",
        error: `${safeMessage(error)} Run setup again to continue where it stopped.`,
      });
    }
    return;
  }
  const checkpoint = async (stage: string, patch: Partial<Exam> = {}) => {
    await updateExam(owner, id, (value) => {
      if ((value as StoredExam).attempt !== attempt)
        throw new Error("Superseded queue attempt.");
      return { ...value, ...patch, stage };
    });
    console.info(JSON.stringify({ drill_id: id, stage }));
    await publishProgress(owner, id);
  };
  const record = await get<StoredExam>(owner, "exam", id);
  if (
    !record ||
    record.value.attempt !== attempt ||
    ["complete", "failed", "confirm"].includes(record.value.status)
  )
    return;
  try {
    const config = await settings();
    const client = new Atlassian(config, owner);
    // Forge LLM runs first. Only running out of tokens moves a drill to the free model.
    // The whole step restarts there, so one drill never mixes models.
    const forgeFirst = async <T>(
      run: (llm: LlmClient, free: boolean) => Promise<T>,
    ) => {
      if (record.value.provider !== "free") {
        try {
          return await run(forgeModel, false);
        } catch (error) {
          if (!config.fallback || !outOfTokens(error)) throw error;
          if (!freeModelReady())
            throw new Error(
              `${safeMessage(error)} The free fallback has no API key configured.`,
            );
        }
        await checkpoint("Forge LLM tokens used up. Switching to free model", {
          provider: "free",
          tokens: 0,
        });
      } else if (!config.fallback) {
        throw new Error("An admin turned off the free fallback model.");
      }
      return run(freeModel(deadline), true);
    };
    if (phase === "extract") {
      const loaded = await client.issue(record.value.issueKey);
      const issue = castIssue(loaded, await castFor(owner, loaded.project));
      const { facts, free, shortened } = await forgeFirst(
        async (llm, free) => ({
          facts: await extractFacts(issue.resolution, llm),
          free,
          shortened:
            issue.resolution.reduce((sum, { text }) => sum + text.length, 0) >
            (llm.maxInputChars ?? Infinity),
        }),
      );
      const warnings = [
        ...(issue.warnings ?? []),
        ...(shortened
          ? [
              "The free model read only part of this long resolution thread. Check the answer key for missing facts.",
            ]
          : []),
      ];
      await checkpoint("Confirm the answer key", {
        issue: { ...issue, warnings },
        facts,
        status: "confirm",
        warnings,
        provider: free ? "free" : "forge",
        extractor: free ? `${freeModels.backup}-v1` : "forge-sonnet-v1",
      });
      return;
    }
    const { issue, facts } = record.value;
    if (!issue || !record.value.confirmedAt)
      throw new Error("Confirm the answer key before running a drill.");
    const cached = await get<Checkpoints>(owner, "snapshot", attempt);
    let input = cached?.value;
    if (!input) {
      await checkpoint("Building snapshot", { status: "running" });
      const documents = await client.documents(issue, record.value.mode);
      const today =
        record.value.mode === "today"
          ? documents
          : await client.documents(issue, "today");
      if (record.value.result) {
        for (const fact of facts) {
          const audit = await get<Audit>(
            owner,
            "audit",
            `${id}:${fact.id}:capture`,
          );
          if (!audit?.value.receipt || audit.value.status !== "done") continue;
          try {
            const captured = await client.capturedDocument(audit.value.receipt);
            if (!today.records.some(({ id }) => id === captured.id))
              today.records.push(captured);
          } catch (error) {
            if (
              !(error instanceof AtlassianError) ||
              ![401, 403, 404].includes(error.status)
            )
              throw error;
            today.warnings.push(
              "A previously captured note is no longer readable.",
            );
          }
        }
      }
      const cast = await castFor(owner, issue.project);
      input = {
        chunks: snapshot(
          withCast(documents.records, cast),
          issue,
          record.value.mode,
          record.value.countExpert,
        ).chunks,
        today: snapshot(withCast(today.records, cast), issue, "today").chunks,
        warnings: [
          ...new Set([
            ...(issue.warnings ?? []),
            ...documents.warnings,
            ...today.warnings,
          ]),
        ],
      };
      // Keep the cache entry small enough for one Forge SQL request. Oversized corpora still run.
      if (Buffer.byteLength(JSON.stringify(input)) <= 600_000)
        await insert(owner, "snapshot", attempt, input);
    }
    const { chunks, today } = input;
    const { result, free } = await forgeFirst(async (llm, free) => {
      const runKey = free ? `${attempt}-free` : attempt;
      const previous = (await trialCheckpoints<Trial>(owner, runKey)).map(
        ({ value }) => value,
      );
      let tokens = previous.reduce(
        (sum, trial) => sum + trial.usage.input + trial.usage.output,
        0,
      );
      const located = await get<FactLocation[]>(owner, "located", runKey);
      const result = await runExam({
        issue,
        facts,
        chunks,
        today,
        llm,
        // One call per trial keeps a drill inside the free request limits.
        strategy: free ? "single" : config.strategy,
        previous,
        located: located?.value,
        onStage: (stage) => checkpoint(stage),
        onTrial: async (trial) => {
          await insert(
            owner,
            "trial",
            `${runKey}:${trial.kind}:${trial.number}`,
            trial,
          );
          tokens += trial.usage.input + trial.usage.output;
          await checkpoint("Trial graded", { tokens });
        },
        onLocated: (locations) => save(owner, "located", runKey, locations),
      });
      return { result, free };
    });
    const mentioned = new Set(
      result.trials.flatMap(({ plan }) =>
        plan.steps.flatMap(({ citations }) => citations),
      ),
    );
    for (const location of result.locations) {
      location.sources = location.sources.slice(0, 8);
      location.sources.forEach(({ chunkId }) => mentioned.add(chunkId));
    }
    result.chunks = result.chunks.filter(({ id }) => mentioned.has(id));
    const completedAt = clock();
    await checkpoint("Complete", {
      status: "complete",
      result,
      resultMode: record.value.mode,
      resultAt: completedAt,
      provider: free ? "free" : "forge",
      resultProvider: free ? "free" : "forge",
      error: undefined,
      warnings: input.warnings,
      trend: [
        ...record.value.trend,
        ...(result.reliable
          ? [{ at: completedAt, readiness: result.recoverability }]
          : []),
      ].slice(-16),
    });
  } catch (error) {
    const part = (job.part ?? 0) + 1;
    if (error instanceof ContinueLater && part <= 8) {
      await enqueue({ ...job, part });
      return;
    }
    console.error(
      JSON.stringify({ drill_id: id, stage: phase, error: safeMessage(error) }),
    );
    const latest = await get<StoredExam>(owner, "exam", id);
    if (latest?.value.attempt === attempt) {
      await checkpoint(latest.value.stage, {
        status: "failed",
        error: safeMessage(error),
      });
    }
  }
}
