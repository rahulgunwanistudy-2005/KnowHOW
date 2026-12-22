import { expect, it, vi } from "vitest";
import {
  extractFacts,
  runExam,
  snapshot,
  type LlmClient,
} from "@knowhow/engine";
import { demoFixtures } from "../shared/fixtures";
import { freeModel } from "../src/free-model";

// Runs one real drill against the free model. Skipped unless a key is set.
// Put GROQ_API_KEY in .env, then: npm run check:free-model
vi.mock("@forge/api", () => ({ fetch: globalThis.fetch }));

it.skipIf(!process.env.GROQ_API_KEY)(
  "completes a full Kestrel drill on the free model",
  async () => {
    const { docs, issues } = demoFixtures();
    const { issue } = issues[0];
    const model = freeModel(Date.now() + 840_000);
    const calls = { backup: 0, judge: 0 };
    const tokens = { backup: 0, judge: 0 };
    const llm: LlmClient = {
      maxInputChars: model.maxInputChars,
      async chat(input) {
        const reply = await model.chat(input);
        calls[input.model] += 1;
        tokens[input.model] += reply.usage.input + reply.usage.output;
        return reply;
      },
    };
    const started = Date.now();
    const facts = await extractFacts(issue.resolution, llm);
    expect(facts.length).toBeGreaterThan(0);
    const { chunks } = snapshot(docs, issue, "today");
    const result = await runExam({
      issue,
      facts,
      chunks,
      today: chunks,
      llm,
      strategy: "single",
    });
    console.info({
      issue: issue.key,
      facts: facts.length,
      reliable: result.reliable,
      recoverability: result.recoverability,
      positive: result.positive,
      negative: result.negative,
      trialScores: result.trialScores,
      calls,
      tokens,
      seconds: Math.round((Date.now() - started) / 1000),
    });
    expect(result.trials).toHaveLength(5);
  },
  900_000,
);
