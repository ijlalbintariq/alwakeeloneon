import test from "node:test";
import assert from "node:assert/strict";

const url = process.env.EGRESS_TEST_DATABASE_URL;
test("PostgreSQL atomically enforces shared caps across parallel clients and resets expired buckets", { skip: !url }, async () => {
  const target = new URL(url!);
  assert.ok(["127.0.0.1", "localhost"].includes(target.hostname) && target.pathname === "/egress_test", "Use a dedicated local test database only");
  process.env.DATABASE_URL = url;
  delete process.env.PGHOST;
  const { consumeJudgmentRequestBudget: consume } = await import("../../server/judgment-request-budget");
  const { pool } = await import("../../server/db");
  const key = `integration:${Date.now()}`;
  const bucket = { key, max: 7, resetAt: Date.now() + 60000 };
  try {
    const initial = await consume([bucket]); assert.ok(initial.has(key));
    const attempts = await Promise.all(Array.from({ length: 30 }, () => consume([bucket])));
    assert.equal(attempts.filter(result => result.has(key)).length, 6);
    const { rows: [row] } = await pool.query("SELECT request_count FROM judgment_request_budgets WHERE bucket=$1", [key]);
    assert.equal(row.request_count, 7);
    assert.equal((await consume([bucket])).size, 0, "A new invocation retains the database counter");
    await pool.query("UPDATE judgment_request_budgets SET reset_at=NOW()-INTERVAL '1 second' WHERE bucket=$1", [key]);
    assert.ok((await consume([bucket])).has(key));
    const daily = { key: key + ":day", max: 1, resetAt: Date.now() + 86400000 };
    await consume([daily]);
    const mixed = await consume([{ key: key + ":new-minute", max: 60, resetAt: Date.now() + 60000 }, daily]);
    assert.equal(mixed.has(daily.key), false);
  } finally {
    await pool.query("DELETE FROM judgment_request_budgets WHERE bucket LIKE $1", [key + "%"]);
    await pool.end();
  }
});
