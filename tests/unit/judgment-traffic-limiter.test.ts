import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createJudgmentTrafficLimiter, isJudgmentTraffic } from "../../server/middleware/rate-limiter";
import type { JudgmentRequestBucket } from "../../server/judgment-request-budget";

const request = (userId = "lawyer", path = "/api/judgments/123", ip = "192.0.2.1", method = "GET") =>
  ({ session: userId ? { userId } : {}, originalUrl: path, path, method, ip, headers: {}, socket: { remoteAddress: ip } }) as any;
function response() {
  return Object.assign(new EventEmitter(), { statusCode: 200, headers: {} as Record<string, unknown>, destroyed: false,
    setHeader(name: string, value: unknown) { this.headers[name] = value; },
    status(code: number) { this.statusCode = code; return this; }, json(body: unknown) { return body; } });
}
function store(now: () => number) {
  const rows = new Map<string, { count: number; reset: number }>();
  return async (buckets: JudgmentRequestBucket[]) => {
    const accepted = new Set<string>();
    for (const bucket of buckets) {
      const row = rows.get(bucket.key);
      const count = row && row.reset > now() ? row.count : 0;
      if (count < bucket.max) { rows.set(bucket.key, { count: count + 1, reset: bucket.resetAt }); accepted.add(bucket.key); }
    }
    return accepted;
  };
}

test("all judgment/search/PDF/raw text aliases and HEAD are covered; autosave and chat are unaffected", () => {
  for (const path of ["/api/case-law/search?q=x", "/api/case-law/cite", "/api/citation-search", "/api/judgments/a", "/api/public/judgments/a/pdf", "/api/judgments/a/pdf", "/api/judgment-text", "/judgment/a", "/judgments/a", "/api/%6audgments/a"]) {
    assert.equal(isJudgmentTraffic(request("u", path)), true, path);
    assert.equal(isJudgmentTraffic(request("u", path, "1", "HEAD")), true, path);
  }
  assert.equal(isJudgmentTraffic(request("u", "/api/search-history", "1", "POST")), true);
  for (const path of ["/api/ai/chat", "/api/documents/1", "/api/auth/user", "/api/admin/judgments"]) assert.equal(isJudgmentTraffic(request("u", path)), false);
});

test("authenticated requests share a minute cap across endpoints, IPs, crawler headers and disable flags", async () => {
  const now = () => 1000;
  const limiter = createJudgmentTrafficLimiter({ now, consume: store(now), isBanned: async () => false });
  const disabled = process.env.DISABLE_RATE_LIMITS;
  process.env.DISABLE_RATE_LIMITS = "true";
  try {
    for (let i = 0; i < 61; i++) {
      const req = request("same-user", i % 2 ? "/api/case-law/cite" : "/api/judgments/123/pdf", `192.0.2.${i}`);
      req.headers = { "user-agent": "Googlebot", "cf-connecting-ip": `203.0.113.${i}` };
      const res = response(); let called = false;
      await limiter(req, res as any, () => { called = true; }); res.emit("finish");
      assert.equal(called, i < 60);
      if (i === 60) { assert.equal(res.statusCode, 429); assert.equal(res.headers["Retry-After"], 59); }
    }
    const res = response(); let other = false;
    await limiter(request("other-user"), res as any, () => { other = true; }); res.emit("finish");
    assert.equal(other, true);
  } finally { if (disabled === undefined) delete process.env.DISABLE_RATE_LIMITS; else process.env.DISABLE_RATE_LIMITS = disabled; }
});

test("daily cap survives middleware recreation and user IP rotation; next day resets", async () => {
  let time = 1000;
  const now = () => time, consume = store(now);
  let limiter = createJudgmentTrafficLimiter({ now, consume, isBanned: async () => false });
  for (let i = 0; i < 1001; i++) {
    if (i === 500) limiter = createJudgmentTrafficLimiter({ now, consume, isBanned: async () => false });
    if (i % 50 === 0) time += 60000;
    const res = response(); let called = false;
    await limiter(request("scraper", "/api/case-law/search", `192.0.2.${i % 250}`), res as any, () => { called = true; }); res.emit("finish");
    assert.equal(called, i < 1000);
  }
  time = 86400001;
  const res = response(); let called = false;
  await limiter(request("scraper"), res as any, () => { called = true; }); res.emit("finish");
  assert.equal(called, true);
});

test("parallel requests are bounded before database access and slots are released once", async () => {
  let consumed = 0;
  const limiter = createJudgmentTrafficLimiter({ consume: async buckets => { consumed++; return new Set(buckets.map(b => b.key)); }, isBanned: async () => false });
  const first = response(), second = response(), third = response();
  await Promise.all([limiter(request(), first as any, () => {}), limiter(request(), second as any, () => {})]);
  await limiter(request(), third as any, () => assert.fail("Third concurrent handler must not run"));
  assert.equal(third.statusCode, 429); assert.equal(consumed, 2);
  first.emit("finish"); first.emit("close");
  const fourth = response(); let called = false;
  await limiter(request(), fourth as any, () => { called = true; });
  assert.ok(called); second.emit("finish"); fourth.emit("finish");
});

test("database failure fails closed; suspended sessions cannot read judgments", async () => {
  for (const banned of [false, true]) {
    const limiter = createJudgmentTrafficLimiter({ consume: async buckets => { if (!banned) throw new Error("DB down"); return new Set(buckets.map(b => b.key)); }, isBanned: async () => true });
    const res = response();
    await limiter(request(), res as any, () => assert.fail("Must not execute expensive handler"));
    assert.equal(res.statusCode, banned ? 403 : 503);
  }
});
