import { z } from "zod";
import {
  factSchema,
  modes,
  type BusFactor,
  type ExamResult,
  type Fact,
  type Issue,
  type SurvivalExam,
} from "@knowhow/engine";

export const issueKey = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z][A-Z0-9_]{1,15}-[1-9]\d{0,12}$/, "Enter a Jira issue key.");
export const projectKey = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z][A-Z0-9_]{1,15}$/, "Enter a Jira project key.");
export const examId = z.uuid();
export const componentSchema = z.object({
  id: z.string().min(1).max(100),
  project: projectKey,
  name: z.string().trim().min(1).max(70),
  label: z
    .string()
    .trim()
    .regex(/^[\w.-]{1,70}$/)
    .optional(),
});
export const settingsSchema = z.object({
  components: z
    .array(componentSchema)
    .max(24)
    .refine(
      (items) => new Set(items.map(({ id }) => id)).size === items.length,
      "Component IDs must be unique.",
    ),
  spaces: z.array(z.string().regex(/^\d{1,30}$/)).max(8),
  threshold: z.number().min(0.05).max(1),
  showNames: z.boolean(),
  dailyCap: z.number().int().min(0).max(5_000_000),
  strategy: z.enum(["tools", "single"]),
  fallback: z.boolean().default(false),
  taskType: z
    .string()
    .regex(/^\d{1,30}$/)
    .optional(),
});
export const startSchema = z.object({
  issueKey,
  componentId: z.string().min(1).max(100).optional(),
  mode: modes.default("today"),
  countExpert: z.boolean().default(true),
});
export const confirmSchema = z.object({
  id: examId,
  facts: z
    .array(factSchema)
    .min(1)
    .max(25)
    .refine(
      (facts) => facts.some(({ critical }) => critical),
      "Mark at least one fact as critical.",
    )
    .refine(
      (facts) => new Set(facts.map(({ id }) => id)).size === facts.length,
      "Fact IDs must be unique.",
    ),
});
export const captureSchema = z.object({
  id: examId,
  factId: z.string().min(1).max(100),
  answer: z.string().trim().min(12).max(8000),
});

export const seedSchema = z.object({
  project: projectKey,
  space: z
    .string()
    .regex(/^\d{1,30}$/)
    .optional(),
  allowFree: z.boolean().default(false),
});

export type Seed = z.input<typeof seedSchema>;
export type SetupOptions = {
  projects: { key: string; name: string }[];
  spaces: { id: string; name: string }[];
};
/** Progress of the live demo setup. */
export type SetupProgress = {
  status: "running" | "done" | "failed";
  stage: string;
  error?: string;
};
/** What a component's drills say about an issue nobody has fixed yet. */
export type Briefing = {
  component: string;
  readiness: number;
  threshold: number;
  busFactor: BusFactor;
  lost: { text: string; examId: string; issueKey: string }[];
  recovered: number;
};

export type Component = z.infer<typeof componentSchema>;
export type Settings = z.infer<typeof settingsSchema>;
export type Start = z.infer<typeof startSchema>;
export type Confirm = z.infer<typeof confirmSchema>;
export type Capture = z.infer<typeof captureSchema>;

export const defaultSettings: Settings = {
  components: [],
  spaces: [],
  threshold: 0.8,
  showNames: true,
  dailyCap: 0,
  strategy: "tools",
  fallback: false,
};

/** Which model ran a drill. Absent in the offline preview. */
export type Provider = "forge" | "free";

export type Exam = {
  id: string;
  componentId: string;
  issueKey: string;
  issue?: Issue;
  mode: "at_t0" | "today";
  countExpert: boolean;
  status:
    "extracting" | "confirm" | "queued" | "running" | "complete" | "failed";
  stage: string;
  startedAt: string;
  updatedAt: string;
  facts: Fact[];
  confirmedAt?: string;
  extractor?: string;
  tokens?: number;
  provider?: Provider;
  error?: string;
  warnings: string[];
  result?: ExamResult;
  resultMode?: Exam["mode"];
  resultAt?: string;
  resultProvider?: Provider;
  trend: { at: string; readiness: number }[];
  captureTasks?: Record<string, string>;
};

export type ExamSummary = Pick<
  Exam,
  | "id"
  | "issueKey"
  | "status"
  | "stage"
  | "updatedAt"
  | "startedAt"
  | "error"
  | "mode"
> & { title?: string; readiness?: number; reliable?: boolean };
export type Scorecard = {
  component: Component;
  exams: ExamSummary[];
  reliable: number;
  readiness: number | null;
  interval: [number, number] | null;
  busFactor: BusFactor;
  survival: SurvivalExam[];
  trend: Exam["trend"];
};
export type Candidate = {
  key: string;
  title: string;
  reason: string;
  rank: number;
};
export type Dashboard = {
  settings: Settings;
  cards: Scorecard[];
  usedToday: number;
  fallbackReady: boolean;
  isAdmin: boolean;
  demo: boolean;
  setup?: SetupProgress;
  audit: { action: string; target: string; status: string; at: string }[];
};

export interface Backend {
  dashboard(): Promise<Dashboard>;
  exam(id: string): Promise<Exam>;
  candidates(componentId: string): Promise<Candidate[]>;
  issueContext(issueKey: string): Promise<{
    resolved: boolean;
    exam?: ExamSummary;
    capture?: { id: string; factId: string; text: string };
    briefing?: Briefing;
  }>;
  start(value: Start): Promise<{ id: string }>;
  confirm(value: Confirm): Promise<Exam>;
  rerun(id: string): Promise<Exam>;
  capture(value: Capture): Promise<Exam>;
  createCaptureTask(id: string, factId: string): Promise<Exam>;
  saveSettings(value: Settings): Promise<void>;
  setupOptions(): Promise<SetupOptions>;
  seed(value?: Seed): Promise<void>;
  resetDemo(): Promise<void>;
}
