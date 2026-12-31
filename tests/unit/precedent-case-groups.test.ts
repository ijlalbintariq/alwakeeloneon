import test from 'node:test';
import assert from 'node:assert/strict';
import {equivalentCaseIds} from '../../server/precedent-case-groups';
const record=(id:string,citation:string,reports:string,court='Lahore High Court')=>({id,citation,title:'Ahmad Khan vs State',court,textStatus:'own',opening:`Court Name: ${court}\nTitle: Ahmad Khan vs State\nReported As: ${reports}\nResult: allowed\n${'Original judgment text. '.repeat(30)}`});
test('parallel reports group one decision while preserving court and source identity boundaries',()=>{
 const a=record('reported','PLD 2022 Lahore 224','PLD 2022 Lahore 224');
 const b=record('native','2021 LHC 4442','2021 LHC 4442, PLD 2022 Lahore 224');
 const c=record('parallel','2022 PLD 224','2021 LHC 4442, PLD 2022 Lahore 224');
 const otherCourt=record('other-court','PLD 2022 Karachi 224','PLD 2022 Karachi 224','Sindh High Court');
 const unknown={...a,id:'held',textStatus:'unknown'};
 const result=equivalentCaseIds([a,b,c,otherCourt,unknown]);
 assert.equal(result.get('native'),'reported');assert.equal(result.get('parallel'),'reported');
 assert.equal(result.get('other-court'),'other-court');assert.equal(result.get('held'),'held');
});
