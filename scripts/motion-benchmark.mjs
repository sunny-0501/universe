// Actual WebGL submission cadence, sampled in one Chrome for fair comparison.
// This measures presented animation cadence, not isolated GPU execution time.
import {mkdir,writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {findChrome,headlessArgs,launchChrome,preflightChrome} from './lib/chrome.mjs';
import {chromeSentinel,assertOwnBrowser} from './lib/ports.mjs';
import {connectCdp} from './lib/cdp.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const scratch=process.env.PI_SCRATCH_DIR||path.join(root,'Temp');await mkdir(scratch,{recursive:true});process.env.TEMP=scratch;process.env.TMP=scratch;
if(process.platform==='win32'&&!process.env.CHROME_PATH)for(const f of ['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'])if(existsSync(f)){process.env.CHROME_PATH=f;break;}
const baseline=process.argv.includes('--baseline');
const report={capturedAt:new Date().toISOString(),method:'WebGL draw submission grouped by requestAnimationFrame timestamp; same browser and viewport; no software-renderer flags',viewport:[1440,900],samples:[]};
const locations=[['original','http://127.0.0.1:4317/'],['v2','http://127.0.0.1:4325/'],...baseline?[]:[['v3','http://127.0.0.1:4321/']]];
const folder=path.join(root,'docs/motion-quality');await mkdir(folder,{recursive:true});
const port=27014;await preflightChrome({role:'motion-metrics',port,tool:'motion-benchmark.mjs'});const sentinel=chromeSentinel();
const chrome=launchChrome({bin:process.env.CHROME_PATH||await findChrome(),role:'motion-metrics',port,tool:'motion-benchmark.mjs',args:[...headlessArgs({port,width:1440,height:900,sentinelUrl:sentinel.url}),'--hide-scrollbars']});
let cdp;
try{
  const target=await assertOwnBrowser({port,sentinel,tool:'motion-benchmark.mjs',pid:chrome.pid});cdp=await connectCdp(target.webSocketDebuggerUrl,{defaultTimeoutMs:25000});
  await cdp.send('Page.enable');await cdp.send('Runtime.enable');await cdp.send('Network.enable');await cdp.send('Network.setCacheDisabled',{cacheDisabled:true});
  await cdp.send('Page.addScriptToEvaluateOnNewDocument',{source:`(()=>{sessionStorage.setItem('aster-boot','seen');sessionStorage.setItem('xingxu-boot','seen');localStorage.removeItem('aster-motion');localStorage.removeItem('xingxu-motion');let stamp=0,last=-1;const native=requestAnimationFrame;window.requestAnimationFrame=function(fn){return native.call(window,t=>{stamp=t;fn(t)})};window.__drawStats={active:false,ticks:[],draws:0};for(const type of [window.WebGLRenderingContext,window.WebGL2RenderingContext]){if(!type)continue;for(const name of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced']){const fn=type.prototype[name];if(!fn)continue;type.prototype[name]=function(...args){const s=window.__drawStats;if(s.active){s.draws++;if(last!==stamp){last=stamp;s.ticks.push(stamp)}}return fn.apply(this,args)}}}})()`});
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  for(const [name,url]of locations){
    await cdp.send('Page.navigate',{url});let ready=false;const t=Date.now();while(Date.now()-t<24000){try{ready=await cdp.evaluate("document.querySelector('#visual-world')?.dataset.loadState==='ready' && document.querySelector('#visual-world')?.dataset.phase==='settled' && !document.documentElement.classList.contains('booting')");}catch{}if(ready)break;await wait(100);}if(!ready)throw new Error('Scene never settled: '+name);
    await wait(1000);await cdp.evaluate("__drawStats.ticks=[];__drawStats.draws=0;__drawStats.active=true");await wait(4000);
    const result=await cdp.evaluate(`(()=>{__drawStats.active=false;const t=__drawStats.ticks,intervals=t.slice(1).map((x,i)=>x-t[i]).filter(x=>x>0),sorted=[...intervals].sort((a,b)=>a-b),q=p=>sorted[Math.floor((sorted.length-1)*p)]||0;return {frames:t.length,fps:t.length>1?(t.length-1)*1000/(t.at(-1)-t[0]):0,medianIntervalMs:q(.5),p95IntervalMs:q(.95),drawCalls:__drawStats.draws,renderer:document.querySelector('#visual-world').dataset.renderer,state:{...document.querySelector('#visual-world').dataset}}})()`);
    const shot=await cdp.send('Page.captureScreenshot',{format:'jpeg',quality:90});await writeFile(path.join(folder,name+'-idle.jpg'),Buffer.from(shot.data,'base64'));
    await cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:1180,y:390});await cdp.send('Input.dispatchMouseEvent',{type:'mousePressed',x:1180,y:390,button:'left',clickCount:1});await wait(550);
    const held=await cdp.send('Page.captureScreenshot',{format:'jpeg',quality:90});await writeFile(path.join(folder,name+'-press.jpg'),Buffer.from(held.data,'base64'));await cdp.send('Input.dispatchMouseEvent',{type:'mouseReleased',x:1180,y:390,button:'left',clickCount:1});
    report.samples.push({name,...result});console.log(name+': '+result.fps.toFixed(1)+' rendered fps, p95 '+result.p95IntervalMs.toFixed(1)+' ms, '+result.drawCalls+' draw calls');
  }
  report.status='complete';
}catch(error){report.status='failed';report.error=error.stack;process.exitCode=1;console.error(error.stack);}finally{await writeFile(path.join(folder,baseline?'baseline.json':'comparison.json'),JSON.stringify(report,null,2));cdp?.close();chrome.reap();}
