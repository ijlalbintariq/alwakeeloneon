import test from 'node:test';
import assert from 'node:assert/strict';
import { searchJudgments } from '../../client/src/experimental/lib/judgmentApiClient';

test('search preserves verified unreported cases, correct UUIDs, and distinct same-citation records',async()=>{
  const saved=globalThis.fetch;
  const id='00000000-0000-4000-8000-000000000001', other='00000000-0000-4000-8000-000000000002';
  globalThis.fetch=async()=>new Response(JSON.stringify([
    {id:123,judgmentId:id,citation:'',title:'W.P. 29243/2024',textIntegrity:'own'},
    {id:456,judgmentId:id,citation:'',title:'Duplicate',textIntegrity:'own'},
    {id:other,citation:'',title:'Unverified native text'},
    {id:'00000000-0000-4000-8000-000000000003',citation:'2020 SCMR 1',title:'One'},
    {id:'00000000-0000-4000-8000-000000000004',citation:'2020 SCMR 1',title:'Two'},
  ]),{status:200});
  try {
    const rows=await searchJudgments({query:'petition'});
    assert.equal(rows.length,3);
    assert.equal(rows[0].id,id);assert.equal(rows[0].judgmentId,id);assert.equal(rows[0].citation,'');
    assert.deepEqual(rows.slice(1).map(row=>row.title),['One','Two']);
  } finally {globalThis.fetch=saved;}
});
