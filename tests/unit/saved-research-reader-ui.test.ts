import test from 'node:test';import assert from 'node:assert/strict';
import React,{act} from 'react';import {JSDOM} from 'jsdom';
import {RatioDecidendiCard} from '../../client/src/experimental/components/judgments/RatioDecidendiCard';
import {CitationReading} from '../../client/src/experimental/components/judgments/CitationReading';
test('saved summary and citation evidence render without billing details or generation calls',async()=>{
 const dom=new JSDOM('<div id="root"></div>',{url:'https://example.test'});Object.assign(globalThis,{window:dom.window,document:dom.window.document,React,IS_REACT_ACT_ENVIRONMENT:true});
 Object.defineProperty(globalThis,'navigator',{value:dom.window.navigator,configurable:true});
 const original=globalThis.fetch;const calls:string[]=[];
 const summary={result:'Saved disposition',legalPrinciples:['Saved proposed principle'],keyFindings:['Saved facts'],significance:'',evidence:['Exact source passage'],sourceConflicts:['Check the reported amount']};
 globalThis.fetch=(async(url:string)=>{calls.push(String(url));return{ok:true,json:async()=>String(url).includes('citation-note')?{note:{treatment:'distinguished',quote:'The cases differ on facts.'}}:summary};})as typeof fetch;
 const{createRoot}=await import('react-dom/client');const root=createRoot(document.getElementById('root')!);
 try{
  await act(async()=>root.render(React.createElement(React.Fragment,null,React.createElement(RatioDecidendiCard,{judgmentId:'case-one',ratioDecidendi:summary}),React.createElement(CitationReading,{judgmentId:'case-one',linkId:123}))));
  assert.match(document.body.textContent||'',/Saved disposition/);assert.match(document.body.textContent||'',/Exact source passage/);assert.match(document.body.textContent||'',/Check the reported amount/);assert.match(document.body.textContent||'',/draft, check the citing passage/);
  assert.equal(calls.length,1);assert.match(calls[0],/citation-note/);
  const reload=[...document.querySelectorAll('button')].find(b=>b.textContent?.includes('Reload saved note'))!;
  await act(async()=>reload.click());assert.equal(calls.length,2);assert.ok(calls.every(url=>!url.includes('generate=')));
  assert.doesNotMatch(document.body.textContent||'',/lifetime cap|held|Accounted|Audit proposals/);
  let finish:any;
  globalThis.fetch=(()=>new Promise(resolve=>{finish=resolve;})) as typeof fetch;
  await act(async()=>reload.click());
  await act(async()=>root.render(React.createElement(RatioDecidendiCard,{judgmentId:'case-two',ratioDecidendi:{...summary,result:'New case disposition'}})));
  await act(async()=>finish({ok:true,json:async()=>({...summary,result:'Wrong old case disposition'})}));
  assert.match(document.body.textContent||'',/New case disposition/);assert.doesNotMatch(document.body.textContent||'',/Wrong old case/);
  assert.equal(document.querySelector<HTMLButtonElement>('button[title="Reload saved summary without generating a new one"]')?.disabled,false);
 }finally{await act(async()=>root.unmount());globalThis.fetch=original;dom.window.close();}
});
