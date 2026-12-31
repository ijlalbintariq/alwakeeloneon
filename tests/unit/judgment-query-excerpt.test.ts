import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import ts from 'typescript';
const source=ts.createSourceFile('storage.ts',fs.readFileSync('server/storage.ts','utf8'),ts.ScriptTarget.Latest,true);
const klass=source.statements.find(n=>ts.isClassDeclaration(n)&&n.name?.text==='DatabaseStorage') as ts.ClassDeclaration;
const fn=klass.members.find(n=>ts.isMethodDeclaration(n)&&n.name.getText(source)==='formatJudgmentRowToCaseLaw')!;
const js=ts.transpileModule(`class Reader {${fn.getText(source)}}`,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
test('query excerpts reach the reviewer instead of unrelated opening headnotes',()=>{
 const deps={TITLE_HEADER_REGEX:/Title:(.*)/,COURT_NAME_HEADER_REGEX:/Court Name:(.*)/,COURT_HEADER_REGEX:/Court:(.*)/,MULTIPLE_SPACES_REGEX:/\s+/g,PLACEHOLDER_TITLE_REGEX:/^placeholder$/,PLACEHOLDER_HEADNOTES_REGEX:/^placeholder$/,looksLikeRealCaseTitle:()=>true,isMetadataOnlySummary:()=>false,extractSubstantiveSummary:()=> 'Generic introduction',cleanCaseTitle:(s:string)=>s};
 const reader=new Function(...Object.keys(deps),`${js};return new Reader()`)(...Object.values(deps));
 const result=reader.formatJudgmentRowToCaseLaw({id:'12345678',title:'Ghulam Murtaza vs State',citationString:'PLD 2009 Lahore 362',fullTextHead:'source header',headnotes:'Generic opening headnote',matchedExcerpt:'The <m>narcotics</m> sentence was considered in the source text.'});
 assert.equal(result.summary,'The narcotics sentence was considered in the source text.');assert.equal(result.title,'Ghulam Murtaza vs State');
 const fallback=reader.formatJudgmentRowToCaseLaw({id:'12345678',title:'A vs B',citationString:'2024 SCMR 1',headnotes:'Existing source headnote'});assert.equal(fallback.summary,'Existing source headnote');
});
