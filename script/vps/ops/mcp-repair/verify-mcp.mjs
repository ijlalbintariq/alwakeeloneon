import fs from 'node:fs';
import assert from 'node:assert/strict';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
const token=fs.readFileSync('/tmp/aw-mcp-test-token','utf8').trim();
const client=new Client({name:'alwakeelo-owner-regression',version:'1.0'});
const transport=new StreamableHTTPClientTransport(new URL('https://www.alwakeelo.com/api/mcp'),{requestInit:{headers:{Authorization:'Bearer '+token}}});
const output=[];
try{
 await client.connect(transport);
 for(const [name,args] of [
 ['search_case_law',{query:'Ghulam Murtaza v The State narcotics sentencing',limit:5,includeUnverified:false}],
 ['search_case_law',{query:'post-arrest bail narcotics section 9(c) CNSA further inquiry',limit:5,includeUnverified:false}],
 ['get_precedent_graph',{judgment:'PLD 2021 Lahore 105',limit:50}],
 ['search_statutes',{query:'CrPC 497 bail in non-bailable offence',limit:5}],
 ['get_judgment',{id:'PLD 2009 Lahore 362'}],
 ]){
  const start=Date.now();const r=await client.callTool({name,arguments:args});
  assert.ok(!r.isError,JSON.stringify(r));
  const data=r.structuredContent||JSON.parse(r.content[0].text);
  const entry={tool:name,ms:Date.now()-start,latencyMs:data.latencyMs};
  if(name==='search_case_law'){
   entry.query=args.query;entry.results=data.judgments.map(j=>({id:j.id,citation:j.citation,title:j.title,verified:j.verified}));
   if(args.query.startsWith('Ghulam'))assert.ok(data.judgments.some(j=>j.id==='f425a40b-dcf5-5d71-bae3-98894c9858fd'),'Named case missing');
   else assert.ok(data.judgments.length>1,'Bail search still thin');
  }
  if(name==='get_precedent_graph'){
   Object.assign(entry,{incomingRecords:data.incomingTotal,incomingCases:data.incomingCasesShown,duplicatesCollapsed:data.duplicatesCollapsed});
   assert.equal(data.incomingTotal,9);assert.equal(data.incomingCasesShown,7);assert.equal(data.duplicatesCollapsed,2);
  }
  if(name==='search_statutes'){
   entry.results=data.statutes.map(s=>({id:s.id,title:s.shortTitle,section:s.section}));
   assert.ok(!data.statutes.some(s=>s.id===7089||s.id===8405));
  }
  if(name==='get_judgment'){
   Object.assign(entry,{id:data.id,pdfKind:data.pdfKind,textWarning:data.textWarning});assert.equal(data.pdfKind,'generated');assert.match(data.textWarning||'',/OCR errors/);
  }
  output.push(entry);console.log(JSON.stringify(entry));
 }
 fs.writeFileSync('/tmp/aw-mcp-verification.json',JSON.stringify(output,null,2));
}finally{await client.close();}
