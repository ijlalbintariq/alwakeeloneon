import { readJudgmentHeader, courtIdentity } from "./archive-citation-core";
import { assessJudgmentIdentity, citationIdentifiesJudgment, splitCitations } from "./citation-verify";
import { legacyCourtDocument } from "./legacy-court-envelope";

export type LegacyIdentity = { id: string; citation: string; title: string; court: string; opening: string; textStatus?: string };
const compact = (text: string) => text.normalize("NFKC").toLowerCase().replace(/\bm\s*\/\s*o\b/g,"ministry of").replace(/\b(?:and\s+\d*\s*others?|petitioners?|respondents?|appellants?|applicants?)\b/g,"").replace(/[^\p{L}\p{N}]/gu,"");
export const legacyIdentityOpening = (text: string) => legacyCourtDocument(text)?.body || text;
export const legacyDocketKey = (docket: string, court: string) => `${courtIdentity(court) || ''}:${compact(docket)}`;
function parties(title: string) {
  const pair=title.split(/\s+(?:versus|vs?\.?)\s+/i);
  const caption=(value:string)=>compact(value
    .replace(/\bthrough\b[\s\S]*$/i,'')
    .replace(/\bm\s*\/\s*s\b|\b(?:messrs|mr|mrs|mst|the)\b/gi,'')
    .replace(/\bltd\b/gi,'limited').replace(/\bpvt\b/gi,'private').replace(/\bgovt\b/gi,'government'));
  return pair.length===2 ? pair.map(caption) : null;
}
function sourceParties(source: LegacyIdentity, printed: string | undefined) {
  const direct=printed&&parties(printed);
  if(direct)return direct;
  const pair=parties(source.title);
  const opening=compact(source.opening.slice(0,5000));
  return pair&&pair.every(name=>name.length>=5&&opening.includes(name)) ? pair : null;
}
function declaredDate(text: string): string | null {
  const opening=text.slice(0,16000).split(/^\s*(?:J\s*U\s*D\s*G\s*M\s*E\s*N\s*T|O\s*R\s*D\s*E\s*R)\s*$/im)[0];
  const value=opening.match(/(?:^|\n)\s*(?:Date\s+of\s+(?:Judgment|Decision|Order)|Decision\s+Date)\s*[:：]?\s*([^\n]{6,70})/i)?.[1]
    || opening.match(/\bdecided\s+on\s+([^\n]{6,60})/i)?.[1];
  if(!value)return null;
  const clean=value.replace(/(\d)(?:st|nd|rd|th)\b/gi,"$1").replace(/[,;.]+$/g,"").trim();
  const iso=/^(\d{4})-(\d{2})-(\d{2})/.exec(clean);
  if(iso){const s=iso[0];const d=new Date(s+"T00:00:00Z");return Number.isFinite(d.valueOf())&&d.toISOString().startsWith(s)?s:null;}
  const numeric=/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/.exec(clean);
  if(numeric){const s=`${numeric[3]}-${numeric[2].padStart(2,"0")}-${numeric[1].padStart(2,"0")}`;const d=new Date(s+"T00:00:00Z");return Number.isFinite(d.valueOf())&&d.toISOString().startsWith(s)?s:null;}
  if(!/^\d{1,2}[ -]+[A-Za-z]{3,9}[ ,.-]+\d{4}/.test(clean))return null;
  const d=new Date(clean);return Number.isFinite(d.valueOf())?d.toISOString().slice(0,10):null;
}

/** Independent case identifiers must agree; an index citation alone is not proof. */
export function matchLegacyIdentity(source: LegacyIdentity, target: LegacyIdentity) {
  source={...source,opening:legacyIdentityOpening(source.opening)};
  target={...target,opening:legacyIdentityOpening(target.opening)};
  if(assessJudgmentIdentity(target).textIntegrity!=="own")return null;
  const a=readJudgmentHeader(source.opening),b=readJudgmentHeader(target.opening);
  const court=courtIdentity(a.court||"");
  if(!court||court!==courtIdentity(b.court||target.court))return null;
  const oldParties=sourceParties(source,a.title),newParties=b.title&&parties(b.title);
  if(!oldParties||!newParties)return null;
  const fullCaption=oldParties.every((party,i)=>party===newParties[i]);
  const sameReport=a.reported&&splitCitations(a.reported).some(ref=>citationIdentifiesJudgment(ref,target));
  if(fullCaption&&sameReport)return {method:"reported_header_court_parties",court,sourceReported:a.reported,targetReported:b.reported,sourceTitle:a.title||source.title,targetTitle:b.title};
  const sourceDate=declaredDate(source.opening),targetDate=declaredDate(target.opening);
  if(a.docket&&b.docket&&compact(a.docket)===compact(b.docket)&&/\d/.test(a.docket)
    &&sourceDate&&sourceDate===targetDate&&oldParties[0]===newParties[0]&&oldParties[0].length>=10) {
    return {method:"docket_court_date_party",court,docket:a.docket,date:sourceDate,sourceTitle:a.title||source.title,targetTitle:b.title};
  }
  return null;
}
