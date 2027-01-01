import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { verifiedCitingCases, citingCasesPage, registerCitingCasesRoute } from '../../server/citing-cases';
import type { CaseIdentityRow, IncomingLinkRow } from '../../server/citation-precompute/incoming';

function own(id: string, citation: string): CaseIdentityRow {
  return { id, citation, court: 'Supreme Court', title: 'Ahmad Khan vs State', textStatus: 'own', isActive: true,
    opening: `Court Name: Supreme Court\nTitle: Ahmad Khan vs State\nReported As: ${citation}\nResult: allowed\n${'Actual judicial reasoning. '.repeat(20)}` };
}
const target = own('00000000-0000-4000-8000-000000000001', '2024 SCMR 1085');
function dataset(n: number, invalid = 0) {
  const sources = new Map<string, CaseIdentityRow>(), links: IncomingLinkRow[] = [];
  for (let i = 0; i < n + invalid; i++) {
    const row = own(`case-${String(i).padStart(5,'0')}`, `2025 SCMR ${i + 1}`);
    if (i < invalid) row.opening = 'Unverified';
    sources.set(row.id, row);
    links.push({ id: i + 1, sourceJudgmentId: row.id, citationType: 'referred_to', citationText: target.citation! });
  }
  return { sources, links };
}

test('verify before pagination: 25 invalid leading rows cannot hide later valid cases', () => {
  const { sources, links } = dataset(73,25);
  const all = verifiedCitingCases(target, links, sources);
  assert.equal(all.items.length,73); assert.equal(all.unverifiedLinks,25);
  const ids: string[] = [];
  let offset: number | null = 0;
  while (offset !== null) {
    const page = citingCasesPage(all,{offset,version:all.version});
    assert.equal(page.totalVerified,73); assert.ok(page.items.length<=25);
    ids.push(...page.items.map(item=>item.linkedJudgmentId)); offset=page.nextOffset;
  }
  assert.equal(new Set(ids).size,73); assert.equal(ids.length,73);
  const found = citingCasesPage(all,{q:'2025 SCMR 98'});
  assert.equal(found.totalMatching,1); assert.equal(found.items[0].linkedCitation,'2025 SCMR 98');
});

test('duplicate rows and verified duplicate case records count once; unsupported treatment does not win', () => {
  const a=own('a','2025 SCMR 1'), b=own('b','2025 SCMR 1');
  const sources=new Map([[a.id,a],[b.id,b],[target.id,target]]);
  const base={citationText:target.citation!,citationType:'referred_to'};
  const all=verifiedCitingCases(target,[
    {...base,id:1,sourceJudgmentId:'a',treatment:'overruled'},
    {...base,id:2,sourceJudgmentId:'b',treatment:'distinguished',contextExcerpt:'This authority is distinguishable.'},
    {...base,id:3,sourceJudgmentId:target.id},
  ],sources);
  assert.equal(all.items.length,1);assert.equal(all.items[0].citationType,'distinguished');
  assert.equal(citingCasesPage(all,{treatment:'overruled'}).totalMatching,0);
});

test('empty states distinguish no records, failed verification, and unverified target', () => {
  assert.equal(verifiedCitingCases(target,[],new Map()).reason,'no_stored_links');
  const {sources,links}=dataset(0,3);
  assert.equal(verifiedCitingCases(target,links,sources).reason,'no_verified_cases');
  assert.equal(verifiedCitingCases({...target,opening:'Unverified'},links,sources).reason,'identity_unverified');
});

test('snapshot changes and invalid page bounds are explicit errors', () => {
  const {sources,links}=dataset(2);const all=verifiedCitingCases(target,links,sources);
  assert.throws(()=>citingCasesPage(all,{version:'old'}),{status:409});
  for(const options of [{offset:-1},{limit:101},{offset:1.5}]) assert.throws(()=>citingCasesPage(all,options),{status:400});
});

test('real HTTP route validates input, paginates, and returns errors rather than false zero counts', async () => {
  const {sources,links}=dataset(30);const all=verifiedCitingCases(target,links,sources);
  let fail=false;const app=express();registerCitingCasesRoute(app,async()=>{if(fail)throw Error('DB unavailable');return all;});
  const server=app.listen(0,'127.0.0.1');await new Promise<void>(resolve=>server.once('listening',resolve));
  const origin=`http://127.0.0.1:${(server.address() as any).port}/api/public/judgments/${target.id}/citing-cases`;
  try {
    const first=await fetch(origin);const body=await first.json();assert.equal(first.status,200);assert.equal(body.items.length,25);assert.equal(body.totalVerified,30);assert.equal(body.nextOffset,25);
    const last=await (await fetch(origin+'?offset=25&version='+body.version)).json();assert.equal(last.items.length,5);assert.equal(last.nextOffset,null);
    assert.equal((await fetch(origin+'?limit=999')).status,400);
    assert.equal((await fetch(origin+'?q[a]=x')).status,400);
    assert.equal((await fetch(origin+'?version=old')).status,409);
    fail=true;const failed=await fetch(origin);assert.equal(failed.status,503);assert.equal((await failed.json()).totalVerified,undefined);
  } finally {server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));}
});
