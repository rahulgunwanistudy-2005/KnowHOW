import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Message } from "@knowhow/engine";
import { ContinueLater, freeModel } from "../src/free-model";

const fetch = vi.hoisted(() => vi.fn());
vi.mock("@forge/api", () => ({ fetch }));

const messages: Message[] = [
  { role: "system", content: "GRADE." },
  { role: "user", content: "{}" },
];
const ask = { model: "judge" as const, messages, maxOutput: 4000 };
const respond = (body: unknown, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers });
const good = (message: unknown = { content: "{}" }, finish_reason = "stop") =>
  respond({
    choices: [{ finish_reason, message }],
    usage: { prompt_tokens: 12, completion_tokens: 3 },
  });
const sent = (call = 0) => JSON.parse(fetch.mock.calls[call][1].body);

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("GROQ_API_KEY", "test-key");
  fetch.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

it("requests JSON and reports the provider's token counts", async () => {
  fetch.mockResolvedValue(good());
  await expect(freeModel(Infinity).chat(ask)).resolves.toEqual({
    text: "{}",
    calls: [],
    usage: { input: 12, output: 3 },
  });
  expect(sent()).toMatchObject({
    model: "openai/gpt-oss-20b",
    response_format: { type: "json_object" },
    max_completion_tokens: 4000,
  });
  expect(sent()).not.toHaveProperty("temperature");
});

it("round-trips tool calls without the unsupported message name", async () => {
  fetch.mockResolvedValue(
    good(
      {
        content: null,
        tool_calls: [
          { id: "b", function: { name: "read", arguments: '{"chunkId":"x"}' } },
          { id: "c", function: { name: "read", arguments: "not json" } },
        ],
      },
      "tool_calls",
    ),
  );
  const reply = await freeModel(Infinity).chat({
    ...ask,
    model: "backup",
    messages: [
      ...messages,
      {
        role: "assistant",
        content: "",
        calls: [{ id: "a", name: "search", input: { query: "q" } }],
      },
      { role: "tool", content: "[]", callId: "a", name: "search" },
    ],
    tools: [{ name: "read", description: "Read", schema: { type: "object" } }],
  });
  expect(reply.calls).toEqual([
    { id: "b", name: "read", input: { chunkId: "x" } },
    { id: "c", name: "read", input: undefined },
  ]);
  expect(sent().tool_choice).toBe("required");
  expect(sent().messages.at(-1)).toEqual({
    role: "tool",
    content: "[]",
    tool_call_id: "a",
  });
  expect(sent().messages.at(-2).tool_calls[0].function.arguments).toBe(
    '{"query":"q"}',
  );
});

it("waits out a short rate limit", async () => {
  fetch
    .mockResolvedValueOnce(respond({}, 429, { "retry-after": "7" }))
    .mockResolvedValueOnce(good());
  const reply = freeModel(Infinity).chat(ask);
  await vi.advanceTimersByTimeAsync(7000);
  expect(fetch).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(600);
  await expect(reply).resolves.toMatchObject({ text: "{}" });
});

it("hands over before the queue job expires", async () => {
  fetch.mockResolvedValue(respond({}, 429, { "retry-after": "7" }));
  await expect(freeModel(Date.now() + 5000).chat(ask)).rejects.toThrow(
    ContinueLater,
  );
});

it("reports an exhausted daily limit instead of waiting for it", async () => {
  fetch.mockResolvedValue(respond({}, 429, { "retry-after": "3600" }));
  await expect(freeModel(Infinity).chat(ask)).rejects.toThrow(
    "about 61 minutes",
  );
});

it("shares the per-minute allowance between prompt and answer", async () => {
  fetch.mockResolvedValue(good());
  const long = (length: number) => ({
    ...ask,
    messages: [
      messages[0],
      { role: "user" as const, content: "x".repeat(length) },
    ],
  });
  await freeModel(Infinity).chat(long(15000));
  expect(sent().max_completion_tokens).toBeLessThan(3000);
  await expect(freeModel(Infinity).chat(long(24000))).rejects.toThrow(
    "too large for the free model",
  );
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("rejects a truncated answer, a bad key and repeated server errors", async () => {
  fetch.mockResolvedValueOnce(good({ content: "{" }, "length"));
  await expect(freeModel(Infinity).chat(ask)).rejects.toThrow(
    "ran out of room",
  );
  fetch.mockResolvedValueOnce(respond({}, 401));
  await expect(freeModel(Infinity).chat(ask)).rejects.toThrow("API key");
  fetch.mockReset().mockImplementation(async () => respond({}, 503));
  const failed = expect(freeModel(Infinity).chat(ask)).rejects.toThrow(
    "HTTP 503",
  );
  await vi.runAllTimersAsync();
  await failed;
  expect(fetch).toHaveBeenCalledTimes(3);
});
