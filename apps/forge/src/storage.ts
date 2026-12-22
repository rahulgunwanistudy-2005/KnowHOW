import sql, { migrationRunner, type UpdateQueryResponse } from "@forge/sql";
import {
  defaultSettings,
  settingsSchema,
  type Exam,
} from "../shared/contracts";

const migrations = migrationRunner
  .enqueue(
    "001_records",
    `CREATE TABLE IF NOT EXISTS kh_records (
    owner VARCHAR(120) NOT NULL,
    bucket VARCHAR(32) NOT NULL,
    record_key VARCHAR(120) NOT NULL,
    revision INT NOT NULL DEFAULT 0,
    payload LONGTEXT NOT NULL,
    touched BIGINT NOT NULL,
    PRIMARY KEY (owner, bucket, record_key),
    INDEX by_bucket (owner, bucket, touched)
  )`,
  )
  .enqueue(
    "002_budget",
    `CREATE TABLE IF NOT EXISTS kh_daily_budget (
    day VARCHAR(10) NOT NULL PRIMARY KEY,
    tokens BIGINT NOT NULL,
    calls BIGINT NOT NULL
  )`,
  );

let ready: Promise<string[]> | undefined;
export function ensureStorage() {
  ready ??= migrations.run().catch((error: unknown) => {
    ready = undefined;
    throw error;
  });
  return ready;
}

type Row = { record_key: string; revision: number; payload: string };
const unpack = <T>(row: Row) => ({
  key: row.record_key,
  revision: row.revision,
  value: JSON.parse(row.payload) as T,
});

export async function get<T>(owner: string, bucket: string, key: string) {
  await ensureStorage();
  const { rows } = await sql
    .prepare<Row>(
      "SELECT record_key, revision, payload FROM kh_records WHERE owner = ? AND bucket = ? AND record_key = ?",
    )
    .bindParams(owner, bucket, key)
    .execute();
  return rows[0] && unpack<T>(rows[0]);
}

export async function list<T>(owner: string, bucket: string, limit = 50) {
  await ensureStorage();
  // Forge SQL rejects a bound LIMIT, so the checked integer goes in the text.
  const count = Math.min(Math.max(Math.trunc(limit) || 1, 1), 200);
  const { rows } = await sql
    .prepare<Row>(
      `SELECT record_key, revision, payload FROM kh_records WHERE owner = ? AND bucket = ? ORDER BY touched DESC LIMIT ${count}`,
    )
    .bindParams(owner, bucket)
    .execute();
  return rows.map(unpack<T>);
}

export async function insert<T>(
  owner: string,
  bucket: string,
  key: string,
  value: T,
) {
  await ensureStorage();
  const { rows } = await sql
    .prepare<UpdateQueryResponse>(
      "INSERT IGNORE INTO kh_records (owner, bucket, record_key, revision, payload, touched) VALUES (?, ?, ?, 0, ?, ?)",
    )
    .bindParams(owner, bucket, key, JSON.stringify(value), Date.now())
    .execute();
  return rows.affectedRows === 1;
}

export async function replace<T>(
  owner: string,
  bucket: string,
  key: string,
  revision: number,
  value: T,
) {
  const { rows } = await sql
    .prepare<UpdateQueryResponse>(
      "UPDATE kh_records SET payload = ?, revision = revision + 1, touched = ? WHERE owner = ? AND bucket = ? AND record_key = ? AND revision = ?",
    )
    .bindParams(JSON.stringify(value), Date.now(), owner, bucket, key, revision)
    .execute();
  return rows.affectedRows === 1;
}

export async function save<T>(
  owner: string,
  bucket: string,
  key: string,
  value: T,
) {
  await ensureStorage();
  await sql
    .prepare(
      `INSERT INTO kh_records (owner, bucket, record_key, revision, payload, touched)
    VALUES (?, ?, ?, 0, ?, ?) ON DUPLICATE KEY UPDATE payload = VALUES(payload), revision = revision + 1, touched = VALUES(touched)`,
    )
    .bindParams(owner, bucket, key, JSON.stringify(value), Date.now())
    .execute();
}

export async function updateExam(
  owner: string,
  id: string,
  update: (value: Exam) => Exam,
) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const current = await get<Exam>(owner, "exam", id);
    if (!current) throw new Error("Drill unavailable.");
    const value = {
      ...update(current.value),
      updatedAt: new Date().toISOString(),
    };
    if (await replace(owner, "exam", id, current.revision, value)) return value;
  }
  throw new Error("The drill changed concurrently. Refresh and try again.");
}

export async function settings() {
  const record = await get<unknown>("site", "settings", "main");
  return record ? settingsSchema.parse(record.value) : defaultSettings;
}

const day = () => new Date().toISOString().slice(0, 10);

export async function usageToday() {
  await ensureStorage();
  const { rows } = await sql
    .prepare<{ tokens: number | string }>(
      "SELECT tokens FROM kh_daily_budget WHERE day = ?",
    )
    .bindParams(day())
    .execute();
  return Number(rows[0]?.tokens ?? 0);
}

export class BudgetReached extends Error {
  readonly code = "KNOWHOW_DAILY_CAP";
  constructor() {
    super("Daily Forge LLM token budget reached. It resets at midnight UTC.");
  }
}

export async function reserve(amount: number, cap: number) {
  if (amount > cap) throw new BudgetReached();
  await ensureStorage();
  const date = day();
  await sql
    .prepare(
      "INSERT IGNORE INTO kh_daily_budget (day, tokens, calls) VALUES (?, 0, 0)",
    )
    .bindParams(date)
    .execute();
  const { rows } = await sql
    .prepare<UpdateQueryResponse>(
      "UPDATE kh_daily_budget SET tokens = tokens + ?, calls = calls + 1 WHERE day = ? AND tokens + ? <= ?",
    )
    .bindParams(amount, date, amount, cap)
    .execute();
  if (rows.affectedRows !== 1) throw new BudgetReached();
  return async (actual: number) => {
    await sql
      .prepare(
        "UPDATE kh_daily_budget SET tokens = GREATEST(0, tokens + ?) WHERE day = ?",
      )
      .bindParams(actual - amount, date)
      .execute();
  };
}

export async function overview(owner: string) {
  await ensureStorage();
  const { rows } = await sql
    .prepare<Row>(
      `SELECT record_key, revision,
      CAST(JSON_REMOVE(payload, '$.issue.resolution', '$.result.trials', '$.result.chunks') AS CHAR) AS payload
    FROM kh_records WHERE owner = ? AND bucket = 'exam' ORDER BY touched DESC LIMIT 60`,
    )
    .bindParams(owner)
    .execute();
  return rows.map(unpack<Exam>);
}

export async function trialCheckpoints<T>(owner: string, attempt: string) {
  await ensureStorage();
  const { rows } = await sql
    .prepare<Row>(
      "SELECT record_key, revision, payload FROM kh_records WHERE owner = ? AND bucket = 'trial' AND record_key LIKE CONCAT(?, ':%') LIMIT 5",
    )
    .bindParams(owner, attempt)
    .execute();
  return rows.map(unpack<T>);
}

export type StoredRow = {
  owner: string;
  bucket: string;
  record_key: string;
  revision: number;
  payload: string;
  touched: number | string;
};

/** Every stored record on the site, a few at a time because drills are large. */
export async function* allRecords(): AsyncGenerator<StoredRow> {
  await ensureStorage();
  let last = ["", "", ""];
  for (;;) {
    const { rows } = await sql
      .prepare<StoredRow>(
        "SELECT owner, bucket, record_key, revision, payload, touched FROM kh_records WHERE (owner, bucket, record_key) > (?, ?, ?) ORDER BY owner, bucket, record_key LIMIT 10",
      )
      .bindParams(...last)
      .execute();
    if (!rows.length) return;
    yield* rows;
    const row = rows.at(-1)!;
    last = [row.owner, row.bucket, row.record_key];
  }
}

/** Keeps `touched`, so the record's age stays true after an erasure. */
export async function rewrite(row: StoredRow, payload: string) {
  const { rows } = await sql
    .prepare<UpdateQueryResponse>(
      "UPDATE kh_records SET payload = ?, revision = revision + 1 WHERE owner = ? AND bucket = ? AND record_key = ? AND revision = ?",
    )
    .bindParams(payload, row.owner, row.bucket, row.record_key, row.revision)
    .execute();
  return rows.affectedRows === 1;
}

export async function removeOwner(owner: string) {
  await ensureStorage();
  await sql
    .prepare("DELETE FROM kh_records WHERE owner = ?")
    .bindParams(owner)
    .execute();
}
