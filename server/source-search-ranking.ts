/** Literal issue/stage checks supplement semantic similarity, never prove a holding. */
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
export function rankSourceCandidates<T extends {title?: string|null;summary?: string|null;passage?: string|null;authorityScore?: number|string|null}>(rows:T[],query:string):T[] {
 const words=(s:string)=>s.toLowerCase().match(/[\p{L}\p{N}]+/gu)||[];
 const compact=(s:string)=>words(s).join('');
 const named=query.match(/^(.{3,100}?)\s+(?:vs?\.?|versus)\s+/i)?.[1];
 const ignored=new Set(['the','state','vs','versus','v','case','law','cases','what','when','which','can','for','and','with','from','this','that','under','please','find','search','of','in','on','to','is','are','a','an']);
 const names=words(named||'').filter(w=>!ignored.has(w));
 const subjects=words(query).filter(w=>w.length>3&&!ignored.has(w)&&!names.includes(w));
 const score=(row:T)=>{
  const title=compact(row.title||''),body=words((row.title||'')+' '+(row.summary||row.passage||'')).join(' ');
  const nameMatch=names.length>0&&names.every(w=>title.includes(compact(w)));
  const exact=compact(query).length>4&&title===compact(query);
  const subject=subjects.filter(w=>body.includes(w.replace(/(?:ing|es|s)$/,''))).length/Math.max(1,subjects.length);
  return (exact?100:0)+(compact(query).length>4&&title.includes(compact(query))?10:0)+(nameMatch?20:0)+subject*4+(nameMatch?Math.log1p(Math.max(0,Number(row.authorityScore)||0))/20:0);
 };
 return rows.filter(row=>matchesBailIssue(query,row.summary||row.passage||'')).map((row,index)=>({row,index,score:score(row)})).sort((a,b)=>b.score-a.score||a.index-b.index).map(x=>x.row);
}
