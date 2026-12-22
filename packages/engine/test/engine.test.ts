import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  backup,
  BM25,
  bootstrap90,
  confluenceText,
  extractFacts,
  fitPassages,
  grade,
  hasLiterals,
  literalCandidates,
  locateFacts,
  normalizeLiteral,
  parseJson,
  projectEvidence,
  rollup,
  runExam,
  simulate,
  snapshot,
  solve,
  tokenize,
  type Chunk,
  type Fact,
  type Issue,
  type LlmClient,
  type Plan,
  type Trial,
  type Verdict,
} from "../src";
import type { SurvivalExam } from "../src/score";

const issue: Issue = {
  key: "PAY-1",
  project: "PAY",
  title: "Recover ledger",
  description: "Recover ledger replay",
  at: "2026-08-14T16:00:00Z",
  resolvedAt: "2026-08-14T17:00:00Z",
  resolver: "expert",
  relatedKeys: ["PAY-3"],
  resolution: [
    {
      id: "fix",
      title: "Final resolution",
      text: "Restart `ledger_job` then wait for a checkpoint.",
      author: "expert",
      at: "2026-08-14T17:00:00Z",
      ref: "PAY-1/fix",
    },
  ],
};
const chunk: Chunk = {
  id: "a",
  source: "jira_comment",
  title: "Ledger",
  heading: "Replay",
  text: "Restart `ledger_job` then wait for a checkpoint.",
  author: "peer",
  issueKey: "PAY-2",
  ref: "PAY-2/c1",
  at: "2026-08-14T15:00:00Z",
};
const literal: Fact = {
  id: "f1",
  text: "Restart ledger_job",
  kind: "literal",
  literals: ["ledger_job"],
  critical: true,
  sourceId: "fix",
  quote: chunk.text,
};
const conceptual: Fact = {
  ...literal,
  id: "f2",
  text: "Wait for a checkpoint after restart",
  kind: "procedural",
  literals: [],
};
const plan: Plan = {
  steps: [{ text: chunk.text, citations: ["a"] }],
  unknowns: [],
};

function model(
  responses: (
    input: Parameters<LlmClient["chat"]>[0],
    index: number,
  ) => Record<string, unknown>,
  usage = { input: 3, output: 2 },
): LlmClient {
  let index = 0;
  return {
    async chat(input) {
      const response = responses(input, index++);
      return { text: "", calls: [], ...response, usage };
    },
  };
}

describe("snapshot and retrieval", () => {
  it("chooses eligible page versions, filters leak paths and keeps code tokens", () => {
    const page = {
      ...chunk,
      source: "confluence" as const,
      issueKey: undefined,
      ref: "99",
      text: "<h2>Ledger</h2><p>Start &amp; check <code>--dry-run</code>.</p><script>leak</script>",
    };
    const old = { ...page, id: "v1", version: 1 };
    const latest = {
      ...page,
      id: "v2",
      version: 2,
      at: "2026-08-15T17:00:00Z",
    };
    const records = [
      chunk,
      old,
      latest,
      { ...chunk, id: "linked", issueKey: "PAY-3" },
      {
        ...chunk,
        id: "link",
        text: "See https://example.invalid/browse/PAY-1.",
      },
      { ...chunk, id: "expert", author: "expert" },
      { ...chunk, id: "not-leak", text: "See /browse/PAY-10." },
    ];
    const historical = snapshot(records, issue, "at_t0", false);
    expect(historical.exclusions).toEqual(["linked", "link", "expert"]);
    expect(
      historical.chunks.find(({ id }) => id.startsWith("v1")),
    ).toMatchObject({ text: "Start & check --dry-run.", heading: "Ledger" });
    expect(
      historical.chunks.find(({ id }) => id.startsWith("not-leak")),
    ).toBeDefined();
    expect(
      snapshot(records, issue, "today").chunks.some(({ id }) =>
        id.startsWith("v2"),
      ),
    ).toBe(true);
    expect(
      tokenize("Run --dry-run with settlement_batch_v2 at /opt/jobs/a"),
    ).toContain("settlement_batch_v2");
    expect(new BM25(historical.chunks).search("--dry-run")[0].chunk.id).toBe(
      "v1:0:0",
    );
  });

  it("keeps resolution-linked postmortems out of both backup snapshots", () => {
    const html = "<h2>Restore</h2><p>Use &lt;safe-mode&gt;.</p>";
    const answer = {
      ...chunk,
      ref: "99",
      id: "postmortem",
      text: html,
      source: "confluence" as const,
    };
    expect(confluenceText(html, "Fix")).toBe("Restore\nUse <safe-mode>.");
    for (const mode of ["today", "at_t0"] as const) {
      const result = snapshot(
        [answer],
        { ...issue, answerPageIds: ["99"] },
        mode,
      );
      expect(result).toEqual({ chunks: [], exclusions: ["postmortem"] });
    }
  });

  it("preserves overlap and strips empty blocks", () => {
    const text = Array.from({ length: 900 }, (_, index) => `t${index}`).join(
      " ",
    );
    const result = snapshot(
      [
        { ...chunk, text },
        { ...chunk, id: "empty", text: "  " },
      ],
      issue,
      "today",
    );
    expect(result.chunks).toHaveLength(2);
    expect(result.chunks[1].text).toMatch(/^t600 /);
    expect(new BM25([]).search("missing")).toEqual([]);
  });

  it("ranks higher term frequency at fixed length", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 50 }),
        fc.integer({ min: 1, max: 20 }),
        (freq, diff) => {
          const rarer = {
            ...chunk,
            id: "rare",
            text: `${"ledger_job ".repeat(freq)}${"filler ".repeat(diff)}`,
          };
          const denser = {
            ...chunk,
            id: "dense",
            text: "ledger_job ".repeat(freq + diff),
          };
          expect(
            new BM25([rarer, denser]).search("ledger_job")[0].chunk.id,
          ).toBe("dense");
        },
      ),
    );
  });
});

describe("evidence and calibration", () => {
  it("normalises literal tokens idempotently and matches at code boundaries", () => {
    fc.assert(
      fc.property(fc.string(), (input) => {
        expect(normalizeLiteral(normalizeLiteral(input))).toEqual(
          normalizeLiteral(input),
        );
      }),
    );
    expect(hasLiterals("Use LEDGER_JOB_OLD", ["ledger_job"])).toBe(false);
    expect(hasLiterals("Run ledger_job.", ["`ledger_job`"])).toBe(true);
    expect(
      literalCandidates(
        "v2.1.1 `verify --dry-run` PREV_JOB=ok /db/check 5ms 0 0 * * *",
      ),
    ).toEqual(
      expect.arrayContaining([
        "verify --dry-run",
        "--dry-run",
        "v2.1.1",
        "0 0 * * *",
      ]),
    );
    expect(parseJson('```json\n{"ok":true}\n```')).toEqual({ ok: true });
  });

  it("drops additions without a resolution quote or supported literals", async () => {
    const llm = model(() => ({
      text: JSON.stringify({
        facts: [
          { ...conceptual, text: "Blank quote", quote: " " },
          literal,
          literal,
          { ...literal, text: "Unsupported", quote: "not there" },
          { ...literal, text: "Wrong literal", literals: ["unobserved"] },
          { ...literal, text: "Invalid literal", literals: [] },
          { kind: "bad" },
          conceptual,
        ],
      }),
    }));
    expect(await extractFacts(issue.resolution, llm)).toMatchObject([
      { id: "fact-1" },
      { id: "fact-2" },
    ]);
    expect(await extractFacts([], llm)).toEqual([]);
  });

  it("returns exact literal or semantic evidence and rejects unrelated or invented citations", async () => {
    const llm = model(() => ({
      text: JSON.stringify({
        verdicts: [
          {
            factId: "f2",
            step: 0,
            stated: true,
            supported: true,
            chunkId: "a",
            quote: "wait for a checkpoint",
          },
        ],
      }),
    }));
    await expect(
      grade([literal, conceptual], plan, [chunk], llm),
    ).resolves.toMatchObject({
      verdicts: [
        {
          factId: "f1",
          outcome: "recovered",
          method: "literal",
          evidence: { chunkId: "a", quote: chunk.text },
        },
        {
          factId: "f2",
          outcome: "recovered",
          method: "judge",
          evidence: { chunkId: "a", quote: "wait for a checkpoint" },
        },
      ],
    });
    expect(
      (
        await grade(
          [literal, conceptual],
          plan,
          [{ ...chunk, text: "Technically plausible" }],
          llm,
        )
      ).verdicts.map(({ outcome }) => outcome),
    ).toEqual(["unsupported", "unsupported"]);
    expect(
      (await grade([literal], { steps: [], unknowns: [] }, [chunk], llm))
        .verdicts[0].outcome,
    ).toBe("missing");
    await expect(
      grade(
        [conceptual],
        plan,
        [],
        model(() => ({ text: '{"verdicts":[]}' })),
      ),
    ).rejects.toThrow("one verdict");
  });

  it("uses the judge for procedural facts even when required literals are present", async () => {
    const fact = { ...conceptual, literals: ["ledger_job"] };
    const disagreed = model(() => ({
      text: '{"verdicts":[{"factId":"f2","step":0,"stated":true,"supported":false,"chunkId":"a","quote":null}]}',
    }));
    const result = await grade([fact], plan, [chunk], disagreed);
    expect(result.verdicts[0]).toMatchObject({
      method: "judge",
      outcome: "unsupported",
      assertion: chunk.text,
    });
  });

  it("searches and prompts with the opening summary, excluding a leaked later edit", async () => {
    const updated = {
      ...issue,
      title: "answer_consumed",
      openingTitle: "Original incident",
      description: "",
    };
    const source = { ...chunk, text: "answer_consumed" };
    const client = model(({ messages }) => {
      const input = JSON.parse(messages[1].content);
      expect(input.task.title).toBe("Original incident");
      expect(input.documents).toEqual([]);
      return { text: '{"steps":[],"unknowns":[]}' };
    });
    expect(
      (await backup(updated, [source], client, "single")).trace[0].returned,
    ).toEqual([]);
  });

  it("cannot cite a passage without reading it", async () => {
    const tool = (name: string, input: unknown) => ({
      calls: [{ id: name, name, input }],
    });
    const client = model(
      (_, index) =>
        [
          tool("read", { chunkId: "a" }),
          tool("search", { query: "ledger_job" }),
          tool("read", { chunkId: "a" }),
          tool("submit_plan", {
            ...plan,
            steps: [
              ...plan.steps,
              { text: "Guess", citations: ["hallucinated"] },
            ],
          }),
        ][index],
    );
    const result = await backup(issue, [chunk], client);
    expect(result.usage.input).toBe(12);
    expect(result.trace.map(({ returned }) => returned)).toEqual([
      [],
      ["a"],
      ["a"],
      [],
    ]);
    expect(result.plan.steps[1].citations).toEqual([]);
    await expect(
      backup(
        issue,
        [chunk],
        model(() => ({})),
      ),
    ).rejects.toThrow("before submitting");
    await expect(
      backup(
        issue,
        [chunk],
        model(() => tool("unknown", {})),
      ),
    ).rejects.toThrow("ten-call limit");
  });

  it("runs three trials plus controls and excludes unreliable exams", async () => {
    const llm = model(({ messages }) => {
      const data = JSON.parse(messages[1].content);
      const documents = data.documents as { id: string; text: string }[];
      return {
        text: JSON.stringify({
          steps: documents.map(({ id, text }) => ({ text, citations: [id] })),
          unknowns: [],
        }),
      };
    });
    const result = await runExam({
      issue,
      facts: [literal],
      chunks: [],
      today: [chunk],
      llm,
      strategy: "single",
    });
    expect(result).toMatchObject({
      recoverability: 0,
      positive: 1,
      negative: 0,
      reliable: true,
      trialScores: [0, 0, 0],
      locations: [
        { state: "scattered", knowers: [{ id: "peer" }, { id: "expert" }] },
      ],
    });
    expect(result.trials).toHaveLength(5);
    const noisy = model(() => ({ text: JSON.stringify(plan) }));
    const unreliable = await runExam({
      issue,
      facts: [literal],
      chunks: [chunk],
      today: [chunk],
      llm: noisy,
      strategy: "single",
    });
    expect(unreliable).toMatchObject({ reliable: false, negative: 1 });
    const projected = projectEvidence([
      { id: "keep", facts: [literal], result },
      { id: "exclude", facts: [literal], result: unreliable },
    ]);
    expect(projected.map(({ id }) => id)).toEqual(["keep"]);
    const saved: Trial[] = [];
    await runExam({
      issue,
      facts: [literal],
      chunks: [],
      today: [],
      llm,
      strategy: "single",
      previous: result.trials.slice(0, 3),
      onTrial: async (trial) => {
        saved.push(trial);
      },
    });
    expect(saved.map(({ kind }) => kind)).toEqual([
      "positive_control",
      "negative_control",
    ]);
  });

  it("locates a conceptual fact and leaves unmatched evidence ticket-only", async () => {
    const good = model(() => ({
      text: '{"verdicts":[{"factId":"f2","step":0,"stated":true,"supported":true,"chunkId":"a","quote":"then wait for a checkpoint"}]}',
    }));
    const docs = [{ ...chunk, source: "confluence" as const }];
    expect(await locateFacts([conceptual], docs, issue, good)).toMatchObject([
      { state: "documented" },
    ]);
    expect(await locateFacts([conceptual], [], issue, good)).toMatchObject([
      { state: "ticket_only" },
    ]);
  });

  it("uses majority recovery and labels unsubstantiated assertions", () => {
    const build = (
      kind: Trial["kind"],
      number: number,
      outcome: Verdict["outcome"],
    ): Trial => ({
      kind,
      number,
      plan,
      verdicts: [
        { factId: literal.id, outcome, method: "literal", rationale: "" },
      ],
      trace: [],
      usage: { input: 0, output: 0 },
      elapsedMs: 0,
    });
    const trials = [
      build("backup", 1, "recovered"),
      build("backup", 2, "unsupported"),
      build("backup", 3, "missing"),
      build("positive_control", 1, "recovered"),
      build("negative_control", 1, "missing"),
    ];
    expect(rollup([literal], trials)).toMatchObject({
      recoverability: 0,
      verdicts: [{ outcome: "unsupported" }],
    });
    trials[1].verdicts[0].outcome = "recovered";
    expect(rollup([literal], trials)).toMatchObject({ recoverability: 1 });
    expect(() => rollup([literal], [])).toThrow("three backup trials");
  });
});

describe("departure solver", () => {
  it("matches brute force across weighted exams and empty knower sets", () => {
    const fixed = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"];
    fc.assert(
      fc.property(
        fc.array(
          fc.array(
            fc.record({ recovered: fc.boolean(), knowers: fc.subarray(fixed) }),
            { minLength: 1, maxLength: 7 },
          ),
          { minLength: 1, maxLength: 4 },
        ),
        fc.integer({ min: 1, max: 10 }),
        (rows, tenth) => {
          const exams = rows.map((facts, index) => ({
            id: String(index),
            facts: facts.map((fact, position) => ({
              ...fact,
              id: `${index}:${position}`,
              text: "",
            })),
          }));
          const threshold = tenth / 10;
          let smallest = Number.POSITIVE_INFINITY;
          for (let mask = 0; mask < 1 << fixed.length; mask += 1) {
            const departed = fixed.filter((_, index) => mask & (1 << index));
            if (departed.length >= smallest) continue;
            if (
              simulate(exams, new Set(departed)).recoverability! + 1e-12 <
              threshold
            )
              smallest = departed.length;
          }
          const answer = solve(exams, threshold);
          expect(answer.count).toBe(
            Number.isFinite(smallest) ? smallest : null,
          );
          if (answer.method === "exact")
            expect(answer.breakingSet.length).toBe(smallest);
        },
      ),
      { numRuns: 150 },
    );
  });

  it("labels conservative bounds, durable written facts, and absent measurements", () => {
    const knowers = Array.from({ length: 23 }, (_, i) => `e${i}`);
    const exams: SurvivalExam[] = [
      { id: "1", facts: [{ id: "1:1", text: "", recovered: false, knowers }] },
    ];
    expect(solve(exams, 0.8)).toMatchObject({ method: "bound", upper: 23 });
    expect(solve(exams, 0.8).count).toBeLessThanOrEqual(23);
    expect(
      solve(
        [{ id: "1", facts: [{ ...exams[0].facts[0], recovered: true }] }],
        0.8,
      ).method,
    ).toBe("survives");
    expect(solve([], 0.8).method).toBe("unmeasured");
    expect(() => solve([], 0)).toThrow(RangeError);
    expect(bootstrap90([])).toBeNull();
    expect(bootstrap90([0.4])).toEqual([0.4, 0.4]);
  });
});

describe("small-model limits", () => {
  it("keeps the best passages that fit and never returns nothing", () => {
    const passages = [40, 80, 30].map((size) => ({ text: "x".repeat(size) }));
    expect(fitPassages(passages)).toEqual(passages);
    expect(fitPassages(passages, 75)).toEqual([passages[0], passages[2]]);
    expect(fitPassages(passages, 10)).toEqual([{ text: "x".repeat(10) }]);
    expect(fitPassages([], 10)).toEqual([]);
  });

  it("resumes fact location without repeating model calls", async () => {
    const known = {
      factId: conceptual.id,
      state: "ticket_only" as const,
      sources: [],
      knowers: [],
    };
    const saved: number[] = [];
    const locations = await locateFacts(
      [conceptual, literal],
      [chunk],
      issue,
      {
        chat: async () => {
          throw new Error("No model call expected.");
        },
      },
      [known],
      async (value) => {
        saved.push(value.length);
      },
    );
    expect(locations[0]).toBe(known);
    expect(locations[1].factId).toBe(literal.id);
    expect(saved).toEqual([2]);
  });
});
