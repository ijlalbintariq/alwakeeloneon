import assert from 'node:assert/strict';
import {pool} from '../../server/db';
import {retrieveLibraryCaseLaw} from '../../server/library-source-search';
import {getSavedJudgmentResearch} from '../../server/saved-judgment-research';
assert.equal((await pool.query('SHOW default_transaction_read_only')).rows[0].default_transaction_read_only,'on');
const reports=[];
for(const query of ['Ghulam Murtaza v The State narcotics sentencing','2009 SCMR 725','post-arrest bail narcotics section 9(c) CNSA further inquiry','pre-arrest bail requirements']){
 const start=Date.now(),r=await retrieveLibraryCaseLaw({query,limit:5});
 if(query.startsWith('Ghulam'))assert.ok(r.rows.some((row:any)=>(row.judgmentId||row.id)==='f425a40b-dcf5-5d71-bae3-98894c9858fd'),'Ghulam missing in top five');
 if(query==='2009 SCMR 725')assert.match(r.rows[0].title||'',/^RIAZ AHMAD vs THE STATE$/i);
 for(const row of r.rows as any[]) {
   assert.ok(!/\b(?:CITATION|PARTIES)\s*:/i.test(row.title),'Administrative envelope leaked into title');
   const source=(await pool.query('SELECT full_text FROM judgments WHERE id=$1',[row.judgmentId||row.id])).rows[0];
   const norm=(value:string)=>value.replace(/\s+/g,' ').trim();
   assert.ok(norm(source.full_text).includes(norm(row.summary)),`Ungrounded passage: ${row.judgmentId}`);
 }
 reports.push({query,ms:Date.now()-start,rows:r.rows.map((row:any)=>({id:row.judgmentId||row.id,title:row.title,citation:row.citation}))});
}
const research=await getSavedJudgmentResearch('f425a40b-dcf5-5d71-bae3-98894c9858fd');assert.deepEqual(Object.keys(research).sort(),['note','summary']);
console.log(JSON.stringify({reports,savedSummary:!!research.summary,internalFieldsAbsent:true}));await pool.end();
