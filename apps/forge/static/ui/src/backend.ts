import { setGlobalTheme } from "@atlaskit/tokens";
import type { Backend, Capture } from "../../../shared/contracts";
import { localBackend } from "./local";

export const inForge = window.self !== window.top;

// Resolver calls omit the metadata opt-in, so they return the body directly.
async function call<T>(
  operation: string,
  payload?: Record<string, unknown>,
): Promise<T> {
  const { invoke } = await import("@forge/bridge");
  return (await invoke<T>(operation, payload)) as T;
}

const forgeBackend: Backend = {
  dashboard: () => call("dashboard"),
  exam: (id) => call("exam", { id }),
  candidates: (componentId) => call("candidates", { componentId }),
  issueContext: (issueKey) => call("issueContext", { issueKey }),
  start: (input) => call("start", input),
  confirm: (input) => call("confirm", input),
  rerun: (id) => call("rerun", { id }),
  capture: (input) => call("capture", input),
  createCaptureTask: (id, factId) => call("createCaptureTask", { id, factId }),
  saveSettings: (input) => call("saveSettings", input),
  setupOptions: () => call("setupOptions"),
  seed: (value) => call("seed", value),
  resetDemo: async () => {
    throw new Error("Seeded Jira issues can be managed in the test project.");
  },
};

export const backend = inForge ? forgeBackend : localBackend;

export async function applyTheme(mode: "light" | "dark") {
  if (inForge) await (await import("@forge/bridge")).view.theme.enable();
  else await setGlobalTheme({ light: "light", dark: "dark", colorMode: mode });
}

export async function surface() {
  if (!inForge) {
    const params = new URLSearchParams(window.location.search);
    return {
      kind: params.has("issue") ? ("issue" as const) : ("global" as const),
      issueKey: params.get("issue") ?? "",
    };
  }
  const context = await (await import("@forge/bridge")).view.getContext();
  return {
    kind:
      context.moduleKey === "knowhow-admin"
        ? ("admin" as const)
        : ["knowhow-issue", "knowhow-context"].includes(context.moduleKey)
          ? ("issue" as const)
          : ("global" as const),
    issueKey: String(context.extension?.issue?.key ?? ""),
  };
}

export async function openSource(path: string) {
  if (inForge && /^\/(browse|wiki)\//.test(path))
    await (await import("@forge/bridge")).router.open(path);
}

export async function captureTask(taskKey: string, capture: Capture) {
  return inForge
    ? call("capture", { ...capture, taskKey })
    : backend.capture(capture);
}

export async function interview(taskKey: string, text: string) {
  if (!inForge)
    throw new Error("The Interviewer requires Rovo on this Jira site.");
  const { rovo } = await import("@forge/bridge");
  if (!(await rovo.isEnabled()))
    throw new Error("The Interviewer requires Rovo on this Jira site.");
  await rovo.open({
    type: "forge",
    agentKey: "interviewer",
    agentName: "KNOWHOW ZERO Interviewer",
    prompt: `Help me document the missing guidance for capture task ${taskKey}. The requested fact is ${text}`,
  });
}

export async function watchExam(id: string, refresh: () => void) {
  if (!inForge) return undefined;
  const { realtime } = await import("@forge/bridge");
  const { token } = await call<{ token: string }>("subscribe", { id });
  const subscription = await realtime.subscribeGlobal(
    "knowhow-drill-progress",
    (payload) => {
      if (
        payload &&
        typeof payload === "object" &&
        "id" in payload &&
        payload.id === id
      )
        refresh();
    },
    { token },
  );
  return () => subscription.unsubscribe();
}
