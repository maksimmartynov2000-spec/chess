// echo '[{"w":393,"h":852,"d":3,"out":"x.png","js":"shot({...})"}]' | node .work/lab/lab.js
const {chromium}=require('/opt/node-tools/node_modules/playwright');const path=require('path');const W=path.resolve(__dirname,'..');
(async()=>{const jobs=JSON.parse(require('fs').readFileSync(0,'utf8'));
for(const j of jobs){const b=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
const p=await b.newPage({viewport:{width:j.w||393,height:j.h||852},deviceScaleFactor:j.d||1});
p.on('console',m=>{const t=m.text();if(!/GPU stall|Automatic fallback/.test(t))console.log('['+(j.out||'')+']',t.slice(0,900))});p.on('pageerror',e=>console.log('ERR',e.stack.slice(0,600)));
await p.goto('http://127.0.0.1:'+(process.env.PORT)+'/.work/lab/lab.html');await p.waitForFunction(()=>window.ready||window.err,null,{timeout:120000});
const t=Date.now();const r=await p.evaluate(j.js);if(r!==undefined&&r!==null)console.log(j.out,JSON.stringify(r));
if(j.out)await p.screenshot({path:path.join(W,j.out),timeout:120000});console.log(j.out,Date.now()-t,'ms');await b.close()}})();
