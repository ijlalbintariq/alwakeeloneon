import { storage, extractSubstantiveSummary } from './storage';
import { rankSourceCandidates } from './source-search-ranking';
import { classifyQueryIntent } from './pipeline/intent-classifier';
import { reviewCaseRelevance } from './pipeline/case-relevance';
import { pool } from './db';
import { embedTextLocal } from './rag/embedding-local';
import { extractCitations, resolveJudgment, assessJudgmentIdentity, verifiedJudgmentCitation, verifiedJudgmentTitle } from './citation-verify';
import { judgments } from '../shared/schema';
import type { CaseLaw } from '../shared/schema';
import { equivalentCaseIds } from './precedent-case-groups';

type SourceRow = { judgmentId?: string; id?: string | number; title?: string; citation?: string; [key: string]: any };
const idOf = (row: SourceRow) => String(row.judgmentId || row.id || '');

/** Ground every engine/MCP candidate in the current original public source. */
export async function verifyLibrarySourceRows(rows: SourceRow[]): Promise<SourceRow[]> {
    const ids = [...new Set(rows.map(idOf))].filter(id=>/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id));
    if (!ids.length) return [];
    const snippets=Object.fromEntries(ids.map(id=>[id,rows.filter(row=>idOf(row)===id).map(row=>String(row.summary||row.passage||'').slice(0,2400).replace(/^(?:\.\.\.|…)[ \t]*|[ \t]*(?:\.\.\.|…)$/g,''))]));
    const {rows:sources} = await pool.query(`SELECT j.id,citation_string AS citation,title,court_name_snapshot AS court,
      left(full_text,16000) AS opening,right(full_text,2400) AS closing,text_status AS "textStatus",text_true_citation AS "textTrueCitation",passage.excerpt AS "sourceExcerpt"
      FROM judgments j LEFT JOIN LATERAL (
        SELECT value AS excerpt FROM jsonb_array_elements_text($2::jsonb->j.id::text)
        WHERE length(value)>=80 AND strpos(regexp_replace(j.full_text,'[[:space:]]+',' ','g'),regexp_replace(value,'[[:space:]]+',' ','g'))>0 LIMIT 1
      ) passage ON true
      WHERE j.id=ANY($1::uuid[]) AND is_active AND canonical_judgment_id IS NULL AND text_status='own'`,[ids,JSON.stringify(snippets)]);
    const current = new Map<string,any>(sources.filter((row: any)=>assessJudgmentIdentity(row).textIntegrity==='own').map((row: any)=>[row.id,row]));
    const groups=equivalentCaseIds(ids.flatMap(id=>current.has(id)?[current.get(id)!]:[]));
    const seen=new Set<string>();
    return rows.flatMap(row=>{
      const source = current.get(idOf(row));
      const canonical=groups.get(idOf(row))||idOf(row);
      if(seen.has(canonical))return [];
      if(source)seen.add(canonical);
      return source ? [{...row,judgmentId:source.id,citation:verifiedJudgmentCitation(source),title:verifiedJudgmentTitle(source),summary:source.sourceExcerpt || extractSubstantiveSummary(source.opening).slice(0,2400),sourceOpening:source.opening.slice(0,2400),sourceDisposition:source.closing,court:source.court,textIntegrity:'own',sourcePassageVerified:true}] : [];
    });
}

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
  return rankSourceCandidates([...scores.values()].sort((a,b)=>exactTitle(b.row)-exactTitle(a.row)||b.score-a.score||idOf(a.row).localeCompare(idOf(b.row))).map(item=>item.row),query).slice(0,limit);
}

export async function retrieveLibraryCaseLaw(opts: { query: string; limit?: number; reviewRelevance?: boolean; filters?: {year?:number;page?:number;report?:string;court?:string} }, dependencies?: {
  catalog: (query: string, limit: number) => Promise<SourceRow[]>;
  dense: (query: string) => Promise<SourceRow[]>;
  review?: typeof reviewCaseRelevance;
  verify?: (rows: SourceRow[]) => Promise<SourceRow[]>;
}): Promise<{rows:CaseLaw[];topicsDetected:string[];retrievalStrategy:'source-discovery';relevanceReviewed?:boolean;relevanceWarning?:string;relevanceReviewStatus?:string}> {
  const query = opts.query.trim(), limit = Math.max(1,Math.min(50,Math.floor(opts.limit || 10)));
  if (query.length > 3000) throw Object.assign(new Error('Search query is too long.'),{status:400});
  if (!query || !/[\p{L}\p{N}]/u.test(query)) return {rows:[] as CaseLaw[],topicsDetected:[],retrievalStrategy:'source-discovery' as const,relevanceReviewStatus:'not-required'};
  const catalog = dependencies?.catalog || (async (text: string, count: number) => storage.searchJudgmentsCatalog({...opts.filters,query:text,limit:count}));
  const dense = dependencies?.dense || (async (text: string) => {
    // Discovery embeddings stay local; the optional relevance review runs separately.
    if (process.env.RAG_EMBEDDING_PROVIDER !== 'bge-m3' || (opts.filters && Object.values(opts.filters).some(Boolean))) return [];
    const vector = await embedTextLocal(text,1024,5000);
    const {rows:hits} = await pool.query('SELECT * FROM desktop_shared.vector_hits($1::halfvec)',['['+vector.join(',')+']']);
    if (!hits.length) return [];
    const {rows} = await pool.query(`SELECT id AS "judgmentId",citation_string AS citation,title,court_name_snapshot AS court,
      left(full_text,2400) AS summary,year AS "decisionYear" FROM judgments WHERE id=ANY($1::uuid[])
      AND is_active AND canonical_judgment_id IS NULL AND text_status='own'`,[hits.map((hit: any)=>hit.judgment_id)]);
    const byId = new Map<string,SourceRow>(rows.map((row: SourceRow)=>[idOf(row),row]));
    return hits.flatMap((hit: any)=>byId.has(hit.judgment_id)?[{...byId.get(hit.judgment_id)!,summary:hit.chunk_text}]:[]);
  });
  const verify = dependencies?.verify || (dependencies ? async (rows: SourceRow[])=>rows : verifyLibrarySourceRows);
  const compact = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
  const references=extractCitations(query);
  const namedReference=references.length===1&&/\s(?:vs?\.?|versus)\s/i.test(query);
  const exact = namedReference || references.some(value=>compact(value)===compact(query));
  const citationQuery=namedReference?references[0]:query;
  if(exact && !dependencies) {
    const row=await resolveJudgment(citationQuery,{id:judgments.id,title:judgments.title,citation:judgments.citationString,court:judgments.courtNameSnapshot});
    return {rows:await verify(row?[{...row,judgmentId:row.id}]:[]) as unknown as CaseLaw[],topicsDetected:[],retrievalStrategy:'source-discovery',relevanceReviewStatus:'not-required'};
  }
  let keywordError: unknown;
  const lexical = await catalog(query,Math.min(100,limit*3)).catch(error=>{keywordError=error;console.warn('[LibrarySearch] Keyword search unavailable; trying local vectors');return [];});
  if (keywordError && (/^(?:19|20)\d{2}$/.test(query) || exact)) throw keywordError;
  if (/^(?:19|20)\d{2}$/.test(query)) return {rows:(await verify(lexical)).slice(0,limit) as unknown as CaseLaw[],topicsDetected:[],retrievalStrategy:'source-discovery' as const,relevanceReviewStatus:'not-required'};
  // Exact citation lookups must not be diluted by merely similar decisions.
  if (exact) {
    return {rows:(await verify(lexical)).slice(0,limit) as unknown as CaseLaw[],topicsDetected:[],retrievalStrategy:'source-discovery' as const,relevanceReviewStatus:'not-required'};
  }
  let vectors: SourceRow[] = [];
  try { vectors = await dense(query); } catch { if(keywordError) throw Object.assign(new Error('Library search is temporarily unavailable.'),{status:503}); console.warn('[LibrarySearch] Local vector search unavailable; source keyword search retained'); }
  const all = await verify([...lexical,...vectors]);
  const allowed = new Map<string,SourceRow>();
  for (const row of all) if (!allowed.has(idOf(row))) allowed.set(idOf(row),row);
  const ranked = mergeSourceRanks(lexical.filter(row=>allowed.has(idOf(row))).map(row=>allowed.get(idOf(row))!),vectors.filter(row=>allowed.has(idOf(row))).map(row=>allowed.get(idOf(row))!),query,Math.max(limit,25));
  const intent=classifyQueryIntent(query);intent.needsCaseLaw=true;
  // Exact references returned above; a citation inside a question must still be reviewed.
  if(intent.type==='citation-lookup')intent.type='case-law';
  const review=opts.reviewRelevance ? await (dependencies?.review||reviewCaseRelevance)(intent,ranked.slice(0,Math.min(25,Math.max(10,limit)))) : undefined;
  const reviewed=review?.status==='checked';
  return {rows:(reviewed?review.rows:ranked).slice(0,limit) as unknown as CaseLaw[],topicsDetected:[],retrievalStrategy:'source-discovery' as const,
    relevanceReviewed:reviewed,relevanceReviewStatus:review?.status||(opts.reviewRelevance?'unavailable':'not-requested'),relevanceWarning:reviewed&&review?.withheld?'Some candidate cases could not be reviewed and were withheld. Returned results passed relevance review.':opts.reviewRelevance&&!reviewed&&review?.status!=='not-required'?'Relevance review unavailable. These source-verified results are unfiltered research leads; check the original for the requested issue.':undefined};
}
