import "./load-env";
import "./proxy-env";
import { blockBulkCrawl } from "./bulk-crawl";
import fs from "fs";
import path from "path";
import express, { type Request, Response, NextFunction } from "express";
import { registerRoutes, getUploadQueueStats } from "./routes";
import { getExtractionQueueStats } from "./extraction-guard";
import { memoryGuard, startMemoryMonitor } from "./memory-guard";
import { serveStatic } from "./static";
import { createServer } from "http";
import { dbAvailable, dbUnavailableReason, pool } from "./db";
import { recordSecurityEvent } from "./security-monitoring";
import { authRateLimiter, aiRateLimiter, globalApiRateLimiter, crawlerVerificationMiddleware } from "./middleware/rate-limiter";
import { resolveRequestIp } from "./replit_integrations/auth/ip";

const app = express();
const httpServer = createServer(app);
app.disable("x-powered-by");
app.set("trust proxy", 1);
app.use(memoryGuard.middleware);
startMemoryMonitor(() => ({ uploads: getUploadQueueStats(), extraction: getExtractionQueueStats() }));

declare module "http" {
  interface IncomingMessage {
    rawBody: unknown;
  }
}

app.use(
  express.json({
    limit: "10mb",
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    },
  }),
);

app.use(express.urlencoded({ extended: false, limit: "10mb" }));

// Decline declared bulk crawlers before session or judgment budget queries.
app.use((req, res, next) => {
  if (["GET", "HEAD"].includes(req.method) && blockBulkCrawl(req.path, req.get("user-agent") || "")) {
    return res.status(403).set("Cache-Control", "no-store").end();
  }
  next();
});
app.use(crawlerVerificationMiddleware);

app.use((req, res, next) => {
  if (process.env.NODE_ENV !== "production" || process.env.DISABLE_HTTPS_REDIRECT === "true") return next();

  const forwardedProto = String(req.headers["x-forwarded-proto"] || "")
    .split(",")[0]
    .trim()
    .toLowerCase();
  const isHttps = req.secure || forwardedProto === "https";

  if (isHttps) return next();
  if (req.path.startsWith("/health")) return next();

  const host = req.get("host");
  if (!host) return next();
  return res.redirect(308, `https://${host}${req.originalUrl}`);
});

// Redirect non-www to www in production — fixes Google's
// "Duplicate, Google chose different canonical than user" warning.
// Canonical is www.alwakeelo.com (matches sitemap, canonical tags, OG tags).
app.use((req, res, next) => {
  if (process.env.NODE_ENV !== "production") return next();

  const forwardedHost = String(req.headers["x-forwarded-host"] || "").split(",")[0]?.trim();
  const host = (forwardedHost || req.get("host") || "").toLowerCase();
  // Only redirect the apex domain to www — skip if already www or other subdomain
  if (host === "alwakeelo.com") {
    return res.redirect(301, `https://www.alwakeelo.com${req.originalUrl}`);
  }
  return next();
});

const SAFE_HTTP_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

// Word Add-in origins allowed for cross-origin API access
const WORD_ADDIN_ORIGINS = new Set([
  "https://localhost:3000",      // Local development
  "https://addin.alwakeelo.com", // Production add-in hosting
]);

// CORS middleware for Word Add-in cross-origin requests
app.use((req, res, next) => {
  const origin = req.get("origin");
  if (origin && WORD_ADDIN_ORIGINS.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
    res.setHeader("Access-Control-Max-Age", "86400");
    if (req.method === "OPTIONS") {
      return res.sendStatus(204);
    }
  }
  return next();
});

function isSameOriginRequest(req: Request): boolean {
  const host = req.get("host");
  if (!host) return false;

  const expectedOrigin = `${req.protocol}://${host}`;
  const origin = req.get("origin");
  if (origin) {
    // Allow same-origin OR whitelisted Word Add-in origins
    return origin === expectedOrigin || WORD_ADDIN_ORIGINS.has(origin);
  }

  const referer = req.get("referer");
  if (!referer) {
    // Non-browser clients often omit Origin/Referer. Keep API compatibility.
    return true;
  }

  try {
    const refererOrigin = new URL(referer).origin;
    return refererOrigin === expectedOrigin || WORD_ADDIN_ORIGINS.has(refererOrigin);
  } catch {
    return false;
  }
}

function buildContentSecurityPolicy(isProduction: boolean, upgradeInsecureRequests: boolean): string {
  const directives: string[] = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data: https://fonts.gstatic.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com",
    "worker-src 'self' blob:",
    "form-action 'self'",
  ];

  if (isProduction) {
    directives.push("script-src 'self' 'unsafe-inline' 'unsafe-eval' https://accounts.google.com https://pagead2.googlesyndication.com https://news.google.com");
    directives.push("connect-src 'self' https://fonts.googleapis.com https://fonts.gstatic.com https://accounts.google.com https://oauth2.googleapis.com https://pagead2.googlesyndication.com");
    directives.push("frame-src 'self' https://accounts.google.com https://googleads.g.doubleclick.net");
    if (upgradeInsecureRequests) directives.push("upgrade-insecure-requests");
  } else {
    directives.push("script-src 'self' 'unsafe-inline' 'unsafe-eval' https://accounts.google.com");
    directives.push("connect-src 'self' ws: wss: http: https:");
  }

  return directives.join("; ");
}

function getClientIdentifier(req: Request): string {
  return resolveRequestIp(req);
}

function isRequestAbortedError(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || "").toUpperCase();
  const message = String(err.message || "").toLowerCase();
  return (
    code === "ECONNRESET" ||
    code === "ECONNABORTED" ||
    code === "ERR_STREAM_PREMATURE_CLOSE" ||
    message.includes("request aborted") ||
    message.includes("socket hang up")
  );
}

app.use((req, res, next) => {
  const isProduction = process.env.NODE_ENV === "production";
  const isAuthPage = req.path === "/auth";
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(self), geolocation=()");
  // Google Identity Services popup flow can fail with strict same-origin COOP.
  // Allow popups on auth page while keeping stricter policy elsewhere.
  res.setHeader("Cross-Origin-Opener-Policy", isAuthPage ? "same-origin-allow-popups" : "same-origin");
  res.setHeader("Cross-Origin-Resource-Policy", "same-site");
  res.setHeader("X-Permitted-Cross-Domain-Policies", "none");
  res.setHeader("Origin-Agent-Cluster", "?1");
  // Local SSH previews use HTTP. WebKit otherwise upgrades the app's own
  // scripts to HTTPS on the HTTP-only tunnel and leaves the loader onscreen.
  const loopback = ["localhost", "127.0.0.1", "::1", "[::1]"].includes(req.hostname);
  res.setHeader("Content-Security-Policy", buildContentSecurityPolicy(isProduction, !loopback));

  if (isProduction) {
    const forwardedProto = req.get("x-forwarded-proto")?.split(",")[0]?.trim();
    const isHttps = req.secure || forwardedProto === "https";
    if (isHttps) {
      res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    }
  }

  const isUnsafeMethod = !SAFE_HTTP_METHODS.has(req.method.toUpperCase());
  const isWebhook = req.path === "/api/safepay/webhook";
  
  if (req.path.startsWith("/api") && isUnsafeMethod && !isWebhook && !isSameOriginRequest(req)) {
    recordSecurityEvent("csrf_block", getClientIdentifier(req), {
      method: req.method,
      path: req.path,
      origin: req.get("origin") || null,
      referer: req.get("referer") || null,
    });
    return res.status(403).json({ message: "Cross-site request blocked." });
  }

  return next();
});

export function log(message: string, source = "express") {
  const formattedTime = new Date().toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });

  console.log(`${formattedTime} [${source}] ${message}`);
}

app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;
  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api")) {
      // /api/mcp/<token> carries an API key in the path; never write it to logs.
      const safePath = path.replace(/^(\/api\/mcp\/)aw_live_[A-Za-z0-9]+/, "$1[redacted]");
      log(`${req.method} ${safePath} ${res.statusCode} in ${duration}ms`);
    }
  });

  next();
});

(async () => {
  const { isPdfOcrAvailable } = await import("./ocr");
  const { isCloudPdfOcrAvailable, getCloudPdfOcrProviderName } = await import("./cloud-ocr");
  const localOcrEnabled = await isPdfOcrAvailable();
  const cloudOcrEnabled = isCloudPdfOcrAvailable();
  const cloudProvider = getCloudPdfOcrProviderName();
  console.log(
    `[Startup] PDF OCR local=${localOcrEnabled ? "enabled" : "disabled"} (requires tesseract + pdftoppm), cloud=${cloudOcrEnabled ? `enabled(${cloudProvider})` : "disabled"}.`,
  );

  if (dbAvailable && process.env.AW_STAGING !== "1") {
    // Wrap DB startup tasks in a timeout to prevent port-binding failures on Render.
    // If any migration/seed hangs, the server still starts with degraded DB features.
    const DB_STARTUP_TIMEOUT_MS = 120_000; // 2 minutes
    const dbStartupPromise = (async () => {
      const { ensureSearchIndexes, getTextProvenance } = await import("./storage");
      // Load the judgment-provenance sets now so the first chat search doesn't pay for it.
      getTextProvenance([]).catch((err) => console.warn("[TextIntegrity] warm-up failed:", err?.message || err));
      await ensureSearchIndexes();

      const { initializeSecurityGovernance } = await import("./security-governance");
      await initializeSecurityGovernance();

      const { seedAdminUser } = await import("./seed-admin");
      await seedAdminUser();

      // Ensure ai_output_log table exists (drizzle-kit push may not run in Docker)
      try {
        await pool.query(`
          CREATE TABLE IF NOT EXISTS ai_output_log (
            id SERIAL PRIMARY KEY,
            user_id VARCHAR NOT NULL REFERENCES users(id),
            feature TEXT NOT NULL,
            model TEXT NOT NULL,
            input_snippet TEXT NOT NULL,
            output_snippet TEXT NOT NULL,
            output_length INTEGER NOT NULL DEFAULT 0,
            quality_score INTEGER NOT NULL DEFAULT 0,
            quality_flags TEXT[] NOT NULL DEFAULT '{}',
            user_query TEXT NOT NULL DEFAULT '',
            response_time_ms INTEGER NOT NULL DEFAULT 0,
            created_at TIMESTAMP DEFAULT NOW()
          )
        `);
        // Ensure columns exist for tables created before user_query/response_time_ms were added
        await pool.query(`ALTER TABLE ai_output_log ADD COLUMN IF NOT EXISTS user_query TEXT NOT NULL DEFAULT ''`).catch(() => {});
        await pool.query(`ALTER TABLE ai_output_log ADD COLUMN IF NOT EXISTS response_time_ms INTEGER NOT NULL DEFAULT 0`).catch(() => {});
        await pool.query(`ALTER TABLE ai_output_log ADD COLUMN IF NOT EXISTS quality_assessment jsonb`);
        await pool.query(`ALTER TABLE ai_output_log ALTER COLUMN quality_score SET DEFAULT 0`);
        console.log("[Startup] ai_output_log table ready.");
      } catch (err: any) {
        console.warn("[Startup] Could not ensure ai_output_log table:", err?.message);
      }

      console.log("[Startup] All DB startup tasks completed.");
    })();

    const dbStartupTimeout = new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        console.error(`[Startup] DB startup tasks did not complete within ${DB_STARTUP_TIMEOUT_MS / 1000}s — continuing server startup without full DB initialization.`);
        resolve();
      }, DB_STARTUP_TIMEOUT_MS);
      // Don't hold the process open for the timeout alone
      if (timer.unref) timer.unref();
      dbStartupPromise.then(() => {
        clearTimeout(timer);
        resolve();
      });
    });

    await Promise.race([dbStartupPromise, dbStartupTimeout]).catch((err) => {
      console.error("[Startup] DB startup tasks failed:", err);
    });
  } else {
    console.warn(`[Startup] Skipping DB startup tasks. ${dbUnavailableReason || ""}`.trim());
  }

  // Apply rate limiters to protect API routes before registering route handlers
  app.use("/api/auth", authRateLimiter);
  app.use("/api/ai", aiRateLimiter);
  app.use("/api/apex", aiRateLimiter);
  app.use("/api", globalApiRateLimiter);


  const originalPdfRoutes = ["/api/public/judgments/:id/pdf", "/api/judgments/:id/pdf"];
  app.get(originalPdfRoutes, async (req, res, next) => {
    const id = req.params.id;
    if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) return next();
    try {
      const { rows } = await pool.query(
        `SELECT o.sha oracle_sha, f.sha desktop_sha
          FROM judgments j
          LEFT JOIN oracle_delivery o ON o.judgment_id=j.id
          LEFT JOIN desktop_pdf_files f ON f.judgment_id=j.id
          WHERE j.id=$1 AND j.is_active AND j.text_status='own'`, [id],
      );
      const row = rows[0];
      if (!row) return next();
      const choices = [
        [row.oracle_sha, "/originals/oracle/pdf"],
        [row.desktop_sha, "/originals/r2"],
      ];
      for (const [sha, folder] of choices) {
        if (typeof sha !== "string" || !/^[0-9a-f]{64}$/.test(sha)) continue;
        const file = path.join(folder, sha + ".pdf");
        if (!fs.existsSync(file)) continue;
        res.setHeader("X-Frame-Options", "SAMEORIGIN");
        res.setHeader("Content-Security-Policy", "frame-ancestors 'self'");
        res.setHeader("Content-Disposition", `inline; filename="judgment-${id}.pdf"`);
        res.setHeader("Cache-Control", "private, max-age=300");
        return res.type("application/pdf").sendFile(file, { cacheControl: false });
      }
      return next();
    } catch {
      return next();
    }
  });

  await registerRoutes(httpServer, app);

  // Start diary email scheduler (daily/weekly digests)
  if (dbAvailable && process.env.AW_STAGING !== "1") {
    try {
      const { startDiaryEmailScheduler } = await import("./diary-mailer");
      startDiaryEmailScheduler();
    } catch (err: any) {
      console.warn("[Startup] Could not start diary email scheduler:", err?.message);
    }
  }

  app.get("/health", (_req, res) => {
    // Render injects RENDER_GIT_COMMIT at build time. Without it there is no way
    // to tell from outside which commit is actually serving traffic.
    res.json({
      ok: true,
      commit: process.env.RENDER_GIT_COMMIT || null,
      branch: process.env.RENDER_GIT_BRANCH || null,
      startedAt: new Date(Date.now() - Math.round(process.uptime() * 1000)).toISOString(),
    });
  });

  app.get("/health/ocr", async (_req, res) => {
    const { isPdfOcrAvailable } = await import("./ocr");
    const { isCloudPdfOcrAvailable, getCloudPdfOcrProviderName } = await import("./cloud-ocr");
    const localEnabled = await isPdfOcrAvailable();
    const cloudEnabled = isCloudPdfOcrAvailable();
    const cloudProvider = getCloudPdfOcrProviderName();
    const enabled = localEnabled || cloudEnabled;
    res.status(enabled ? 200 : 503).json({
      ok: enabled,
      local: {
        ok: localEnabled,
        dependencies: {
          tesseract: "required",
          pdftoppm: "required",
        },
      },
      cloud: {
        ok: cloudEnabled,
        provider: cloudProvider,
        apiKey: cloudEnabled ? "configured" : "missing",
      },
    });
  });

  app.get("/health/db", async (_req, res) => {
    const rawUrl = process.env.DATABASE_URL;
    const pgHost = (process.env.PGHOST || "").trim() || null;
    let host: string | null = null;
    let configured = false;

    if (rawUrl && rawUrl.trim()) {
      configured = true;
      try {
        host = new URL(rawUrl).hostname || null;
      } catch {
        host = null;
      }
    }

    if (!pool) {
      return res.status(503).json({
        ok: false,
        configured,
        host,
        pgHost,
        reason: dbUnavailableReason || "Database pool is not initialized.",
      });
    }

    try {
      await pool.query("select 1");
      return res.json({
        ok: true,
        configured,
        host,
        pgHost,
      });
    } catch (err: any) {
      return res.status(503).json({
        ok: false,
        configured,
        host,
        pgHost,
        reason: err?.message || "Database connectivity check failed.",
      });
    }
  });

  app.use("/api", (_req, res) => {
    return res.status(404).json({ message: "API route not found." });
  });

  app.use((err: any, req: Request, res: Response, next: NextFunction) => {
    if (isRequestAbortedError(err) || req.aborted) {
      console.warn(
        `[Request Aborted] ${req.method} ${req.path} :: ${err?.message || "Client disconnected before request completed"}`,
      );
      if (res.headersSent) {
        return next(err);
      }
      return res.status(499).json({ message: "Request was aborted before completion." });
    }

    if (err?.code === "LIMIT_FILE_SIZE") {
      if (res.headersSent) return next(err);
      return res.status(413).json({ message: "Uploaded file exceeds server file-size limit." });
    }
    if (err?.code === "LIMIT_FILE_COUNT" || err?.code === "LIMIT_UNEXPECTED_FILE") {
      if (res.headersSent) return next(err);
      return res.status(400).json({ message: "Too many files were uploaded in one request." });
    }
    if (err instanceof SyntaxError && err && "body" in err) {
      if (res.headersSent) return next(err);
      return res.status(400).json({ message: "Malformed JSON payload." });
    }

    const status = err.status || err.statusCode || 500;
    const message = status >= 500
      ? "Internal Server Error"
      : (typeof err?.message === "string" && err.message.trim() ? err.message : "Request failed");

    console.error("Internal Server Error:", err);

    if (res.headersSent) {
      return next(err);
    }

    return res.status(status).json({ message });
  });

  // importantly only setup vite in development and after
  // setting up all the other routes so the catch-all route
  // doesn't interfere with the other routes
  if (process.env.NODE_ENV === "production") {
    serveStatic(app);
  } else {
    const wordAddinDistPath = path.resolve(process.cwd(), "word-addin/dist");
    if (fs.existsSync(wordAddinDistPath)) {
      console.log(`[Dev] Serving MS Word Add-in static files at /word-addin from ${wordAddinDistPath}`);
      app.use("/word-addin", express.static(wordAddinDistPath));
    }
    const { setupVite } = await import("./vite");
    await setupVite(httpServer, app);
  }

  // Serve API + client on the configured port. In local/dev, gracefully
  // fall back if 5000 is already occupied by another process.
  const preferredPort = parseInt(process.env.PORT || "5000", 10);
  const fallbackPort = parseInt(process.env.DEV_PORT_FALLBACK || "5001", 10);
  const host = "0.0.0.0";
  const allowPortFallback = process.env.NODE_ENV !== "production";
  let reportedListening = false;

  const startServer = (port: number) => {
    httpServer.once("error", (err: any) => {
      if (
        allowPortFallback &&
        err?.code === "EADDRINUSE" &&
        port === preferredPort &&
        fallbackPort !== preferredPort
      ) {
        console.warn(`[Startup] Port ${preferredPort} is busy. Retrying on ${fallbackPort}.`);
        startServer(fallbackPort);
        return;
      }

      console.error("[Startup] Failed to bind HTTP server:", err);
      process.exit(1);
    });

    httpServer.listen(port, host, () => {
      if (reportedListening) return;
      reportedListening = true;
      const addr = httpServer.address();
      const boundPort = typeof addr === "object" && addr ? addr.port : port;
      log(`serving on port ${boundPort}`);
      if (boundPort !== preferredPort) {
        log(`PORT fallback active. Set PORT=${boundPort} to make this explicit.`, "startup");
      }

      // Start background payment reconciler
      import("./safepay").then(({ startSafepayReconcilerWorker }) => {
        startSafepayReconcilerWorker();
      }).catch(err => {
        console.error("[Startup] Failed to initialize Safepay reconciler:", err);
      });

      // Start background crawler IP range auto-refresh
      import("./middleware/crawler-verifier").then(({ startOpenAiRangeAutoRefresh, refreshOpenAiIpRanges }) => {
        startOpenAiRangeAutoRefresh();
        refreshOpenAiIpRanges().catch(() => {});
      }).catch(err => {
        console.error("[Startup] Failed to initialize OpenAI crawler IP range auto-refresh:", err);
      });
    });
  };

  startServer(preferredPort);
})();
