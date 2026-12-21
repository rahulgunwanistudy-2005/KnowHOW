import { chat } from "@forge/llm";
import { z } from "zod";

const model = "claude-sonnet-5-5";
const expected = "fixture window 17";
const tool = (
  name: string,
  description: string,
  properties: Record<string, unknown>,
) => ({
  type: "function" as const,
  function: {
    name,
    description,
    parameters: {
      type: "object",
      properties,
      required: Object.keys(properties),
      additionalProperties: false,
    },
  },
});
const tools = [
  tool("read_fixture", "Read the synthetic maintenance note", {}),
  tool("submit_plan", "Submit the exact note read from the fixture", {
    note: { type: "string" },
  }),
];

export async function probeToolLoop() {
  const messages: Parameters<typeof chat>[0]["messages"] = [
    {
      role: "user",
      content:
        "Read the fixture with read_fixture. Then call submit_plan with its exact note.",
    },
  ];
  const usage = { input: 0, output: 0, reported: true };
  const trace: string[] = [];

  for (let turn = 0; turn < 3; turn += 1) {
    const response = await chat({
      model,
      messages,
      tools,
      tool_choice: "required",
      max_completion_tokens: 512,
    });
    const counts = z
      .object({
        input_tokens: z.number().optional(),
        output_tokens: z.number().optional(),
        input_token: z.number().optional(),
        output_token: z.number().optional(),
      })
      .parse(response.usage ?? {});
    const input = counts.input_tokens ?? counts.input_token;
    const output = counts.output_tokens ?? counts.output_token;
    usage.reported &&= input !== undefined && output !== undefined;
    usage.input += input ?? 0;
    usage.output += output ?? 0;
    const message = response.choices[0]?.message;
    if (!message) throw new Error("Forge LLM returned no response choice.");

    const calls = message.tool_calls ?? [];
    const call = calls[0];
    if (calls.length !== 1 || !call) {
      throw new Error("Expected exactly one tool call per turn.");
    }
    messages.push(message);
    const { name, arguments: args } = call.function;
    if (name === "read_fixture") {
      z.strictObject({}).parse(args);
      trace.push(name);
      messages.push({
        role: "tool",
        tool_call_id: call.id,
        content: JSON.stringify({ note: expected }),
      });
      continue;
    }
    if (name === "submit_plan") {
      z.strictObject({ note: z.literal(expected) }).parse(args);
      if (!trace.includes("read_fixture"))
        throw new Error("Plan was submitted before reading the fixture.");
      if (!usage.reported) throw new Error("Forge LLM omitted token counters.");
      trace.push(name);
      return { model, trace, usage };
    }
    throw new Error("Forge LLM called an unknown tool.");
  }
  throw new Error("The tool loop reached its turn limit.");
}
