import test from 'node:test';import assert from 'node:assert/strict';
import {matchesBailIssue,rankSourceCandidates} from '../../server/source-search-ranking';
import {verifiedJudgmentCitation,verifiedJudgmentTitle,prepareJudgmentDetail} from '../../server/citation-verify';
test('incomplete PLD display uses only a unique matching report from the verified own header',()=>{
 const opening=`Court Name: Supreme Court of Pakistan\nTitle: QA Wife vs QA Husband\nReported As: P L D 2026 Supreme Court 91\n\n${'Judicial reasoning about dissolution. '.repeat(30)}`;
 const record={citation:'2026 PLD 91',title:'QA Wife vs QA Husband',court:'Supreme Court of Pakistan',opening,textStatus:'own'};
 assert.equal(verifiedJudgmentCitation(record),'PLD 2026 Supreme Court 91');
 assert.equal(prepareJudgmentDetail({...record,id:'case',fullText:opening},record).citation,'PLD 2026 Supreme Court 91');
 for(const citation of ['', '2026 PLD 92', 'PLD 2026 Supreme Court 91', '2026 PLD 91, 2026 SCMR 1'])assert.equal(verifiedJudgmentCitation({...record,citation}),citation);
 assert.equal(verifiedJudgmentCitation({...record,textStatus:'unknown'}),record.citation);
 assert.equal(verifiedJudgmentCitation({...record,court:'Lahore High Court'}),record.citation);
});
test('legal comparisons using vs or versus are not treated as party names',()=>{
 const bail={title:'Actual accused vs State',summary:'Pre-arrest bail and post-arrest bail have different requirements under sections 497 and 498 CrPC.'};
 for(const join of ['vs','v.','versus'])assert.deepEqual(rankSourceCandidates([bail],`Explain pre-arrest bail ${join} post-arrest bail under sections 497 and 498 CrPC`),[bail]);
 const civil={title:'Actual litigants vs Respondent',summary:'A civil appeal differs from civil revision in jurisdiction and scope.'};
 assert.deepEqual(rankSourceCandidates([civil],'civil appeal vs civil revision'),[civil]);
 assert.deepEqual(rankSourceCandidates([civil],'Explain section 96 CPC vs section 115 CPC civil appeal and revision'),[civil]);
 assert.deepEqual(rankSourceCandidates([civil],'CPC 96 versus CPC 115'),[civil]);
});
test('absence-of-inquiry requests reject generic back pay and an inquiry that actually occurred',()=>{
 const generic={title:'QA back pay',summary:'Reinstatement was granted with back benefits.'};
 const held={title:'QA defective inquiry',summary:'A domestic enquiry was held. Dismissal was set aside on technical grounds, with back benefits.'};
 const absent={title:'QA no inquiry',summary:'Dismissal without a domestic enquiry was unlawful; reinstatement and back benefits were considered.'};
 const citing={title:'QA citing a different case',summary:'In a cited decision, dismissal was without enquiry. In this peculiar case, the enquiry has been conducted properly. Back benefits were considered.'};
 const noDefect={title:'QA inquiry upheld',summary:'There was no procedural defect in the domestic inquiry. Back benefits were refused.'};
 const conditional={title:'QA fresh enquiry',summary:'If no enquiry is held, back benefits would not be payable. A fresh enquiry was permitted after a technical defect.'};
 const defective={title:'QA natural justice',summary:'The enquiry was not held in accordance with natural justice. Fresh enquiry was permitted.'};
 assert.deepEqual(rankSourceCandidates([generic,held,citing,noDefect,conditional,defective,absent],'Industrial Relations Act reinstatement back benefits dismissal without domestic inquiry'),[absent]);
 assert.equal(rankSourceCandidates([held],'Industrial Relations Act reinstatement after defective inquiry')[0],held);
});
test('security-cheque searches withhold generic bail and compromise cases before the result cap',()=>{
 const generic={title:'QA generic bail',summary:'Post-arrest bail under 489-F was granted on further inquiry.'};
 const compromise={title:'QA compromise',summary:'A dishonoured cheque compromise was accepted; post-arrest bail granted.'};
 const security={title:'QA security cheque',summary:'Post-arrest bail: a guarantee-cum-security cheque raised further inquiry under 489-F.'};
 assert.deepEqual(rankSourceCandidates([generic,compromise,security],'PPC 489-F dishonoured security cheque post-arrest bail further inquiry'),[security]);
 assert.equal(rankSourceCandidates([generic],'cheque post-arrest bail')[0],generic);
 const deep={title:'QA security cheque',summary:'A guarantee-cum-security cheque raised further inquiry.',sourceOpening:'CrPC 497(2). Post-arrest bail was sought and granted.'};
 assert.deepEqual(rankSourceCandidates([deep],'security cheque post-arrest bail further inquiry'),[deep]);
 assert.deepEqual(rankSourceCandidates([{...deep,sourceOpening:'CrPC 498. Pre-arrest bail was sought.'}],'security cheque post-arrest bail further inquiry'),[]);
});
test('party and subject matches outrank incidental citations and unrelated domains',()=>{
 const target={title:'Ghulam Murtaza vs The State',summary:'Control of narcotic substances. Sentencing standards by drug quantity.',authorityScore:300};
 const rent={title:'Landlord vs Tenant',summary:'A rent appeal citing Ghulam Murtaza vs The State.'};
 const other={title:'Ghulam Murtaza vs The State',summary:'A murder appeal discussing common intention.'};
 assert.equal(rankSourceCandidates([rent,other,target],'Ghulam Murtaza v The State narcotics sentencing')[0],target);
 assert.deepEqual(rankSourceCandidates([rent,other,target],'Ghulam Murtaza v The State narcotics sentencing'),[target]);
 assert.deepEqual(rankSourceCandidates([rent,other,target],'What did Ghulam Murtaza v The State decide about narcotics sentencing?'),[target]);
 assert.deepEqual(rankSourceCandidates([{title:'Malik vs State',summary:'Bail allowed.'}],'Ali v State bail'),[]);
 assert.equal(rankSourceCandidates([other],'Ghulam Murtaza v The State')[0],other);
});
test('verified source header supplies the case title without rewriting original text',()=>{
 const opening=`Court Name: Supreme Court of Pakistan\nTitle: RIAZ AHMAD vs THE STATE\nCase No.: Criminal Petitions Nos.271 and 272 of 2007\nDate of Judgment:2007-10-23\nReported As: 2009 SCMR 725\nResult: Pre-arrest bail refused\n\nJudgment\n${'The court considered pre-arrest bail. '.repeat(20)}`;
 const record={citation:'2009 SCMR 725',title:'considerations for the grant of bail before arrest and after arrest are altogether different and reference is made to Riaz Ahmad vs. The State',court:'Supreme Court of Pakistan',opening,textStatus:'own'};
 assert.equal(verifiedJudgmentTitle(record),'RIAZ AHMAD vs THE STATE');
 const detail=prepareJudgmentDetail({...record,id:'case',fullText:opening},record);assert.equal(detail.title,'RIAZ AHMAD vs THE STATE');assert.equal(detail.fullText,opening);
});

test('pre-arrest queries exclude rent disputes and post-arrest-only evidence without preferring a bail outcome',()=>{
 assert.equal(matchesBailIssue('pre-arrest bail','Landlord seeks eviction for rent arrears.'),false);
 assert.equal(matchesBailIssue('pre-arrest bail','Post-arrest bail was allowed after investigation.'),false);
 assert.equal(matchesBailIssue('pre-arrest bail','Bail before arrest was refused for want of supporting evidence.'),true);
 assert.equal(matchesBailIssue('pre-arrest bail','Anticipatory bail was confirmed.'),true);
 assert.equal(matchesBailIssue('قبل از گرفتاری ضمانت','Post-arrest bail was allowed.'),false);
 assert.equal(matchesBailIssue('pre-arrest bail','Pre‑arrest bail was confirmed.'),true);
 assert.equal(matchesBailIssue('post-arrest bail','Bail after arrest was granted.'),true);
});
