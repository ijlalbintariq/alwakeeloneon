import test from 'node:test';
import assert from 'node:assert/strict';
import { publicJudgmentReference } from '../../shared/public-judgment-reference';
const id = '11111111-1111-4111-8111-111111111111';
test('URLs preserve legacy versus current UUID namespaces', () => {
  assert.deepEqual(publicJudgmentReference(id), {kind:'current',value:id});
  assert.deepEqual(publicJudgmentReference(`https://www.alwakeelo.com/judgment/${id}`), {kind:'legacy',value:id});
  assert.deepEqual(publicJudgmentReference(`/judgment/current/${id}`), {kind:'current',value:id});
  assert.deepEqual(publicJudgmentReference('https://www.alwakeelo.com/judgment/PLD%202004%20SC%20694'), {kind:'citation',value:'PLD 2004 SC 694'});
});
test('reader resolution never fetches external hosts or accepts credential-bearing URLs', () => {
  for (const value of [`https://example.test/judgment/${id}`,`https://www.alwakeelo.com:444/judgment/${id}`,
    `https://user:password@www.alwakeelo.com/judgment/${id}`,`http://www.alwakeelo.com/judgment/${id}`,
    '/api/private/documents', '/judgment/current/1995-SCMR-362']) assert.throws(()=>publicJudgmentReference(value));
});
