import test from "node:test";import assert from "node:assert/strict";
import {matchLegacyIdentity} from "../../server/legacy-url-identity";
const opening=(citation:string,title="Ahmad Muhammad Khan vs The State",court="Supreme Court of Pakistan")=>`Court Name: ${court}\nTitle: ${title}\nCase No.: Civil Appeal No. 12 of 2024\nDate of Judgment: 2024-06-06\nReported As: ${citation}\nJUDGMENT\n${"The court considered the original record and decided the appeal. ".repeat(15)}`;
const source={id:"old",citation:"Wrong old index label",title:"Ahmad Muhammad Khan vs The State",court:"Supreme Court",opening:opening("2024 SCMR 123")};
const target={...source,id:"new",citation:"2024 SCMR 123",opening:opening("2024 SCMR 123"),textStatus:"own"};
test("printed report, parties and court can prove the same case despite an old wrong label",()=>assert.equal(matchLegacyIdentity(source,target)?.method,"reported_header_court_parties"));
test("a similar citation or a citation mentioned only inside another judgment never proves a match",()=>{
 const other={...source,title:"Different Person vs The State",opening:opening("2024 SCMR 999","Different Person vs The State")+'\nThe decision referred to 2024 SCMR 123.'};
 assert.equal(matchLegacyIdentity(other,target),null);
});
test("identical bare year/page cannot merge different courts",()=>{
 assert.equal(matchLegacyIdentity({...source,opening:opening("2024 PLD 123",source.title,"Lahore High Court")},{...target,citation:"2024 PLD 123",opening:opening("2024 PLD 123",source.title,"Sindh High Court"),court:"Sindh High Court"}),null);
});
test("unreported matching uses the actual docket, declared date and first party; conflicting dates fail",()=>{
 const old={...source,opening:opening("2024 SCMR 999")};
 assert.equal(matchLegacyIdentity(old,target)?.method,"docket_court_date_party");
 assert.equal(matchLegacyIdentity({...old,opening:old.opening.replace('2024-06-06','2024-06-07')},target),null);
});
