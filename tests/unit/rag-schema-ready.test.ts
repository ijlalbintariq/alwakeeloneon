import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
const source=ts.createSourceFile('vector-store.ts',fs.readFileSync('server/rag/vector-store.ts','utf8'),ts.ScriptTarget.Latest,true);
const fn=source.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='ensureRagSchema')!;
const code=ts.transpileModule(fn.getText(source).replace(/^export\s+/,''),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
test('an existing corpus requires no DDL and failed initialization is retried',async()=>{
 const calls:string[]=[];let ready=true;
 const pool={query:async(sql:string)=>{calls.push(sql);if(sql.startsWith('SELECT'))return {rows:[{ready}]};throw Error('DDL denied');}};
 const ensure=new Function('pool',`let schemaEnsured=false;const dbAvailable=true;${code};return ensureRagSchema;`)(pool);
 await ensure();await ensure();assert.equal(calls.length,1);assert.match(calls[0],/parent_chunk_id/);
 ready=false;calls.length=0;
 const retry=new Function('pool',`let schemaEnsured=false;const dbAvailable=true;${code};return ensureRagSchema;`)(pool);
 await assert.rejects(retry(),/DDL denied/);ready=true;await retry();assert.equal(calls.filter(s=>s.startsWith('SELECT')).length,2);
});
