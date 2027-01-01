import { storage } from './storage';
import { pool } from './db';
import { embedTextLocal } from './rag/embedding-local';
import { extractCitations, resolveJudgment, assessJudgmentIdentity } from './citation-verify';
import { judgments } from '../shared/schema';
import type { CaseLaw } from '../shared/schema';

type SourceRow = { judgmentId?: string; id?: string | number; title?: string; citation?: string; [key: string]: any };
const idOf = (row: SourceRow) => String(row.judgmentId || row.id || '');

/** Each judgment votes once per channel; repeated chunks cannot overwhelm other cases. */
export function mergeSourceRanks(lexical: SourceRow[], dense: SourceRow[], query: string, limit: number) {
  const scores = new Map<string, { row: SourceRow; score: number }>();
  for (const channel of [lexical,dense]) {
    const seen = new Set<string>(); let rank = 0;
    for (const row of channel) {
      const id = idOf(row);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const prior = scores.get(id);
      scores.set(id,{row:prior?.row || row,score:(prior?.score || 0)+1/(60+rank++)});
    }
  }
  const compact = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
  const exactTitle = (row: SourceRow) => compact(row.title || '') === compact(query) ? 1 : 0;
  return [...scores.values()].sort((a,b)=>exactTitle(b.row)-exactTitle(a.row)||b.score-a.score||idOf(a.row).localeCompare(idOf(b.row)))
    .slice(0,limit).map(item=>item.row);
}

export async function retrieveLibraryCaseLaw(opts: { query: string; limit?: number }, dependencies?: {
  catalog: (query: string, limit: number) => Promise<SourceRow[]>;
  dense: (query: string) => Promise<SourceRow[]>;
  verify?: (rows: SourceRow[]) => Promise<SourceRow[]>;
}) {
  const query = opts.query.trim(), limit = Math.max(1,Math.min(50,Math.floor(opts.limit || 10)));
  if (query.length > 3000) throw Object.assign(new Error('Search query is too long.'),{status:400});
  if (!query || !/[\p{L}\p{N}]/u.test(query)) return {rows:[] as CaseLaw[],topicsDetected:[],retrievalStrategy:'source-discovery' as const};
  const catalog = dependencies?.catalog || (async (text: string, count: number) => storage.searchJudgmentsCatalog({query:text,limit:count}));
  const dense = dependencies?.dense || (async (text: string) => {
    // This discovery path never buys embeddings or a relevance review.
    if (process.env.RAG_EMBEDDING_PROVIDER !== 'bge-m3') return [];
    const vector = await embedTextLocal(text,1024,5000);
    const {rows:hits} = await pool.query('SELECT * FROM desktop_shared.vector_hits($1::halfvec)',['['+vector.join(',')+']']);
    if (!hits.length) return [];
    const {rows} = await pool.query(`SELECT id AS "judgmentId",citation_string AS citation,title,court_name_snapshot AS court,
      left(full_text,2400) AS summary,year AS "decisionYear" FROM judgments WHERE id=ANY($1::uuid[])
      AND is_active AND canonical_judgment_id IS NULL AND text_status='own'`,[hits.map((hit: any)=>hit.judgment_id)]);
    const byId = new Map<string,SourceRow>(rows.map((row: SourceRow)=>[idOf(row),row]));
    return hits.flatMap((hit: any)=>byId.has(hit.judgment_id)?[byId.get(hit.judgment_id)!]:[]);
  });
  const verify = dependencies?.verify || (dependencies ? async (rows: SourceRow[])=>rows : async (rows: SourceRow[])=>{
    const ids = [...new Set(rows.map(idOf))].filter(id=>/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id));
    if (!ids.length) return [];
    const {rows:sources} = await pool.query(`SELECT id,citation_string AS citation,title,court_name_snapshot AS court,
      left(full_text,16000) AS opening,text_status AS "textStatus",text_true_citation AS "textTrueCitation"
      FROM judgments WHERE id=ANY($1::uuid[]) AND is_active AND canonical_judgment_id IS NULL AND text_status='own'`,[ids]);
    const current = new Map<string,any>(sources.filter((row: any)=>assessJudgmentIdentity(row).textIntegrity==='own').map((row: any)=>[row.id,row]));
    return rows.flatMap(row=>{
      const source = current.get(idOf(row));
      return source ? [{...row,judgmentId:source.id,citation:source.citation || '',title:source.title,court:source.court,textIntegrity:'own'}] : [];
    });
  });
  const compact = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
  const exact = extractCitations(query).some(value=>compact(value)===compact(query));
  let keywordError: unknown;
  const lexical = await catalog(query,Math.min(100,limit*3)).catch(error=>{keywordError=error;console.warn('[LibrarySearch] Keyword search unavailable; trying local vectors');return [];});
  if (keywordError && (/^(?:19|20)\d{2}$/.test(query) || exact)) throw keywordError;
  if (/^(?:19|20)\d{2}$/.test(query)) return {rows:(await verify(lexical)).slice(0,limit) as unknown as CaseLaw[],topicsDetected:[],retrievalStrategy:'source-discovery' as const};
  // Exact citation lookups must not be diluted by merely similar decisions.
  if (exact) {
    if (!dependencies) {
      const row = await resolveJudgment(query,{id:judgments.id,title:judgments.title,citation:judgments.citationString,court:judgments.courtNameSnapshot});
      return {rows:await verify(row?[{...row,judgmentId:row.id}]:[]) as unknown as CaseLaw[],topicsDetected:[],retrievalStrategy:'source-discovery' as const};
    }
    return {rows:(await verify(lexical)).slice(0,limit) as unknown as CaseLaw[],topicsDetected:[],retrievalStrategy:'source-discovery' as const};
  }
  let vectors: SourceRow[] = [];
  try { vectors = await dense(query); } catch { if(keywordError) throw Object.assign(new Error('Library search is temporarily unavailable.'),{status:503}); console.warn('[LibrarySearch] Local vector search unavailable; source keyword search retained'); }
  const all = await verify([...lexical,...vectors]);
  const allowed = new Map<string,SourceRow>();
  for (const row of all) if (!allowed.has(idOf(row))) allowed.set(idOf(row),row);
  return {rows:mergeSourceRanks(lexical.filter(row=>allowed.has(idOf(row))).map(row=>allowed.get(idOf(row))!),vectors.filter(row=>allowed.has(idOf(row))).map(row=>allowed.get(idOf(row))!),query,limit) as unknown as CaseLaw[],topicsDetected:[],retrievalStrategy:'source-discovery' as const};
}
