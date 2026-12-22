import {
  answerKeyError,
  extractFacts,
  literalCandidates,
  runExam,
  snapshot,
  type Document,
  type LlmClient,
  type Message,
  type Passage,
} from "@knowhow/engine";
import {
  captureSchema,
  confirmSchema,
  defaultSettings,
  settingsSchema,
  type Backend,
  type Dashboard,
  type Exam,
  type Settings,
  type Start,
} from "../../../shared/contracts";
import {
  demoComponents,
  demoFixtures,
  demoIncident,
} from "../../../shared/fixtures";
import {
  forViewer,
  restartExam,
  scorecard,
  summarise,
} from "../../../shared/presentation";

const storageKey = "knowhow-zero-preview-v1";
type State = {
  settings: Settings;
  exams: Exam[];
  documents: Document[];
  audit: Dashboard["audit"];
};
const fixtures = demoFixtures();
const current = (): State => {
  const saved = localStorage.getItem(storageKey);
  if (saved) return JSON.parse(saved) as State;
  return { settings: defaultSettings, exams: [], documents: [], audit: [] };
};
const save = (state: State) =>
  localStorage.setItem(storageKey, JSON.stringify(state));
const clock = () => new Date().toISOString();
const pending = new Set<string>();

function data(messages: Message[]): Record<string, unknown> {
  const user = messages.find((message) => message.role === "user");
  return JSON.parse(user?.content || "{}");
}

const fixtureLlm: LlmClient = {
  async chat({ messages }) {
    const input = data(messages);
    const system = messages[0]?.content;
    let output: unknown;
    if (system?.startsWith("EXTRACT")) {
      const resolution = input.resolution as Passage[];
      output = {
        facts: resolution.flatMap(({ id, text }) =>
          text.split("\n").flatMap((line) => {
            const code = [...line.matchAll(/`([^`]+)`/g)].flatMap((match) =>
              literalCandidates(match[0]).slice(0, 1),
            );
            return code.length
              ? [
                  {
                    text: line,
                    kind: "literal",
                    literals: code,
                    sourceId: id,
                    quote: line,
                    critical: true,
                  },
                ]
              : [];
          }),
        ),
      };
    } else if (system?.startsWith("GRADE")) {
      const { facts, steps, chunks } = input as {
        facts: { id: string; text: string }[];
        steps: { text: string; citations: string[] }[];
        chunks: { id: string; text: string }[];
      };
      output = {
        verdicts: facts.map((fact) => {
          const step = steps.findIndex((item) => item.text.includes(fact.text));
          const chunk = chunks.find(
            (item) =>
              item.text.includes(fact.text) &&
              steps[step]?.citations.includes(item.id),
          );
          return {
            factId: fact.id,
            step: step < 0 ? null : step,
            stated: step >= 0,
            supported: Boolean(chunk),
            chunkId: chunk?.id ?? null,
            quote: chunk ? fact.text : null,
          };
        }),
      };
    } else {
      const docs = input.documents as { id: string; text: string }[];
      const steps = new Map<string, { text: string; citations: string[] }>();
      for (const doc of docs) {
        for (const line of doc.text.split("\n")) {
          if (!line.includes("`")) continue;
          const prior = steps.get(line);
          if (prior && prior.citations.length < 8) prior.citations.push(doc.id);
          else if (!prior) steps.set(line, { text: line, citations: [doc.id] });
        }
      }
      output = {
        steps: [...steps.values()].slice(0, 25),
        unknowns: steps.size
          ? []
          : ["No fixture documentation matched the task."],
      };
    }
    return {
      text: JSON.stringify(output),
      calls: [],
      usage: { input: 0, output: 0 },
    };
  },
};

function getExam(id: string) {
  const exam = current().exams.find((value) => value.id === id);
  if (!exam) throw new Error("This drill is no longer available.");
  return exam;
}

function patch(id: string, next: Partial<Exam>) {
  const state = current();
  if (!state.exams.some((exam) => exam.id === id)) return;
  state.exams = state.exams.map((exam) =>
    exam.id === id ? { ...exam, ...next, updatedAt: clock() } : exam,
  );
  save(state);
}

async function work(id: string, extract: boolean, autoConfirm = false) {
  if (pending.has(id)) return;
  pending.add(id);
  try {
    let exam = getExam(id);
    const issue = exam.issue;
    if (!issue) throw new Error("Fixture issue unavailable.");
    if (extract) {
      const facts = await extractFacts(issue.resolution, fixtureLlm);
      patch(id, {
        facts,
        extractor: "fixture-v1",
        status: "confirm",
        stage: "Confirm the answer key",
        error: undefined,
      });
      if (!autoConfirm) return;
      patch(id, { confirmedAt: clock() });
      exam = getExam(id);
    }
    const { documents } = current();
    const corpus = snapshot(documents, issue, exam.mode, exam.countExpert);
    const today = snapshot(documents, issue, "today");
    patch(id, {
      status: "running",
      stage: "Building snapshot",
      error: undefined,
    });
    const result = await runExam({
      issue,
      facts: exam.facts,
      chunks: corpus.chunks,
      today: today.chunks,
      llm: fixtureLlm,
      strategy: "single",
      onStage: async (stage) => patch(id, { stage }),
    });
    const completedAt = clock();
    patch(id, {
      result,
      resultMode: exam.mode,
      resultAt: completedAt,
      status: "complete",
      stage: "Complete",
      trend: [
        ...exam.trend,
        ...(result.reliable
          ? [{ at: completedAt, readiness: result.recoverability }]
          : []),
      ],
    });
  } catch (error) {
    patch(id, {
      status: "failed",
      error: error instanceof Error ? error.message : "The drill failed.",
    });
  } finally {
    pending.delete(id);
  }
}

async function start(value: Start, autoConfirm = false) {
  const fixture = fixtures.issues.find(
    ({ issue }) => issue.key === value.issueKey,
  );
  if (!fixture)
    throw new Error(
      "Select a Kestrel Payments fixture issue in the local preview.",
    );
  if (value.componentId && value.componentId !== fixture.componentId)
    throw new Error("The issue does not belong to the selected component.");
  const state = current();
  const exam: Exam = {
    id: crypto.randomUUID(),
    issueKey: value.issueKey,
    componentId: value.componentId ?? fixture.componentId,
    issue: fixture.issue,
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
  state.exams.unshift(exam);
  const component = demoComponents.find(({ id }) => id === exam.componentId);
  if (
    component &&
    !state.settings.components.some(({ id }) => id === component.id)
  ) {
    state.settings = {
      ...state.settings,
      components: [...state.settings.components, component],
    };
  }
  save(state);
  if (autoConfirm) await work(exam.id, true, true);
  else void work(exam.id, true);
  return { id: exam.id };
}

export const localBackend: Backend = {
  async dashboard() {
    const state = current();
    const cards = state.settings.components
      .map((component) => {
        const exams = state.exams.filter(
          (exam) => exam.componentId === component.id,
        );
        return scorecard(
          component,
          exams.map(summarise),
          exams,
          state.settings.threshold,
        );
      })
      .sort((a, b) => (a.readiness ?? 2) - (b.readiness ?? 2));
    return {
      settings: state.settings,
      cards,
      usedToday: 0,
      fallbackReady: false,
      isAdmin: true,
      demo: true,
      audit: state.audit,
    };
  },
  async exam(id) {
    return forViewer(getExam(id), current().settings.showNames);
  },
  async candidates(id) {
    return fixtures.issues
      .filter(({ componentId }) => componentId === id)
      .map(({ issue }) => ({
        key: issue.key,
        title: issue.title,
        reason: "Resolved incident with a recorded fix",
        rank: 1,
      }));
  },
  async issueContext(key) {
    const state = current();
    const capture = state.exams.flatMap((exam) =>
      Object.entries(exam.captureTasks ?? {}).flatMap(([factId, task]) =>
        task === key
          ? [
              {
                id: exam.id,
                factId,
                text: exam.facts.find((fact) => fact.id === factId)?.text ?? "",
              },
            ]
          : [],
      ),
    )[0];
    const exam = state.exams.find(({ issueKey }) => issueKey === key);
    const card =
      key === "KPAY-92"
        ? (await this.dashboard()).cards.find(
            ({ component }) => component.label === demoIncident.label,
          )
        : undefined;
    return {
      briefing:
        card && card.readiness !== null
          ? {
              component: card.component.name,
              readiness: card.readiness,
              threshold: state.settings.threshold,
              busFactor: card.busFactor,
              recovered: card.survival.flatMap(({ facts }) =>
                facts.filter(({ recovered }) => recovered),
              ).length,
              lost: card.survival.flatMap(({ id, facts }) =>
                facts
                  .filter(({ recovered }) => !recovered)
                  .map(({ text }) => ({
                    text,
                    examId: id,
                    issueKey: getExam(id).issueKey,
                  })),
              ),
            }
          : undefined,
      resolved: fixtures.issues.some(({ issue }) => issue.key === key),
      capture,
      exam: exam && summarise(exam),
    };
  },
  start,
  async confirm(input) {
    const { id, facts } = confirmSchema.parse(input);
    const exam = getExam(id);
    if (exam.status !== "confirm" || !exam.issue)
      throw new Error("This answer key cannot be confirmed.");
    for (const fact of facts) {
      const error = answerKeyError(fact, exam.issue.resolution);
      if (error) throw new Error(error);
    }
    patch(id, {
      facts,
      confirmedAt: clock(),
      status: "queued",
      stage: "Queued",
    });
    void work(id, false);
    return this.exam(id);
  },
  async rerun(id) {
    const exam = getExam(id);
    if (pending.has(id)) throw new Error("A drill is already in progress.");
    if (!["complete", "failed"].includes(exam.status))
      throw new Error("This drill is already in progress.");
    patch(id, restartExam(exam, clock()));
    void work(id, !exam.confirmedAt);
    return this.exam(id);
  },
  async capture(input) {
    const { id, factId, answer } = captureSchema.parse(input);
    const state = current();
    const exam = getExam(id);
    if (!exam.result || !exam.facts.some((fact) => fact.id === factId))
      throw new Error("Fact unavailable.");
    const escape = (text: string) =>
      text
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;");
    const ref = `capture-${exam.id}-${factId}`;
    if (state.documents.some((doc) => doc.ref === ref)) return this.exam(id);
    state.documents.push({
      id: ref,
      ref,
      author: exam.issue?.resolver ?? "preview",
      authorName: exam.issue?.resolverName,
      text: `<p>${escape(answer)}</p><p>Captured for ${exam.issue?.title ?? exam.issueKey} on ${clock().slice(0, 10)} via KNOWHOW ZERO.</p>`,
      title: `${exam.issue?.title ?? exam.issueKey} runbook capture`,
      at: clock(),
      source: "confluence",
      version: 1,
    });
    state.audit.unshift({
      action: "Capture runbook fact",
      target: ref,
      at: clock(),
      status: "done",
    });
    save(state);
    return this.exam(id);
  },
  async createCaptureTask(id, factId) {
    const exam = getExam(id);
    if (!exam.facts.some((fact) => fact.id === factId))
      throw new Error("Fact unavailable.");
    if (!exam.captureTasks?.[factId]) {
      const next = current().exams.reduce(
        (count, item) => count + Object.keys(item.captureTasks ?? {}).length,
        901,
      );
      patch(id, {
        captureTasks: { ...exam.captureTasks, [factId]: `KPAY-${next}` },
      });
    }
    return this.exam(id);
  },
  async saveSettings(settings) {
    save({ ...current(), settings: settingsSchema.parse(settings) });
  },
  async setupOptions() {
    return { projects: [], spaces: [] };
  },
  async seed() {
    const state = current();
    if (state.documents.some(({ ref }) => ref === "runbook-ledger")) return;
    save({
      ...state,
      documents: [...state.documents, ...fixtures.docs],
      settings: {
        ...state.settings,
        strategy: "single",
        components: [
          ...state.settings.components.filter(
            ({ id }) =>
              !demoComponents.some((component) => component.id === id),
          ),
          ...demoComponents,
        ],
      },
    });
    for (const { issue, componentId } of fixtures.issues) {
      await start(
        { issueKey: issue.key, componentId, mode: "today", countExpert: true },
        true,
      );
    }
  },
  async resetDemo() {
    localStorage.removeItem(storageKey);
  },
};
