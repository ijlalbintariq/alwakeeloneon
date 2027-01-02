import test from 'node:test';
import assert from 'node:assert/strict';
import { PgDialect } from 'drizzle-orm/pg-core';

test('catalog discovery ranks tail constraints without unbounded query expansion', async () => {
  process.env.DATABASE_URL = 'postgresql://localhost:5432/dummy_test_db';
  process.env.PGHOST = 'localhost';
  const { db, pool } = await import('../../server/db');
  const { storage } = await import('../../server/storage');
  const original = db.execute;
  const requests: any[] = [];
  try {
    db.execute = async (query: any) => {
      requests.push(new PgDialect().sqlToQuery(query));
      return { rows: [] };
    };
    await storage.searchJudgmentsCatalog({ query: 'Industrial Relations Act reinstatement back benefits dismissal without domestic inquiry', limit: 2 });
    const terms = requests.flatMap(query => query.params).filter(value => typeof value === 'string' && value.includes(' | '));
    assert.ok(terms.some(value => /domestic/.test(value) && /inquiry/.test(value)), 'tail issue must influence indexed ranking');
    requests.length = 0;
    await storage.searchJudgmentsCatalog({ query: Array.from({ length: 100 }, (_, i) => `constraint${i}`).join(' '), limit: 2 });
    for (const value of requests.flatMap(query => query.params).filter(value => typeof value === 'string' && value.includes(' | '))) {
      assert.ok(value.split(' | ').length <= 24);
    }
  } finally {
    db.execute = original;
    await pool.end();
  }
});
