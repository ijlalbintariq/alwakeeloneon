/** Owner-run bounded smoke test. Public facts only; requires read-only SQL and uses the existing small AI model. */
import assert from 'node:assert/strict';
import {pool} from '../server/db';
import {getClient} from '../server/openrouter-ai';
import {understandLegalQuery} from '../server/pipeline/semantic-intent';
import {runRetrieval} from '../server/pipeline/retrieval-engine';
import {retrieveLibraryCaseLaw} from '../server/library-source-search';

const report:any={classifications:[],retrievals:[],modelCalls:0,tokens:0};
const outcomeOnly=process.argv.includes('--outcomes-only');
const client=getClient(),create=client.chat.completions.create.bind(client.chat.completions);
client.chat.completions.create=(async(params:any,options:any)=>{
 assert.ok(++report.modelCalls<=18,'Live QA model-call cap reached');
 const result=await create(params,options);
 report.tokens+=result.usage?.total_tokens||0;
 return result;
}) as any;
try{
 assert.equal((await pool.query('SHOW default_transaction_read_only')).rows[0].default_transaction_read_only,'on');
 const checks=[
  {query:'pre-arrest bail mala fide section 498 CrPC',topic:'bail',engine:true},
  {query:'Find judgments allowing a writ against a Family Court maintenance decree because the husband financial means were not proved',topic:'family',engine:true},
  {query:'Writ challenging income tax assessment against my wife',topic:'tax'},
  {query:'ضمانت قبل از گرفتاری بدنیتی',topic:'bail'},
 ];
 for(const check of checks.filter(check=>!outcomeOnly||check.topic==='family')){
  const understanding=await understandLegalQuery(check.query);
  assert.equal(understanding.status,'ready',check.query);
  const intent=understanding.intent!;
  assert.equal(intent.topics[0]?.id,check.topic,check.query);
  report.classifications.push({query:check.query,topic:intent.topics[0].id,type:intent.type});
  if(!check.engine)continue;
  intent.needsCaseLaw=true;intent.needsStatutes=false;intent.needsAdminDocs=false;
  const started=Date.now(),result=await runRetrieval(intent,'',{caseLaw:3,statutes:0,adminDocs:0});
  assert.equal(result.diagnostics.caseLawRelevance,'checked');
  if(check.topic==='bail')assert.ok(result.caseLaw.length,'No supported results: '+check.query);
  if(check.topic==='family')assert.ok(result.caseLaw.every(({row}:any)=>!['26605c38-02af-4e06-b0e8-2ccb7a5967c1','1505ed7f-1620-4bac-ad0f-cbd6d7dfcd14'].includes(row.judgmentId)),'Known contrary/unsupported outcome retained');
  for(const hit of result.caseLaw){
   const row:any=hit.row;
   assert.equal(row.textIntegrity,'own');
   const found=await pool.query("SELECT strpos(regexp_replace(full_text,'[[:space:]]+',' ','g'),regexp_replace($2,'[[:space:]]+',' ','g'))>0 AS matched FROM judgments WHERE id=$1",[row.judgmentId,row.summary]);
   assert.equal(found.rows[0]?.matched,true,'Supporting passage absent from current source');
  }
  report.retrievals.push({query:check.query,ms:Date.now()-started,status:result.diagnostics.caseLawRelevance,rows:result.caseLaw.map(({row}:any)=>({id:row.judgmentId,citation:row.citation,title:row.title,passage:row.summary}))});
 }
 for(const query of outcomeOnly?[]:['Ghulam Murtaza v The State narcotics sentencing','What principles apply to custody of a minor and welfare of the child?']){
  const result=await retrieveLibraryCaseLaw({query,limit:5});
  assert.ok(result.rows.length);
  if(query.startsWith('Ghulam')){
   assert.equal((result.rows[0] as any).judgmentId,'f425a40b-dcf5-5d71-bae3-98894c9858fd');
   assert.ok(result.rows.every(row=>/narcotic/i.test(row.summary||'')));
  }
  report.retrievals.push({query,rows:result.rows.map((row:any)=>({id:row.judgmentId,citation:row.citation,title:row.title}))});
 }
 report.passed=true;
}catch(error:any){report.passed=false;report.error=error.stack;process.exitCode=1;}
finally{client.chat.completions.create=create as any;await pool.end();console.log(JSON.stringify(report));}
