# Source retrieval repair

Read-only account MCP case search uses `retrieveLibraryCaseLaw` with deterministic query classification and the existing bounded relevance review. Review failure returns explicit unreviewed source leads rather than breaking search. It combines catalog and local BGE-M3 candidates, gives each judgment one vote per channel, and validates current source identity before limiting results. Exact report citations resolve uniquely without semantic near matches. Drafting and generated legal answers retain their existing relevance gates.

The BGE app search retains catalog filters and pagination. An unfiltered first-page query with no catalog matches can use verified local semantic candidates. Unicode queries retain their letters; punctuation cannot turn into a latest-case browse. Verified unreported documents retain blank reporter citations and their UUIDs. The client no longer discards these documents or merges distinct same-citation records.

Apply `vector-discovery.sql` with the owner PostgreSQL wrapper after backing up `pg_get_functiondef('desktop_shared.vector_hits(halfvec)'::regprocedure)` and its grants. It changes only the existing public-source vector function and execution privileges. No judgment rows or embeddings change. Keep `desktop_shared_reader` unable to read private tables or raw RAG views. Production backup: `/opt/alwakeelo/vector-discovery-before.sql`.

The function selects up to 30 distinct public active source-own judgments from 80 nearest chunks, with `hnsw.ef_search=150`. Web can execute the function but public MCP retains its restricted role. Discovery encoder requests abort after five seconds; keyword candidates remain usable if the encoder fails. Other embedding callers retain their existing timeout.

Checks: `library-source-search.test.ts`, `judgment-search-client.test.ts`, `bge-discovery-timeout.test.ts`, `mcp-case-law-handlers.test.ts`, plus existing drafting citation gates, legacy envelope, citing-case pagination and saved-research tests. `retrieval-integrity-readonly.ts` requires a read-only live database connection and local BGE provider; it checks exact/named queries, two fresh unreported imports, year/punctuation/Urdu behavior, and unchanged research spending.

Unconfirmed imported source identities remain held. Verification means internal identity consistency, not authenticated publication or current law. OCR errors remain source-review issues. This change does not approve audit proposals or launch summary/audit jobs. Account searches can use the existing bounded relevance-review model; exact citations and public shared MCP do not buy a review. User responses omit operational job counts, USD totals and raw held proposals. Brief account MCP bursts wait for a slot with bounded queue size; daily/minute budgets and simultaneous-work caps stay unchanged.


## Shared relevance architecture

Query classification → exact/catalog + BGE-M3 candidates → one vote per judgment/channel → current original-source identity and caption verification → party/subject ranking and bail-stage evidence gate → quote-backed relevance decisions → canonical reader IDs and original passages.

`verifyLibrarySourceRows` supplies current original passages to both the Alwakeelo engine and account discovery. Model-generated index summaries cannot stand in for source evidence. `rankSourceCandidates` is shared by the engine, account search and hosted public MCP. Explicit pre-arrest queries exclude post-arrest-only evidence and rent-only passages; English/Urdu stage terms and Unicode dashes are supported. An unrelated citation mention does not establish legal relevance: the relevance reviewer must quote the supplied source passage supporting the requested issue.

The engine retains strict relevance failure behavior for generated legal answers. Account search can return explicitly labelled unreviewed leads if the model is unavailable. The public shared MCP remains a source-lead service without paid model calls. An internally verified record is not automatically a relevant precedent or authenticated/current law.

On the VPS BGE-M3 path, `fetchCaseLaw` now delegates to the same library discovery function used by account MCP and app search. It retains focused drafting queries, deduplicates their verified UUIDs and builds the candidate pool before final relevance filtering/result limits. Other configured embedding providers retain their existing candidate path plus the shared current-source/relevance checks. A named lookup containing one explicit report citation anchors to that citation without semantic neighbours.

The browser search retries brief HTTP 429/503 responses on the same endpoint, respecting short Retry-After values. It does not silently switch a failed search into autocomplete or paid AI search. Long limits remain explicit errors. The legacy AI-search endpoint also delegates default VPS searches to the shared retriever.
