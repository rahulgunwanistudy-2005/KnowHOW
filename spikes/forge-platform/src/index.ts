import api, { route } from "@forge/api";
import { Queue } from "@forge/events";
import { kvs } from "@forge/kvs";
import { publishGlobal, signRealtimeToken } from "@forge/realtime";
import Resolver from "@forge/resolver";
import { z } from "zod";
import { probeToolLoop } from "./llm";

const channel = "knowhow-platform-spike";
const pageIdSchema = z.object({ pageId: z.string().regex(/^\d{1,30}$/) });
const fixtureSchema = z.object({
  issueKey: z.string().regex(/^[A-Z][A-Z0-9_]+-\d+$/),
  commentId: z.string().regex(/^\d{1,30}$/),
});
const runSchema = z.object({ runId: z.uuid() });
const jobSchema = runSchema.extend({ runModel: z.boolean() });
const eventSchema = jobSchema.extend({ accountId: z.string().min(1) });
type Stage = "accepted" | "complete" | "failed";
type Receipt = {
  probe: "S3" | "S5";
  stage: Stage;
  elapsedMs: number;
  detail?: unknown;
};
const queue = new Queue({ key: "platform-spike" });
const resolver = new Resolver();

const claimsFor = (accountId: string, runId: string) => ({ accountId, runId });
const receiptKey = (accountId: string, runId: string) =>
  `spike:${accountId}:${runId}`;

function requireAccount(accountId: string | undefined) {
  if (!accountId) throw new Error("A signed-in Atlassian account is required.");
  return accountId;
}

function requireSuccess(
  response: { ok: boolean; status: number },
  operation: string,
) {
  if (!response.ok)
    throw new Error(`${operation} returned HTTP ${response.status}.`);
}

const pageSchema = z.object({
  id: z.string(),
  title: z.string(),
  version: z.object({ number: z.number() }),
  body: z.object({ storage: z.object({ value: z.string() }) }),
});

async function getPage(pageId: string, version?: number) {
  const response = await api
    .asUser()
    .requestConfluence(
      version === undefined
        ? route`/wiki/api/v2/pages/${pageId}?body-format=storage`
        : route`/wiki/api/v2/pages/${pageId}?version=${version}&body-format=storage`,
      { headers: { Accept: "application/json" } },
    );
  requireSuccess(
    response,
    version === undefined ? "Read current page" : `Read version ${version}`,
  );
  return pageSchema.parse(await response.json());
}

resolver.define("readPage", async ({ payload }) => {
  const { pageId } = pageIdSchema.parse(payload);
  const { id, title, version } = await getPage(pageId);
  return { id, title, version: version.number };
});

resolver.define("compareVersions", async ({ payload }) => {
  const { pageId } = pageIdSchema.parse(payload);
  const [first, third] = await Promise.all([
    getPage(pageId, 1),
    getPage(pageId, 3),
  ]);
  const firstBody = first.body.storage.value;
  const thirdBody = third.body.storage.value;
  return {
    matchesFixture:
      first.version.number === 1 &&
      third.version.number === 3 &&
      firstBody.includes("KZ-VERSION-ONE") &&
      !firstBody.includes("KZ-VERSION-THREE") &&
      thirdBody.includes("KZ-VERSION-THREE") &&
      !thirdBody.includes("KZ-VERSION-ONE"),
    versions: [first.version.number, third.version.number],
    lengths: [firstBody.length, thirdBody.length],
  };
});

resolver.define("commentProperty", async ({ payload }) => {
  const { issueKey, commentId } = fixtureSchema.parse(payload);
  const comment = await api
    .asUser()
    .requestJira(route`/rest/api/3/issue/${issueKey}/comment/${commentId}`);
  requireSuccess(comment, "Read fixture comment");
  const { body } = z.object({ body: z.unknown() }).parse(await comment.json());
  if (!JSON.stringify(body ?? "").includes("KZ-PERSONA-FIXTURE")) {
    throw new Error("Use a test comment containing KZ-PERSONA-FIXTURE.");
  }
  const path = route`/rest/api/3/comment/${commentId}/properties/knowhow.persona`;
  const persona = { name: "Platform probe fixture" };
  const write = await api.asApp().requestJira(path, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(persona),
  });
  requireSuccess(write, "Write comment property");
  const read = await api.asApp().requestJira(path);
  requireSuccess(read, "Read comment property");
  const observed = z
    .object({ key: z.string(), value: z.object({ name: z.string() }) })
    .parse(await read.json());
  return {
    writeStatus: write.status,
    value: observed.value,
    matchesFixture:
      observed.key === "knowhow.persona" &&
      observed.value.name === persona.name,
  };
});

resolver.define("subscribe", async ({ payload, context }) => {
  const { runId } = runSchema.parse(payload);
  const accountId = requireAccount(context.accountId);
  return signRealtimeToken(channel, claimsFor(accountId, runId));
});

resolver.define("enqueue", async ({ payload, context }) => {
  const job = jobSchema.parse(payload);
  const accountId = requireAccount(context.accountId);
  return queue.push({ body: { ...job, accountId } });
});

resolver.define("receipt", async ({ payload, context }) => {
  const { runId } = runSchema.parse(payload);
  return (
    (await kvs.get(receiptKey(requireAccount(context.accountId), runId))) ??
    null
  );
});

export const handler = resolver.getDefinitions();

export async function consume(event: { body: unknown }) {
  const { accountId, runId, runModel } = eventSchema.parse(event.body);
  const started = Date.now();
  const key = receiptKey(accountId, runId);
  if (await kvs.get(key)) return;
  let realtimeError: string | undefined;
  async function publish(receipt: Receipt) {
    try {
      const { token } = await signRealtimeToken(
        channel,
        claimsFor(accountId, runId),
      );
      await publishGlobal(channel, receipt, { token });
    } catch (error) {
      realtimeError =
        error instanceof Error ? error.message : "Realtime publish failed.";
    }
  }
  await publish({
    probe: "S5",
    stage: "accepted",
    elapsedMs: Date.now() - started,
  });
  let receipt: Receipt = { probe: "S5", stage: "complete", elapsedMs: 0 };
  if (runModel) {
    try {
      const result = await probeToolLoop();
      receipt = {
        probe: "S3",
        stage: "complete",
        elapsedMs: 0,
        detail: result,
      };
      console.info(JSON.stringify({ runId, ...result }));
    } catch (error) {
      receipt = {
        probe: "S3",
        stage: "failed",
        elapsedMs: 0,
        detail: error instanceof Error ? error.message : "Tool loop failed.",
      };
    }
  }
  receipt.elapsedMs = Date.now() - started;
  await publish(receipt);
  await kvs.set(
    key,
    { receipt, realtimeError: realtimeError ?? null },
    { ttl: { value: 1, unit: "HOURS" } },
  );
}
