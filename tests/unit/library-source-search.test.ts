import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeSourceRanks, retrieveLibraryCaseLaw } from '../../server/library-source-search';

const a = {judgmentId:'a',title:'First case',citation:'2020 SCMR 10'};
const b = {judgmentId:'b',title:'Second case',citation:'2021 SCMR 20'};
test('incomplete review returns only explicitly validated cases and discloses omissions',async()=>{
 const result=await retrieveLibraryCaseLaw({query:'legal principle',limit:2,reviewRelevance:true},{catalog:async()=>[a,b],dense:async()=>[],review:async()=>({rows:[a],status:'checked',withheld:1})});
 assert.deepEqual(result.rows,[a]);assert.equal(result.relevanceReviewed,true);assert.match(result.relevanceWarning||'',/withheld/);
});
test('repeated chunks cannot add votes or consume result slots',()=>{
  assert.deepEqual(mergeSourceRanks([a,b],[b,b,b,a],'bail',5).map(row=>row.judgmentId),['a','b']);
  assert.deepEqual(mergeSourceRanks([a,b],[b,b,a],'Second case',1),[b]);
});
test('discovery survives an unavailable vector service without calling AI review',async()=>{
  const result=await retrieveLibraryCaseLaw({query:'bail',limit:5},{catalog:async()=>[a,b],dense:async()=>{throw new Error('offline');}});
  assert.deepEqual(result.rows,[a,b]);
  assert.equal(result.retrievalStrategy,'source-discovery');
});
test('exact citations and year filters never introduce semantic near matches',async()=>{
  for(const query of ['PLD 2009 Lahore 362','2024']) {
    const result=await retrieveLibraryCaseLaw({query,limit:5},{catalog:async()=>[a],dense:async()=>{assert.fail('unexpected vector call');}});
    assert.deepEqual(result.rows,[a]);
  }
});
test('source verification happens before limiting and preserves unreported UUIDs',async()=>{
  const native={judgmentId:'00000000-0000-4000-8000-000000000001',citation:'',title:'W.P. No. 29243 of 2024',textIntegrity:'own'};
  const result=await retrieveLibraryCaseLaw({query:'court petition',limit:1},{catalog:async()=>[a],dense:async()=>[native],verify:async rows=>rows.filter(row=>row.judgmentId===native.judgmentId)});
  assert.deepEqual(result.rows,[native]);
});
test('blank and punctuation searches do not become latest-case browse; Urdu reaches retrieval intact',async()=>{
  const deps={catalog:async(query:string)=>{assert.equal(query,'ضمانت');return [a];},dense:async()=>[]};
  for(const query of ['', '--- !!!']) assert.deepEqual((await retrieveLibraryCaseLaw({query},deps)).rows,[]);
  assert.deepEqual((await retrieveLibraryCaseLaw({query:'ضمانت'},deps)).rows,[a]);
  await assert.rejects(retrieveLibraryCaseLaw({query:'x'.repeat(3001)},deps),/too long/);
});

test('keyword failure retains verified dense candidates; failure of both channels stays an error',async()=>{
 const deps={catalog:async()=>{throw new Error('keyword timeout');},dense:async()=>[b],verify:async rows=>rows};
 assert.deepEqual((await retrieveLibraryCaseLaw({query:'ضمانت منشیات'},deps)).rows,[b]);
 await assert.rejects(retrieveLibraryCaseLaw({query:'bail'},{...deps,dense:async()=>{throw new Error('offline');}}),/temporarily unavailable/);
});

test('relevance review filters rent out of bail results and labels provider failure fallback',async()=>{
 const rent={judgmentId:'rent',title:'Landlord vs Tenant',summary:'Rent arrears and eviction.'},bail={judgmentId:'bail',title:'Accused vs State',summary:'Post-arrest bail was allowed on further inquiry.'};
 const deps={catalog:async()=>[rent,bail],dense:async()=>[],review:async(_intent:any,rows:any[])=>({rows:rows.filter(r=>r.judgmentId==='bail'),status:'checked' as const})};
 const good=await retrieveLibraryCaseLaw({query:'post-arrest bail',limit:5,reviewRelevance:true},deps);
 assert.equal(good.relevanceReviewed,true);assert.deepEqual(good.rows,[bail]);
 const fallback=await retrieveLibraryCaseLaw({query:'post-arrest bail',limit:5,reviewRelevance:true},{...deps,review:async()=>({rows:[],status:'unavailable' as const})});
 assert.equal(fallback.relevanceReviewed,false);assert.match(fallback.relevanceWarning!,/unfiltered research leads/);assert.equal((fallback.rows[0] as any).judgmentId,'bail');
});


test('a court-qualified citation embedded in a named lookup keeps exact identity priority',async()=>{
 const query='Ghulam Murtaza v The State narcotics sentencing PLD 2009 Lahore 362';
 const r=await retrieveLibraryCaseLaw({query,limit:5},{catalog:async()=>[a],dense:async()=>{assert.fail('Exact referenced judgment must not use semantic neighbors');}});
 assert.deepEqual(r.rows,[a]);assert.equal(r.relevanceReviewStatus,'not-required');
});

test('a citation in a substantive question never bypasses relevance review',async()=>{
 let called=false;
 const result=await retrieveLibraryCaseLaw({query:'Explain bail under PLD 2021 Lahore 105 and later decisions',reviewRelevance:true},{
  catalog:async()=>[a,b],dense:async()=>[],review:async(intent,rows)=>{
   called=true;assert.notEqual(intent.type,'citation-lookup');return {rows:[],status:'checked'};
  }
 });
 assert.equal(called,true);assert.deepEqual(result.rows,[]);
});
