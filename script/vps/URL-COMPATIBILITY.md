# Public judgment URL compatibility

Current VPS links use `/judgment/current/<uuid>`. Historical `/judgment/<uuid>` and `/judgments/<uuid>` use frozen original source identities, never a bare citation match. Confirmed matches redirect permanently; unresolved ones return 410 without substituting another case. The current public JSON/PDF API uses `?current=1`; historical API requests use the same URL map.

`build-public-url-map.py` snapshots original source identities read-only once, saving checkpoints under `/opt/alwakeelo/url-compatibility`, then builds exact-source mappings. `capture-url-headers.py` freezes original headings including retired records. After capture these jobs need no Neon connection. `refine-legacy-urls.ts` requires matching actual report + parties + court, or docket + declared decision date + first party + court. Distinct matching full texts remain ambiguous. Each redirect rechecks the current target text hash and header identity.

`run-url-refine.py` runs the TypeScript matcher in an isolated container without network or credentials, using the existing host migration wrapper `/opt/alwakeelo/ps` for local legal-data reads and transactional URL-map writes. No new login is needed. `grant-url-map-read.py` gives the existing app SELECT on the public map only. Do not promote wrong old citation labels into citation aliases.

Rebuild the shared desktop gateway from the released Web image to align URL helpers. Downloaded local MCPs keep running on the user's own computer; retained old website links use HTTP compatibility handling.

Submit `https://www.alwakeelo.com/sitemap.xml` through Search Console after deployment. Submission does not guarantee indexing or a completion date. Current catalog and curated historical sitemap lists publish only identity-checked canonical URLs.

The daily `alwakeelo-url-refresh.timer` refreshes source fingerprints and retries unresolved historical links against local VPS data at 03:40 UTC. It uses released application code, a host lock, transactional batches and no paid AI calls. Changed target text invalidates old proof until rechecked.
