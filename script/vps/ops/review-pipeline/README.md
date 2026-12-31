# Alwakeelo public library and publication system

Verified on 31 December 2026. This describes the running system, its source,
and the remaining evidence holds. It does not certify the legal validity of a case.

## What each client uses

| Surface | Data and connection |
|---|---|
| Website judgment readers and Google sitemaps | VPS PostgreSQL; permanent readers at `https://www.alwakeelo.com/judgment/current/<VPS UUID>` |
| Account Web MCP | Existing authenticated `https://www.alwakeelo.com/api/mcp`; the account's authorized Web services |
| Public hosted/cloud MCP | **https://www.alwakeelo.com/desktop-mcp**; the VPS public legal views, 11 tools, shared 2,500 valid tool calls per UTC day |
| Installed Desktop MCP | Its downloaded, signed library: local LanceDB vectors, SQLite text/metadata and physical originals |
| Codex public connection | `alwakeelo_cloud` is saved with the VPS endpoint; restart Codex and open a new local chat to load it. Existing local connections remain separate |
| Legacy development MCP on this Mac | `run_legal_mcp.sh`, Mac PostgreSQL and the development report archive. This is a separate archive; it does not automatically become the installed Desktop snapshot |
| Private review and Coolify | Existing private review service and Tailscale Coolify. Neither is a public MCP database |

The authenticated Cloudflare Worker inventory was checked again: **no MCP
worker exists**. Remaining Workers are `alwakeelo-downloads`, `alwakeelo-ingest`,
`alwakeelo-lhc`, `alwakeelo-reports`, and `alwakeelo-team`. Files/R2 delivery and
other research services are separate from the retired MCP Worker. Do not
redeploy the historical MCP proxy configuration.

## How a new judgment propagates

```mermaid
flowchart TD
    A[Official source and exact approved revision] --> B[VPS source identity check]
    B -->|Unconfirmed| H[Held for source review]
    B -->|Confirmed| C[Canonical VPS judgment and original source archive]
    C --> E[Local BGE-M3 embeddings]
    C --> W[Website and authenticated Web MCP]
    E --> M[Public hosted MCP]
    C --> S[Eligible sitemap reader]
    S --> G[Google crawl and indexing decision]
    E --> X[Verified public source and vector bundle]
    X --> O[Oracle signs the Desktop release]
    O --> F[Immutable assets then signed update feed]
    F --> D[Device installs library update]
    D --> L[Local Desktop MCP]
```

Oracle approvals are imported independently of Desktop signing. The importer
checks the actual court body and exact approved revision; dashboard approval
alone cannot override missing source identity. It retains the original PDF or
court HTML and unchanged source text. New imports explicitly receive the
verified `own` status only after the source check.

The publication receipt at
`/api/public/judgment-publication/<PDF SHA-256>/<revision>` reports whether that
exact revision is ready for the website, hosted MCP and local embeddings.
It says `sitemap_eligible`, never “Google indexed.” A held or missing revision
keeps Desktop publication queued. Retries back off per revision so one held
case cannot block later cases.

The embedding endpoint accepts only passages belonging to that verified public
source revision. It uses the VPS's local BGE-M3 encoder, with no paid-provider
fallback. Completed vectors are checkpointed for retries.

Future judgment inserts and source/identity/PDF changes enter
`source_publication_outbox`, including direct Web intake. Unchanged writes do
not enqueue revisions. This trigger does **not** approve sources or publish raw
uploads. Normal source approval and indexing must complete before the exporter
can release a record. The unchanged historical corpus is not enqueued by
installing the trigger.

The exporter checks identity again, confirms vector passages occur in the
original, checks the local model/dimensions/norm, and writes immutable,
hash-named public bundles. Body and metadata/PDF changes create a new revision.
Inactive or withdrawn candidates leave the current export index. Originals and
earlier immutable objects remain preserved.

Oracle reuses its existing signing key, publisher database, release lock,
pending journal and atomic activation. It adds source text and existing vectors
to the signed Desktop feed. The key was not moved to the Mac or main VPS.
An oversized manifest is rejected **before** replacing the current working feed;
public release assets need compaction before the 2 MiB client limit is reached.

Desktop records carry a signed mapping from their local ID to the Web ID and
URL. Desktop never assumes the two UUID namespaces are interchangeable. The
new Desktop reader resolves fresh citations from the installed snapshot and
accepts current Web URLs through those verified mappings. Desktop auxiliary judge/graph indexes remain coverage-limited; the hosted MCP
and website use the live VPS graph. Older archives use
a court-aware citation resolver when evidence supports it; ambiguous references
remain unresolved.

## URLs and Google

| Material | Permanent reference |
|---|---|
| Current public judgment | `/judgment/current/<VPS UUID>` |
| Old Neon judgment ID | `/judgment/<old UUID>` → verified same-case redirect; unconfirmed entries return 410 |
| Citation resolver | `/judgment/<encoded court-qualified citation>`; ambiguous matches are not guessed |
| Statutory catalogue provision | `/statute/current/<provision ID>`; MCP reference `statute:<ID>` |
| Original full Act/document | `/statute-view/<original ID>`; MCP reference `statute-document:<ID>` |

Moving PostgreSQL from Neon to the VPS did not require a new public domain or
Google property. The important changes were stable reader IDs, verified old-ID
redirects, canonical tags and sitemaps generated from the current VPS data.
No Neon/Render hostnames were found in the checked sitemap locations or sampled
reader metadata.

The main sitemap includes separate judgment, statutory-provision and full-Act
maps. Reader and MCP eligibility filters agree; short/incomplete catalogue
records do not receive invented working URLs. **5,906 original statute
documents and 466 file metadata records were restored with their original IDs.**

Live verification: **36/36 sitemaps returned 200**; 329,977 entries, 321,063
unique URLs. **46/46 sampled pages returned 200**, with matching canonicals and
no unexpected noindex tags. A real MCP statute reference opened its matching
public reader; the original full Act reference also returned its restored text.

Search Console reported the main sitemap as **Success**, last read
**31 December**, with **300,377 discovered pages**. Its indexing report was
last updated 28 December: 19,727 indexed, 211,644 excluded, including 7,865
historical server errors. Three current examples now resolve to working
readers. **Google validation was started on 31 December.** Google determines
when validation finishes and which eligible pages are indexed.

## Recovery and remaining review

The original 13,946 unmatched URLs were assessed against retained source text,
current canonical records and verified parallel citations. Recoveries included
148 improved identity matches, 205 missing reported originals, 251 native court
originals, and one additional unique original-text match: **605 repaired links**.
The map now has **222,408 verified** and **13,341 unavailable** entries.

Native originals use their actual court/docket identity. Provisional scraper
identifiers were not promoted into reported citations. Missing decision dates
stay null; explicitly printed docket years are labelled as such in the evidence.
Of 426 prepared native candidates, 128 failed completeness checks and 47 had
existing-ID conflicts. Existing dockets, conflicting originals and ambiguous
matches were retained for review rather than merged automatically.

The citation/judge audit has **55,398 analyzed proposals and 1,756 held**.
308 exact-quotation repairs were applied to audit proposals; treatment labels
and judge identities were not automatically approved. The job is complete;
the ledger remains **$5.032149993 of the $10 cap**, across 57,224 attempts.
No new paid AI calls were made for these repairs.

The remaining items need source-specific verification, corrected case mappings
or sufficiently complete originals. They cannot safely be cleared by changing
a status flag. Review files:

- `remaining-link-review.csv`: unverified old links and available heading evidence.
- `remaining-audit-review.csv`: held proposal IDs and their recorded errors.
- `../held-audit-repair/README.md`: audit hold categories and repair provenance.
- `public-check-after.json`: public URL verification results.
- `cloudflare-workers-check.json`: authenticated Worker inventory result.

## Running jobs and source locations

| Host | Job | Purpose |
|---|---|---|
| Main VPS | `alwakeelo-oracle-sync.timer` | Import exact approved Oracle revisions; retain source holds |
| Main VPS | `alwakeelo-scraped-report-embeddings.timer` | All-source, local-only BGE indexing; bounded 80 records per pass, five minutes after completion |
| Main VPS | `alwakeelo-publication-export.timer` | Export up to 20 source/vector bundles per pass, five minutes after completion |
| Oracle | `awpublish.timer` | Approval dispatcher with receipt-aware retries |
| Oracle | `awpublish-vps.timer` | Signed Desktop backfill, two records per bounded pass, three minutes after completion |
| Main VPS | `alwakeelo-legal-index-refresh.service` | Refresh source-supported citation, judge and treatment indexes |
| Main VPS | `aw-desktop-mirror.timer` | Mirror and verify signed public library objects |
| Main VPS | `alwakeelo-url-refresh.timer` | Maintain verified legacy URL mappings |

The Desktop backfill is running; a new signed feed is not the same as an update
already installed on every device. Its first verified release was
`auto-001083`. Check `/var/lib/awpublish/status.json` and the publisher's
`state.sqlite` for current signed checkpoints, and
`/opt/alwakeelo/desktop-mirror/public/vps-publications/index.json` for exports.
Do not reset quota or publisher state to simulate progress.

Web source: `operations/production-cutover/url-recovery-fix`, release branch
`vps-release`. Live Web core: `a4aa4ee081504939db4e82a3d1361886b46eed82`;
later commits preserve the applied host operations and outbox scripts.
Desktop/review/shared-MCP source: `installer/`, with the handoff's previously
uncommitted services preserved and committed. Hosted MCP is a separate container
rebuilt against the current Web core, not a Worker.

Recovery backups and private provenance are under
`/opt/alwakeelo/url-recovery-job/`, schema `url_recovery_backup_20261230`, and
`/opt/alwakeelo/graph-audit-job/hold-repair-20261230/`. Oracle publisher changes
have adjacent backups and the review deployment has a `receipt-before-*`
backup. Restore individual affected records or files; do not overwrite later
business data, the spending ledger or signing state with an old full backup.

## Desktop package status

The Mac **0.8.30 preview** is at
`installer/dist/final/mac-329d8a6bff39e2f83779b601235a049a615855cd/`.
159 unit/integration tests, a minimal fresh Python/certifi bootstrap, packaged
app launch and DMG checksum verification passed. Its receipt explicitly says
`bootstrap_scope: minimal`; stable publication rejects that receipt.

The full model/OCR fresh-install test was not repeated on this Mac with about
3.1 GiB free. The user has only a Mac, so native Windows acceptance remains
pending. **The stable app feed was not replaced.** The live database,
website/MCP deployments and signed library backfill are independent of that
app-package release.
