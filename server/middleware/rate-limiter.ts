import { createHash } from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import { recordSecurityEvent } from "../security-monitoring";
import { resolveRequestIp } from "../replit_integrations/auth/ip";
import {
  isSearchCrawlerHeader,
  checkIsRealCrawler,
  crawlerVerificationMiddleware,
  verifyCrawler,
  detectCrawlerType,
  isOpenAICrawler,
  checkIpInPrefixes,
  type CrawlerType,
  type VerificationStatus,
  type CrawlerVerificationResult,
} from "./crawler-verifier";

export {
  isSearchCrawlerHeader,
  checkIsRealCrawler,
  crawlerVerificationMiddleware,
  verifyCrawler,
  detectCrawlerType,
  isOpenAICrawler,
  checkIpInPrefixes,
  type CrawlerType,
  type VerificationStatus,
  type CrawlerVerificationResult,
};

export function isSearchCrawler(req: Request): boolean {
  if ((req as any).isRealCrawler !== undefined) {
    return (req as any).isRealCrawler === true;
  }
  // Fallback for mock requests in unit tests that lack middleware runs
  const ua = req.get("User-Agent") || "";
  return isSearchCrawlerHeader(ua);
}

interface RateLimitRecord {
  count: number;
  resetAt: number;
}

const store = new Map<string, RateLimitRecord>();

// Cleanup stale records periodically to avoid memory leaks
const CLEANUP_INTERVAL_MS = 5 * 60 * 1000;
const cleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [key, record] of store.entries()) {
    if (now > record.resetAt) {
      store.delete(key);
    }
  }
}, CLEANUP_INTERVAL_MS);
cleanupTimer.unref?.();

interface RateLimiterOptions {
  windowMs: number;
  max: number;
  message?: string;
  keyPrefix: string;
  skip?: (req: Request) => boolean;
}

export function createRateLimiter(options: RateLimiterOptions) {
  const { windowMs, max, message = "Too many requests. Please try again shortly.", keyPrefix, skip } = options;

  return (req: Request, res: Response, next: NextFunction) => {
    // Allow bypassing rate limits for tests or specific environment cases if needed
    if (process.env.DISABLE_RATE_LIMITS === "true") {
      return next();
    }

    if (skip && skip(req)) {
      return next();
    }

    const ip = resolveRequestIp(req);
    const key = `${keyPrefix}:${ip}`;
    const now = Date.now();
    let record = store.get(key);

    if (!record || now > record.resetAt) {
      record = {
        count: 0,
        resetAt: now + windowMs,
      };
    }

    record.count += 1;
    store.set(key, record);

    const remaining = Math.max(0, max - record.count);
    const resetTimeSeconds = Math.ceil(record.resetAt / 1000);

    res.setHeader("X-RateLimit-Limit", max);
    res.setHeader("X-RateLimit-Remaining", remaining);
    res.setHeader("X-RateLimit-Reset", resetTimeSeconds);

    if (record.count > max) {
      recordSecurityEvent("rate_limit_exceeded", ip, {
        path: req.path,
        method: req.method,
        count: record.count,
        limit: max,
        keyPrefix,
      });

      return res.status(429).json({ message });
    }

    return next();
  };
}

// 1. Auth routes rate limiter: 60 per 15 minutes
//    Session-check endpoints (/api/auth/user, /api/auth/google/status) fire on
//    every page load, so they must be excluded — otherwise normal browsing
//    triggers 429 after ~15 pages.
export const authRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 60,
  message: "Too many authentication attempts. Please try again in 15 minutes.",
  keyPrefix: "auth-limit",
  skip: (req: Request) => {
    const url = req.originalUrl;
    // These are lightweight session checks, not login attempts
    if (
      url === "/api/auth/user" ||
      url === "/api/auth/google/status" ||
      url.startsWith("/api/auth/session")
    ) {
      return true;
    }
    return false;
  },
});

// 2. AI chat/queries rate limiter (for anonymous/public endpoints): 120 attempts per 15 minutes
// Logged-in users are governed by their account subscription tier limits (checkUsageLimit)
export const aiRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 120,
  message: "Too many AI requests. Please try again in 15 minutes.",
  keyPrefix: "ai-limit",
  skip: (req: Request) => {
    // Authenticated users have their own plan quotas and burst limiter
    if ((req.session as any)?.userId) {
      return true;
    }
    return false;
  },
});

// 3. Global standard API rate limiter: 1,000 attempts per 15 minutes for public traffic
// Logged-in lawyers and workspace operations are exempt so typing and autosaves never trigger 429
export const globalApiRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 1000,
  message: "Too many requests to our API. Please try again in 15 minutes.",
  keyPrefix: "global-api-limit",
  skip: (req: Request) => {
    // 1. All authenticated user sessions are exempt from IP-level autosave blocking
    if ((req.session as any)?.userId) {
      return true;
    }

    const url = req.originalUrl;
    // 2. Exempt core application and drafting endpoints
    if (
      url.startsWith("/api/auth") ||
      url.startsWith("/api/ai") ||
      url.startsWith("/api/apex") ||
      url.startsWith("/api/admin") ||
      url.startsWith("/api/documents") ||
      url.startsWith("/api/retrieval") ||
      url.startsWith("/api/user") ||
      url.startsWith("/api/bookmarks") ||
      url.startsWith("/api/style-memory") ||
      url.startsWith("/api/case-files") ||
      url.startsWith("/api/daily-diary") ||
      url.startsWith("/api/judgments") ||
      url.startsWith("/api/statutes")
    ) {
      return true;
    }

    // 3. Skip standard search crawlers on public routes to allow indexing
    if (url.startsWith("/api/public") && isSearchCrawler(req)) {
      return true;
    }

    return false;
  },
});

const JUDGMENT_MCP_TOOLS = new Set(["search_case_law", "get_judgment", "legal_research", "get_precedent_graph"]);
function isMcpRoute(path: string) { return /^\/(?:api\/)?mcp(?:\/|$)/i.test(path); }
function isProtectedMcpCall(body: any): boolean {
  return body?.method === "tools/call" && JUDGMENT_MCP_TOOLS.has(body?.params?.name);
}

/** All aliases share one budget. Crawler user-agent strings and sessions never bypass it. */
export function isJudgmentTraffic(req: Request): boolean {
  let path = (req.originalUrl || req.path || "").split("?")[0];
  try { path = decodeURIComponent(path); } catch { return false; }
  if (req.method === "POST") {
    if (isMcpRoute(path)) {
      if (/^\/api\/mcp\/(?:search_case_law|get_judgment|legal_research)\/?$/i.test(path)) return true;
      return Array.isArray(req.body) ? req.body.some(isProtectedMcpCall) : isProtectedMcpCall(req.body);
    }
    return /^\/api\/(?:search-history|ai\/search-judgments)\/?$/i.test(path);
  }
  if (!["GET", "HEAD"].includes(req.method)) return false;
  return /^\/api\/(?:case-law(?:\/|$)|citation-search(?:\/|$)|(?:public\/)?judgments(?:\/|$)|judgment-text(?:\/|$)|precedent-graph(?:\/|$))/i.test(path)
    || /^\/judgments?\//i.test(path);
}

export const JUDGMENT_TRAFFIC_LIMITS = { userMinute: 20, userDay: 300, mcpMinute: 60, mcpDay: 1000, anonymousMinute: 20, anonymousDay: 200,
  ipMinute: 120, ipDay: 3000, concurrentPerPrincipal: 2, concurrentTotal: 16 } as const;

export function createJudgmentTrafficLimiter(dependencies: {
  consume?: typeof import("../judgment-request-budget").consumeJudgmentRequestBudget;
  isBanned?: (userId: string) => Promise<boolean>;
  now?: () => number;
} = {}) {
  const now = dependencies.now || Date.now;
  const consume = dependencies.consume || (async buckets => (await import("../judgment-request-budget")).consumeJudgmentRequestBudget(buckets));
  const isBanned = dependencies.isBanned || (async userId => !!await (await import("../security-governance")).getUserBan(userId));
  const waiting = new Map<string,number>();
  let totalWaiting=0;
  const inFlight = new Map<string, number>();
  const blocked = new Map<string, number>();
  let total = 0;
  return async (req: Request, res: Response, next: NextFunction) => {
    if (!isJudgmentTraffic(req)) return next();
    const mcpRequest = isMcpRoute((req.originalUrl || req.path || "").split("?")[0]);
    // MCP ownership is established by API-key authentication, not browser cookies.
    if (mcpRequest && !(req as any).mcpUserId) return next();
    if (mcpRequest && Array.isArray(req.body)) return res.status(400).json({ message: "Send judgment tools as individual MCP requests." });
    const userId = String((req as any).mcpUserId || (req.session as any)?.userId || "");
    // Express uses the configured trusted proxy chain. Do not trust a caller's
    // arbitrary cf-connecting-ip header to grant a fresh anonymous budget.
    const ip = String(req.ip || req.socket?.remoteAddress || "unknown").replace(/^::ffff:/, "");
    const verification = (req as any).crawlerVerification as CrawlerVerificationResult | undefined;
    const publicPage = /^\/(?:judgments?\/|api\/public\/judgments\/)/i.test((req.originalUrl || "").split("?")[0]);
    // Require an actual verification result for Express's trusted client IP.
    // A user-agent, isRealCrawler boolean, or forged CF header is insufficient.
    const crawler = !userId && publicPage && verification?.verified === true &&
      verification.ip.replace(/^::ffff:/, "") === ip &&
      ["VERIFIED_CRAWLER", "VERIFIED_OPENAI"].includes(verification.status) &&
      ["Googlebot", "Bingbot", "Applebot", "OAI-SearchBot"].includes(verification.crawlerType);
    const principal = userId ? `user:${userId}` : crawler ? `crawler:${ip}` : `ip:${ip}`;
    // MCP needs several tool reads per research question. Keep its allowance
    // separate from browser usage while sharing all API keys for one owner.
    const budgetPrincipal = mcpRequest ? `${principal}:mcp` : principal;
    const reject = (status: number, seconds: number, message: string) => {
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Retry-After", Math.max(1, Math.ceil(seconds)));
      return res.status(status).json({ message, code: status === 429 ? "judgment_rate_limit" : "judgment_protection_unavailable" });
    };
    const blockedUntil = Math.max(blocked.get(budgetPrincipal) || 0, crawler ? 0 : blocked.get(`ip:${ip}`) || 0);
    if (blockedUntil > now()) return reject(429, (blockedUntil - now()) / 1000, "Judgment request limit reached. Please retry later.");
    // Brief MCP bursts wait for a slot; quotas and simultaneous-work caps stay unchanged.
    const full=()=>total>=JUDGMENT_TRAFFIC_LIMITS.concurrentTotal || (inFlight.get(principal)||0)>=JUDGMENT_TRAFFIC_LIMITS.concurrentPerPrincipal;
    if(mcpRequest && full() && (waiting.get(principal)||0)<2 && totalWaiting<32) {
      waiting.set(principal,(waiting.get(principal)||0)+1);totalWaiting++;
      try { for(let attempt=0;attempt<150&&full()&&!res.destroyed;attempt++) await new Promise(resolve=>setTimeout(resolve,200)); }
      finally {totalWaiting--;const remaining=(waiting.get(principal)||1)-1;if(remaining)waiting.set(principal,remaining);else waiting.delete(principal);}
      if(res.destroyed)return;
    }
    if (total >= JUDGMENT_TRAFFIC_LIMITS.concurrentTotal || (inFlight.get(principal) || 0) >= JUDGMENT_TRAFFIC_LIMITS.concurrentPerPrincipal) {
      return reject(429, 2, "Too many simultaneous judgment requests. Please retry shortly.");
    }
    total++; inFlight.set(principal, (inFlight.get(principal) || 0) + 1);
    let released = false;
    const release = () => {
      if (released) return; released = true; total--;
      const remaining = (inFlight.get(principal) || 1) - 1;
      if (remaining) inFlight.set(principal, remaining); else inFlight.delete(principal);
    };
    // Keep the slot until server work completes, even if the client disconnects
    // while the asynchronous budget/ban checks are still pending.
    try {
      const minute = Math.floor(now() / 60000) * 60000 + 60000;
      const day = Math.floor(now() / 86400000) * 86400000 + 86400000;
      const hash = (key: string) => createHash("sha256").update(key).digest("hex");
      const principalBuckets = [
        { key: `${hash(budgetPrincipal)}:minute`, max: mcpRequest ? JUDGMENT_TRAFFIC_LIMITS.mcpMinute : userId ? JUDGMENT_TRAFFIC_LIMITS.userMinute : JUDGMENT_TRAFFIC_LIMITS.anonymousMinute, resetAt: minute },
        ...(!crawler ? [{ key: `${hash(budgetPrincipal)}:day`, max: mcpRequest ? JUDGMENT_TRAFFIC_LIMITS.mcpDay : userId ? JUDGMENT_TRAFFIC_LIMITS.userDay : JUDGMENT_TRAFFIC_LIMITS.anonymousDay, resetAt: day }] : []),
      ];
      const ipBuckets = userId ? [
        { key: `${hash(`ip:${ip}`)}:minute`, max: JUDGMENT_TRAFFIC_LIMITS.ipMinute, resetAt: minute },
        { key: `${hash(`ip:${ip}`)}:day`, max: JUDGMENT_TRAFFIC_LIMITS.ipDay, resetAt: day },
      ] : [];
      const buckets = [...principalBuckets, ...ipBuckets];
      const accepted = await consume(buckets);
      const denied = buckets.filter(bucket => !accepted.has(bucket.key));
      if (denied.length) {
        const until = Math.max(...denied.map(bucket => bucket.resetAt));
        for (const [key, expires] of blocked) if (expires <= now()) blocked.delete(key);
        for (const group of [{ key: budgetPrincipal, buckets: principalBuckets }, { key: `ip:${ip}`, buckets: ipBuckets }]) {
          const failed = group.buckets.filter(bucket => !accepted.has(bucket.key));
          if (!failed.length) continue;
          if (blocked.size >= 5000) blocked.delete(blocked.keys().next().value!);
          blocked.set(group.key, Math.max(...failed.map(bucket => bucket.resetAt)));
        }
        recordSecurityEvent("rate_limit_exceeded", principal, { path: mcpRequest ? "/api/mcp" : req.path, scope: "judgment-traffic" });
        release();
        return reject(429, (until - now()) / 1000, "Judgment request limit reached. Please retry later.");
      }
      if (userId && await isBanned(userId)) {
        release(); return res.status(403).json({ message: "Your account is suspended. Please contact support." });
      }
      if (res.destroyed) { release(); return; }
      res.once("finish", release);
      res.once("close", release);
      return next();
    } catch (error) {
      release();
      // A broken counter store must not silently restore unlimited database reads.
      return reject(503, 30, "Judgment access protection is temporarily unavailable. Please retry shortly.");
    }
  };
}

export const judgmentTrafficLimiter = createJudgmentTrafficLimiter();

/** Called only after the transport has authenticated the API-key owner. */
export async function allowMcpJudgmentRequest(req: Request, res: Response, userId: string): Promise<boolean> {
  (req as any).mcpUserId = userId;
  let allowed = false;
  await judgmentTrafficLimiter(req, res, () => { allowed = true; });
  return allowed;
}
