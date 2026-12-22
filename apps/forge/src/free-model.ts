import { fetch } from "@forge/api";
import { z } from "zod";
import type { LlmClient, Message } from "@knowhow/engine";

// Must match permissions.external.fetch.backend in manifest.yml.
const endpoint = "https://api.groq.com/openai/v1/chat/completions";
export const freeModels = {
  backup: "openai/gpt-oss-120b",
  judge: "openai/gpt-oss-20b",
};
// Free-plan ceiling per model and minute. Prompt and completion share it.
const tokensPerMinute = 8000;
const longestWait = 120_000;

/** The queue job must hand over before Forge stops it. */
export class ContinueLater extends Error {
  constructor() {
    super("The free model is rate limited. The drill continues shortly.");
  }
}

const reply = z.object({
  choices: z
    .array(
      z.object({
        finish_reason: z.string().nullish(),
        message: z.object({
          content: z.string().nullish(),
          tool_calls: z
            .array(
              z.object({
                id: z.string(),
                function: z.object({ name: z.string(), arguments: z.string() }),
              }),
            )
            .nullish(),
        }),
      }),
    )
    .min(1),
  usage: z.object({
    prompt_tokens: z.number(),
    completion_tokens: z.number(),
  }),
});

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export const freeModelReady = () => Boolean(process.env.GROQ_API_KEY);

function parseArguments(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return undefined; // The engine answers invalid tool input with an error.
  }
}

// Groq rejects messages[].name, so tool results carry only their call ID.
function toWire(message: Message) {
  if (message.role === "tool")
    return {
      role: "tool",
      content: message.content,
      tool_call_id: message.callId,
    };
  if (message.role === "assistant")
    return {
      role: "assistant",
      content: message.content,
      tool_calls: message.calls.map(({ id, name, input }) => ({
        id,
        type: "function",
        function: { name, arguments: JSON.stringify(input ?? {}) },
      })),
    };
  return { role: message.role, content: message.content };
}

export function freeModel(deadline: number): LlmClient {
  return {
    maxInputChars: 8000,
    async chat({ model, messages, tools, maxOutput }) {
      const wire: Record<string, unknown>[] = messages.map(toWire);
      if (!tools)
        wire.splice(1, 0, {
          role: "system",
          content: "Reply with one JSON object and nothing else.",
        });
      // Three characters per token overestimates English and code.
      const estimate = Math.ceil(JSON.stringify([wire, tools]).length / 3);
      const room = tokensPerMinute - estimate;
      if (room < 900)
        throw new Error(
          "This drill is too large for the free model. Raise the Forge LLM budget to run it.",
        );
      const body = JSON.stringify({
        model: freeModels[model],
        messages: wire,
        max_completion_tokens: Math.min(maxOutput, room),
        reasoning_effort: "low",
        ...(tools
          ? {
              tools: tools.map(({ name, description, schema }) => ({
                type: "function",
                function: { name, description, parameters: schema },
              })),
              tool_choice: "required",
            }
          : { response_format: { type: "json_object" } }),
      });
      for (let failures = 0; ;) {
        const response = await fetch(endpoint, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${process.env.GROQ_API_KEY ?? ""}`,
            "Content-Type": "application/json",
          },
          body,
        });
        if (response.status === 429) {
          const seconds = Number(response.headers.get("retry-after"));
          const wait = (seconds > 0 ? seconds : 20) * 1000 + 500;
          if (wait > longestWait)
            throw new Error(
              `The free model has reached its limit too. Try again in about ${Math.ceil(wait / 60_000)} minutes.`,
            );
          if (Date.now() + wait > deadline) throw new ContinueLater();
          await pause(wait);
          continue;
        }
        // 400 also covers a reply that failed Groq's JSON check, so one retry can help.
        if (response.status === 400 || response.status >= 498) {
          failures += 1;
          if (failures < 3) {
            await pause(2000 * failures);
            continue;
          }
        }
        if (response.status === 401 || response.status === 403)
          throw new Error("The free model rejected the configured API key.");
        if (!response.ok)
          throw new Error(`The free model failed (HTTP ${response.status}).`);
        const { choices, usage } = reply.parse(await response.json());
        const { finish_reason, message } = choices[0];
        if (finish_reason === "length")
          throw new Error(
            "The free model ran out of room for its answer. Shorten the answer key or raise the Forge LLM budget.",
          );
        return {
          text: message.content ?? "",
          calls: (message.tool_calls ?? []).map(({ id, function: call }) => ({
            id,
            name: call.name,
            input: parseArguments(call.arguments),
          })),
          usage: {
            input: usage.prompt_tokens,
            output: usage.completion_tokens,
          },
        };
      }
    },
  };
}
