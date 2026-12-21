import { invoke, realtime, view } from "@forge/bridge";
import { z } from "zod";
import "./style.css";

const channel = "knowhow-platform-spike";
const receiptSchema = z.object({
  probe: z.enum(["S3", "S5"]),
  stage: z.enum(["accepted", "complete", "failed"]),
  elapsedMs: z.number(),
  detail: z.unknown().optional(),
});
const storedSchema = z.object({
  receipt: receiptSchema,
  realtimeError: z.string().nullable(),
});
const tokenSchema = z.object({ token: z.string().min(1) });
type Subscription = Awaited<ReturnType<typeof realtime.subscribeGlobal>>;

function element<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing element ${id}`);
  return found as T;
}

function print(id: string, result: unknown) {
  element(id).textContent =
    typeof result === "string" ? result : JSON.stringify(result, null, 2);
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : "The Forge request failed.";
}

function wireForm(id: string, resultId: string, fixedAction?: string) {
  const form = element<HTMLFormElement>(id);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submitter = event.submitter as HTMLButtonElement | null;
    const action = fixedAction ?? submitter?.value ?? "readPage";
    const buttons = [...form.querySelectorAll("button")];
    const payload = Object.fromEntries(new FormData(form));
    buttons.forEach((button) => {
      button.disabled = true;
    });
    print(resultId, "Running probe…");
    try {
      print(resultId, await invoke(action, payload));
    } catch (error) {
      print(resultId, message(error));
    } finally {
      buttons.forEach((button) => {
        button.disabled = false;
      });
    }
  });
}

wireForm("page-form", "page-result");
wireForm("comment-form", "comment-result", "commentProperty");

const realtimeButton = element<HTMLButtonElement>("realtime");
const toolLoopButton = element<HTMLButtonElement>("tool-loop");
const setQueueBusy = (busy: boolean) => {
  realtimeButton.disabled = busy;
  toolLoopButton.disabled = busy;
};

async function queueProbe(runModel: boolean) {
  const runId = crypto.randomUUID();
  const started = Date.now();
  let subscription: Subscription | undefined;
  let subscriptionError: string | undefined;
  let terminal = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function close() {
    terminal = true;
    clearTimeout(timer);
    setQueueBusy(false);
    void subscription?.unsubscribe();
  }
  setQueueBusy(true);
  print("queue-result", "Connecting to Realtime…");

  try {
    try {
      const { token } = tokenSchema.parse(await invoke("subscribe", { runId }));
      subscription = await realtime.subscribeGlobal(
        channel,
        (payload) => {
          if (terminal) return;
          const event = receiptSchema.safeParse(payload);
          if (!event.success) return;
          print("queue-result", { transport: "Realtime", ...event.data });
          if (event.data.stage !== "accepted") close();
        },
        { token },
      );
    } catch (error) {
      subscriptionError = message(error);
    }
    print("queue-result", "Sending job to the queue…");
    await invoke("enqueue", { runId, runModel });
    if (terminal) return;
    async function poll() {
      if (terminal) return;
      try {
        const response = await invoke("receipt", { runId });
        if (terminal) return;
        if (response !== null) {
          const result = storedSchema.parse(response);
          print("queue-result", {
            transport: "Stored receipt",
            realtimeReceived: false,
            subscriptionError,
            ...result,
          });
          close();
          return;
        }
        if (Date.now() - started >= 150_000) {
          print("queue-result", {
            error: "No queue receipt after 150 seconds.",
            runId,
            subscriptionError,
          });
          close();
          return;
        }
        timer = setTimeout(() => void poll(), 2_000);
      } catch (error) {
        if (terminal) return;
        print("queue-result", message(error));
        close();
      }
    }
    timer = setTimeout(() => void poll(), subscription ? 8_000 : 2_000);
  } catch (error) {
    print("queue-result", message(error));
    close();
  }
}

realtimeButton.addEventListener("click", () => void queueProbe(false));
toolLoopButton.addEventListener("click", () => void queueProbe(true));
if (window.parent !== window) void view.theme.enable().catch(() => undefined);
