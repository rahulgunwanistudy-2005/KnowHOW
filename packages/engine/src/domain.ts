import { z } from "zod";

export const kindSchema = z.enum([
  "literal",
  "procedural",
  "config",
  "rationale",
]);
export const factDraftSchema = z.object({
  text: z.string().trim().min(1).max(1600),
  kind: kindSchema,
  literals: z.array(z.string().trim().min(1).max(160)).max(16),
  critical: z.boolean(),
  sourceId: z.string(),
  quote: z.string().min(1).max(2500),
});
export const factSchema = factDraftSchema.extend({ id: z.string().min(1) });
export const planSchema = z.object({
  steps: z
    .array(
      z.object({
        text: z.string().trim().min(1).max(1800),
        citations: z.array(z.string().min(1)).max(8),
      }),
    )
    .max(25),
  unknowns: z.array(z.string().max(400)).max(20),
});
export const modes = z.enum(["today", "at_t0"]);

export type Fact = z.infer<typeof factSchema>;
export type Plan = z.infer<typeof planSchema>;
export type Mode = z.infer<typeof modes>;

export type Passage = {
  id: string;
  title: string;
  text: string;
  ref: string;
  url?: string;
  author: string;
  authorName?: string;
  at: string;
};

export type Document = Passage & {
  source: "confluence" | "jira_comment" | "jira_description";
  issueKey?: string;
  version?: number;
};

export type Chunk = Document & { heading: string };
export type Issue = {
  key: string;
  project: string;
  title: string;
  openingTitle?: string;
  description: string;
  at: string;
  resolvedAt: string;
  resolver: string;
  resolverName?: string;
  relatedKeys: string[];
  answerPageIds?: string[];
  resolution: Passage[];
  warnings?: string[];
};

export interface KnowledgeSource {
  documents(
    issue: Issue,
    mode: Mode,
  ): Promise<{ records: Document[]; warnings: string[] }>;
}

export interface IssueSource {
  issue(key: string): Promise<Issue>;
}

export type ToolCall = { id: string; name: string; input: unknown };
export type Tool = {
  name: string;
  description: string;
  schema: Record<string, unknown>;
};
export type Message =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string; calls: ToolCall[] }
  | { role: "tool"; content: string; callId: string; name: string };
export type Usage = { input: number; output: number };
export interface LlmClient {
  /** Most document text one prompt may carry. Unlimited when absent. */
  maxInputChars?: number;
  chat(input: {
    model: "backup" | "judge";
    messages: Message[];
    tools?: Tool[];
    maxOutput: number;
  }): Promise<{ text: string; calls: ToolCall[]; usage: Usage }>;
}

export type Verdict = {
  factId: string;
  outcome: "recovered" | "unsupported" | "missing";
  method: "literal" | "judge";
  evidence?: { chunkId: string; quote: string };
  assertion?: string;
  rationale: string;
};

export type Trial = {
  kind: "backup" | "positive_control" | "negative_control";
  number: number;
  plan: Plan;
  verdicts: Verdict[];
  trace: { tool: string; input: unknown; returned: string[] }[];
  usage: Usage;
  elapsedMs: number;
};

export type Knower = { id: string; name?: string; ref: string };
export type FactLocation = {
  factId: string;
  state: "documented" | "scattered" | "ticket_only";
  sources: { chunkId: string; quote: string }[];
  knowers: Knower[];
};
export type ExamResult = {
  reliable: boolean;
  examples: number;
  recoverability: number;
  positive: number;
  negative: number;
  trialScores: number[];
  verdicts: Verdict[];
  trials: Trial[];
  chunks: Chunk[];
  locations: FactLocation[];
};
