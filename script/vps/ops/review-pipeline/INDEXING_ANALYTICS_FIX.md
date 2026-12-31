# Search Console and Coolify analytics repair — 2026-12-31

Release: `bf8d0e604911a6d13aad8b8604c973e2919709d3`.

## Coolify

The Alwakeelo service Analytics view showed zero requests although proxy access logs were populated. Sentinel parses the resource key from the Traefik router name; the hand-managed `aw-production-http` / `aw-production-https` names were not attributable.

Changed only the two router keys to `http-0-scfdaa58imlxgnhubnkxfier-web` and `https-0-scfdaa58imlxgnhubnkxfier-web`, both live and in `script/vps/production-router.yaml`. All services, middleware, TLS and host rules remain identical. Traefik hot-reloaded; no application restart needed for this repair. Backup: `/data/coolify/proxy/dynamic/aw-production.pre-analytics-20261231T160930Z.backup`.

Verified public HTTP 200, apex canonical redirect 301, corrected router in access logs, resource key in Sentinel SQLite, and the actual Coolify Analytics UI showing 271 requests / 249 unique visitors / 2.4 MB, including Googlebot, after previously showing zero. Historical dropped traffic was not replayed; counters begin from the repair.

## Indexing

Search Console's 5xx issue already has validation started 2026-12-31. The overview/table can still show old counts and “Not Started”; the issue detail confirms the current validation.

Checked all ten visible noindex examples: six now redirect permanently to indexable canonical readers, four correctly return 410 for unavailable legacy records. Do not expose unavailable or held records to clear this report.

A Google live test of `/judgment/current/38f8a323-8d25-4451-a6a4-74e60b4141f1` found a real rendering discrepancy: initial HTML was verified/indexable, but the supplementary public API changed the rendered title to “Judgment identity unverified” and added noindex. The detail loader applied `cleanCaseTitle` before identity validation, truncating the real respondent “The Justice of Peace (West), Islamabad, etc”.

Fix: the shared detail loader preserves `row.title` verbatim for downstream source verification. This reaches the public API, authenticated readers and account MCP. The source identity checker and all hold/conflict protections remain in force. Regression test asserts the real party title survives the loader and that title cleanup is never invoked there. Updated its pending-citation mock for the current loader.

Thirty focused tests passed in an isolated network-disabled container using existing application dependencies: detail egress, source identity and public SEO. No dependencies added or database rows altered.

Six historical soft-404 examples return 200 today: four canonical judgment redirects plus citation search and the 1961 browse directory. Google rendering and revalidation follow deployment.

## Final live verification

Deployed release `bf8d0e604911a6d13aad8b8604c973e2919709d3`; app healthy, deployment health passed, Coolify reports no pending configuration. The failing public API now returns the exact original case title, `textIntegrity: own`, no warning, and 795 words.

Google Search Console live test after deployment (2026-12-31 21:17 account display time): **URL is available to Google / Page can be indexed**. Before deployment the same live test reported noindex. Requested indexing; Google confirmed the URL was added to its priority crawl queue.

Started new noindex validation: 32,377 pending, 0 failed at initiation, started 2026-12-31. Started soft-404 validation: 1,276 affected, started 2026-12-31. Existing 5xx validation remains started (7,865 historical affected). These are pending Google checks, not evidence that every historical exclusion has cleared. Crawled-currently-not-indexed (127,896) remains a Google indexing decision; no claim of guaranteed inclusion.

Recent sampled proxy log statuses had no 5xx; Google's 66.249 network requests included 48 HTTP 200, 26 redirects and one correctly unavailable HTTP 410. This is a bounded current sample, not a historical uptime claim.

Limits: no full-corpus rendered browser crawl; historical analytics cannot be recovered from dropped aggregate records without replay, which was deliberately skipped. Unavailable and unverified records remain excluded. Google determines recrawl timing and final indexing.
