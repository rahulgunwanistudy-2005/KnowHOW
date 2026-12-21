import { chat, type Prompt } from "@forge/llm";
import { z } from "zod";
import type { LlmClient } from "@knowhow/engine";
import { reserve, settings } from "./storage";

const models = { backup: "claude-sonnet-5-5", judge: "claude-haiku-5-5" };
const usageSchema = z.object({
  input_token: z.number().optional(),
  input_tokens: z.number().optional(),
  output_token: z.number().optional(),
  output_tokens: z.number().optional(),
});

export const forgeModel: LlmClient = {
  async chat({ model, messages, tools, maxOutput }) {
    const prompt: Prompt = {
      model: models[model],
      max_completion_tokens: maxOutput,
      messages: messages.map((message) => {
        if (message.role === "assistant")
          return {
            role: "assistant",
            content: message.content,
            tool_calls: message.calls.map(({ id, name, input }, index) => ({
              id,
              index,
              type: "function",
              function: {
                name,
                arguments: z.record(z.string(), z.unknown()).parse(input),
              },
            })),
          };
        if (message.role === "tool")
          return {
            role: "tool",
            content: message.content,
            tool_call_id: message.callId,
            name: message.name,
          };
        return { role: message.role, content: message.content };
      }),
      ...(tools
        ? {
            tools: tools.map(({ name, description, schema }) => ({
              type: "function" as const,
              function: { name, description, parameters: schema },
            })),
            tool_choice: "required" as const,
          }
        : {}),
    };
    const ceiling =
      Buffer.byteLength(JSON.stringify(prompt), "utf8") + maxOutput + 1024;
    const settle = await reserve(ceiling, (await settings()).dailyCap);
    // Keep the reservation when the provider gives no usage or the response is ambiguous.
    const reply = await chat(prompt);
    const counts = usageSchema.parse(reply.usage ?? {});
    const input = counts.input_tokens ?? counts.input_token;
    const output = counts.output_tokens ?? counts.output_token;
    if (input === undefined || output === undefined)
      throw new Error("Forge LLM did not report token usage.");
    await settle(input + output);
    const message = reply.choices[0]?.message;
    if (!message) throw new Error("Forge LLM returned no response choice.");
    return {
      text:
        typeof message.content === "string"
          ? message.content
          : (message.content?.map(({ text }) => text).join("") ?? ""),
      calls: (message.tool_calls ?? []).map(({ id, function: call }) => ({
        id,
        name: call.name,
        input: call.arguments,
      })),
      usage: { input, output },
    };
  },
};
