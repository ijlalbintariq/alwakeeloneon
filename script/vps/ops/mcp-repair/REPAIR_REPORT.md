# Claude MCP and saved research repair — 2026-12-31

## Root causes and deployed behavior

- Account MCP `search_case_law` uses OpenRouter tool-model intent/relevance review (default `openai/gpt-4o-mini`), not Gemini. Reproduced the error: a genuine 289/330-character evidence quote violated the 200-character response schema and rejected the whole search. Evidence is now bounded to 200 characters and still required to match the supplied source excerpt. Small five-record review batches preserve complete-index validation. Sanitized diagnostics identify provider/JSON/schema/selection failures.
- Keyword retrieval missed an old named case among newer cases sharing the same name. Preserve raw named requests, rank their subject against bounded source text, preserve named candidate ordering, and send subject-focused original-text excerpts to the reviewer rather than the first generic headnote. The reported Ghulam Murtaza keyword query returned UUID `f425a40b-dcf5-5d71-bae3-98894c9858fd` in a full-pipeline predeployment check (~6.4s).
- Existing RAG startup tried DDL as the restricted app role. A migrated corpus now takes a read-only readiness check; failed initialization is not cached as successful. No schema-create permission was granted.
- Retrieve enough candidates before duplicate/verification filtering; apply the requested result limit afterward. Do not fill missing slots with unrelated cases.
- Verified parallel report headers in the same court now group graph records at the case level. Original IDs and evidence remain. Asmat Parveen's 9 incoming stored records become 7 cases, collapsing the 3 Qari Atta Ullah records into one node with `recordIds`.
- Exact statute lookups must match the requested Act as well as the section. CrPC/PPC and Companies provisions sharing section 497 must not substitute for each other.

## Statutory source repair

Quarantined 212 malformed entries with complete row/vector/document snapshots in `statute_quality_quarantine`: 7 unsupported/inaccurate abbreviated CrPC bail entries (7083–7089), and 205 PPC contents fragments incorrectly labelled `Order ... Rule ...` (including 8405). Original-text CrPC 4030–4036 and PPC provisions 3439–3446 remain. Stored vectors for the bad rows were removed from retrieval; no user documents were touched. Two constraints prevent reimporting the verified malformed patterns.

Both quarantine dry-run and restoration test passed; the restoration test rolled back, so faulty material stays excluded. Preserve IDs rather than relabelling a different provision as 497A.

Source comparison: official Pakistan Code CrPC PDF (edition last amended 2017-02-16), pp.174–176:
https://pakistancode.gov.pk/pdffiles/administrator7db1e56f0f1d39a6e67573ec6b0944e2(1).pdf
This is an archived-source comparison, not a claim of current provincial law coverage.

Ghulam Murtaza's original OCR text was not rewritten. Known chart/Act-numeral transcription problems now produce an explicit source warning. The tool continues to identify its PDF as generated from database text, not an original scan. Missing digits require the original report.

## Existing paid outputs were disconnected

The case-note job already held 228,252 draft notes and 127 source-review holds (230,425 attempts, accounted USD25.585051828). The Web app previously read only `judgments.ai_summary`, containing 5 entries. The paid drafts were in `/opt/alwakeelo/case-note-job/drafts.sqlite3`.

The separate $10 lifetime audit is complete: 55,398 analyzed proposals and 1,756 held; 57,224 attempts, accounted USD5.032149993. “Analyzed” is not “human approved” or “applied to production treatment labels.” The original ledgers were not reset or spent again. The approximate USD40 payment cannot be reconciled from worker ledgers alone.

Imported 228,379 source-bound note states and 57,154 audit states into private app tables `judgment_saved_notes`, `citation_audit_proposals`, and `research_job_status`. The source SQLite stores remain intact. `alwakeelo-saved-research.timer` mirrors completed outputs every 15 minutes; the script has no model or network-provider calls. Its last service result passed.

The authenticated reader and graph now read saved drafts/proposals. The graph has a **Saved AI note & citation audit — no new AI charge** panel for the current/selected case. It shows the outcome, proposed ratio, source quotes, review flags, audit proposals and ledger status. Account MCP `get_judgment` and `get_precedent_graph` include the same saved research. Notes require the current full-text SHA256 and confirmed current identity. Held or changed-source notes are not silently reused.

Summary opening/reload defaults to saved data and makes no AI request. Missing saved notes return an honest unavailable result; explicit generation is a separate opt-in request parameter. The reader no longer auto-buys another summary.

Automatic approval review rejected granting these drafts to the public shared MCP role. The implementation was narrowed to the existing authenticated app role; checked that `desktop_shared_reader` has no SELECT privilege on either paid-output table. Public shared MCP received only existing-public graph grouping and source warnings. No new access approval is required for the completed private integration.

## Verification

- 69 focused source, retrieval, MCP, React panel and source-binding tests passed; a further 27 focused checks passed after the exact-statute correction (overlapping tests).
- Production build passed; existing deployment health/rollback workflow used; app healthy, no pending Coolify configuration.
- Real HTTPS account MCP SDK checks, using supplied credential without logging it: exact Ghulam lookup 63ms, Asmat lookup 38ms; graph 82ms returned 9 records / 7 cases / 2 collapsed, saved note and audit proposal; full judgment returned the generated-PDF/source warning and saved paid note. Final verification after the statute correction is recorded separately.
- Real shared MCP graph returned 7 incoming cases and 2 collapsed; source warning present. Public paid-draft access remained denied.
- Final checks use exact citations/sections and existing saved outputs only; no further paid generation/audit run was started after the user's limited-quota instruction.
- Live visual browser verification unavailable in this chat; React DOM regression and production bundle checks passed. Refresh the app after deployment; reconnect Claude if its old MCP session expires during restart.

## Final deployed receipts

Web runtime: `8a5778cc237f8db6742a5490a829ed588ac46682` (later source commit contains documentation only). Health passed; Coolify configurationPending=false. Shared MCP source: Installer `70dab7a`.

Final real account MCP: Ghulam exact lookup 77ms; Asmat 29ms; graph100ms (9 records /7 cases /2 collapsed, saved note+audit proposal); CrPC49771ms returns **only original provision4031**; full judgment60ms returns saved bulk draft and explicit OCR/generated-PDF warning. No paid inference in this check. Public shared MCP independently verified original CrPC4031 and the7-case graph.

Final sanitized account evidence: `mcp-account-verification-final.json`. Temporary test credential copies were removed; the user's original key was not changed. SQLite worker ledgers remain summary25.585051828 and audit5.032149993. The public role still has no read grant on the paid-output tables.
