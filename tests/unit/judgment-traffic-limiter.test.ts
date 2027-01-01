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
    for (let i = 0; i < 21; i++) {
      const req = request("same-user", i % 2 ? "/api/case-law/cite" : "/api/judgments/123/pdf", `192.0.2.${i}`);
      req.headers = { "user-agent": "Googlebot", "cf-connecting-ip": `203.0.113.${i}` };
      const res = response(); let called = false;
      await limiter(req, res as any, () => { called = true; }); res.emit("finish");
      assert.equal(called, i < 20);
      if (i === 20) { assert.equal(res.statusCode, 429); assert.equal(res.headers["Retry-After"], 59); }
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
  for (let i = 0; i < 301; i++) {
    if (i === 150) limiter = createJudgmentTrafficLimiter({ now, consume, isBanned: async () => false });
    if (i % 20 === 0) time += 60000;
    const res = response(); let called = false;
    await limiter(request("scraper", "/api/case-law/search", `192.0.2.${i % 250}`), res as any, () => { called = true; }); res.emit("finish");
    assert.equal(called, i < 300);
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

test("MCP keys and transports share 60/minute while browser and AI retain 20/minute", async () => {
  const now = () => 1000;
  const limiter = createJudgmentTrafficLimiter({ now, consume: store(now), isBanned: async () => false });
  for (let i = 0; i < 21; i++) {
    const req = request("owner", i % 2 ? "/api/ai/search-judgments" : "/api/judgments/x", "192.0.2.1", i % 2 ? "POST" : "GET");
    const res = response(); let allowed = false;
    await limiter(req, res as any, () => { allowed = true; }); res.emit("finish");
    assert.equal(allowed, i < 20);
  }
  for (let i = 0; i < 61; i++) {
    const variants = ["/api/mcp/get_judgment", "/api/mcp", `/mcp/key-${i}`];
    const req = request("different-browser", variants[i % 3], `192.0.2.${i}`, "POST");
    req.mcpUserId = "owner";
    req.body = { method: "tools/call", params: { name: i % 2 ? "search_case_law" : "get_judgment" } };
    const res = response(); let allowed = false;
    await limiter(req, res as any, () => { allowed = true; }); res.emit("finish");
    assert.equal(allowed, i < 60);
    if (i === 60) assert.equal(res.statusCode, 429);
  }
});

test("MCP daily 1000 cap survives recreation and key changes without blocking browser allowance", async () => {
  let time = 1000;
  const now = () => time, consume = store(now);
  let limiter = createJudgmentTrafficLimiter({ now, consume, isBanned: async () => false });
  for (let i = 0; i < 1001; i++) {
    if (i % 50 === 0) time += 60000;
    if (i === 500) limiter = createJudgmentTrafficLimiter({ now, consume, isBanned: async () => false });
    const req = request("", `/mcp/key-${i}`, `192.0.2.${i % 250}`, "POST");
    req.mcpUserId = "owner"; req.body = { method: "tools/call", params: { name: "get_judgment" } };
    const res = response(); let allowed = false;
    await limiter(req, res as any, () => { allowed = true; }); res.emit("finish");
    assert.equal(allowed, i < 1000);
  }
  const browser = response(); let allowed = false;
  await limiter(request("owner"), browser as any, () => { allowed = true; }); browser.emit("finish");
  assert.equal(allowed, true);
  time = 86400001;
  const req = request("", "/api/mcp/get_judgment", "192.0.2.1", "POST"); req.mcpUserId = "owner";
  const res = response(); let nextDayAllowed = false;
  await limiter(req, res as any, () => { nextDayAllowed = true; }); res.emit("finish");
  assert.equal(nextDayAllowed, true);
});

test("MCP transport authentication precedes counting, batches cannot multiply reads, and discovery is uncharged", async () => {
  let counted = 0;
  const limiter = createJudgmentTrafficLimiter({ consume: async buckets => { counted++; return new Set(buckets.map(b => b.key)); }, isBanned: async () => false });
  const req = request("browser", "/api/mcp", "192.0.2.1", "POST");
  req.body = { method: "tools/call", params: { name: "get_judgment" } };
  await limiter(req, response() as any, () => {});
  assert.equal(counted, 0, "Global middleware waits for API key identity");
  req.mcpUserId = "key-owner";
  for (const body of [{ method: "initialize" }, { method: "tools/list" }, { method: "notifications/initialized" }]) {
    req.body = body; await limiter(req, response() as any, () => {});
  }
  assert.equal(counted, 0);
  req.body = [{ method: "tools/call", params: { name: "get_judgment" } }, { method: "tools/call", params: { name: "get_judgment" } }];
  const res = response();
  await limiter(req, res as any, () => assert.fail("Batch must not dispatch"));
  assert.equal(res.statusCode, 400); assert.equal(counted, 0);
});

test("only verified search crawlers at the trusted IP omit daily caps; burst protection stays", async () => {
  for (const type of ["verified", "spoofed-agent", "wrong-ip", "training-bot", "private-endpoint"]) {
    let time = 1000;
    const captured: JudgmentRequestBucket[][] = [];
    const consume = store(() => time);
    const limiter = createJudgmentTrafficLimiter({ now: () => time, consume: async buckets => { captured.push(buckets); return consume(buckets); }, isBanned: async () => false });
    const req = request("", type === "private-endpoint" ? "/api/judgments/x" : "/api/public/judgments/x");
    req.headers["user-agent"] = "Googlebot";
    req.isRealCrawler = true;
    if (type !== "spoofed-agent") req.crawlerVerification = { verified: true, status: "VERIFIED_CRAWLER", crawlerType: type === "training-bot" ? "GPTBot" : "Googlebot", ip: type === "wrong-ip" ? "203.0.113.5" : req.ip };
    for (let i = 0; i < 201; i++) {
      if (i % 20 === 0) time += 60000;
      const res = response(); let allowed = false;
      await limiter(req, res as any, () => { allowed = true; }); res.emit("finish");
      assert.equal(allowed, type === "verified" || i < 200, type);
    }
    assert.equal(captured[0].length, type === "verified" ? 1 : 2);
    if (type === "verified") {
      time += 60000;
      for (let i = 0; i < 21; i++) {
        const res = response(); let allowed = false;
        await limiter(req, res as any, () => { allowed = true; }); res.emit("finish");
        assert.equal(allowed, i < 20, "Verified crawlers retain minute cap");
      }
    }
  }
});


test('MCP burst automatically waits for a slot and consumes its budget only once',async()=>{
 let consumed=0;const limiter=createJudgmentTrafficLimiter({consume:async buckets=>{consumed++;return new Set(buckets.map(b=>b.key));},isBanned:async()=>false});
 const req=()=>Object.assign(request('','/api/mcp','192.0.2.1','POST'),{mcpUserId:'lawyer',body:{method:'tools/call',params:{name:'search_case_law'}}});
 const first=response(),second=response(),third=response();await limiter(req(),first as any,()=>{});await limiter(req(),second as any,()=>{});
 let called=false;const pending=limiter(req(),third as any,()=>{called=true;});assert.equal(consumed,2);assert.equal(called,false);
 first.emit('finish');await pending;assert.equal(called,true);assert.equal(consumed,3);assert.equal(third.statusCode,200);second.emit('finish');third.emit('finish');
});
