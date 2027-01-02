import test from 'node:test';
import assert from 'node:assert/strict';
import { PgDialect } from 'drizzle-orm/pg-core';

test('a court-qualified citation resolves verified formatted copies but not different parties', async () => {
  process.env.DATABASE_URL = 'postgresql://localhost:5432/dummy_test_db';
  process.env.PGHOST = 'localhost';
  const { db, pool } = await import('../../server/db');
  const { resolveJudgment } = await import('../../server/citation-verify');
  const original = db.select;
  const title = 'QA Wife vs QA Husband';
  const opening = (name: string) => `Court Name: Supreme Court of Pakistan\nTitle: ${name}\nReported As: P L D 2026 Supreme Court 91\n${'Judicial reasoning. '.repeat(30)}`;
  let different = false, phase = 0;
  try {
    db.select = (fields: any) => ({ from: () => {
      if (fields.code) return Promise.resolve([{ id: 1, code: 'PLD' }]);
      return { where: () => {
        if (fields.text) return Promise.resolve([]);
        assert.match(new PgDialect().sqlToQuery(fields.__lookupOpening).sql, /left\(/i, 'report copies require their own headers');
        return { limit: async () => ++phase % 2 ? [0, 1].map(i => ({
          id: String(i), __lookupId: String(i), __lookupCourt: 'Supreme Court of Pakistan',
          __lookupCitation: i ? '2026 PLD 91' : 'P L D 2026 Supreme Court 91',
          __lookupTitle: i && different ? 'Different Wife vs Different Husband' : title,
          __lookupStatus: 'own', __lookupOpening: opening(i && different ? 'Different Wife vs Different Husband' : title),
        })) : [] };
      } };
    } });
    assert.equal((await resolveJudgment('PLD 2026 Supreme Court 91', { id: 'id' }))?.id, '0');
    different = true; phase = 0;
    assert.equal(await resolveJudgment('PLD 2026 Supreme Court 91', { id: 'id' }), undefined);
  } finally { db.select = original; await pool.end(); }
});
