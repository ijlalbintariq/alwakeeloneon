const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../../client/index.html'),'utf8');
const code=html.match(/<script>([\s\S]*?)<\/script>/)[1];
const script=new vm.Script(code);
for(const [theme,prefersDark,light] of [['light',true,true],['dark',false,false],['system',false,true],['system',true,false],[null,false,false],['unknown',false,false]]){
 test(`initial theme ${theme}, dark preference ${prefersDark}`,()=>{
  const classes=new Set(['dark']);
  script.runInNewContext({localStorage:{getItem:()=>theme},window:{matchMedia:()=>({matches:prefersDark})},document:{documentElement:{classList:{toggle:(name,enabled)=>enabled?classes.add(name):classes.delete(name)}}}});
  assert.equal(classes.has('light'),light);assert.equal(classes.has('dark'),!light);
 });
}
test('blocked storage keeps the default theme',()=>{
 const classes=new Set(['dark']);
 script.runInNewContext({localStorage:{getItem:()=>{throw Error('blocked')}},document:{documentElement:{classList:{toggle:()=>{throw Error('unexpected mutation')}}}}});
 assert.deepEqual([...classes],['dark']);
});
