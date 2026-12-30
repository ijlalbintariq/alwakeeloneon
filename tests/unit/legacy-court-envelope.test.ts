import test from 'node:test';
import assert from 'node:assert/strict';
import { legacyCourtDocument, courtDecisionDate } from '../../server/legacy-court-envelope';
import { assessJudgmentIdentity } from '../../server/citation-verify';
const native = `Court Name: Supreme Court of Pakistan\nTitle: Ahmad Muhammad Khan vs The State\nCase No.: Civil Appeal No. 12 of 2024\nDate of Judgment: 2024-06-06\nJUDGMENT\n${'The court considered the original record and decided the appeal. '.repeat(15)}`;
const envelope = `COURT: Supreme Court of Pakistan\nCASE NO: provisional case field\nCITATION: 2030 SHC 9999\nPARTIES: provisional field\nORDER DATE: 01-JAN-30\nBENCH: provisional field\n------------------------------------------------------------\n`;
test('only the complete known administrative envelope can be separated', () => {
  assert.equal(legacyCourtDocument(envelope + native)?.body, native);
  assert.equal(legacyCourtDocument('CITATION: 2024 SCMR 123\n' + native), null);
  assert.equal(legacyCourtDocument(envelope + 'An incomplete source.'), null);
});
test('unreported source validation uses actual court heading without rewriting source', () => {
  const record = {citation: '', title: 'Ahmad Muhammad Khan vs The State', court: 'Supreme Court of Pakistan', opening: envelope + native, textStatus: 'own'};
  assert.equal(assessJudgmentIdentity(record).textIntegrity, 'own');
  assert.equal(record.opening, envelope + native);
  assert.notEqual(assessJudgmentIdentity({...record, title: 'Different Person vs The State'}).textIntegrity, 'own');
  assert.notEqual(assessJudgmentIdentity({...record, citation: '2030 SHC 9999'}).textIntegrity, 'own');
});
test('a hearing date is not a decision date and impossible dates are rejected', () => {
  assert.equal(courtDecisionDate(native), '2024-06-06');
  assert.equal(courtDecisionDate('Date of hearing: 05.02.2026'), null);
  assert.equal(courtDecisionDate('Date of order: 31.02.2026'), null);
});
