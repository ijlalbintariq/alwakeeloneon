import { pool } from "./db";

export interface JudgmentRequestBucket { key: string; max: number; resetAt: number }
let ready: Promise<unknown> | undefined;
let cleanupAt = 0;

/** Shared atomic counters: reconnecting, parallel workers and deploys cannot reset a daily cap. */
export async function consumeJudgmentRequestBudget(buckets: JudgmentRequestBucket[]): Promise<Set<string>> {
  if (!pool) throw new Error("Judgment request budget database unavailable");
  ready ||= pool.query("SELECT to_regclass('public.judgment_request_budgets') AS relation")
    .then(({ rows }) => {
      if (rows[0]?.relation) return;
      return pool.query(`CREATE TABLE IF NOT EXISTS judgment_request_budgets (
    bucket TEXT PRIMARY KEY, request_count INTEGER NOT NULL, reset_at TIMESTAMPTZ NOT NULL
  )`);
    })
    .catch((error: unknown) => { ready = undefined; throw error; });
  await ready;
  const values: unknown[] = [];
  const tuples = buckets.map((bucket, index) => {
    values.push(bucket.key, bucket.max, new Date(bucket.resetAt));
    return `($${index * 3 + 1}::text, $${index * 3 + 2}::integer, $${index * 3 + 3}::timestamptz)`;
  });
  const result = await pool.query(`WITH requested(bucket, max_requests, reset_at) AS (VALUES ${tuples.join(",")})
    INSERT INTO judgment_request_budgets AS current (bucket, request_count, reset_at)
    SELECT bucket, 1, reset_at FROM requested ORDER BY bucket
    ON CONFLICT (bucket) DO UPDATE SET
      request_count = CASE WHEN current.reset_at <= NOW() THEN 1 ELSE current.request_count + 1 END,
      reset_at = CASE WHEN current.reset_at <= NOW() THEN EXCLUDED.reset_at ELSE current.reset_at END
    WHERE current.reset_at <= NOW() OR current.request_count < (SELECT max_requests FROM requested WHERE bucket = current.bucket)
    RETURNING bucket`, values);
  // One row per principal/window, not one row per request/day. Remove inactive principals.
  if (Date.now() > cleanupAt) {
    cleanupAt = Date.now() + 3600000;
    void pool.query("DELETE FROM judgment_request_budgets WHERE reset_at < NOW() - INTERVAL '2 days'").catch(() => {});
  }
  return new Set(result.rows.map((row: { bucket: string }) => row.bucket));
}
