import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import ts from 'typescript';
const source=ts.createSourceFile('engine.ts',fs.readFileSync('server/pipeline/retrieval-engine.ts','utf8'),ts.ScriptTarget.Latest,true);
function fn(name:string,deps:Record<string,unknown>={}){const n=source.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text===name)!;const js=ts.transpileModule('('+n.getText(source)+')',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;return new Function(...Object.keys(deps),'return '+js)(...Object.values(deps));}
const titleForRef=fn('titleForRef'),cleanSection=fn('cleanSection');
test('broad research excludes omitted provisions while historical and exact lookups remain available',()=>{
 const omitted=fn('omittedProvisionForResearch');
 assert.equal(omitted('Omitted\n\nIndustrial Relations Ordinance 1969. Commentary ...','dismissal and reinstatement'),true);
 assert.equal(omitted('[Repealed] by amendment','dismissal and reinstatement'),true);
 assert.equal(omitted('Omitted\nHistorical text','history of omitted industrial relations sections'),false);
 assert.equal(omitted('Recovery of money due from an employer under an award','reinstatement and back benefits'),false);
});
test('an exact section never substitutes a different Act sharing the section number',async()=>{
 const rows=[{shortTitle:'Pakistan Penal Code 1860',section:'497'},{shortTitle:'Companies Ordinance 1984',section:'497'},{shortTitle:'Criminal Procedure Code Cr P C 1898',section:'497',description:'Original CrPC provision'}];
 const storage={getStatuteByTitleAndSection:async()=>undefined,searchStatutes:async()=>rows};
 const get=fn('fetchStatutes',{storage,titleForRef,cleanSection,STATUTE_TIMEOUT_MS:1000,withTimeout:async(p:any)=>p});
 const result=await get({statuteRef:{fullName:'Code of Criminal Procedure',sectionOrArticle:'497'}},5);
 assert.equal(result.length,1);assert.equal(result[0].shortTitle,rows[2].shortTitle);
 rows.splice(2,1);assert.deepEqual(await get({statuteRef:{fullName:'Code of Criminal Procedure',sectionOrArticle:'497'}},5),[]);
 assert.equal(titleForRef('Companies Act 2016','Companies Act 2017'),undefined);
});
