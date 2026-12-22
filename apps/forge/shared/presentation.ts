import { bootstrap90, projectEvidence, solve } from "@knowhow/engine";
import type { Component, Exam, ExamSummary, Scorecard } from "./contracts";

export function summarise(exam: Exam): ExamSummary {
  return {
    id: exam.id,
    issueKey: exam.issueKey,
    status: exam.status,
    stage: exam.stage,
    title: exam.issue?.title,
    updatedAt: exam.updatedAt,
    startedAt: exam.startedAt,
    mode: exam.mode,
    error: exam.error,
    readiness:
      exam.status === "complete" ? exam.result?.recoverability : undefined,
    reliable: exam.status === "complete" ? exam.result?.reliable : undefined,
  };
}

export function scorecard(
  component: Component,
  reports: ExamSummary[],
  full: Exam[],
  threshold: number,
): Scorecard {
  const byIssue = new Map<string, Exam>();
  for (const exam of full
    .filter((exam) => exam.result)
    .sort((a, b) =>
      (b.resultAt ?? b.updatedAt).localeCompare(a.resultAt ?? a.updatedAt),
    )) {
    if (!byIssue.has(exam.issueKey)) byIssue.set(exam.issueKey, exam);
  }
  const reliable = [...byIssue.values()].flatMap((exam) =>
    exam.result?.reliable
      ? [{ id: exam.id, facts: exam.facts, result: exam.result }]
      : [],
  );
  const survival = projectEvidence(reliable);
  const aliases = new Map<string, string>();
  const label = (id: string) => {
    if (!aliases.has(id)) aliases.set(id, `Participant ${aliases.size + 1}`);
    return aliases.get(id)!;
  };
  for (const { facts } of survival) {
    for (const fact of facts) fact.knowers = fact.knowers.map(label);
  }
  const scores = reliable.map(({ result }) => result.recoverability);
  const trend = [...byIssue.values()]
    .flatMap((exam) => exam.trend)
    .sort((a, b) => a.at.localeCompare(b.at))
    .slice(-16);
  return {
    component,
    exams: reports,
    reliable: scores.length,
    readiness: scores.length
      ? scores.reduce((sum, score) => sum + score, 0) / scores.length
      : null,
    interval: scores.length < 2 ? null : bootstrap90(scores),
    survival,
    trend,
    busFactor: solve(survival, threshold),
  };
}

export function restartExam(exam: Exam, startedAt: string): Exam {
  return {
    ...exam,
    resultMode: exam.resultMode ?? (exam.result ? exam.mode : undefined),
    resultAt: exam.resultAt ?? (exam.result ? exam.updatedAt : undefined),
    mode: exam.status === "complete" ? "today" : exam.mode,
    status: exam.confirmedAt ? "queued" : "extracting",
    stage: "Queued",
    startedAt,
    error: undefined,
    tokens: 0,
    provider: undefined,
  };
}

export function forViewer(exam: Exam, showNames: boolean): Exam {
  const issue = exam.issue
    ? {
        ...exam.issue,
        resolver: "",
        resolverName: undefined,
        resolution: exam.issue.resolution.map((source) => ({
          ...source,
          author: "",
          authorName: undefined,
        })),
      }
    : undefined;
  const result = exam.result
    ? {
        ...exam.result,
        chunks: exam.result.chunks.map((chunk) => ({
          ...chunk,
          author: "",
          authorName: undefined,
        })),
        locations: exam.result.locations.map((location) => ({
          ...location,
          knowers: location.knowers.map((knower, index) => ({
            id: `knower-${index + 1}`,
            name: showNames ? knower.name : undefined,
            ref: knower.ref,
          })),
        })),
      }
    : undefined;
  return { ...exam, issue, result };
}
