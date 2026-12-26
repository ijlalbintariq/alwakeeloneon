const deltaIds:string[]|null=process.env.AW_DELTA==="1"?JSON.parse(fs.readFileSync("/tmp/identity-ids.json","utf8")):null;
import {judgmentSourceText,courtIdentity} from './server/oracle-verification-core';
import {pool} from './server/db';
import {readJudgmentHeader,assessJudgmentIdentity,parseCitation,splitCitations,IDENTITY_JOURNALS,citationSection,isReportedCitation} from './server/oracle-verification-core';
import fs from 'node:fs';
const apply=process.env.APPLY_REPAIRS==="1";
const fieldIds:string[]=process.env.INCLUDE_COURT_FIELD_REVIEW==="1"?JSON.parse(fs.readFileSync("/tmp/court-field-review-ids.json","utf8")):[];
const fieldSet=new Set(fieldIds);
const docketCaption = '^(.* )?(appeal|petition|reference|application|revision) no[.]?[ ]*[a-z0-9./-]+( of [0-9]{4})?[.]?$';
(async()=>{
 const db=await pool.connect();const selectedBodies=new Set<string>();
 const journals=new Set([...IDENTITY_JOURNALS,...(await db.query('select code from law_journals')).rows.map(r=>r.code)]);["PLD","SCMR","PCRLJ","PLCCS","PLCCSN","YLR","YLRN","MLD","CLC","PTD","CLD","PLJ"].forEach(x=>journals.add(x));
 let last='00000000-0000-0000-0000-000000000000',count=0;const plan:any[]=[];const tally:Record<string,number>={};
 for(;;){
  const {rows}=await db.query("select j.id,j.title,j.citation_string citation,j.court_name_snapshot court,left(j.full_text,16000) opening,j.text_status from judgments j join desktop_verification v on v.id=j.id where (v.result='needs_review' or j.id=any($2::uuid[]) or ($3::uuid[] is not null and j.is_active and j.text_status='own' and j.title ~* $4)) and j.id>$1 and ($3::uuid[] is null or j.id=any($3::uuid[])) order by j.id limit 500",[last,fieldIds,deltaIds,docketCaption]);
  if(!rows.length)break;last=rows.at(-1).id;
  for(const r of rows){
   const h=readJudgmentHeader(r.opening);
   const repairNewDocket = !!deltaIds && new RegExp(docketCaption,"i").test(r.title || "");
   const allowOwn=(fieldSet.has(r.id)||repairNewDocket)&&r.text_status==="own";
   if(allowOwn&&!h.court)continue;
   const sourceCitation=splitCitations(h.reported||"").filter(part=>isReportedCitation(part)&&!!parseCitation(part,journals)&&citationSection(part)!==null).join(", ");
   const anonymous=!h.title&&!!sourceCitation&&!!h.court;
   if((!h.title&&!anonymous)||(h.title&&h.title.length>500)||(!h.reported&&!h.docket))continue;
   if(!anonymous&&h.title!==h.docket&&!(h.docket&&h.court)&&!/(?:^|\n)\s*Title\s*:|\n\s*(?:Versus|Vs?\.?|V\s*\/\s*S\.?)\s*\n/i.test(r.opening.slice(0,3500)))continue;
   const candidate={...r,title:h.title?.replace(/\s+/g,' ').trim()||'',court:h.court||r.court,textStatus:"own"};
   let kind=anonymous?"anonymous_reported":"title_or_court";
   if(sourceCitation&&citationSection(sourceCitation)&&citationSection(sourceCitation)!==citationSection(r.citation)){
    candidate.citation=sourceCitation;kind="printed_header_identity";
   }
   let a=assessJudgmentIdentity(candidate);
   if(a.textIntegrity!=="own"||a.identityConflict){
    // Citation changes require a header field or a printed leading report line.
    const explicit=/(?:^|\n)\s*Reported\s+As\s*:/i.test(r.opening.slice(0,4000));
    const leading=r.opening.split(/\r?\n/).slice(0,3).some((line:string)=>line.trim()===h.reported?.trim());
    if(!explicit&&!leading&&!h.docket&&!h.reported)continue;
    const complete=sourceCitation&&parseCitation(splitCitations(sourceCitation)[0],journals);
    if(!complete&&(!h.docket||!h.court))continue;
    candidate.citation=complete?sourceCitation:"";
    kind=complete?"printed_header_identity":"docket_identity";
    a=assessJudgmentIdentity(candidate);
   }
   // A printed case number may identify a record whose caption is unusable.
   // Never use imported cover labels, incomplete docket lines or a quoted reference.
   if(a.textIntegrity!=="own" && !allowOwn && h.docket && h.court && courtIdentity(h.court) && sourceCitation){
     const body=judgmentSourceText(r.opening);
     const norm=(s:string)=>s.replace(/\s+/g," ").trim().toLowerCase();
     const labelled=body.match(/^(?:Court Name|Court)\s*:[^\n]*[\s\S]{0,1600}?\nCase No\.?\s*:\s*([\s\S]{1,400}?)\s*\n(?:Date of Judgment|Reported As)\s*:/i);
     const opening=norm(body.slice(0,1800));
     const number=norm(h.docket);
     const printed=opening.indexOf(number);
     const reporter=!labelled && !/^court name:/i.test(body) && printed>0 && printed<1000 &&
       opening.slice(0,printed).includes(norm(h.reported||"")) &&
       opening.slice(0,printed).includes(norm(h.court)) &&
       !/\b(?:held|cited|relied|judgment|applying|referred|observed)\b/.test(opening.slice(0,printed)) &&
       /^(?:,?\s*(?:decided|heard|dated|judgment reserved)\b)/.test(opening.slice(printed+number.length));
     if((labelled && norm(labelled[1])===number || reporter) &&
        /(?:19|20)\d{2}(?:\)|\.)?$/.test(number) && number.length<=180 && body.length>=600 && !/(?:19|20)\d{2}[a-z]/i.test(number) &&
        !/\b(?:versus|counsel|advocate|judgment|through|reported|dated)\b/i.test(number) &&
        (!r.court||!courtIdentity(r.court)||courtIdentity(r.court)===courtIdentity(h.court)) &&
        !/^(?:The stored case title conflicts|The stored court conflicts)/.test(a.textWarning||"")){
       const fallback={...candidate,title:h.docket,citation:sourceCitation,court:h.court};
       const checked=assessJudgmentIdentity(fallback);
       if(checked.textIntegrity==="own" && checked.courtVerified && checked.reportedCitationVerified && checked.verificationBasis==="reported_citation_docket_court"){
         Object.assign(candidate,fallback);a=checked;kind="printed_docket_recovery";
       }
     }
   }
   if(a.textIntegrity!=="own"||a.identityConflict)continue;
   const parsed=candidate.citation?parseCitation(splitCitations(candidate.citation)[0],journals):{year:Number(r.opening.match(/Date\s+of\s+Judgment\s*:[ \t]*((?:19|20)\d{2})-/i)?.[1]||0),journal:"Docket",page:0};
   if(!parsed)continue;
   if(repairNewDocket&&(!h.title||h.title===h.docket||candidate.citation!==r.citation||a.verificationBasis!=="reported_citation_title_court"))continue;
   if(allowOwn&&candidate.title===r.title&&candidate.citation===r.citation&&candidate.court===r.court)continue;
   if(kind==="printed_docket_recovery"){
    const bodyKey=(await db.query("select content_hash from desktop_library where id=$1",[r.id])).rows[0]?.content_hash;
    if(!bodyKey || selectedBodies.has(bodyKey))continue;
    selectedBodies.add(bodyKey);
   }
   tally[kind]=(tally[kind]||0)+1;
   plan.push({id:r.id,kind,allowOwn,before:{title:r.title,citation:r.citation,court:r.court},after:{title:candidate.title,citation:candidate.citation,court:candidate.court},parsed});
  }
  count+=rows.length;
 }
 fs.writeFileSync("/tmp/metadata-repair-plan.json",JSON.stringify({count,tally,plan},null,2));
 console.log(JSON.stringify({checked:count,candidates:plan.length,tally,samples:plan.filter((_,i)=>i<6)}));
 db.release();await pool.end();
})().catch(e=>{console.error(e.message);process.exit(1)});
