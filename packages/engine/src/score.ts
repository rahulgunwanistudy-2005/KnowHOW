import type { ExamResult, Fact } from "./domain";

export type ExamEvidence = { id: string; facts: Fact[]; result: ExamResult };
export type SurvivalFact = {
  id: string;
  text: string;
  recovered: boolean;
  knowers: string[];
};
export type SurvivalExam = { id: string; facts: SurvivalFact[] };
export type BusFactor =
  | { method: "exact"; count: number; breakingSet: string[]; lost: string[] }
  | {
      method: "bound";
      count: number;
      upper: number;
      breakingSet: string[];
      lost: string[];
    }
  | { method: "survives"; count: null; breakingSet: []; lost: [] }
  | { method: "unmeasured"; count: null; breakingSet: []; lost: [] };

export function projectEvidence(exams: ExamEvidence[]): SurvivalExam[] {
  return exams
    .filter(({ result }) => result.reliable)
    .map(({ id, facts, result }) => ({
      id,
      facts: facts
        .filter(({ critical }) => critical)
        .map((fact) => ({
          id: `${id}/${fact.id}`,
          text: fact.text,
          recovered: result.verdicts.some(
            (verdict) =>
              verdict.factId === fact.id && verdict.outcome === "recovered",
          ),
          knowers:
            result.locations
              .find(({ factId }) => factId === fact.id)
              ?.knowers.map(({ id }) => id) ?? [],
        })),
    }))
    .filter(({ facts }) => facts.length);
}

export function simulate(exams: SurvivalExam[], departed: ReadonlySet<string>) {
  const lost: string[] = [];
  if (!exams.length) return { recoverability: null, lost };
  let total = 0;
  for (const { facts } of exams) {
    let kept = 0;
    for (const fact of facts) {
      if (
        fact.recovered ||
        fact.knowers.some((person) => !departed.has(person))
      )
        kept += 1;
      else lost.push(fact.id);
    }
    total += kept / facts.length;
  }
  return { recoverability: total / exams.length, lost };
}

const epsilon = 1e-12;

export function solve(
  exams: SurvivalExam[],
  threshold: number,
  exactLimit = 22,
): BusFactor {
  if (!(threshold > 0 && threshold <= 1))
    throw new RangeError(
      "Continuity threshold must be above zero and at most one.",
    );
  const baseline = simulate(exams, new Set());
  if (baseline.recoverability === null)
    return { method: "unmeasured", count: null, breakingSet: [], lost: [] };
  const breaks = (score: number) => score + epsilon < threshold;
  if (breaks(baseline.recoverability))
    return { method: "exact", count: 0, breakingSet: [], lost: baseline.lost };

  const unsupported = exams.flatMap(({ facts }) =>
    facts
      .filter((fact) => !fact.recovered && fact.knowers.length)
      .map(({ knowers }) => ({
        knowers: [...new Set(knowers)],
        weight: 1 / (facts.length * exams.length),
      })),
  );
  const influence = new Map<string, number>();
  for (const { knowers, weight } of unsupported) {
    for (const id of knowers)
      influence.set(id, (influence.get(id) ?? 0) + weight);
  }
  const universe = [...influence.keys()].sort(
    (a, b) => influence.get(b)! - influence.get(a)! || a.localeCompare(b),
  );
  const worst = simulate(exams, new Set(universe)).recoverability!;
  if (!breaks(worst))
    return { method: "survives", count: null, breakingSet: [], lost: [] };

  const needed = baseline.recoverability - threshold + epsilon;
  let optimistic = 0;
  const firstPossible =
    universe.findIndex((id) => {
      optimistic += influence.get(id)!;
      return optimistic > needed;
    }) + 1;

  // Removing someone with no recoverability impact can still advance a multi-knower fact.
  const greedy = new Set<string>();
  for (const id of universe) {
    greedy.add(id);
    if (breaks(simulate(exams, greedy).recoverability!)) break;
  }
  for (const id of [...greedy].reverse()) {
    greedy.delete(id);
    if (!breaks(simulate(exams, greedy).recoverability!)) greedy.add(id);
  }

  if (universe.length > Math.min(exactLimit, 22)) {
    return {
      method: "bound",
      count: firstPossible,
      upper: greedy.size,
      breakingSet: [...greedy],
      lost: simulate(exams, greedy).lost,
    };
  }

  const bits = new Map(universe.map((person, index) => [person, 1 << index]));
  const groups = new Map<number, number>();
  for (const item of unsupported) {
    const mask = item.knowers.reduce((value, id) => value | bits.get(id)!, 0);
    groups.set(mask, (groups.get(mask) ?? 0) + item.weight);
  }
  const masks = [...groups];
  const full = (1 << universe.length) - 1;
  const size = (mask: number) => {
    let n = 0;
    for (let remaining = mask; remaining; remaining &= remaining - 1) n += 1;
    return n;
  };

  function search(
    selected: number,
    start: number,
    remaining: number,
  ): number | undefined {
    const reachable = selected | (full & ~((1 << start) - 1));
    let potential = 0;
    for (const [required, weight] of masks) {
      if (
        (required & reachable) === required &&
        size(required & ~selected) <= remaining
      )
        potential += weight;
    }
    if (potential <= needed) return;
    if (!remaining) return selected;
    for (let index = start; index <= universe.length - remaining; index += 1) {
      const match = search(selected | (1 << index), index + 1, remaining - 1);
      if (match !== undefined) return match;
    }
  }

  for (
    let count = Math.max(1, firstPossible);
    count < greedy.size;
    count += 1
  ) {
    const mask = search(0, 0, count);
    if (mask === undefined) continue;
    const breakingSet = universe.filter((_, index) => mask & (1 << index));
    return {
      method: "exact",
      count,
      breakingSet,
      lost: simulate(exams, new Set(breakingSet)).lost,
    };
  }
  return {
    method: "exact",
    count: greedy.size,
    breakingSet: [...greedy],
    lost: simulate(exams, greedy).lost,
  };
}

export function bootstrap90(
  values: number[],
  samples = 1000,
): [number, number] | null {
  if (!values.length) return null;
  let seed = 194863;
  const sample = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return values[Math.floor((seed / 2 ** 32) * values.length)];
  };
  const sorted = Array.from(
    { length: samples },
    () => values.reduce((sum) => sum + sample(), 0) / values.length,
  ).sort((a, b) => a - b);
  return [
    sorted[Math.floor(samples * 0.05)],
    sorted[Math.min(samples - 1, Math.ceil(samples * 0.95) - 1)],
  ];
}
