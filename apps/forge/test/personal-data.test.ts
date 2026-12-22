import { beforeEach, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({
  rows: [] as {
    owner: string;
    bucket: string;
    record_key: string;
    revision: number;
    payload: string;
    touched: number;
  }[],
  report: vi.fn(),
}));
vi.mock("@forge/api", () => ({
  privacy: { reportPersonalData: store.report },
}));
vi.mock("../src/storage", () => ({
  allRecords: async function* () {
    yield* [...store.rows];
  },
  removeOwner: async (owner: string) => {
    store.rows = store.rows.filter((row) => row.owner !== owner);
  },
  rewrite: async (row: { payload: string }, payload: string) => {
    row.payload = payload;
    return true;
  },
}));

import { erase, people, reportPersonalData } from "../src/personal-data";

const drill = {
  createdAt: "2026-12-01T00:00:00.000Z",
  issue: {
    resolver: "acc-1",
    resolverName: "Asha Rao",
    resolution: [
      { author: "acc-1", authorName: "Asha Rao", text: "Asha Rao ran it" },
      { author: "demo:priya", authorName: "Priya (fictional)", text: "ok" },
    ],
  },
  result: {
    locations: [
      { factId: "a", knowers: [{ id: "acc-2", name: "Ben Li", ref: "x" }] },
    ],
  },
};
const row = (owner: string, key: string, value: unknown) => ({
  owner,
  bucket: "exam",
  record_key: key,
  revision: 0,
  payload: JSON.stringify(value),
  touched: Date.parse("2026-12-20T00:00:00.000Z"),
});

beforeEach(() => {
  store.report.mockReset();
  store.rows = [row("acc-3", "one", drill), row("acc-1", "two", { a: 1 })];
});

it("finds real accounts and leaves the fictional cast out", () => {
  expect(new Set(people(drill).map(({ id }) => id))).toEqual(
    new Set(["acc-1", "acc-2"]),
  );
});

it("reports each account once, with the age of its oldest data", async () => {
  store.report.mockResolvedValue([]);
  await reportPersonalData();
  const sent = store.report.mock.calls[0]![0] as {
    accountId: string;
    updatedAt: string;
  }[];
  expect(sent.map(({ accountId }) => accountId).sort()).toEqual([
    "acc-1",
    "acc-2",
    "acc-3",
  ]);
  expect(sent.find(({ accountId }) => accountId === "acc-1")!.updatedAt).toBe(
    "2026-12-01T00:00:00.000Z",
  );
  expect(store.rows).toHaveLength(2);
});

it("erases a closed account everywhere and keeps everyone else", async () => {
  store.report.mockResolvedValue([{ accountId: "acc-1", status: "closed" }]);
  await reportPersonalData();
  const left = JSON.stringify(store.rows);
  expect(left).not.toContain("acc-1");
  expect(left).not.toContain("Asha Rao");
  expect(left).toContain("Ben Li");
  expect(store.rows).toHaveLength(1);
});

it("drops an outdated name but keeps the account", () => {
  const cleaned = JSON.stringify(erase(drill, "acc-1"));
  expect(cleaned).toContain("acc-1");
  expect(cleaned).not.toContain("Asha Rao");
});
