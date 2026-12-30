import {createInterface} from 'node:readline';
// Offline SQL transport uses the existing host migration connection; no new login or network access.
const replies=createInterface({input:process.stdin})[Symbol.asyncIterator]();
const pool={query:async(sql:string,args:any[]=[])=>{
 console.log(JSON.stringify({migrationSql:true,sql,args}));
 const reply=await replies.next();if(reply.done)throw new Error('Migration transport closed');
 const value=JSON.parse(reply.value);if(value.error)throw new Error(value.error);return value;
},end:async()=>{process.stdin.destroy();}};
import {matchLegacyIdentity, legacyIdentityOpening, legacyDocketKey, type LegacyIdentity} from '../../server/legacy-url-identity';
import {readJudgmentHeader} from '../../server/archive-citation-core';
import {normalizeCitation,splitCitations} from '../../server/citation-verify';
import fs from 'node:fs';
const statusPath='/work/refine-status.json';
const status=(stage:string,extra:any={})=>{fs.writeFileSync(statusPath,JSON.stringify({stage,at:new Date().toISOString(),...extra},null,2));console.log(JSON.stringify({stage,...extra}));};
const rows=await pool.query(`SELECT id,citation_string AS citation,title,court_name_snapshot AS court,is_active AS active,canonical_judgment_id AS "canonicalId" FROM judgments`);
const byId=new Map<string,any>(),byCitation=new Map<string,string[]>();
for(const row of rows.rows){
 byId.set(row.id,row);if(!row.active||row.canonicalId)continue;
 for(const ref of splitCitations(row.citation||''))for(const key of normalizeCitation(ref)){
  const ids=byCitation.get(key)||[];ids.push(row.id);byCitation.set(key,ids);
 }
}
// The previous matcher only shortlisted by report citation or identical UUID.
// Native docket-only decisions need a separate court-qualified candidate index.
const byDocket=new Map<string,string[]>();
let cursor='00000000-0000-0000-0000-000000000000';
for(;;){
 const batch=await pool.query(`SELECT id,court_name_snapshot AS court,left(full_text,16000) AS opening
  FROM judgments WHERE id>$1 AND is_active AND canonical_judgment_id IS NULL AND text_status='own'
  AND (citation_string='' OR citation_string ~* '^(20[0-9]{2}[[:space:]]+[SILPB]HC)') ORDER BY id LIMIT 500`,[cursor]);
 if(!batch.rows.length)break;
 for(const row of batch.rows){
  const header=readJudgmentHeader(legacyIdentityOpening(row.opening||''));
  if(header.docket){const key=legacyDocketKey(header.docket,header.court||row.court||'');const ids=byDocket.get(key)||[];ids.push(row.id);byDocket.set(key,ids);}
 }
 cursor=batch.rows.at(-1).id;
}
let last='00000000-0000-0000-0000-000000000000',checked=0,recovered=0;
status('Checking unresolved original case headings');
for(;;){
 const batch=await pool.query(`SELECT s.id,s.citation,s.title,s.court,s.source_opening AS opening FROM judgment_legacy_url_sources s
 LEFT JOIN judgment_legacy_url_map m ON m.legacy_id=s.id WHERE s.id>$1 AND s.source_opening IS NOT NULL
 AND (m.legacy_id IS NULL OR m.status='unavailable') ORDER BY s.id LIMIT 200`,[last]);
 if(!batch.rows.length)break;
 const plans=new Map<string,Set<string>>(),all=new Set<string>();
 for(const source of batch.rows){
  const candidates=new Set<string>();const current=byId.get(source.id);
  if(current?.active&&!current.canonicalId)candidates.add(source.id);
  if(current?.canonicalId)candidates.add(current.canonicalId);
  const header=readJudgmentHeader(legacyIdentityOpening(source.opening||''));
  if(header.docket){const found=byDocket.get(legacyDocketKey(header.docket,header.court||source.court||''))||[];if(found.length<=40)for(const id of found)candidates.add(id);}
  for(const citation of [...splitCitations(header.reported||''),source.citation||''])for(const key of normalizeCitation(citation)){
   const found=byCitation.get(key)||[];if(found.length<=40)for(const id of found)candidates.add(id);
  }
  plans.set(source.id,candidates);for(const id of candidates)all.add(id);
 }
 const targets=all.size?await pool.query(`SELECT id,citation_string AS citation,title,court_name_snapshot AS court,text_status AS "textStatus",left(full_text,16000) AS opening,
 encode(sha256(convert_to(full_text,'UTF8')),'hex') AS sha FROM judgments WHERE id=ANY($1::uuid[]) AND is_active AND canonical_judgment_id IS NULL AND text_status='own'`,[[...all]]):{rows:[]};
 const lookup=new Map(targets.rows.map(row=>[row.id,row]));
 for(const source of batch.rows){
  const matches=[];
  for(const id of plans.get(source.id)||[]){const target=lookup.get(id);if(!target)continue;const proof=matchLegacyIdentity(source as LegacyIdentity,target);if(proof)matches.push({target,proof});}
  // Multiple matching rows can only be consolidated if their complete source bytes agree.
  if(matches.length&&new Set(matches.map(x=>x.target.sha)).size===1){
   matches.sort((a,b)=>(a.target.id===source.id?-1:b.target.id===source.id?1:a.target.id.localeCompare(b.target.id)));
   const {target,proof}=matches[0];
   await pool.query(`INSERT INTO judgment_legacy_url_map(legacy_id,target_id,status,reason,source_body_sha256,target_body_sha256,original_citation,original_title,original_court,proof)
    SELECT id,$2,'verified','verified_case_heading',body_sha256,$3,citation,title,court,$4::jsonb FROM judgment_legacy_url_sources WHERE id=$1
    ON CONFLICT(legacy_id) DO UPDATE SET target_id=excluded.target_id,status='verified',reason=excluded.reason,target_body_sha256=excluded.target_body_sha256,proof=excluded.proof,updated_at=now()`,[source.id,target.id,target.sha,JSON.stringify(proof)]);
   recovered++;
  }else{
   await pool.query(`INSERT INTO judgment_legacy_url_map(legacy_id,status,reason,source_body_sha256,original_citation,original_title,original_court)
    SELECT id,'unavailable','no_confirmed_same_case',body_sha256,citation,title,court FROM judgment_legacy_url_sources WHERE id=$1 ON CONFLICT(legacy_id) DO NOTHING`,[source.id]);
  }
  checked++;
 }
 last=batch.rows.at(-1).id;status('Checking unresolved original case headings',{checked,recovered});
}
status('Heading identity pass complete',{checked,recovered});await pool.end();
