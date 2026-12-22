import Resolver from "@forge/resolver";
import { z } from "zod";
import { issueKey } from "../shared/contracts";
import * as service from "./service";
import { settings } from "./storage";

export { reportPersonalData } from "./personal-data";
export { consume } from "./service";

const resolver = new Resolver();
const idInput = z.object({ id: z.uuid() });
const issueInput = z.object({ issueKey });
const componentInput = z.object({
  componentId: z.string().trim().min(1).max(100),
});
const taskInput = idInput.extend({ factId: z.string().min(1).max(100) });

type CallerContext = {
  accountId?: string;
  principal?: { accountId?: string };
};

// Resolvers expose context.accountId. Rovo actions and other functions expose context.principal.accountId.
function account(context: CallerContext | undefined) {
  return z
    .string()
    .min(1)
    .max(120)
    .parse(context?.accountId ?? context?.principal?.accountId);
}

resolver.define("dashboard", ({ context }) =>
  service.dashboard(account(context)),
);
resolver.define("exam", ({ payload, context }) =>
  service.exam(account(context), idInput.parse(payload).id),
);
resolver.define("subscribe", ({ payload, context }) =>
  service.subscribe(account(context), idInput.parse(payload).id),
);
resolver.define("candidates", ({ payload }) =>
  service.candidates(componentInput.parse(payload).componentId),
);
resolver.define("issueContext", ({ payload, context }) =>
  service.issueContext(account(context), issueInput.parse(payload).issueKey),
);
resolver.define("start", ({ payload, context }) =>
  service.start(account(context), payload),
);
resolver.define("confirm", ({ payload, context }) =>
  service.confirm(account(context), payload),
);
resolver.define("rerun", ({ payload, context }) =>
  service.rerun(account(context), idInput.parse(payload).id),
);
resolver.define("capture", ({ payload, context }) =>
  service.capture(
    account(context),
    payload,
    z.object({ taskKey: issueKey.optional() }).parse(payload).taskKey,
  ),
);
resolver.define("createCaptureTask", ({ payload, context }) => {
  const { id, factId } = taskInput.parse(payload);
  return service.createCaptureTask(account(context), id, factId);
});
resolver.define("saveSettings", ({ payload }) => service.saveSettings(payload));
resolver.define("setupOptions", () => service.setupOptions());
resolver.define("seed", ({ payload, context }) =>
  service.seed(account(context), payload),
);

export const handler = resolver.getDefinitions();

const lozenge = (label: string, type: string) => ({
  status: { type: "lozenge", value: { label, type } },
});

/** The sidebar badge. An issue view must never break because of it. */
export async function issueStatus(
  payload: { extension?: { issue?: { key?: string } } },
  context: CallerContext | undefined,
) {
  try {
    const key = issueKey.parse(payload.extension?.issue?.key);
    const { exam, briefing } = await service.issueContext(
      account(context),
      key,
    );
    const score = briefing?.readiness ?? exam?.readiness;
    if (score === undefined || score === null || exam?.reliable === false)
      return lozenge("Not measured", "default");
    const { threshold } = await settings();
    return lozenge(
      `${Math.round(score * 100)}% ready`,
      score >= threshold ? "success" : "removed",
    );
  } catch {
    return lozenge("Not measured", "default");
  }
}

const lookup = z
  .object({
    issueKey: issueKey.optional(),
    componentId: z.string().trim().min(1).max(100).optional(),
  })
  .refine(
    (input) => !(input.issueKey && input.componentId),
    "Provide an issue key or a component, not both.",
  );
type ActionContext = CallerContext | undefined;

function gaps(drill: Awaited<ReturnType<typeof service.exam>>) {
  if (!drill.result) return [];
  return drill.facts
    .filter(
      ({ critical, id }) =>
        critical &&
        drill.result?.verdicts.find(({ factId }) => factId === id)?.outcome !==
          "recovered",
    )
    .map(({ id, text }) => ({
      text,
      location: drill.result?.locations.find(({ factId }) => factId === id)
        ?.state,
    }));
}

export async function checkRecoverability(
  input: unknown,
  context: ActionContext,
) {
  const value = lookup.parse(input);
  const owner = account(context);
  const threshold = (await settings()).threshold;
  if (value.issueKey) {
    const result = await service.issueContext(owner, value.issueKey);
    if (!result.exam && result.briefing) {
      const { lost, readiness, busFactor, component } = result.briefing;
      return {
        status: "measured",
        issueKey: value.issueKey,
        basis: `This issue is open. The figures come from earlier drills on ${component}.`,
        component,
        recoverability: readiness,
        threshold,
        agentReady: readiness >= threshold,
        busFactor: busFactor.count,
        lostFacts: lost.map(({ text, issueKey }) => ({
          text,
          from: issueKey,
        })),
      };
    }
    if (!result.exam)
      return {
        status: "unmeasured",
        reason:
          "No completed drill is visible for this issue or its component.",
      };
    const drill = await service.exam(owner, result.exam.id);
    if (drill.status !== "complete")
      return {
        status: drill.status,
        reason: drill.error ?? "The current drill has no completed result.",
      };
    if (!drill.result?.reliable)
      return {
        status: drill.result ? "unreliable" : "unmeasured",
        reason: drill.result
          ? "Calibration failed."
          : "The drill has no result.",
      };
    return {
      status: "measured",
      issueKey: value.issueKey,
      mode: drill.resultMode ?? drill.mode,
      model:
        drill.resultProvider === "free"
          ? "Free fallback model on Groq"
          : "Forge LLM",
      recoverability: drill.result.recoverability,
      threshold,
      agentReady: drill.result.recoverability >= threshold,
      lostFacts: gaps(drill),
    };
  }
  const { cards } = await service.dashboard(owner);
  if (!value.componentId)
    return {
      status: cards.some(({ readiness }) => readiness !== null)
        ? "measured"
        : "unmeasured",
      threshold,
      components: cards.map((card) => ({
        component: card.component.name,
        recoverability: card.readiness,
        agentReady: card.readiness !== null && card.readiness >= threshold,
        busFactor: card.readiness === null ? null : card.busFactor.count,
        busFactorMethod: card.busFactor.method,
      })),
    };
  const card = cards.find(
    ({ component }) =>
      component.id === value.componentId ||
      component.name.toLowerCase() === value.componentId?.toLowerCase(),
  );
  if (!card || card.readiness === null)
    return {
      status: "unmeasured",
      reason: "No reliable exams are visible for this component.",
    };
  return {
    status: "measured",
    component: card.component.name,
    recoverability: card.readiness,
    threshold,
    agentReady: card.readiness >= threshold,
    busFactor: card.busFactor.count,
    method: card.busFactor.method,
    reliableExams: card.reliable,
    lostFacts: card.survival.flatMap(({ facts }) =>
      facts.filter(({ recovered }) => !recovered).map(({ text }) => text),
    ),
  };
}

export async function explainGap(input: unknown, context: ActionContext) {
  const { examId } = z.object({ examId: z.uuid() }).parse(input);
  const drill = await service.exam(account(context), examId);
  return {
    issueKey: drill.issueKey,
    status: drill.status,
    stage: drill.stage,
    calibration: drill.result
      ? { positive: drill.result.positive, negative: drill.result.negative }
      : null,
    failure: drill.error,
    gaps: gaps(drill),
  };
}

export async function listLostFacts(input: unknown, context: ActionContext) {
  const { componentId } = componentInput.parse(input);
  const result = await checkRecoverability({ componentId }, context);
  return {
    status: result.status,
    lostFacts: "lostFacts" in result ? result.lostFacts : [],
  };
}

export async function startDrill(input: unknown, context: ActionContext) {
  const { issueKey } = issueInput
    .extend({ confirmed: z.literal(true) })
    .parse(input);
  return service.start(account(context), { issueKey });
}

export async function captureFact(input: unknown, context: ActionContext) {
  const { captureTaskId, answer } = z
    .object({
      captureTaskId: issueKey,
      answer: z.string().trim().min(12).max(8000),
      confirmed: z.literal(true),
    })
    .parse(input);
  const owner = account(context);
  const task = (await service.issueContext(owner, captureTaskId)).capture;
  if (!task)
    throw new Error("The capture task is unavailable to this account.");
  return service.capture(
    owner,
    { id: task.id, factId: task.factId, answer },
    captureTaskId,
  );
}
