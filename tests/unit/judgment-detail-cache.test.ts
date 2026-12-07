import test from "node:test";
import assert from "node:assert/strict";
import { JudgmentDetailCache } from "../../server/judgment-detail-cache";

const detail = (text = "source") => ({ id: "id", fullText: text, formattedText: null, decisionDate: new Date("2020-01-01"), citations: { made: [], received: [] } }) as any;
test("hot and parallel reads share one load; returned objects cannot poison the cache", async () => {
  const cache = new JudgmentDetailCache(); let reads = 0;
  const load = async () => { reads++; await new Promise(resolve => setTimeout(resolve, 5)); return detail(); };
  const [a, b] = await Promise.all([cache.get("x", load), cache.get("x", load)]);
  a!.fullText = "changed";
  assert.equal(b!.fullText, "source");
  assert.equal((await cache.get("x", load))!.fullText, "source");
  assert.ok(b!.decisionDate instanceof Date); assert.equal(reads, 1);
});
test("TTL, eviction, errors and oversized values cannot retain unbounded or failed entries", async () => {
  let now = 0, reads = 0;
  const value = detail(); const size = JSON.stringify(value).length * 2;
  const cache = new JudgmentDetailCache(size + 1, 30, () => now);
  const load = async () => { reads++; return detail(); };
  await cache.get("a", load); await cache.get("b", load); await cache.get("a", load);
  assert.equal(reads, 3);
  now = 31; await cache.get("a", load); assert.equal(reads, 4);
  const huge = async () => { reads++; return detail("x".repeat(1000)); };
  await cache.get("large", huge); await cache.get("large", huge); assert.equal(reads, 6);
  await assert.rejects(cache.get("error", async () => { throw new Error("failed"); }), /failed/);
  assert.ok(await cache.get("error", load));
});
