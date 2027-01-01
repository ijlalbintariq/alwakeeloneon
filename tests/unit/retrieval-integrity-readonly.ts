/** Owner-run source retrieval checks. No writes, relevance-model calls, or paid embeddings. */
import assert from 'node:assert/strict';
import { pool } from '../../server/db';
import { retrieveLibraryCaseLaw } from '../../server/library-source-search';
import { storage } from '../../server/storage';

assert.equal((await pool.query('SHOW default_transaction_read_only')).rows[0].default_transaction_read_only,'on');
assert.equal(process.env.RAG_EMBEDDING_PROVIDER,'bge-m3');
const jobs=async()=>(await pool.query('SELECT job,attempts,accounted_usd FROM research_job_status ORDER BY job')).rows;
const before=await jobs(), results=[];
const checks=[
  {query:'PLD 2009 Lahore 362',id:'f425a40b-dcf5-5d71-bae3-98894c9858fd'},
  {query:'Ghulam Murtaza v The State narcotics sentencing',id:'f425a40b-dcf5-5d71-bae3-98894c9858fd'},
  {query:'C.P. No.D-6377 of 2021',id:'c29f0fd3-fc7b-52b3-b2c8-a391dd89f9dd'},
  {query:'WP No. 29243 of 2024',id:'9f9b5b45-1284-542b-ba2f-1e62d92f5335'},
];
for(const check of checks) {
  const start=performance.now(), result=await retrieveLibraryCaseLaw({query:check.query,limit:10});
  const ids=result.rows.map((row:any)=>row.judgmentId||row.id);
  assert.ok(ids.includes(check.id),`missing ${check.id}: ${JSON.stringify(ids)}`);
  assert.equal(new Set(ids).size,ids.length);
  assert.ok(result.rows.every((row:any)=>row.textIntegrity==='own'));
  const target=result.rows.find((row:any)=>(row.judgmentId||row.id)===check.id)!;
  if(check.query.includes('No.')) assert.equal(target.citation,'');
  results.push({query:check.query,expectedFound:true,count:ids.length,elapsedMs:Math.round(performance.now()-start)});
}
assert.deepEqual(await storage.searchJudgmentsCatalog({query:'--- !!!'}),[]);
const years=await storage.searchJudgmentsCatalog({query:'2024',limit:5});
assert.ok(years.length);assert.ok(years.every((row:any)=>row.citationYear===2024));
const urdu=await storage.searchJudgmentsCatalog({query:'ضمانت',limit:3});
const discovery=await retrieveLibraryCaseLaw({query:'ضمانت',limit:3});
assert.ok(discovery.rows.length);assert.ok(discovery.rows.every((row:any)=>row.textIntegrity==='own'));
assert.deepEqual(await jobs(),before);
console.log(JSON.stringify({results,yearFilter:true,punctuationEmpty:true,urduKeywordCount:urdu.length,urduDiscoveryCount:discovery.rows.length,spendingUnchanged:true}));
await pool.end();
