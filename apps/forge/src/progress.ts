import { publishGlobal, signRealtimeToken } from "@forge/realtime";

export const progressChannel = "knowhow-drill-progress";

export function progressToken(owner: string, id: string) {
  return signRealtimeToken(progressChannel, { accountId: owner, examId: id });
}

export async function publishProgress(owner: string, id: string) {
  try {
    const { token } = await progressToken(owner, id);
    await publishGlobal(progressChannel, { id }, { token });
  } catch {
    // Durable state is already saved. Polling still reflects this transition.
    console.warn(
      JSON.stringify({ drill_id: id, event: "realtime_unavailable" }),
    );
  }
}
