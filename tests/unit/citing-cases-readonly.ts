/** Owner-run live verification. Refuses a writable connection. No generation calls. */
import assert from 'node:assert/strict';
import { pool } from '../../server/db';
import { getVerifiedCitingCases, citingCasesPage } from '../../server/citing-cases';
import { getSavedJudgmentSummary, getSavedCitationNote } from '../../server/saved-judgment-research';

assert.equal((await pool.query('SHOW default_transaction_read_only')).rows[0].default_transaction_read_only,'on');
const jobs = async () => (await pool.query('SELECT job,attempts,accounted_usd FROM research_job_status ORDER BY job')).rows;
const before = await jobs();
const results = [];
for (const id of ['c8ca10d2-3b6f-54d3-bb0f-f71f353b00a9','db02b965-2857-5018-a22b-3a1e152cfe9e','b209c502-e989-59a5-9b5e-eb636f2775f3']) {
  const start = performance.now(), all = await getVerifiedCitingCases(id); assert.ok(all);
  const seen = new Set<string>(); let offset: number | null = 0, pages = 0;
  while(offset !== null) {
    const page = citingCasesPage(all,{offset,version:all.version});pages++;
    for(const item of page.items) {assert.ok(!seen.has(item.linkedJudgmentId));seen.add(item.linkedJudgmentId);}
    offset=page.nextOffset;
  }
  assert.equal(seen.size,all.items.length);assert.ok(all.items.length>25);
  const last=all.items.at(-1)!;assert.ok(citingCasesPage(all,{q:last.linkedCitation}).items.some(item=>item.linkedJudgmentId===last.linkedJudgmentId));
  const summary=await getSavedJudgmentSummary(id);assert.ok(summary?.keyFindings.length);
  results.push({id,storedLinks:all.storedLinks,verifiedCases:all.items.length,unverifiedLinks:all.unverifiedLinks,pages,summaryAvailable:true,elapsedMs:Math.round(performance.now()-start)});
}
const sample=await pool.query(`SELECT l.id,l.source_judgment_id AS source FROM citation_links l
  JOIN citation_audit_proposals a ON a.id='link:'||l.id::text
  WHERE a.state='analyzed' AND a.evidence_checked->>'treatment_quote_matched'='true'
  AND a.evidence_checked->>'verified_target_citation'='true'
  AND a.proposal->>'treatment' IN ('relied_upon','distinguished','overruled') LIMIT 20`);
let citationNoteAvailable=false;
for(const row of sample.rows) if(await getSavedCitationNote(row.source,Number(row.id))){citationNoteAvailable=true;break;}
assert.ok(citationNoteAvailable);
assert.deepEqual(await jobs(),before);
console.log(JSON.stringify({results,citationNoteAvailable,spendingUnchanged:true,jobs:before}));
await pool.end();
