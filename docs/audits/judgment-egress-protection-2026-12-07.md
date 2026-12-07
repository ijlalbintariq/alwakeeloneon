# Judgment egress protection — 7 December 2026

This patch is based on production `main` at `35f40841`. It contains no Standard AI changes and does not alter chat models, subscription entitlements or billing.

## Request protection

The judgment traffic middleware runs after session initialization and before the affected handlers. It covers judgment searches, citation autocomplete/search, authenticated and public judgment detail/PDF/summary reads, raw judgment text, judgment HTML routes and search-history creation. GET and HEAD requests share counters. Query strings, route aliases, session changes and rotating IP addresses cannot reset an account counter. Claimed crawler user-agent headers and `DISABLE_RATE_LIMITS` do not bypass this protection.

- Browser/app account: 20 requests per minute; 300 per UTC day.
- MCP account: 60 requests per minute; 1,000 per UTC day, shared across its API keys and MCP transports.
- Anonymous IP: 20 requests per minute; 200 per UTC day.
- Additional authenticated-IP ceiling: 120 per minute; 3,000 per UTC day.
- In-flight limits: two per account/anonymous IP and 16 per application process.
- HTTP 429 includes Retry-After; counter failures return 503 instead of permitting unlimited reads.
- Existing account bans are checked before the protected handler runs.

Counters use atomic PostgreSQL upserts in `judgment_request_budgets`, automatically created on first use. They persist across deploys and are shared across instances. The database role needs CREATE TABLE permission for initial setup. No live schema or account was changed while developing this patch. Expired inactive counters are cleaned periodically. Local caches of denied principals avoid repeated counter queries during a blocked storm. These are abuse ceilings, independent of subscription usage quotas.

## MCP and verified crawler follow-up

AI judgment search (`POST /api/ai/search-judgments`) shares the browser budget. REST MCP search/detail/research and JSON-RPC `search_case_law`, `get_judgment`, `legal_research`, and `get_precedent_graph` use a separate 60/minute and 1,000/day account budget. Both MCP transports and all keys for the same owner share that budget. An account may use up to 300 browser requests plus 1,000 MCP requests per day; shared IP and concurrent-request protections still apply. This allowance was increased on 8 December 2026 to accommodate multi-tool research. API-key authentication establishes the account before counting; browser cookies cannot substitute a different principal. MCP initialization and tool listing are not judgment reads. Protected JSON-RPC batches are rejected before dispatch so a single counted request cannot execute several reads. Monthly quotas still apply separately. API key values are not written into rate-limit security-event paths.

On public judgment pages only, verified Googlebot, Bingbot, Applebot and OAI-SearchBot requests retain the 20/minute and concurrency limits but omit the anonymous 200/day ceiling. The exemption requires the crawler-verification result's IP to match Express's trusted client IP. User-Agent strings, a standalone crawler boolean, training-bot identity or a conflicting CF header cannot grant it. Accounts remain capped even if the request comes from a verified crawler address. This improves indexing allowance without creating an unlimited burst bypass.

## Database reads

`getJudgmentDetail` selects the chosen text body once, preserving the existing response fields. It fetches at most 25 outgoing and 25 incoming citation links; `citations.truncated` reports omitted links. Neighbour identity checks use at most 4,000 characters per record, rather than 16,000 for an unlimited number of records. Records whose identity cannot be established remain unlinked; no trust is inferred from a stored verification flag alone.

Hot details are cached for 30 seconds with an 8 MiB accounting ceiling, 128-entry maximum, 512 KiB entry ceiling, and bounded concurrent-load coalescing. Delivery-time identity checks remain in place. Public HTTP responses retain no-store to avoid serving stale identity decisions from an edge cache. Cached citation metadata can remain stale for up to 30 seconds.

## Validation and limits

- 26 targeted unit/navigation tests pass.
- A real temporary local PostgreSQL test passes: 30 concurrent attempts cannot exceed the configured cap, exhausted daily counters survive subsequent invocations, and expired windows reset.
- Typecheck and client/server build pass.
- Three broader tests fail identically on untouched production main: two REST MCP fixture tests and the public-page bench/schema assertion. They were not changed by this patch.
- No paid AI calls, live database writes, user bans, plan downgrades or production deployment were performed.

The reported 93.56 GiB total was not independently reconciled against Neon metrics or backup/export activity. This patch limits the observed scraping pattern and bounds one expensive read path; it cannot eliminate distributed abuse or egress from unrelated jobs. Inspect production 429 rates and Neon egress after deployment before asserting a measured reduction.
