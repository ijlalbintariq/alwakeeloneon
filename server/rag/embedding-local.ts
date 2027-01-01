import crypto from "crypto";

// Defaults match the live index: rag_chunks.embedding is halfvec(1024) of
// voyage-law-2 vectors. The old defaults (384 / "hashing" in production) meant
// a missing env var silently searched that index with random-projection vectors.
const DEFAULT_DIM = Number(process.env.RAG_EMBEDDING_DIM || 1024);
const EMBEDDING_PROVIDER = (
  process.env.RAG_EMBEDDING_PROVIDER ||
  (process.env.NODE_ENV === "production" ? "voyage" : "semantic")
).toLowerCase();
/** Reranking uses Voyage too, so it follows the resolved provider, not the raw env var. */
export function isVoyageProvider(): boolean {
  return EMBEDDING_PROVIDER === "voyage";
}
const SEMANTIC_MODEL_NAME = process.env.RAG_SEMANTIC_MODEL || "Xenova/paraphrase-multilingual-MiniLM-L12-v2";

// OpenAI / OpenRouter settings (used when EMBEDDING_PROVIDER=openai)
const OPENAI_EMBED_MODEL    = process.env.RAG_OPENAI_EMBED_MODEL || "openai/text-embedding-3-small";
const OPENAI_EMBED_BASE_URL = process.env.RAG_OPENAI_BASE_URL    || "https://openrouter.ai/api/v1";
const OPENAI_EMBED_API_KEY  = process.env.OPENROUTER_API_KEY     || process.env.OPENAI_API_KEY || "";

export const REPAIRED_EMBEDDING_MODEL = EMBEDDING_PROVIDER === "bge-m3" ? "bge-m3" : "openai/text-embedding-3-small";
export const REPAIRED_EMBEDDING_DIM = 1024;
export async function embedRepairedTexts(texts: string[]): Promise<number[][]> {
  if (texts.some(text => text.length > 8000)) throw new Error("Repair embedding input exceeds chunk limit");
  if (EMBEDDING_PROVIDER === "bge-m3") return embedBge(texts, REPAIRED_EMBEDDING_DIM);
  return requestOpenAIEmbeddings(texts, REPAIRED_EMBEDDING_DIM, { model: REPAIRED_EMBEDDING_MODEL, baseUrl: "https://openrouter.ai/api/v1", key: process.env.OPENROUTER_API_KEY || "" });
}

// Voyage AI settings (used when EMBEDDING_PROVIDER=voyage)
const VOYAGE_API_KEY        = process.env.VOYAGE_API_KEY || "";
const VOYAGE_API_KEY_BACKUP = process.env.VOYAGE_API_KEY_BACKUP || "";
const VOYAGE_MODEL          = process.env.VOYAGE_EMBED_MODEL || "voyage-law-2";
const VOYAGE_BASE_URL       = "https://api.voyageai.com/v1/embeddings";
const VOYAGE_RERANK_URL     = "https://api.voyageai.com/v1/rerank";

type SemanticEmbedder = (text: string) => Promise<number[]>;
const importDynamically = new Function("modulePath", "return import(modulePath);") as (modulePath: string) => Promise<any>;

let semanticEmbedderPromise: Promise<SemanticEmbedder | null> | null = null;

function hashToken(token: string): Buffer {
  return crypto.createHash("sha256").update(token).digest();
}

function tokenize(text: string): string[] {
  return (text || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((t) => t.length > 1);
}

export function normalizeVector(v: number[]): number[] {
  const norm = Math.sqrt(v.reduce((sum, val) => sum + val * val, 0));
  if (!Number.isFinite(norm) || norm === 0) return v;
  return v.map((x) => x / norm);
}

function fitToDimension(input: number[], dim: number): number[] {
  if (input.length === dim) return normalizeVector(input);
  if (input.length > dim) return normalizeVector(input.slice(0, dim));
  const resized = input.slice();
  while (resized.length < dim) resized.push(0);
  return normalizeVector(resized);
}

function embedTextHashing(text: string, dim: number = DEFAULT_DIM): number[] {
  const tokens = tokenize(text);
  const vector = new Array<number>(dim).fill(0);
  if (tokens.length === 0) return vector;

  // Mix unigram and bigram signals for stronger lexical-semantic locality.
  const features: string[] = [];
  for (let i = 0; i < tokens.length; i += 1) {
    features.push(tokens[i]);
    if (i + 1 < tokens.length) {
      features.push(`${tokens[i]}_${tokens[i + 1]}`);
    }
  }
  for (const feature of features) {
    const h = hashToken(feature);
    const idx = h.readUInt16BE(0) % dim;
    const sign = (h[2] & 1) === 0 ? 1 : -1;
    const weight = 1 + (h[3] / 255);
    vector[idx] += sign * weight;
  }
  return normalizeVector(vector);
}

// OpenAI-compatible vectors require an index built with the same model and dimension.
export function validateEmbeddingBatch(items: unknown, count: number, dim: number): number[][] {
  if (!Array.isArray(items) || items.length !== count) throw new Error("Embedding response count mismatch");
  return [...items].sort((a, b) => a.index - b.index).map((item, index) => {
    const vector = item.embedding;
    if (item.index !== index || !Array.isArray(vector) || vector.length !== dim ||
        vector.some(value => typeof value !== "number" || !Number.isFinite(value)) ||
        !vector.some(value => value !== 0)) throw new Error("Invalid embedding response: index, dimensions or values");
    return normalizeVector(vector);
  });
}

async function embedTextOpenAI(text: string, dim: number = DEFAULT_DIM): Promise<number[]> {
  return (await embedTextsOpenAI([text], dim))[0];
}

/**
 * Executes a POST request to Voyage API with automatic fallback to backup key on failure.
 */
async function fetchVoyageWithFailover(url: string, payload: object, init?: RequestInit): Promise<Response> {
  const keys = [VOYAGE_API_KEY, VOYAGE_API_KEY_BACKUP].filter(Boolean);
  if (keys.length === 0) {
    throw new Error("No Voyage API keys configured");
  }

  let lastError: any = null;
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    try {
      const resp = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${key}`,
        },
        body: JSON.stringify(payload),
        signal: init?.signal,
      });

      if (resp.ok) {
        return resp;
      }

      const errText = await resp.text();
      lastError = new Error(`Voyage API error (Key #${i + 1}) status ${resp.status}: ${errText.slice(0, 300)}`);
      console.warn(`[RAG] Voyage API key #${i + 1} failed. ${lastError.message}`);
    } catch (err: any) {
      lastError = err;
      console.warn(`[RAG] Voyage API key #${i + 1} fetch exception: ${err?.message || err}`);
    }
  }

  throw lastError || new Error("All configured Voyage API keys failed");
}

// ─── Voyage AI Embedder ──────────────────────────────────────────────────────
// Used when RAG_EMBEDDING_PROVIDER=voyage.
// Voyage-law-2: legal-specific embeddings, 1024 dimensions, 16K token context.
// Uses input_type="query" for search queries and "document" for indexing.

async function embedTextVoyage(text: string, dim: number = DEFAULT_DIM, inputType: "query" | "document" = "query"): Promise<number[]> {
  try {
    const resp = await fetchVoyageWithFailover(VOYAGE_BASE_URL, {
      model: VOYAGE_MODEL,
      input: [text.slice(0, 32000)],
      input_type: inputType,
    });
    const json = await resp.json() as any;
    const embedding = json?.data?.[0]?.embedding as number[] | undefined;
    if (!embedding || embedding.length === 0) throw new Error("Voyage returned no embedding");
    return fitToDimension(embedding, dim);
  } catch (err: unknown) {
    // No hashing fallback. A hashed query vector searched against voyage-law-2
    // vectors returns arbitrary neighbours that the pipeline then labels as
    // verified authority. Failing lets callers skip the vector paths and keep
    // the lexical ones.
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`[RAG] Voyage embed failed (${message}) — vector search skipped for this query`);
    throw err instanceof Error ? err : new Error(message);
  }
}

async function embedTextsVoyage(texts: string[], dim: number = DEFAULT_DIM, inputType: "query" | "document" = "query"): Promise<number[][]> {
  try {
    const resp = await fetchVoyageWithFailover(VOYAGE_BASE_URL, {
      model: VOYAGE_MODEL,
      input: texts.map((t) => t.slice(0, 32000)),
      input_type: inputType,
    });
    const json = await resp.json() as any;
    const items = json?.data as Array<{ index: number; embedding: number[] }> | undefined;
    if (!items) throw new Error("Voyage returned no embeddings");
    return items
      .sort((a, b) => a.index - b.index)
      .map((item) => fitToDimension(item.embedding, dim));
  } catch (err: any) {
    // Indexing must never fall back to hashing: a hashed vector written into the
    // same column is permanent noise that no later run detects or repairs.
    // Queries may still degrade, since a bad query result is thrown away.
    // Queries do not fall back either: see embedTextVoyage.
    throw new Error(`Voyage bulk embed failed (${inputType}): ${err?.message || err}`);
  }
}

/**
 * Calls Voyage Reranker API with automatic backup key failover.
 * Returns relative relevance scores for the input documents.
 */
export async function rerankVoyage(query: string, documents: string[], topN?: number, signal?: AbortSignal): Promise<Array<{ index: number; score: number }>> {
  try {
    const resp = await fetchVoyageWithFailover(VOYAGE_RERANK_URL, {
      model: "rerank-2",
      query: query,
      documents: documents,
      top_n: topN,
    }, { signal });
    const json = await resp.json() as any;
    const data = json?.data as Array<{ index: number; relevance_score: number }> | undefined;
    if (!data) return [];
    return data.map((item) => ({
      index: item.index,
      score: item.relevance_score,
    }));
  } catch (err: any) {
    console.warn(`[RAG] Voyage Reranker failed (${err?.message || err}) — falling back to local ranking`);
    return [];
  }
}

async function embedTextsOpenAI(texts: string[], dim: number = DEFAULT_DIM): Promise<number[][]> {
  return requestOpenAIEmbeddings(texts, dim, { model: OPENAI_EMBED_MODEL, baseUrl: OPENAI_EMBED_BASE_URL, key: OPENAI_EMBED_API_KEY });
}

async function requestOpenAIEmbeddings(texts: string[], dim: number, settings: { model: string; baseUrl: string; key: string }): Promise<number[][]> {
  if (!texts.length) return [];
  if (!settings.key) throw new Error("OpenAI-compatible embedding API key is not configured");
  const response = await fetch(`${settings.baseUrl}/embeddings`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${settings.key}`,
      "HTTP-Referer": "https://alwakeelo.com",
      "X-Title": "AlWakeelo Legal AI",
    },
    body: JSON.stringify({ model: settings.model, input: texts.map(text => text.slice(0, 8000)), dimensions: dim }),
    signal: AbortSignal.timeout(30000),
  });
  // Hashing on failure would permanently mix unrelated vector spaces in the index.
  if (!response.ok) throw new Error(`OpenAI-compatible embedding API HTTP ${response.status}`);
  const result = await response.json() as { data?: unknown; model?: string };
  const vectors = validateEmbeddingBatch(result.data, texts.length, dim);
  if (typeof result.model !== "string" || result.model.split("/").at(-1) !== settings.model.split("/").at(-1)) {
    throw new Error("Embedding model mismatch");
  }
  return vectors;
}

// ─── MiniLM Local Embedder ───────────────────────────────────────────────────

async function resolveSemanticEmbedder(): Promise<SemanticEmbedder | null> {
  if (semanticEmbedderPromise) return semanticEmbedderPromise;

  semanticEmbedderPromise = (async () => {
    try {
      const transformers = await importDynamically("@xenova/transformers");
      const pipeline = transformers?.pipeline as
        | ((task: string, model?: string, options?: Record<string, unknown>) => Promise<any>)
        | undefined;
      if (!pipeline) return null;

      if (transformers?.env && typeof transformers.env === "object") {
        try {
          transformers.env.allowRemoteModels = true;
          transformers.env.allowLocalModels = true;
        } catch {
          // Ignore unsupported env assignments across package versions.
        }
      }

      const extractor = await pipeline("feature-extraction", SEMANTIC_MODEL_NAME, { quantized: true });

      return async (text: string) => {
        const input = text.trim().slice(0, 12000);
        if (!input) return new Array<number>(DEFAULT_DIM).fill(0);

        const output = await extractor(input, { pooling: "mean", normalize: true });
        const maybeData = output?.data as ArrayLike<number> | undefined;
        if (maybeData && typeof maybeData.length === "number" && maybeData.length > 0) {
          return fitToDimension(Array.from(maybeData).map((n) => Number(n) || 0), DEFAULT_DIM);
        }

        if (typeof output?.tolist === "function") {
          const listed = output.tolist();
          if (Array.isArray(listed)) {
            const first = Array.isArray(listed[0]) ? listed[0] : listed;
            if (Array.isArray(first)) {
              return fitToDimension(first.map((n) => Number(n) || 0), DEFAULT_DIM);
            }
          }
        }

        return new Array<number>(DEFAULT_DIM).fill(0);
      };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`[RAG] Semantic embedding provider unavailable (${message}). Falling back to local hashing embeddings.`);
      return null;
    }
  })();

  return semanticEmbedderPromise;
}

// ─── Public API ───────────────────────────────────────────────────────────────

async function embedBge(texts: string[], dim: number, timeoutMs = 60000): Promise<number[][]> {
  if (dim!==1024) throw new Error("BGE-M3 requires 1024 dimensions");
  const vectors:number[][]=[];
  for(let i=0;i<texts.length;i+=16){
    const batch=texts.slice(i,i+16);
    const r=await fetch("http://encoder:8080/embed",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({texts:batch}),signal:AbortSignal.timeout(timeoutMs)});
    if(!r.ok)throw new Error("VPS encoder unavailable: "+r.status);
    const rows=await r.json() as number[][];
    if(!Array.isArray(rows)||rows.length!==batch.length||rows.some(v=>!Array.isArray(v)||v.length!==1024||!v.every(Number.isFinite)))throw new Error("Invalid BGE-M3 response");
    vectors.push(...rows);
  }
  return vectors;
}
export async function embedTextLocal(text: string, dim: number = DEFAULT_DIM, timeoutMs = 60000): Promise<number[]> {
  if (EMBEDDING_PROVIDER === "bge-m3") return (await embedBge([text], dim, timeoutMs))[0];
  // Voyage AI — legal-specific embedding model
  if (EMBEDDING_PROVIDER === "voyage") {
    return embedTextVoyage(text, dim, "query");
  }
  // OpenAI/OpenRouter — only for an index rebuilt with the configured model.
  if (EMBEDDING_PROVIDER === "openai") {
    return embedTextOpenAI(text, dim);
  }
  if (EMBEDDING_PROVIDER !== "hashing") {
    const semantic = await resolveSemanticEmbedder();
    if (semantic) {
      try {
        const vector = await semantic(text);
        return fitToDimension(vector, dim);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        console.warn(`[RAG] Semantic embedding inference failed (${message}). Falling back to local hashing embeddings.`);
      }
    }
  }
  return embedTextHashing(text, dim);
}

export async function embedTextsLocal(
  texts: string[],
  dim: number = DEFAULT_DIM,
  inputType: "query" | "document" = "query",
): Promise<number[][]> {
  if (EMBEDDING_PROVIDER === "bge-m3") return embedBge(texts, dim);
  // Voyage AI — legal-specific embedding model.
  // Indexing must pass "document": the bulk migration stored document-type vectors,
  // so embedding chunks as "query" puts them in a different part of the space.
  if (EMBEDDING_PROVIDER === "voyage") {
    return embedTextsVoyage(texts, dim, inputType);
  }
  // OpenAI/OpenRouter — only for an index rebuilt with the configured model.
  if (EMBEDDING_PROVIDER === "openai") {
    return embedTextsOpenAI(texts, dim);
  }
  if (EMBEDDING_PROVIDER === "hashing") {
    return texts.map((t) => embedTextHashing(t, dim));
  }
  const semantic = await resolveSemanticEmbedder();
  if (!semantic) {
    return texts.map((t) => embedTextHashing(t, dim));
  }
  const vectors: number[][] = [];
  for (const text of texts) {
    try {
      vectors.push(fitToDimension(await semantic(text), dim));
    } catch {
      vectors.push(embedTextHashing(text, dim));
    }
  }
  return vectors;
}
