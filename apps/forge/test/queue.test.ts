import { beforeEach, expect, it, vi } from "vitest";
import type { Document, Fact, Issue, Message } from "@knowhow/engine";
import { defaultSettings } from "../shared/contracts";
import type { Component, Exam } from "../shared/contracts";
import { restartExam, scorecard, summarise } from "../shared/presentation";
import { checkRecoverability, issueStatus } from "../src/index";
import { ContinueLater } from "../src/free-model";
import { consume, start } from "../src/service";

const fake = vi.hoisted(() => ({
  records: new Map<string, unknown>(),
  model: vi.fn(),
  issue: vi.fn(),
  documents: vi.fn(),
  getIssue: vi.fn(),
  free: vi.fn(),
  push: vi.fn(),
  fallback: false,
  keyReady: true,
}));
vi.mock("@forge/events", () => ({
  Queue: class {
    push = fake.push;
  },
}));
vi.mock("../src/free-model", async (original) => ({
  ...(await original<typeof import("../src/free-model")>()),
  freeModelReady: () => fake.keyReady,
  freeModel: () => ({ maxInputChars: 8000, chat: fake.free }),
}));
vi.mock("@forge/resolver", () => ({
  default: class {
    define() {}
    getDefinitions() {}
  },
}));
vi.mock("../src/atlassian", () => ({
  Atlassian: class {
    issue = fake.issue;
    documents = fake.documents;
    get = fake.getIssue;
  },
  resolvedOn: (fields: { resolutiondate: string }) => fields.resolutiondate,
}));
vi.mock("../src/model", () => ({ forgeModel: { chat: fake.model } }));
vi.mock("../src/progress", () => ({
  publishProgress: vi.fn(async () => undefined),
  progressToken: vi.fn(),
}));
vi.mock("../src/storage", () => ({
  get: async (owner: string, bucket: string, key: string) => {
    const value = fake.records.get(`${owner}/${bucket}/${key}`);
    return value === undefined ? undefined : { key, value };
  },
  insert: async (
    owner: string,
    bucket: string,
    key: string,
    value: unknown,
  ) => {
    const path = `${owner}/${bucket}/${key}`;
    if (fake.records.has(path)) return false;
    fake.records.set(path, value);
    return true;
  },
  save: async (owner: string, bucket: string, key: string, value: unknown) => {
    fake.records.set(`${owner}/${bucket}/${key}`, structuredClone(value));
  },
  trialCheckpoints: async (owner: string, attempt: string) =>
    [...fake.records].flatMap(([path, value]) =>
      path.startsWith(`${owner}/trial/${attempt}:`)
        ? [{ key: path.split("/").at(-1), value }]
        : [],
    ),
  overview: async (owner: string) =>
    [...fake.records].flatMap(([path, value]) =>
      path.startsWith(`${owner}/exam/`) ? [{ value }] : [],
    ),
  settings: async () => ({
    ...defaultSettings,
    components: [
      { id: "ledger", project: "PAY", name: "Ledger", label: "ledger" },
      { id: "auth", project: "PAY", name: "Card Auth", label: "auth" },
    ],
    strategy: "single",
    dailyCap: 100000,
    fallback: fake.fallback,
  }),
  updateExam: async (
    owner: string,
    id: string,
    update: (value: Exam) => Exam,
  ) => {
    const path = `${owner}/exam/${id}`;
    const value = update(fake.records.get(path) as Exam);
    fake.records.set(path, value);
    return value;
  },
}));

const owner = "account-test";
const id = "903efe25-54af-44ec-9c3b-5d9079adeba3";
const attempt = "e377be10-1df1-45c9-bb1b-98cdeebca232";
const path = `${owner}/exam/${id}`;
const note = {
  id: "fix",
  ref: "PAY-1/fix",
  title: "Ledger recovery",
  text: "Restart `ledger_job` before enabling writes.",
  author: "account-resolver",
  at: "2026-12-01T06:00:00Z",
};
const issue: Issue = {
  key: "PAY-1",
  project: "PAY",
  title: "Ledger recovery",
  description: "Recover the ledger job",
  at: "2026-12-01T05:00:00Z",
  resolvedAt: "2026-12-01T06:00:00Z",
  resolver: note.author,
  relatedKeys: [],
  resolution: [note],
};
const fact: Fact = {
  id: "fact-1",
  text: note.text,
  kind: "literal",
  literals: ["ledger_job"],
  critical: true,
  sourceId: note.id,
  quote: note.text,
};
const exam: Exam & { attempt: string } = {
  id,
  attempt,
  issueKey: issue.key,
  componentId: "ledger",
  countExpert: true,
  mode: "today",
  updatedAt: issue.at,
  startedAt: issue.at,
  facts: [],
  warnings: [],
  trend: [],
  status: "extracting",
  stage: "Extracting answer key",
};
const doc: Document = {
  ...note,
  id: "runbook",
  ref: "10",
  source: "confluence",
  text: `<p>${note.text}</p>`,
};

beforeEach(() => {
  fake.records.clear();
  fake.model.mockReset();
  fake.free.mockReset();
  fake.push.mockReset();
  fake.fallback = false;
  fake.keyReady = true;
  fake.documents
    .mockReset()
    .mockResolvedValue({ records: [doc], warnings: [] });
  fake.issue.mockReset().mockResolvedValue(issue);
  fake.getIssue.mockReset().mockResolvedValue({
    key: issue.key,
    fields: {
      project: { key: issue.project },
      labels: ["ledger", "knowhow-demo"],
      resolutiondate: issue.resolvedAt,
    },
  });
  const answer = async ({ messages }: { messages: Message[] }) => {
    const payload = JSON.parse(messages[1].content);
    const content = payload.documents
      ? {
          steps: payload.documents.map(
            ({ id, text }: { id: string; text: string }) => ({
              text,
              citations: [id],
            }),
          ),
          unknowns: [],
        }
      : { facts: [fact] };
    return {
      text: JSON.stringify(content),
      calls: [],
      usage: { input: 10, output: 4 },
    };
  };
  fake.model.mockImplementation(answer);
  fake.free.mockImplementation(answer);
});

it("delivers extraction once and leaves its confirmed source intact after redelivery", async () => {
  fake.records.set(path, exam);
  const job = { body: { owner, id, attempt, phase: "extract" } };
  await consume(job);
  const ready = fake.records.get(path);
  await consume(job);
  expect(fake.records.get(path)).toEqual(ready);
  expect(ready).toMatchObject({ status: "confirm", facts: [fact] });
  expect(fake.model).toHaveBeenCalledTimes(1);
  expect(fake.issue).toHaveBeenCalledTimes(1);
});

it("reuses a saved trial and does not replay model calls on completed redelivery", async () => {
  fake.records.set(path, {
    ...exam,
    status: "queued",
    issue,
    facts: [fact],
    confirmedAt: issue.resolvedAt,
  });
  fake.records.set(`${owner}/trial/${attempt}:backup:1`, {
    kind: "backup",
    number: 1,
    plan: { steps: [], unknowns: [] },
    trace: [],
    verdicts: [
      {
        factId: fact.id,
        outcome: "missing",
        method: "literal",
        rationale: "fixture",
      },
    ],
    elapsedMs: 1,
    usage: { input: 10, output: 4 },
  });
  const job = { body: { owner, id, attempt, phase: "drill" } };
  await consume(job);
  const ready = fake.records.get(path);
  expect(ready).toMatchObject({
    status: "complete",
    result: { reliable: true, recoverability: 1, trialScores: [0, 1, 1] },
  });
  await consume(job);
  expect(fake.records.get(path)).toEqual(ready);
  expect(fake.model).toHaveBeenCalledTimes(4);
  expect(fake.documents).toHaveBeenCalledTimes(1);
  expect(
    [...fake.records.keys()].filter((key) => key.includes("/trial/")),
  ).toHaveLength(5);
});

it("drops stale attempts and surfaces budget exhaustion at the failing stage", async () => {
  fake.records.set(path, exam);
  await consume({ body: { owner, id, attempt: id, phase: "extract" } });
  expect(fake.model).not.toHaveBeenCalled();
  fake.model.mockRejectedValue(
    new Error(
      "Daily Forge LLM token budget reached. It resets at midnight UTC.",
    ),
  );
  vi.spyOn(console, "error").mockImplementationOnce(() => undefined);
  await consume({ body: { owner, id, attempt, phase: "extract" } });
  expect(fake.records.get(path)).toMatchObject({
    status: "failed",
    stage: "Extracting answer key",
    error: expect.stringContaining("midnight UTC"),
  });
});

it("keeps the previous snapshot mode and completion time while scheduling a rerun", async () => {
  const result: NonNullable<Exam["result"]> = {
    reliable: true,
    examples: 1,
    recoverability: 1,
    positive: 1,
    negative: 0,
    trialScores: [1, 1, 1],
    verdicts: [],
    trials: [],
    chunks: [],
    locations: [],
  };
  const complete: Exam = {
    ...exam,
    issue,
    status: "complete",
    mode: "at_t0",
    result,
    updatedAt: issue.resolvedAt,
    confirmedAt: issue.resolvedAt,
  };
  const scheduled = restartExam(complete, "2026-12-02T06:00:00Z");
  expect(scheduled).toMatchObject({
    mode: "today",
    resultMode: "at_t0",
    resultAt: issue.resolvedAt,
    status: "queued",
    startedAt: "2026-12-02T06:00:00Z",
  });
  expect(summarise(scheduled).readiness).toBeUndefined();
  fake.records.set(path, scheduled);
  await expect(
    checkRecoverability({ issueKey: issue.key }, { accountId: owner }),
  ).resolves.toMatchObject({ status: "queued" });

  const newer: Exam = {
    ...complete,
    id: "newer",
    result: { ...result, recoverability: 0.5 },
    resultAt: "2026-12-03T06:00:00Z",
    updatedAt: "2026-12-03T06:00:00Z",
  };
  const edited = { ...scheduled, updatedAt: "2026-12-04T06:00:00Z" };
  const component: Component = { id: "ledger", project: "PAY", name: "Ledger" };
  expect(scorecard(component, [], [edited, newer], 0.8).readiness).toBe(0.5);
});

it("requires the selected component label even for seeded Jira issues", async () => {
  await expect(
    start(owner, { issueKey: issue.key, componentId: "auth" }),
  ).rejects.toThrow("The issue does not belong to the selected component.");
  expect(fake.records.size).toBe(0);
});

const dailyCap = () =>
  Object.assign(new Error("Daily Forge LLM token budget reached."), {
    code: "KNOWHOW_DAILY_CAP",
  });
const quota = () =>
  Object.assign(new Error("Quota exceeded."), {
    code: "FORGE_LLMS_USAGE_QUOTA_EXCEEDED",
  });
const queued = () => ({
  ...exam,
  status: "queued" as const,
  issue,
  facts: [fact],
  confirmedAt: issue.resolvedAt,
});
const drillJob = { body: { owner, id, attempt, phase: "drill" } };
const trialKeys = () =>
  [...fake.records.keys()].filter((key) => key.includes("/trial/"));

it("keeps drills on Forge LLM while tokens last", async () => {
  fake.fallback = true;
  fake.records.set(path, queued());
  await consume(drillJob);
  expect(fake.free).not.toHaveBeenCalled();
  expect(fake.records.get(path)).toMatchObject({
    status: "complete",
    resultProvider: "forge",
  });
});

it("restarts every trial on the free model when Forge tokens run out midway", async () => {
  fake.fallback = true;
  fake.records.set(path, queued());
  const answer = fake.model.getMockImplementation()!;
  let calls = 0;
  fake.model.mockImplementation(async (input) => {
    calls += 1;
    if (calls > 2) throw quota();
    return answer(input);
  });
  await consume(drillJob);
  expect(fake.records.get(path)).toMatchObject({
    status: "complete",
    resultProvider: "free",
    tokens: 70,
    result: { reliable: true, recoverability: 1 },
  });
  expect(fake.free).toHaveBeenCalledTimes(5);
  expect(
    trialKeys().filter((key) => key.includes(`${attempt}-free:`)),
  ).toHaveLength(5);
});

it("extracts the answer key on the free model when the daily cap is zero", async () => {
  fake.fallback = true;
  fake.records.set(path, exam);
  fake.model.mockRejectedValue(dailyCap());
  await consume({ body: { owner, id, attempt, phase: "extract" } });
  expect(fake.records.get(path)).toMatchObject({
    status: "confirm",
    provider: "free",
    extractor: "openai/gpt-oss-120b-v1",
    facts: [fact],
  });
});

it.each([
  ["the switch is off", false, true, dailyCap, /budget reached\.$/],
  ["no key is configured", true, false, dailyCap, /no API key/],
  [
    "the failure is not about tokens",
    true,
    true,
    () => new Error("Forge is down."),
    /Forge is down/,
  ],
])(
  "sends nothing to the free model when %s",
  async (_, on, key, error, text) => {
    fake.fallback = on;
    fake.keyReady = key;
    fake.records.set(path, queued());
    fake.model.mockRejectedValue(error());
    vi.spyOn(console, "error").mockImplementationOnce(() => undefined);
    await consume(drillJob);
    expect(fake.free).not.toHaveBeenCalled();
    expect(fake.records.get(path)).toMatchObject({
      status: "failed",
      error: expect.stringMatching(text),
    });
  },
);

it("hands a rate-limited drill to a new job and resumes its saved trials", async () => {
  fake.fallback = true;
  fake.records.set(path, queued());
  fake.model.mockRejectedValue(dailyCap());
  const answer = fake.free.getMockImplementation()!;
  let calls = 0;
  fake.free.mockImplementation(async (input) => {
    calls += 1;
    if (calls === 3) throw new ContinueLater();
    return answer(input);
  });
  await consume(drillJob);
  expect(fake.push).toHaveBeenCalledWith(
    expect.objectContaining({ body: { ...drillJob.body, part: 1 } }),
  );
  expect(fake.records.get(path)).toMatchObject({ status: "running" });
  await consume({ body: { ...drillJob.body, part: 1 } });
  expect(fake.records.get(path)).toMatchObject({
    status: "complete",
    resultProvider: "free",
  });
  expect(calls).toBe(6);
  expect(fake.model).toHaveBeenCalledTimes(1);
});

it("stops an in-flight free drill once an admin turns the switch off", async () => {
  fake.records.set(path, { ...queued(), provider: "free" });
  vi.spyOn(console, "error").mockImplementationOnce(() => undefined);
  await consume(drillJob);
  expect(fake.free).not.toHaveBeenCalled();
  expect(fake.records.get(path)).toMatchObject({ status: "failed" });
});

it("reads the caller of a Rovo action from the principal", async () => {
  await expect(
    checkRecoverability(
      { issueKey: issue.key },
      { principal: { accountId: owner } },
    ),
  ).resolves.toMatchObject({ status: "unmeasured" });
});

const people = [
  { id: "demo:priya", name: "Priya (fictional)" },
  { id: "demo:mei", name: "Mei (fictional)" },
];

it("credits demo comments to the fictional engineers who wrote them", async () => {
  fake.records.set(path, exam);
  fake.records.set(`${owner}/cast/PAY`, {
    "PAY-1": people[0],
    "PAY-1/fix": people[1],
  });
  await consume({ body: { owner, id, attempt, phase: "extract" } });
  expect(fake.records.get(path)).toMatchObject({
    issue: {
      resolver: "demo:priya",
      resolution: [{ author: "demo:mei", authorName: "Mei (fictional)" }],
    },
  });
});

it("briefs an open issue from earlier drills on its component", async () => {
  fake.records.set(path, {
    ...exam,
    issue,
    status: "complete",
    facts: [fact, { ...fact, id: "fact-2", text: "Hold `ledger_lock`." }],
    result: {
      reliable: true,
      examples: 2,
      recoverability: 0.5,
      positive: 1,
      negative: 0,
      trialScores: [0.5, 0.5, 0.5],
      trials: [],
      chunks: [],
      verdicts: [
        { factId: "fact-1", outcome: "recovered", method: "literal" },
        { factId: "fact-2", outcome: "missing", method: "literal" },
      ],
      locations: ["fact-1", "fact-2"].map((factId) => ({
        factId,
        state: "ticket_only",
        sources: [],
        knowers: [{ id: "a", ref: "PAY-1" }],
      })),
    },
  });
  fake.getIssue.mockImplementation(async (key: string) => ({
    key,
    fields: {
      project: { key: "PAY" },
      labels: ["ledger"],
      ...(key === issue.key ? { resolutiondate: issue.resolvedAt } : {}),
    },
  }));
  await expect(
    checkRecoverability({ issueKey: "PAY-9" }, { accountId: owner }),
  ).resolves.toMatchObject({
    status: "measured",
    component: "Ledger",
    recoverability: 0.5,
    agentReady: false,
    lostFacts: [{ text: "Hold `ledger_lock`.", from: "PAY-1" }],
  });
  await expect(
    checkRecoverability({ issueKey: "OTHER-9" }, { accountId: owner }),
  ).resolves.toBeDefined();
});

it("never breaks the issue sidebar when a badge cannot be computed", async () => {
  await expect(issueStatus({}, undefined)).resolves.toEqual({
    status: {
      type: "lozenge",
      value: { label: "Not measured", type: "default" },
    },
  });
});
