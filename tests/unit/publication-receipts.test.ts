import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';

const sha='a'.repeat(64), id='11111111-1111-4111-8111-111111111111';
const file='server/publication-receipts.ts';
const ast=ts.createSourceFile(file,fs.readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true);
const fn=ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='registerPublicationReceipts')!;
const code=ts.transpileModule(fn.getText(ast).replace(/^export\s+/,''),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
function harness(batches:any[][],indexable=true) {
  const routes=new Map<string,any>(), queries:any[]=[];let encodings=0;
  const deps={pool:{async query(sql:string,args:any[]){queries.push({sql,args});return {rows:batches.shift()||[]};}},
    getIndexableJudgmentIds:async()=>new Set(indexable?[id]:[]),
    judgmentSourceUrl:(id:string)=>`https://www.alwakeelo.com/judgment/current/${id}`,
    judgmentContainsExcerpt:(body:string,text:string)=>body.includes(text),
    embedRepairedTexts:async(texts:string[])=>{encodings++;return texts.map(()=>[1,...Array(1023).fill(0)]);},
    createRateLimiter:()=>()=>{},process:{env:{RAG_EMBEDDING_PROVIDER:'bge-m3'}}};
  const register=new Function(...Object.keys(deps),`let activeSourceEmbedding=false;${code};return registerPublicationReceipts;`)(...Object.values(deps));
  register({get:(path:string,handler:any)=>routes.set('GET '+path,handler),post:(path:string,...handlers:any[])=>routes.set('POST '+path,handlers.at(-1))});
  const response=()=>({statusCode:200,headers:{} as any,body:null as any,
    status(n:number){this.statusCode=n;return this;},setHeader(k:string,v:string){this.headers[k]=v;},json(value:any){this.body=value;return this;}});
  return {routes,queries,response,encodings:()=>encodings};
}
test('publication waits for source identity and local embeddings before advertising readiness',async()=>{
  for(const [row,indexable,ready] of [[{id,version:3,embedded:true},true,true],[{id,version:3,embedded:false},true,false],[{id,version:3,embedded:true},false,false],[{id,version:4,embedded:true},true,false]] as any[]) {
    const h=harness([[],[row]],indexable),res=h.response();
    await h.routes.get('GET /api/public/judgment-publication/:sha/:revision')({params:{sha,revision:'3'}},res);
    assert.equal(res.body.ready,ready);
    if(ready){assert.equal(res.body.sourceUrl,`https://www.alwakeelo.com/judgment/current/${id}`);assert.equal(res.body.google,'sitemap_eligible');assert.equal(res.body.sourceVerified,false);}
  }
});
test('held sources and invalid references cannot claim a receipt',async()=>{
  const h=harness([[{version:3}]]),res=h.response();
  await h.routes.get('GET /api/public/judgment-publication/:sha/:revision')({params:{sha,revision:'3'}},res);
  assert.equal(res.body.state,'source_identity_held');assert.equal(h.queries.length,1);
  const bad=h.response();await h.routes.get('GET /api/public/judgment-publication/:sha/:revision')({params:{sha:'../private',revision:'3'}},bad);
  assert.equal(bad.statusCode,400);assert.equal(h.queries.length,1);
});
test('source encoder rejects arbitrary passages and only encodes the exact imported revision',async()=>{
  const h=harness([[{id,version:3,full_text:'Original approved court passage'}],[{id,version:3,full_text:'Original approved court passage'}]]);
  const handler=h.routes.get('POST /api/public/judgment-publication/embeddings');
  const bad=h.response();await handler({body:{sha,revision:3,texts:['Unrelated text']}},bad);
  assert.equal(bad.statusCode,409);assert.equal(h.encodings(),0);
  const good=h.response();await handler({body:{sha,revision:3,texts:['approved court passage']}},good);
  assert.equal(good.body.provider,'local_vps');assert.equal(good.body.embeddings[0].length,1024);assert.equal(h.encodings(),1);
  assert.match(h.queries[0].sql,/d.version=\$2/);assert.match(h.queries[0].sql,/oracle_source_holds/);
});
