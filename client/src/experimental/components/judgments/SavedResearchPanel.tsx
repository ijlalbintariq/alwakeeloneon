import React, { useEffect, useState } from 'react';

type Research = {summary:any;noteStatus:string;auditProposals:any[];jobs:any[];note:string};
export function SavedResearchPanel({judgmentId}:{judgmentId?:string}) {
 const [data,setData]=useState<Research|null>(null),[error,setError]=useState('');
 useEffect(()=>{
  const controller=new AbortController();setData(null);setError('');
  if(judgmentId)fetch(`/api/judgments/${encodeURIComponent(judgmentId)}/research-notes`,{credentials:'include',signal:controller.signal})
   .then(async response=>{if(!response.ok)throw Error('Saved research is unavailable');return response.json();})
   .then(value=>{if(!controller.signal.aborted)setData(value);})
   .catch(error=>{if(!controller.signal.aborted)setError(error.message);});
  return ()=>controller.abort();
 },[judgmentId]);
 if(!judgmentId)return null;
 const audit=data?.jobs.find(job=>job.job==='graph_audit');
 return <details className="rounded-xl border border-slate-300 p-4 text-sm space-y-3" aria-label="Saved AI note and citation audit">
  <summary className="cursor-pointer font-semibold">Saved AI note & citation audit — no new AI charge</summary>
  <p className="mt-3 text-xs">AI drafts and proposals require source review. They do not replace the judgment or establish binding treatment.</p>
  {error?<p role="alert">{error}</p>:!data?<p role="status">Loading saved research…</p>:<>
   {data.summary?<div className="space-y-2 mt-3"><p className="font-semibold">Saved draft · not human approved</p>
    <p>{data.summary.keyFindings?.join(' ')}</p><p><strong>Final order: </strong>{data.summary.result}</p>
    <p><strong>Proposed ratio: </strong>{data.summary.legalPrinciples?.join(' ')}</p>
    {!!data.summary.flags?.length&&<p role="note">Review flags: {data.summary.flags.join(', ')}</p>}
    {data.summary.evidence?.map((quote:string,index:number)=><blockquote key={index} className="border-l-2 pl-3">{quote}</blockquote>)}
   </div>:<p className="mt-3">No source-matched saved note is available ({data.noteStatus}). No generation was requested.</p>}
   {audit&&<p className="mt-3 text-xs">Citation/judge audit: {Number(audit.states.analyzed||0).toLocaleString()} analyzed; {Number(audit.states.needs_review||0).toLocaleString()} held. Accounted ${Number(audit.accounted_usd).toFixed(2)} of the $10 lifetime cap.</p>}
   <p className="font-semibold mt-3">Audit proposals for this judgment ({data.auditProposals.length}, up to 100)</p>
   {data.auditProposals.slice(0,10).map(item=><div key={item.id} className="border-t pt-2 mt-2 text-xs">
    <p>{item.kind} · {item.state} · proposed treatment: {item.proposal?.treatment||'not recorded'}</p>
    {item.proposal?.quote&&<blockquote className="border-l-2 pl-3 mt-1">{item.proposal.quote}</blockquote>}
    {item.error&&<p>Review reason: {item.error}</p>}
   </div>)}
  </>}
 </details>;
}
