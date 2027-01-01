import test from 'node:test';import assert from 'node:assert/strict';
import {savedNoteSummary,savedCitationNote} from '../../server/saved-judgment-research';
test('stored drafts are source-bound, labelled and never generated on read',()=>{
 const row={state:'draft',source_sha256:'current',flags:['source_conflict'],note:{summary:'Saved facts',decision:'Saved disposition',ratio_decidendi:'Saved proposed ratio',decision_evidence:'Source quote',source_conflicts:['Amount unclear']}};
 assert.equal(savedNoteSummary(row,'changed'),null);assert.equal(savedNoteSummary({...row,state:'source_review'},'current'),null);
 const value=savedNoteSummary(row,'current')!;assert.equal(value.provenance,'saved_bulk_ai_draft');assert.equal(value.reviewStatus,'unreviewed_ai_draft');
 assert.equal(value.result,'Saved disposition');assert.deepEqual(value.flags,['source_conflict']);assert.deepEqual(value.evidence,['Source quote']);assert.deepEqual(value.sourceConflicts,['Amount unclear']);
});
test('citation draft requires analyzed evidence, current source quote, court actor and matched target',()=>{
 const row={state:'analyzed',quote_current:true,evidence_checked:{treatment_quote_matched:true,verified_target_citation:true},proposal:{actor:'issuing_court',treatment_subject:'cited_case',treatment:'distinguished',quote:'The authority is distinguishable on facts.'}};
 assert.equal(savedCitationNote(row)?.reviewStatus,'unreviewed_ai_proposal');
 for(const changed of [{state:'needs_review'},{quote_current:false},{evidence_checked:{treatment_quote_matched:false}},{proposal:{...row.proposal,actor:'counsel'}}])assert.equal(savedCitationNote({...row,...changed}),null);
 assert.equal(savedCitationNote(null),null);
});
