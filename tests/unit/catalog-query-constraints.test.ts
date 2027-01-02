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
    assert.ok(terms.some(value => value.includes('(inquiry | enquiry)') && value.includes('(no | without)')), 'original bodies with empty headnotes need focused indexed discovery');
    const cap = /LIMIT \$(\d+)/.exec(requests[0].sql)!;
    assert.equal(requests[0].params[Number(cap[1])-1],24,'bound expensive body headline candidates independently of browse size');
    requests.length = 0;
    await storage.searchJudgmentsCatalog({ query: Array.from({ length: 100 }, (_, i) => `constraint${i}`).join(' '), limit: 2 });
    for (const value of requests.flatMap(query => query.params).filter(value => typeof value === 'string' && value.includes(' | '))) {
      assert.ok(value.split(' | ').length <= 24);
    }
    let calls = 0;
    const id = '6cb35772-22ac-5a9e-939f-bcf2c2013a91';
    db.execute = async () => ({rows: calls++ ? [] : [
      {id:'00000000-0000-4000-8000-000000000001',matchedExcerpt:'If no enquiry is held, back benefits will not be payable.'},
      {id,title:'QA source',matchedExcerpt:'Dismissal without a proper <m>domestic</m> <m>inquiry</m> was unlawful; reinstatement with back benefits followed.'},
    ]});
    const found = await storage.searchJudgmentsCatalog({query:'dismissal without domestic inquiry reinstatement back benefits',limit:1});
    assert.equal((found[0] as any)?.judgmentId,id,'strip highlight tags and apply the issue filter before the catalog cap');
  } finally {
    db.execute = original;
    await pool.end();
  }
});
