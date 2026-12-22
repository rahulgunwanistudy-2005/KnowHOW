import { beforeEach, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => [] as { sql: string; params: unknown[] }[]);
vi.mock("@forge/sql", () => {
  const runner = {
    enqueue: () => runner,
    run: async () => [],
  };
  return {
    migrationRunner: runner,
    default: {
      prepare: (sql: string) => {
        const call = { sql, params: [] as unknown[] };
        calls.push(call);
        const statement = {
          bindParams: (...params: unknown[]) => {
            call.params = params;
            return statement;
          },
          execute: async () => ({ rows: [] }),
        };
        return statement;
      },
    },
  };
});

import { list, overview, trialCheckpoints } from "../src/storage";

beforeEach(() => {
  calls.length = 0;
});

it("never binds a LIMIT, which Forge SQL rejects", async () => {
  await list("owner", "audit", 10);
  await list("owner", "audit", Number.NaN);
  await overview("owner");
  await trialCheckpoints("owner", "attempt");
  expect(calls).toHaveLength(4);
  for (const { sql, params } of calls) {
    expect(sql).toMatch(/LIMIT \d+$/);
    expect(params).toHaveLength(sql.split("?").length - 1);
  }
});
