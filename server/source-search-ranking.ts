import { detectStatuteRef } from './pipeline/intent-classifier';

/** Literal issue/stage checks supplement semantic similarity, never prove a holding. */
export function matchesFocusedIssue(query:string,evidence:string):boolean {
 query=query.normalize('NFKC').replace(/\s+/g,' ');
 evidence=evidence.normalize('NFKC').replace(/\s+/g,' ');
 const noInquiry=/\bwithout\b.{0,35}\b(?:domestic|departmental)\s+(?:inquiry|enquiry)\b/i;
 if(noInquiry.test(query)) {
  const absent=/(?:\b(?:no|without|absence of|failure to hold)\s+(?:(?:a|an|any|first|regular|proper|formal|prior|domestic|departmental|conducting|holding|lawful)\s+){0,6}(?:inquiry|enquiry)\b|\b(?:inquiry|enquiry)\s+(?:(?:was|has been|had been)\s+)?(?:not held|not conducted|dispensed with)\b(?!\s+(?:in accordance|properly|lawfully|validly|as required)))/i;
  const heldHere=/\bin (?:this (?:\w+\s+){0,2}|the (?:present|instant) )case\b[^.!?]{0,120}\b(?:inquiry|enquiry)\s+(?:was|(?:has|had) been)\s+(?:duly |properly )?(?:held|conducted)\b/i;
  const assertions=evidence.split(/(?<=[.!?])\s+/).filter(sentence=>! /\bif\s+(?:no|an?|the)\s+(?:(?:domestic|departmental)\s+)?(?:inquiry|enquiry)\b/i.test(sentence)).join(' ');
  if(!absent.test(assertions)||heldHere.test(evidence))return false;
 }
 const cheque=/\bcheques?\b|\b489\s*-?\s*f\b/i;
 const security=/\b(?:securit(?:y|ies)|guarantee(?:s|d)?|collateral)\b/i;
 return !cheque.test(query)||!security.test(query)||(cheque.test(evidence)&&security.test(evidence));
}

export function matchesBailIssue(query:string,evidence:string):boolean {
 query=query.normalize('NFKC').replace(/[\u2010-\u2015\u2212]/g,'-');
 evidence=evidence.normalize('NFKC').replace(/[\u2010-\u2015\u2212]/g,'-');
 const bail=/\bbail\b|ضمانت/i;
 const pre=/(?:pre[\s-]*arrest|before[\s-]+arrest|anticipatory|قبل(?:\s+از)?\s+گرفتاری)/i;
 const post=/(?:post[\s-]*arrest|after[\s-]+arrest|بعد(?:\s+از)?\s+گرفتاری)/i;
 if((!bail.test(query)&&!pre.test(query)&&!post.test(query))||!evidence.trim())return true;
 if(!bail.test(evidence))return false;
 if(pre.test(query)&&!post.test(query))return pre.test(evidence);
 if(post.test(query)&&!pre.test(query))return post.test(evidence);
 return true;
}

/** Rank supplied source records only; never invent or approve a legal holding. */
export function rankSourceCandidates<T extends {title?: string|null;summary?: string|null;passage?: string|null;sourceOpening?:string|null;authorityScore?: number|string|null}>(rows:T[],query:string):T[] {
 const words=(s:string)=>s.toLowerCase().match(/[\p{L}\p{N}]+/gu)||[];
 const compact=(s:string)=>words(s).join('');
 const namedPrefix=query.match(/^(.{3,100}?)\s+(?:vs?\.?|versus)\s+/i)?.[1];
 // Legal comparisons use "vs" too; they must not become mandatory party names.
 const named=namedPrefix&&!detectStatuteRef(namedPrefix)&&!/\b(?:bail|cheques?|custody|maintenance|limitation|appeals?|revisions?|injunctions?|confessions?|admissions?|evidence|writs?|jurisdiction|res judicata|burden of proof)\b/i.test(namedPrefix)?namedPrefix:undefined;
 const ignored=new Set(['the','state','vs','versus','v','case','law','cases','what','when','which','can','for','and','with','from','this','that','under','please','find','search','of','in','on','to','is','are','a','an','about','judgment','judgments','decision','decisions','did','does','do','decide','decided','hold','held','tell','me','explain','show']);
 const names=words(named||'').filter(w=>!ignored.has(w));
 const subjects=words(query).filter(w=>w.length>3&&!ignored.has(w)&&!names.includes(w));
 const score=(row:T)=>{
  const title=compact(row.title||''),body=words((row.title||'')+' '+(row.summary||row.passage||'')).join(' ');
  const nameMatch=names.length>0&&names.every(w=>words(row.title||'').includes(w));
  const exact=compact(query).length>4&&title===compact(query);
  const subject=subjects.filter(w=>body.includes(w.replace(/(?:ing|es|s)$/,''))).length/Math.max(1,subjects.length);
  return (exact?100:0)+(compact(query).length>4&&title.includes(compact(query))?10:0)+(nameMatch?20:0)+subject*4+(nameMatch?Math.log1p(Math.max(0,Number(row.authorityScore)||0))/20:0);
 };
 return rows.filter(row=>{
  if(!matchesFocusedIssue(query,row.summary||row.passage||''))return false;
  if(!matchesBailIssue(query,[row.sourceOpening,row.summary||row.passage||''].filter(Boolean).join('\n')))return false;
  if(!names.length)return true;
  const titleWords=words(row.title||''),body=words((row.title||'')+' '+(row.summary||row.passage||'')).join(' ');
  // A shared party name cannot substitute for the subject requested with that name.
  return names.every(w=>titleWords.includes(w))&&subjects.every(w=>body.includes(w.replace(/(?:ing|es|s)$/,'')));
 }).map((row,index)=>({row,index,score:score(row)})).sort((a,b)=>b.score-a.score||a.index-b.index).map(x=>x.row);
}
