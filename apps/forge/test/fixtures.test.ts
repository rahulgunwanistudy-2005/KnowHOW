import { answerKeyError } from "@knowhow/engine";
import { expect, it } from "vitest";
import {
  demoAnswerKey,
  demoFixtures,
  demoThread,
  demoWriter,
} from "../shared/fixtures";

it("ships an answer key that matches the comments it writes", () => {
  for (const { issue } of demoFixtures().issues) {
    const [fix, ...reviews] = demoThread(issue.key);
    const source = { ...issue.resolution[0], id: "comment-1", text: fix.text };
    const facts = demoAnswerKey(issue.key, source);
    expect(facts.length).toBeGreaterThan(0);
    for (const fact of facts) {
      expect(answerKeyError(fact, [source])).toBeUndefined();
      expect(fact.literals).toHaveLength(1);
    }
    for (const { text } of reviews)
      expect(text.split("\n").every((line) => fix.text.includes(line))).toBe(
        true,
      );
  }
});

it("credits every demo runbook to a fictional writer", () => {
  for (const doc of demoFixtures().docs)
    expect(demoWriter(doc)).toEqual({
      id: expect.stringMatching(/^demo:[a-z]+$/),
      name: expect.stringMatching(/^\S+ \(fictional\)$/),
    });
});
