import test from 'node:test';import assert from 'node:assert/strict';
import React,{act} from 'react';import {JSDOM} from 'jsdom';
import {PrecedentGraph} from '../../client/src/experimental/components/judgments/PrecedentGraph';
import {Simulate} from 'react-dom/test-utils';
const id='00000000-0000-4000-8000-000000000001';
const item=(i:number)=>({id:i,citationType:'referred_to',citationText:'2024 SCMR 1',linkedJudgmentId:`00000000-0000-4000-8000-${String(i+10).padStart(12,'0')}`,linkedCitation:`2025 SCMR ${i}`,linkedTitle:`Case ${i}`,contextExcerpt:null});
const page=(start:number,end:number)=>({items:Array.from({length:end-start},(_,n)=>item(start+n)),totalVerified:55,totalMatching:55,nextOffset:end<55?end:null,version:'v1',reason:null});
test('actual graph shows verified count, loads every page once, keeps SVG bounded, and resets on navigation',async()=>{
 const dom=new JSDOM('<div id="root"></div>',{url:'https://example.test'});
 Object.assign(globalThis,{window:dom.window,document:dom.window.document,React,IS_REACT_ACT_ENVIRONMENT:true});
 Object.defineProperty(globalThis,'navigator',{value:dom.window.navigator,configurable:true});
 const original=globalThis.fetch;const calls:string[]=[];
 globalThis.fetch=(async(url:string)=>{calls.push(String(url));const offset=Number(new URL(String(url),'https://example.test').searchParams.get('offset'));return {ok:true,json:async()=>offset===25?page(25,50):page(50,55)};}) as typeof fetch;
 const {createRoot}=await import('react-dom/client');const root=createRoot(document.getElementById('root')!);
 const render=(caseId=id,initial=page(0,25))=>React.createElement(PrecedentGraph,{currentJudgmentId:caseId,currentCitation:'2024 SCMR 1',currentTitle:'Target',identityVerified:true,citationsMade:[],citationsReceived:initial.items,initialCitingPage:initial});
 try {
  await act(async()=>root.render(render()));assert.match(document.body.textContent||'',/55 verified citing cases · 25 shown/);assert.equal(calls.length,0);
  const load=()=>[...document.querySelectorAll('button')].find(b=>b.textContent==='Load more citing cases')!;
  await act(async()=>{load().click();load().click();});assert.equal(calls.length,1);assert.match(document.body.textContent||'',/55 verified citing cases · 50 shown/);
  await act(async()=>load().click());assert.equal(calls.length,2);assert.match(document.body.textContent||'',/55 verified citing cases · 55 shown/);assert.equal(load(),undefined);
  const graphButton=document.querySelector<HTMLButtonElement>('button[title="Interactive Visual Network Graph"]')!;
  await act(async()=>graphButton.click());
  assert.equal(document.querySelectorAll('[data-graph-node]').length,25);
  globalThis.fetch=(async()=>{throw Error('Temporary connection failure');}) as typeof fetch;
  await act(async()=>Simulate.change(document.querySelector('input')!,{target:{value:'missing query'}} as any));
  await act(async()=>{await new Promise(resolve=>setTimeout(resolve,300));});
  assert.match(document.querySelector('[role="alert"]')?.textContent||'',/Temporary connection failure/);
  assert.equal(document.querySelector<HTMLInputElement>('input')?.value,'missing query');
  assert.equal(document.querySelector<HTMLInputElement>('input')?.maxLength,200);
  await act(async()=>root.render(render('00000000-0000-4000-8000-000000000002',{...page(0,0),totalVerified:0,totalMatching:0,nextOffset:null,version:'v2',reason:'no_stored_links'} as any)));
  assert.match(document.body.textContent||'',/No citing cases are recorded/);assert.doesNotMatch(document.body.textContent||'',/55 verified/);
 } finally {await act(async()=>root.unmount());globalThis.fetch=original;dom.window.close();}
});
