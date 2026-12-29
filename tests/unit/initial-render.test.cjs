const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const root=path.join(__dirname,'../..');
const source=fs.readFileSync(path.join(root,'server/static.ts'),'utf8');
const body=source.match(/export function appShellFallback\(block: string, preserveReader = false\): string \{([\s\S]*?)\n\}/)[1];
const fallback=new Function('block','preserveReader',body);
test('SPA fallback is available without JavaScript and cannot flash before React',()=>{
 const text='<div id="seo-prerender">Research information</div>';
 assert.equal(fallback(text,false),`<noscript data-app-fallback>${text}</noscript>`);
 assert.match(source,/appShellFallback\(preRenderBlock, Boolean\(judgmentMatch\)\)/);
});
test('public judgment reader remains available before the app starts',()=>{
 const text='<div id="seo-prerender">Original judgment text</div>';
 assert.equal(fallback(text,true),text);
});
test('core React bundle excludes unrelated react-named packages',()=>{
 const config=fs.readFileSync(path.join(root,'vite.config.ts'),'utf8');
 const body=config.match(/manualChunks\(id\) \{([\s\S]*?)\n        \}/)[1];
 const chunk=new Function('id',body);
 assert.equal(chunk('/app/node_modules/react-dom/client.js'),'vendor-react');
 assert.equal(chunk('/app/node_modules/react/index.js'),'vendor-react');
 assert.equal(chunk('/app/node_modules/react-markdown/index.js'),undefined);
 assert.equal(chunk('/app/node_modules/lucide-react/dist/index.js'),'vendor-icons');
 assert.equal(chunk('/app/node_modules/@radix-ui/react-dialog/index.js'),'vendor-radix');
});
