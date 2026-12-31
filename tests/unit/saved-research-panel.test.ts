import test from 'node:test';import assert from 'node:assert/strict';import React,{act} from 'react';import {JSDOM} from 'jsdom';
import {SavedResearchPanel} from '../../client/src/experimental/components/judgments/SavedResearchPanel';
const dom=new JSDOM('<div id="root"></div>',{url:'https://example.test'});Object.assign(globalThis,{window:dom.window,document:dom.window.document,navigator:dom.window.navigator,React,IS_REACT_ACT_ENVIRONMENT:true});
const {createRoot}=await import('react-dom/client');
test('graph displays existing draft and audit status without generation requests',async()=>{
 const requests:string[]=[];globalThis.fetch=(async(url:string)=>{requests.push(url);return {ok:true,json:async()=>({summary:{result:'Stored decision',legalPrinciples:['Stored proposed ratio'],keyFindings:['Stored summary'],flags:['source_conflict'],evidence:['Exact source quote']},noteStatus:'draft',auditProposals:[{id:'link:1',kind:'relied_upon',state:'needs_review',proposal:{treatment:'cited',quote:'Source passage'},error:'Needs review'}],jobs:[{job:'graph_audit',states:{analyzed:55398,needs_review:1756},accounted_usd:'5.032149993'}]})};}) as typeof fetch;
 const root=createRoot(document.getElementById('root')!);await act(async()=>root.render(React.createElement(SavedResearchPanel,{judgmentId:'case-one'})));
 assert.deepEqual(requests,['/api/judgments/case-one/research-notes']);assert.match(document.body.textContent||'',/Stored decision/);assert.match(document.body.textContent||'',/not human approved/);assert.match(document.body.textContent||'',/1,756 held/);assert.match(document.body.textContent||'',/\$5\.03/);assert.match(document.body.textContent||'',/source_conflict/);
 await act(async()=>root.unmount());dom.window.close();
});
