import test from 'node:test';
import assert from 'node:assert/strict';
process.env.RAG_EMBEDDING_PROVIDER='bge-m3';
const {embedTextLocal}=await import('../../server/rag/embedding-local');
test('local embeddings validate vectors and honor the caller timeout',async()=>{
  const saved=globalThis.fetch;
  const keepAlive=setTimeout(()=>{},1000);
  try {
    globalThis.fetch=async()=>new Response(JSON.stringify([Array(1024).fill(0.1)]),{status:200});
    assert.equal((await embedTextLocal('bail',1024,50)).length,1024);
    globalThis.fetch=async()=>new Response(JSON.stringify([[0.1]]),{status:200});
    await assert.rejects(embedTextLocal('bail',1024,50),/Invalid BGE-M3 response/);
    globalThis.fetch=async(_url,options)=>new Promise((_resolve,reject)=>{
      const signal=options!.signal!;
      signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
    });
    await assert.rejects(embedTextLocal('bail',1024,20),{name:'TimeoutError'});
  } finally {clearTimeout(keepAlive);globalThis.fetch=saved;}
});
