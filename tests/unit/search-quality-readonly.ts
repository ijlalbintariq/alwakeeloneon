import assert from 'node:assert/strict';
import {pool} from '../../server/db';
import {storage} from '../../server/storage';
import {detectStatuteRef} from '../../server/pipeline/intent-classifier';
import {searchBulletinSummaries} from '../../server/bulletin-research';
import {retrieveLibraryCaseLaw} from '../../server/library-source-search';
import {getSavedJudgmentResearch} from '../../server/saved-judgment-research';
assert.equal((await pool.query('SHOW default_transaction_read_only')).rows[0].default_transaction_read_only,'on');
const reports=[];
for(const query of [
 'pre-arrest bail mala fide section 498 CrPC',
 'Ghulam Murtaza v The State narcotics sentencing',
 'cheque dishonour 489-F bail further inquiry',
 'post-arrest bail narcotics section 9(c) CNSA further inquiry',
 'Ghulam Murtaza v The State PLD 2009 Lahore 362 narcotics sentencing',
 'Ghulam Murtaza v The State narcotics sentencing PLD 2009 Lahore 362',
 'PLD 2009 Lahore 362','2009 SCMR 725'
]){
 const start=Date.now(),r=await retrieveLibraryCaseLaw({query,limit:5});
 if(query.includes('PLD 2009 Lahore 362')){assert.equal(r.rows.length,1);assert.equal((r.rows[0] as any).judgmentId,'f425a40b-dcf5-5d71-bae3-98894c9858fd');}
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
const statuteReports=[];
for(const query of ['CrPC 497 bail in non-bailable offence','PPC 489-F dishonestly issuing a cheque']) {
 const ref=detectStatuteRef(query);assert.ok(ref);
 const row=await storage.getStatuteByTitleAndSection(ref.fullName,ref.sectionOrArticle);assert.ok(row);assert.ok(![7089,8405].includes(Number(row.id)));
 statuteReports.push({query,id:row.id,section:row.section});
}
const bulletins=await searchBulletinSummaries({query:'post-arrest bail narcotics',limit:3});assert.ok(bulletins.length);
console.log(JSON.stringify({reports,statuteReports,lhcBulletinMatches:bulletins.length,savedSummary:!!research.summary,internalFieldsAbsent:true}));await pool.end();
