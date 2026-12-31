import { pool, dbAvailable, RAG_HNSW_EF_SEARCH } from "../db";

export type RagChunkInsert = {
  ragDocumentId: number;
  userId: string;
  sourceDocumentId: number;
  chunkIndex: number;
  tokenCount: number;
  chunkText: string;
  embedding: number[] | null;
  metadata?: Record<string, unknown>;
  parentChunkId?: number | null;
};

export type RagMatch = {
  id: number;
  ragDocumentId: number;
  sourceDocumentId: number;
  title: string;
  chunkIndex: number;
  tokenCount: number;
  chunkText: string;
  /** The embedded child chunk that actually matched. chunkText is its parent paragraph. */
  matchedText?: string;
  metadata: Record<string, unknown>;
  score: number;
  vectorScore: number;
  keywordScore: number;
};

function assertDb() {
  if (!dbAvailable || !pool) {
    throw new Error("Database is not available for RAG operations");
  }
}

function vectorLiteral(values: number[]): string {
  const safe = values.map((n) => (Number.isFinite(n) ? n : 0));
  return `[${safe.join(",")}]`;
}

// Words carried by every legal question. They make an AND-query match nothing.
const TS_STOP_WORDS = new Set([
  "what", "is", "the", "a", "an", "of", "for", "to", "in", "on", "and", "or", "under", "are", "was",
  "were", "be", "been", "being", "how", "when", "where", "which", "who", "whom", "that", "this",
  "these", "those", "with", "by", "at", "as", "it", "its", "their", "his", "her", "do", "does", "did",
  "can", "could", "may", "might", "shall", "should", "will", "would", "from", "any", "all", "about",
  "please", "tell", "me", "my", "we", "our", "you", "your", "there", "if", "than", "then", "so",
]);

/**
 * Build a Postgres tsquery from a natural-language question.
 * Returns "" when nothing useful remains — callers skip the keyword branch then.
 */
export function buildTsQuery(queryText: string): string {
  const tokens = String(queryText || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .map((token) => token.replace(/^-+|-+$/g, "").trim())
    .filter((token) => token.length >= 2 && !TS_STOP_WORDS.has(token));

  // Dedupe first, then cap — capping first wastes slots on repeated words.
  const unique = Array.from(new Set(tokens)).slice(0, 12);
  if (unique.length === 0) return "";
  return unique.map((token) => `'${token}'`).join(" & ");
}

// ─── Search concurrency + cancellation ───────────────────────────────────────
// One chat turn fans out several vector searches: one per global tenant, times
// one per focused sub-query. Unbounded, that alone can occupy the whole pool and
// queue every other request behind it.
//
// Two rules keep it contained:
//   1. At most SEARCH_CONCURRENCY searches run at once. The rest wait in JS,
//      holding no connection, instead of queueing inside the pool.
//   2. A search that overruns SEARCH_TIMEOUT_MS has its connection destroyed
//      rather than returned. Releasing normally would hand back a connection
//      still busy with the abandoned query; destroying it frees the slot at
//      once, and statement_timeout stops the server-side work.

const SEARCH_CONCURRENCY = Math.max(1, Number(process.env.RAG_SEARCH_CONCURRENCY || 4));
const SEARCH_TIMEOUT_MS = Math.max(1_000, Number(process.env.RAG_SEARCH_TIMEOUT_MS || 12_000));

let active = 0;
const waiting: Array<() => void> = [];

async function acquireSlot(): Promise<void> {
  if (active < SEARCH_CONCURRENCY) {
    active += 1;
    return;
  }
  // The slot is handed over by releaseSlot, which keeps the count unchanged.
  // Incrementing here as well would double-count, and the gap between the
  // decrement and the waiter resuming would let a fresh caller slip past the
  // limit — the cap would be exceeded exactly under the load it exists for.
  await new Promise<void>((resolve) => waiting.push(resolve));
}

function releaseSlot(): void {
  const next = waiting.shift();
  if (next) {
    next(); // pass the slot straight to the waiter; `active` stays as it is
    return;
  }
  active -= 1;
}

async function runSearchQuery(sql: string, params: any[]): Promise<any> {
  await acquireSlot();
  let client: any;
  let timedOut = false;
  try {
    client = await pool.connect();
    await client.query(`SET hnsw.ef_search = ${RAG_HNSW_EF_SEARCH}`);

    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        timedOut = true;
        reject(new Error(`RAG search exceeded ${SEARCH_TIMEOUT_MS}ms`));
      }, SEARCH_TIMEOUT_MS);
    });

    try {
      return await Promise.race([client.query(sql, params), timeout]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  } finally {
    if (client) {
      // `true` destroys the client instead of returning a busy one to the pool.
      try { client.release(timedOut ? true : undefined); } catch { /* already gone */ }
    }
    releaseSlot();
  }
}

/** Exposed for diagnostics: how many searches are running or queued right now. */
export function getSearchPressure(): { active: number; queued: number; limit: number } {
  return { active, queued: waiting.length, limit: SEARCH_CONCURRENCY };
}

let schemaEnsured = false;

export async function ensureRagSchema(): Promise<void> {
  if (!dbAvailable || !pool) return;
  if (schemaEnsured) return;

  // Production migrations own DDL; an existing corpus must work for the app role.
  const ready = await pool.query(`SELECT to_regclass('rag_documents') IS NOT NULL
    AND to_regclass('rag_chunks') IS NOT NULL AND EXISTS (
      SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('rag_chunks')
        AND attname='parent_chunk_id' AND NOT attisdropped) AS ready`);
  if (ready.rows[0]?.ready === true) { schemaEnsured = true; return; }
  await pool.query("CREATE EXTENSION IF NOT EXISTS vector");

  await pool.query(`
    CREATE TABLE IF NOT EXISTS rag_documents (
      id BIGSERIAL PRIMARY KEY,
      user_id TEXT NOT NULL,
      org_id INTEGER NULL,
      source_document_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      file_name TEXT NULL,
      mime_type TEXT NULL,
      content_hash TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      chunk_count INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (user_id, source_document_id)
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS rag_chunks (
      id BIGSERIAL PRIMARY KEY,
      rag_document_id BIGINT NOT NULL REFERENCES rag_documents(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL,
      source_document_id INTEGER NOT NULL,
      chunk_index INTEGER NOT NULL,
      token_count INTEGER NOT NULL,
      chunk_text TEXT NOT NULL,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      embedding HALFVEC(${Number(process.env.RAG_EMBEDDING_DIM || 1024)}) NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (rag_document_id, chunk_index)
    )
  `);

  // Ensure embedding is nullable in existing databases
  await pool.query("ALTER TABLE rag_chunks ALTER COLUMN embedding DROP NOT NULL");

  // Add parent_chunk_id column for Parent-Child relationships
  await pool.query("ALTER TABLE rag_chunks ADD COLUMN IF NOT EXISTS parent_chunk_id BIGINT NULL REFERENCES rag_chunks(id) ON DELETE CASCADE");
  schemaEnsured = true;

  // Note: Indexes idx_rag_chunks_v2_parent, idx_rag_chunks_v2_user_doc, idx_rag_chunks_v2_tsv
  // already exist from the Voyage migration and cover these columns.
  // The HNSW index on embedding (halfvec) is managed separately.
}

export async function upsertRagDocument(args: {
  userId: string;
  sourceDocumentId: number;
  title: string;
  fileName?: string | null;
  mimeType?: string | null;
  contentHash: string;
  status?: string;
}): Promise<{ id: number; status: string; chunkCount: number }> {
  assertDb();

  const result = await pool.query(
    `
    INSERT INTO rag_documents (user_id, source_document_id, title, file_name, mime_type, content_hash, status, updated_at)
    VALUES ($1, $2, $3, $4, $5, $6, $7, now())
    ON CONFLICT (user_id, source_document_id)
    DO UPDATE SET
      title = EXCLUDED.title,
      file_name = EXCLUDED.file_name,
      mime_type = EXCLUDED.mime_type,
      content_hash = EXCLUDED.content_hash,
      status = EXCLUDED.status,
      updated_at = now()
    RETURNING id, status, chunk_count
    `,
    [
      args.userId,
      args.sourceDocumentId,
      args.title,
      args.fileName || null,
      args.mimeType || null,
      args.contentHash,
      args.status || "pending",
    ],
  );

  return {
    id: Number(result.rows[0].id),
    status: String(result.rows[0].status || "pending"),
    chunkCount: Number(result.rows[0].chunk_count || 0),
  };
}

export async function replaceDocumentChunks(ragDocumentId: number, entries: RagChunkInsert[]): Promise<number> {
  assertDb();

  await resetDocumentChunks(ragDocumentId);
  const inserted = await insertDocumentChunkBatch(entries);
  await markRagDocumentIndexed(ragDocumentId, inserted);
  return inserted;
}

export async function resetDocumentChunks(ragDocumentId: number): Promise<void> {
  assertDb();
  await pool.query("DELETE FROM rag_chunks WHERE rag_document_id = $1", [ragDocumentId]);
  await pool.query("UPDATE rag_documents SET chunk_count = 0, status = 'pending', updated_at = now() WHERE id = $1", [ragDocumentId]);
}

export async function insertDocumentChunkBatch(entries: RagChunkInsert[]): Promise<number> {
  assertDb();
  if (entries.length === 0) return 0;

  // Build a single multi-row INSERT for performance.
  // Each row occupies 9 consecutive $N placeholders.
  const valuePlaceholders: string[] = [];
  const params: unknown[] = [];
  let p = 1;

  for (const chunk of entries) {
    const embedVal = chunk.embedding ? vectorLiteral(chunk.embedding) : null;
    valuePlaceholders.push(
      `($${p},$${p+1},$${p+2},$${p+3},$${p+4},$${p+5},$${p+6}::jsonb,$${p+7},$${p+8})`,
    );
    params.push(
      chunk.ragDocumentId,
      chunk.userId,
      chunk.sourceDocumentId,
      chunk.chunkIndex,
      chunk.tokenCount,
      chunk.chunkText,
      JSON.stringify(chunk.metadata || {}),
      embedVal,
      chunk.parentChunkId || null,
    );
    p += 9;
  }

  const sql = `
    INSERT INTO rag_chunks
      (rag_document_id, user_id, source_document_id, chunk_index, token_count, chunk_text, metadata, embedding, parent_chunk_id)
    VALUES ${valuePlaceholders.join(",")}
    ON CONFLICT (rag_document_id, chunk_index) DO NOTHING
  `;

  const result = await pool.query(sql, params);
  return result.rowCount ?? entries.length;
}

export async function insertDocumentChunksReturningIds(entries: RagChunkInsert[]): Promise<{ id: number; chunkIndex: number }[]> {
  assertDb();
  if (entries.length === 0) return [];

  const valuePlaceholders: string[] = [];
  const params: unknown[] = [];
  let p = 1;

  for (const chunk of entries) {
    const embedVal = chunk.embedding ? vectorLiteral(chunk.embedding) : null;
    valuePlaceholders.push(
      `($${p},$${p+1},$${p+2},$${p+3},$${p+4},$${p+5},$${p+6}::jsonb,$${p+7},$${p+8})`,
    );
    params.push(
      chunk.ragDocumentId,
      chunk.userId,
      chunk.sourceDocumentId,
      chunk.chunkIndex,
      chunk.tokenCount,
      chunk.chunkText,
      JSON.stringify(chunk.metadata || {}),
      embedVal,
      chunk.parentChunkId || null,
    );
    p += 9;
  }

  const sql = `
    INSERT INTO rag_chunks
      (rag_document_id, user_id, source_document_id, chunk_index, token_count, chunk_text, metadata, embedding, parent_chunk_id)
    VALUES ${valuePlaceholders.join(",")}
    ON CONFLICT (rag_document_id, chunk_index) DO UPDATE SET
      chunk_text = EXCLUDED.chunk_text,
      metadata = EXCLUDED.metadata,
      embedding = COALESCE(EXCLUDED.embedding, rag_chunks.embedding)
    RETURNING id, chunk_index
  `;

  const result = await pool.query(sql, params);
  return result.rows.map((row: any) => ({
    id: Number(row.id),
    chunkIndex: Number(row.chunk_index),
  }));
}

export async function markRagDocumentIndexed(ragDocumentId: number, chunkCount: number): Promise<void> {
  assertDb();
  await pool.query("UPDATE rag_documents SET chunk_count = $2, status = 'indexed', updated_at = now() WHERE id = $1", [ragDocumentId, chunkCount]);
}

export async function similaritySearch(args: {
  userId: string;
  queryEmbedding: number[];
  queryText: string;
  sourceDocumentIds?: number[];
  metadataFilters?: Record<string, string>;
  topK: number;
  vectorWeight?: number;
  keywordWeight?: number;
}): Promise<RagMatch[]> {
  assertDb();
  const vectorWeightRaw = Number.isFinite(args.vectorWeight) ? Number(args.vectorWeight) : 0.72;
  const keywordWeightRaw = Number.isFinite(args.keywordWeight) ? Number(args.keywordWeight) : 0.28;
  const weightSum = vectorWeightRaw + keywordWeightRaw || 1;
  const vectorWeight = Math.max(0, vectorWeightRaw / weightSum);
  const keywordWeight = Math.max(0, keywordWeightRaw / weightSum);
  const candidateLimit = Math.max(args.topK * 4, 20);

  const sourceFilter = args.sourceDocumentIds && args.sourceDocumentIds.length > 0
    ? " AND c.source_document_id = ANY($8::int[])"
    : "";

  // plainto_tsquery('simple', ...) ANDs every word of the raw question, including
  // "what", "is" and "the", because the 'simple' config strips nothing. A normal
  // question therefore matched almost no chunks. Build the tsquery from content
  // words only, each quoted so hyphenated sections like 489-F stay one lexeme.
  const tsQueryText = buildTsQuery(args.queryText);

  const params: any[] = [
    args.userId,
    vectorLiteral(args.queryEmbedding),
    tsQueryText,
    args.topK,
    candidateLimit,
    vectorWeight,
    keywordWeight,
  ];
  if (args.sourceDocumentIds && args.sourceDocumentIds.length > 0) {
    params.push(args.sourceDocumentIds);
  }

  let filterSql = "";
  if (args.metadataFilters) {
    for (const [key, val] of Object.entries(args.metadataFilters)) {
      if (val !== undefined && val !== null) {
        const safeKey = key.replace(/[^a-zA-Z0-9_]/g, "");
        if (safeKey) {
          filterSql += ` AND c.metadata->>'${safeKey}' = $${params.length + 1}`;
          params.push(val);
        }
      }
    }
  }

  const GLOBAL_ADMIN_RAG_USER_IDS = [
    "global-admin-case-law",
    "global-admin-statute",
    "global-admin-statute-sections",
    "global-admin-knowledge",
    "global-admin-judgments"
  ];
  const isGlobalId = GLOBAL_ADMIN_RAG_USER_IDS.includes(args.userId);
  const userIdClause = isGlobalId ? `c.user_id = '${args.userId}' AND $1 = $1` : "c.user_id = $1";

  // When keywordWeight is 0, skip the expensive keyword_hits CTE entirely.
  // This avoids a sequential full-text scan on large tables (e.g. 165K statute chunks)
  // and uses only the HNSW vector index (<10ms).
  const skipKeywords = keywordWeight === 0 || tsQueryText === "";

  const sql = skipKeywords ? `
    WITH vector_hits AS (
      SELECT
        r.id,
        r.rag_document_id,
        r.source_document_id,
        d.title,
        r.chunk_index,
        COALESCE(p.token_count, r.token_count) as token_count,
        COALESCE(p.chunk_text, r.chunk_text) as chunk_text,
        r.chunk_text AS matched_text,
        r.metadata,
        r.vector_score,
        0::float8 AS keyword_score
      FROM (
        SELECT
          c.id,
          c.rag_document_id,
          c.source_document_id,
          c.chunk_index,
          c.token_count,
          c.chunk_text,
          c.metadata,
          c.parent_chunk_id,
          GREATEST(0, 1 - (c.embedding <=> $2::halfvec)) AS vector_score
        FROM rag_chunks c
        WHERE ${userIdClause}${sourceFilter}${filterSql} AND $3::text IS NOT NULL
        ORDER BY c.embedding <=> $2::halfvec ASC
        LIMIT $5
      ) r
      JOIN rag_documents d ON d.id = r.rag_document_id
      LEFT JOIN rag_chunks p ON p.id = r.parent_chunk_id
    )
    SELECT
      id,
      rag_document_id,
      source_document_id,
      title,
      chunk_index,
      token_count,
      chunk_text,
      matched_text,
      metadata,
      vector_score,
      keyword_score,
      vector_score AS score,
      $6::float8 AS _vw,
      $7::float8 AS _kw
    FROM vector_hits
    ORDER BY score DESC
    LIMIT $4
  ` : `
    WITH vector_hits AS (
      SELECT
        r.id,
        r.rag_document_id,
        r.source_document_id,
        d.title,
        r.chunk_index,
        COALESCE(p.token_count, r.token_count) as token_count,
        COALESCE(p.chunk_text, r.chunk_text) as chunk_text,
        r.chunk_text AS matched_text,
        r.metadata,
        r.vector_score,
        0::float8 AS keyword_score
      FROM (
        SELECT
          c.id,
          c.rag_document_id,
          c.source_document_id,
          c.chunk_index,
          c.token_count,
          c.chunk_text,
          c.metadata,
          c.parent_chunk_id,
          GREATEST(0, 1 - (c.embedding <=> $2::halfvec)) AS vector_score
        FROM rag_chunks c
        WHERE ${userIdClause}${sourceFilter}${filterSql}
        ORDER BY c.embedding <=> $2::halfvec ASC
        LIMIT $5
      ) r
      JOIN rag_documents d ON d.id = r.rag_document_id
      LEFT JOIN rag_chunks p ON p.id = r.parent_chunk_id
    ),
    keyword_hits AS (
      SELECT
        r.id,
        r.rag_document_id,
        r.source_document_id,
        d.title,
        r.chunk_index,
        COALESCE(p.token_count, r.token_count) as token_count,
        COALESCE(p.chunk_text, r.chunk_text) as chunk_text,
        r.chunk_text AS matched_text,
        r.metadata,
        r.vector_score,
        r.keyword_score
      FROM (
        SELECT
          c.id,
          c.rag_document_id,
          c.source_document_id,
          c.chunk_index,
          c.token_count,
          c.chunk_text,
          c.metadata,
          c.parent_chunk_id,
          GREATEST(0, 1 - (c.embedding <=> $2::halfvec)) AS vector_score,
          COALESCE(ts_rank_cd(to_tsvector('simple', c.chunk_text), to_tsquery('simple', $3)), 0) AS keyword_score
        FROM rag_chunks c
        WHERE ${userIdClause}${sourceFilter}${filterSql}
          AND to_tsvector('simple', c.chunk_text) @@ to_tsquery('simple', $3)
        ORDER BY keyword_score DESC
        LIMIT $5
      ) r
      JOIN rag_documents d ON d.id = r.rag_document_id
      LEFT JOIN rag_chunks p ON p.id = r.parent_chunk_id
    ),
    merged AS (
      SELECT * FROM vector_hits
      UNION
      SELECT * FROM keyword_hits
    )
    SELECT
      id,
      rag_document_id,
      source_document_id,
      title,
      chunk_index,
      token_count,
      chunk_text,
      matched_text,
      metadata,
      vector_score,
      keyword_score,
      (($6 * vector_score) + ($7 * LEAST(1.0, keyword_score))) AS score
    FROM merged
    ORDER BY score DESC, vector_score DESC
    LIMIT $4
  `;

  // Check the connection out so the ef_search SET is guaranteed to land before
  // the search runs on that same connection.
  const result = await runSearchQuery(sql, params);
  return result.rows.map((row: any) => ({
    id: Number(row.id),
    ragDocumentId: Number(row.rag_document_id),
    sourceDocumentId: Number(row.source_document_id),
    title: String(row.title || "Untitled Document"),
    chunkIndex: Number(row.chunk_index),
    tokenCount: Number(row.token_count),
    chunkText: String(row.chunk_text || ""),
    matchedText: String(row.matched_text || row.chunk_text || ""),
    metadata: (row.metadata || {}) as Record<string, unknown>,
    score: Number(row.score || 0),
    vectorScore: Number(row.vector_score || 0),
    keywordScore: Number(row.keyword_score || 0),
  }));
}

export async function deleteVectorsBySourceDocument(args: {
  sourceDocumentId: number;
  userId?: string;
}): Promise<number> {
  assertDb();

  if (args.userId) {
    const del = await pool.query(
      `DELETE FROM rag_chunks WHERE source_document_id = $1 AND user_id = $2 RETURNING id`,
      [args.sourceDocumentId, args.userId],
    );
    await pool.query("UPDATE rag_documents SET chunk_count = 0, status = 'pending', updated_at = now() WHERE source_document_id = $1 AND user_id = $2", [args.sourceDocumentId, args.userId]);
    return del.rowCount || 0;
  }

  const del = await pool.query(`DELETE FROM rag_chunks WHERE source_document_id = $1 RETURNING id`, [args.sourceDocumentId]);
  await pool.query("UPDATE rag_documents SET chunk_count = 0, status = 'pending', updated_at = now() WHERE source_document_id = $1", [args.sourceDocumentId]);
  return del.rowCount || 0;
}
