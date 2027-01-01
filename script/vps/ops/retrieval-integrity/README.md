# Source retrieval repair

Read-only account MCP case search uses `retrieveLibraryCaseLaw`, independent of paid query understanding and relevance review. It combines catalog and local BGE-M3 candidates, gives each judgment one vote per channel, and validates current source identity before limiting results. Exact report citations resolve uniquely without semantic near matches. Drafting and generated legal answers retain their existing relevance gates.

The BGE app search retains catalog filters and pagination. An unfiltered first-page query with no catalog matches can use verified local semantic candidates. Unicode queries retain their letters; punctuation cannot turn into a latest-case browse. Verified unreported documents retain blank reporter citations and their UUIDs. The client no longer discards these documents or merges distinct same-citation records.

Apply `vector-discovery.sql` with the owner PostgreSQL wrapper after backing up `pg_get_functiondef('desktop_shared.vector_hits(halfvec)'::regprocedure)` and its grants. It changes only the existing public-source vector function and execution privileges. No judgment rows or embeddings change. Keep `desktop_shared_reader` unable to read private tables or raw RAG views. Production backup: `/opt/alwakeelo/vector-discovery-before.sql`.

The function selects up to 30 distinct public active source-own judgments from 80 nearest chunks, with `hnsw.ef_search=150`. Web can execute the function but public MCP retains its restricted role. Discovery encoder requests abort after five seconds; keyword candidates remain usable if the encoder fails. Other embedding callers retain their existing timeout.

Checks: `library-source-search.test.ts`, `judgment-search-client.test.ts`, `bge-discovery-timeout.test.ts`, `mcp-case-law-handlers.test.ts`, plus existing drafting citation gates, legacy envelope, citing-case pagination and saved-research tests. `retrieval-integrity-readonly.ts` requires a read-only live database connection and local BGE provider; it checks exact/named queries, two fresh unreported imports, year/punctuation/Urdu behavior, and unchanged research spending.

Unconfirmed imported source identities remain held. Verification means internal identity consistency, not authenticated publication or current law. OCR errors remain source-review issues. This change does not approve audit proposals or launch AI generation.
