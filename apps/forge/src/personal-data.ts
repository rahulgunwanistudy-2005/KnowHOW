import { randomUUID } from "node:crypto";
import { privacy } from "@forge/api";
import { allRecords, removeOwner, rewrite } from "./storage";

type Json = Record<string, unknown>;
type Person = { id: string; name?: string };

/** The fields that hold a Jira account ID, each with its display-name field. */
const personFields = {
  author: "authorName",
  resolver: "resolverName",
  owner: undefined,
} as const;

const isAccount = (id: unknown): id is string =>
  typeof id === "string" && /^(?!demo:|former:|unknown$|site$).+/.test(id);
const text = (value: unknown) =>
  typeof value === "string" && value ? value : undefined;

function walk(value: unknown, visit: (node: Json) => void) {
  if (Array.isArray(value)) for (const item of value) walk(item, visit);
  else if (value && typeof value === "object") {
    visit(value as Json);
    for (const item of Object.values(value)) walk(item, visit);
  }
}

export function people(value: unknown): Person[] {
  const found: Person[] = [];
  walk(value, (node) => {
    for (const [field, label] of Object.entries(personFields))
      if (isAccount(node[field]))
        found.push({ id: node[field], name: label && text(node[label]) });
    if (Array.isArray(node.knowers))
      for (const knower of node.knowers as Json[])
        if (isAccount(knower?.id))
          found.push({ id: knower.id, name: text(knower.name) });
  });
  return found;
}

/** Drops a person's name everywhere, and their account ID when a replacement is given. */
export function erase(value: unknown, id: string, replacement = id): unknown {
  const names = [
    ...new Set(
      people(value).flatMap((person) =>
        person.id === id && person.name ? [person.name] : [],
      ),
    ),
  ];
  const copy = structuredClone(value);
  walk(copy, (node) => {
    for (const [field, label] of Object.entries(personFields))
      if (node[field] === id) {
        node[field] = replacement;
        if (label) delete node[label];
      }
    if (Array.isArray(node.knowers))
      for (const knower of node.knowers as Json[])
        if (knower?.id === id) {
          knower.id = replacement;
          delete knower.name;
        }
  });
  // The same name or ID can also appear inside stored comments and pages.
  const scrub = (item: unknown): unknown => {
    if (typeof item === "string")
      return names
        .reduce((line, name) => line.replaceAll(name, "Former user"), item)
        .replaceAll(id, replacement);
    if (Array.isArray(item)) return item.map(scrub);
    if (item && typeof item === "object")
      return Object.fromEntries(
        Object.entries(item).map(([key, entry]) => [key, scrub(entry)]),
      );
    return item;
  };
  return scrub(copy);
}

/** Weekly: tells Atlassian whose data is stored, then erases what it asks for. */
export async function reportPersonalData() {
  const oldest = new Map<string, number>();
  for await (const row of allRecords()) {
    const value = JSON.parse(row.payload) as Json | null;
    const created = Date.parse(text(value?.createdAt) ?? "");
    const age = Math.min(Number(row.touched), created || Infinity);
    const ids = people(value).map(({ id }) => id);
    if (isAccount(row.owner)) ids.push(row.owner);
    for (const id of ids)
      oldest.set(id, Math.min(oldest.get(id) ?? Infinity, age));
  }
  if (!oldest.size) return;
  const updates = await privacy.reportPersonalData(
    [...oldest].map(([accountId, age]) => ({
      accountId,
      updatedAt: new Date(age).toISOString(),
    })),
  );
  if (!updates.length) return;
  const replacements = new Map(
    updates.map(({ accountId, status }) => [
      accountId,
      status === "closed" ? `former:${randomUUID()}` : accountId,
    ]),
  );
  for (const { accountId, status } of updates)
    if (status === "closed") await removeOwner(accountId);
  let skipped = 0;
  for await (const row of allRecords()) {
    const before = JSON.parse(row.payload) as unknown;
    let after = before;
    for (const [id, replacement] of replacements)
      if (row.payload.includes(id)) after = erase(after, id, replacement);
    if (after !== before && !(await rewrite(row, JSON.stringify(after))))
      skipped += 1;
  }
  if (skipped)
    throw new Error(`${skipped} records changed during erasure. Run it again.`);
}
