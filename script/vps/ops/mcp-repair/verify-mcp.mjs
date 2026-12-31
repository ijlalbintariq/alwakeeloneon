import fs from 'node:fs';
import assert from 'node:assert/strict';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
const token=fs.readFileSync('/tmp/aw-mcp-test-token','utf8').trim();
const client=new Client({name:'alwakeelo-owner-regression',version:'1.0'});
const transport=new StreamableHTTPClientTransport(new URL('https://www.alwakeelo.com/api/mcp'),{requestInit:{headers:{Authorization:'Bearer '+token}}});
const output=[];
const noPaid=process.env.NO_PAID_AI!=='0';
try{
 await client.connect(transport);
 for(const [name,args] of [
 ['search_case_law',{query:noPaid?'PLD 2009 Lahore 362':'Ghulam Murtaza v The State narcotics sentencing',limit:5,includeUnverified:false}],
 ['search_case_law',{query:noPaid?'PLD 2021 Lahore 105':'post-arrest bail narcotics section 9(c) CNSA further inquiry',limit:5,includeUnverified:false}],
 ['get_precedent_graph',{judgment:'PLD 2021 Lahore 105',limit:50}],
 ['search_statutes',{query:noPaid?'CrPC 497':'CrPC 497 bail in non-bailable offence',limit:5}],
 ['get_judgment',{id:'PLD 2009 Lahore 362'}],
 ]){
  const start=Date.now();const r=await client.callTool({name,arguments:args});
  assert.ok(!r.isError,JSON.stringify(r));
  const data=r.structuredContent||JSON.parse(r.content[0].text);
  const entry={tool:name,ms:Date.now()-start,latencyMs:data.latencyMs};
  if(name==='search_case_law'){
   entry.query=args.query;entry.results=data.judgments.map(j=>({id:j.id,citation:j.citation,title:j.title,verified:j.verified}));
   if(args.query.startsWith('Ghulam')||args.query==='PLD 2009 Lahore 362')assert.ok(data.judgments.some(j=>j.id==='f425a40b-dcf5-5d71-bae3-98894c9858fd'),'Named case missing');
   else if(!noPaid)assert.ok(data.judgments.length>1,'Bail search still thin');
   else assert.ok(data.judgments.some(j=>j.id==='0ddb1d13-c671-52c8-bb9e-c6a536a7e57b'));
  }
  if(name==='get_precedent_graph'){
   Object.assign(entry,{incomingRecords:data.incomingTotal,incomingCases:data.incomingCasesShown,duplicatesCollapsed:data.duplicatesCollapsed});
   assert.equal(data.incomingTotal,9);assert.equal(data.incomingCasesShown,7);assert.equal(data.duplicatesCollapsed,2);assert.ok(data.savedResearch?.summary);entry.savedNote=!!data.savedResearch?.summary;entry.auditProposals=data.savedResearch?.auditProposals?.length;
  }
  if(name==='search_statutes'){
   entry.results=data.statutes.map(s=>({id:s.id,title:s.shortTitle,section:s.section}));
   assert.ok(!data.statutes.some(s=>s.id===7089||s.id===8405));
  }
  if(name==='get_judgment'){
   Object.assign(entry,{id:data.id,pdfKind:data.pdfKind,textWarning:data.textWarning});assert.equal(data.pdfKind,'generated');assert.match(data.textWarning||'',/OCR errors/);assert.equal(data.savedResearch?.summary?.provenance,'saved_bulk_ai_draft');entry.savedNote=true;
  }
  output.push(entry);console.log(JSON.stringify(entry));
 }
 fs.writeFileSync('/tmp/aw-mcp-verification.json',JSON.stringify(output,null,2));
}finally{await client.close();}
