import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile,readdir} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {findChrome,headlessArgs,launchChrome,preflightChrome} from './lib/chrome.mjs';
import {chromeSentinel,assertOwnBrowser} from './lib/ports.mjs';
import {connectCdp} from './lib/cdp.mjs';
import SITE from '../content/site-data.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const evidence=process.env.TEST_EVIDENCE_DIR||path.join(root,'docs/compare');await mkdir(evidence,{recursive:true});
const reportPath=process.env.TEST_EVIDENCE_DIR?path.join(evidence,'acceptance.json'):path.join(root,'docs/acceptance-report.json');
const scratch=process.env.PI_SCRATCH_DIR||path.join(root,'Temp');await mkdir(scratch,{recursive:true});
const downloads=path.join(scratch,'astronomy-downloads-'+Date.now());await mkdir(downloads,{recursive:true});
process.env.TEMP=scratch;process.env.TMP=scratch;
if(process.platform==='win32'&&!process.env.CHROME_PATH){for(const p of ['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'])if(existsSync(p)){process.env.CHROME_PATH=p;break;}}
const base=process.env.TEST_BASE||'http://127.0.0.1:4321';
const port=27012,checks=[],routeResults=[],errors=[],failed=[],external=[];
const report={version:5,startedAt:new Date().toISOString(),base,checks,routes:routeResults,errors,failed,external};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const check=(condition,label)=>{assert.ok(condition,label);checks.push(label);console.log('PASS '+label);};
await preflightChrome({role:'acceptance',port,tool:'acceptance.mjs'});
const sentinel=chromeSentinel();const chrome=launchChrome({bin:process.env.CHROME_PATH||await findChrome(),role:'acceptance',port,tool:'acceptance.mjs',args:[...headlessArgs({port,width:1440,height:900,sentinelUrl:sentinel.url}),'--hide-scrollbars']});
let cdp,context='startup';
try{
  const target=await assertOwnBrowser({port,sentinel,tool:'acceptance.mjs',pid:chrome.pid});
  cdp=await connectCdp(target.webSocketDebuggerUrl,{defaultTimeoutMs:20000});
  const evaluate=expression=>cdp.evaluate(expression);
  cdp.on('Runtime.exceptionThrown',p=>errors.push({context,message:p.exceptionDetails.exception?.description||p.exceptionDetails.text}));
  cdp.on('Runtime.consoleAPICalled',p=>{if(p.type==='error')errors.push({context,message:p.args.map(a=>a.value||a.description).join(' ')});});
  cdp.on('Log.entryAdded',p=>{if(p.entry.level==='error')errors.push({context,message:p.entry.text,url:p.entry.url});});
  cdp.on('Network.responseReceived',p=>{if(p.response.status>=400)failed.push({context,url:p.response.url,status:p.response.status});});
  cdp.on('Network.loadingFailed',p=>{if(!p.canceled)failed.push({context,error:p.errorText});});
  cdp.on('Network.requestWillBeSent',p=>{const u=p.request.url;if(/^https?:/.test(u)&&new URL(u).origin!==base)external.push({context,url:u});});
  for(const domain of ['Page','Runtime','Network','Log'])await cdp.send(domain+'.enable');
  await cdp.send('Network.setCacheDisabled',{cacheDisabled:true});
  await cdp.send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloads});
  await cdp.send('Page.addScriptToEvaluateOnNewDocument',{source:"try{sessionStorage.setItem('aster-boot','seen');sessionStorage.setItem('xingxu-boot','seen')}catch{}"});
  const waitFor=async(expression,label,timeout=18000)=>{const start=Date.now();while(Date.now()-start<timeout){try{if(await evaluate(expression))return;}catch{}await sleep(100);}throw new Error('Timed out: '+label);};
  const go=async(route)=>{context=base+route;await cdp.send('Page.navigate',{url:context});await waitFor(`location.href===${JSON.stringify(context)} && document.readyState==='complete' && document.querySelector('h1') && document.querySelector('#visual-world')?.dataset.loadState==='ready'`,context);await evaluate('document.fonts.ready.then(()=>true)');await sleep(180);};
  const click=async selector=>{const point=await evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el)throw new Error('Missing '+${JSON.stringify(selector)});el.scrollIntoView({block:'center',behavior:'instant'});const r=el.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);await cdp.send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...point});await cdp.send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...point});await sleep(150);};
  const fill=async(selector,value)=>{await evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});el.value=${JSON.stringify(value)};el.dispatchEvent(new Event('input',{bubbles:true}));})()`);};
  const screenshot=async name=>{await evaluate('scrollTo({top:0,behavior:"instant"})');await waitFor("(()=>{const w=document.querySelector('#visual-world'),v=document.querySelector('.load-veil');return (!w||w.dataset.phase==='settled') && (!v||Number(getComputedStyle(v).opacity)<0.01) && !document.documentElement.classList.contains('booting')})()",'fully revealed screenshot',25000);await sleep(1200);const visibility=await evaluate("(()=>{let e=document.querySelector('h1'),opacity=1;while(e){const s=getComputedStyle(e);if(s.visibility==='hidden'||s.display==='none')return 0;opacity*=Number(s.opacity);e=e.parentElement}return opacity})()");assert.ok(visibility>0.95,'Heading not visible at screenshot');const r=await cdp.send('Page.captureScreenshot',{format:'jpeg',quality:88});await writeFile(path.join(evidence,name+'.jpg'),Buffer.from(r.data,'base64'));};
  const sceneFor={home:'saturn',blog:'moon',post:'moon',doc:'moon',write:'moon',projects:'orbits',about:'nebula',contact:'signals',credits:'nebula',notfound:'signals'};
  for(const viewport of [{name:'desktop',width:1440,height:900,mobile:false},{name:'tablet',width:820,height:1100,mobile:false},{name:'mobile',width:390,height:844,mobile:true},{name:'small',width:360,height:780,mobile:true}]){
    console.log('VIEWPORT '+viewport.name);await cdp.send('Emulation.setDeviceMetricsOverride',{width:viewport.width,height:viewport.height,deviceScaleFactor:1,mobile:viewport.mobile});
    await go('/');
    const header=await evaluate(`Array.from(document.querySelectorAll('.brand,.header-tools,.navigation')).filter(e=>e.getClientRects().length).map(e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,width:r.width}})`);
    check(header.every(r=>r.left>=0&&r.right<=viewport.width+1),viewport.name+' header controls fit inside viewport');
    const routes=['/','/blog.html','/projects.html','/about.html','/contact.html','/write.html','/doc.html',...SITE.posts.map(p=>'/post.html?slug='+p.slug),'/post.html?slug=missing-signal','/credits.html','/404.html'];
    for(const route of routes){
      await go(route);
      const state=await evaluate(`({title:document.title,h1:document.querySelector('h1').textContent,page:document.body.dataset.page,width:innerWidth,scrollWidth:document.documentElement.scrollWidth,renderer:document.querySelector('#visual-world')?.dataset.renderer,scene:document.querySelector('#visual-world')?.dataset.scene,headings:document.querySelectorAll('#article-body h2').length})`);
      assert.ok(state.h1.trim(),route+' empty heading');assert.ok(state.scrollWidth<=state.width+1,route+' horizontal overflow '+JSON.stringify(state));
      assert.equal(state.renderer,'webgl',route+' should use real WebGL in the default browser');assert.equal(state.scene,sceneFor[state.page],route+' incorrect astronomy scene');
      const corner=await evaluate("(()=>{const el=document.querySelector('[data-celestial-anchor]');if(!el)return null;const r=el.getBoundingClientRect(),parent=el.parentElement.getBoundingClientRect(),h=document.querySelector('h1').getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom,parentWidth:parent.width,parentRight:parent.right,profile:el.matches('.page-orbit-slot')?'compact':'world',heading:{x:h.x,y:h.y,right:h.right,bottom:h.bottom}}})()");
      if(corner){
        if(viewport.mobile&&state.scene==='orbits'){
          assert.ok(corner.x>=0&&corner.width>=viewport.width*.8&&corner.y>=80,route+' solar stage should use the centered mobile layout');
        }else assert.ok(corner.width<=viewport.width*.5&&corner.x+corner.width/2>viewport.width*.6&&corner.y>=80&&corner.y<180,route+' celestial stage must stay on the right and fit the viewport '+JSON.stringify(corner));
        assert.ok(corner.right<=viewport.width+1,route+' celestial stage exceeds viewport');
        assert.ok(corner.bottom<=corner.heading.y||corner.x>=corner.heading.right-1,route+' celestial stage overlaps heading '+JSON.stringify(corner));
        if(viewport.width>1100&&corner.profile==='world')assert.ok(Math.abs(corner.width-corner.parentWidth*.54)<1&&corner.width>viewport.width*.47,route+' world must match the wide Saturn reference');
        if(state.scene==='moon'){
          const expectedWidth=viewport.width<=760?Math.min(viewport.width*.46,190):viewport.width<=1100?viewport.width*.35:Math.min(viewport.width*.38,440);
          assert.ok(Math.abs(corner.width-expectedWidth)<.1&&Math.abs(corner.height-(viewport.width<=760?160:viewport.width<=1100?270:310))<.1&&Math.abs(corner.y-(viewport.width<=760?90:130))<.1&&Math.abs(corner.right-corner.parentRight)<.1,route+' Moon size and position must remain unchanged '+JSON.stringify(corner));
        }
      }
      if(route==='/blog.html')assert.equal(await evaluate("document.querySelectorAll('#archive-list .transmission').length"),SITE.posts.length);
      if(route==='/projects.html')assert.equal(await evaluate("document.querySelectorAll('.project-entry').length"),SITE.projects.length);
      if(route.startsWith('/post.html?slug=')&&!route.includes('missing'))assert.ok(state.headings>=2);
      routeResults.push({viewport:viewport.name,route,...state,celestial:corner});
      if((['desktop','mobile'].includes(viewport.name)&&['/','/blog.html','/projects.html','/about.html','/contact.html','/write.html','/post.html?slug=read-the-night-sky'].includes(route))||route==='/' )await screenshot(viewport.name+'-'+(route==='/'?'home':route.includes('post')?'article':route.slice(1,-5)));
    }
    if(viewport.mobile){await go('/');const stage=await evaluate(`(()=>{const h=document.querySelector('.hero-intro').getBoundingClientRect(),s=document.querySelector('.hero-stage').getBoundingClientRect();return {introTop:h.top,stageBottom:s.bottom,stageWidth:s.width,stageLeft:s.left}})()`);check(stage.stageBottom<stage.introTop&&stage.stageWidth<viewport.width*.5&&stage.stageLeft>viewport.width*.45,viewport.name+' compact planet sits upper-right with the title clearly below');}
    if(viewport.mobile){
      await go('/');await click('#menu-toggle');
      check(await evaluate("document.querySelector('#menu-toggle').getAttribute('aria-expanded')==='true' && document.querySelector('#main').inert"),'mobile menu opens and makes content inert');
      await cdp.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});await cdp.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
      check(await evaluate("document.querySelector('#menu-toggle').getAttribute('aria-expanded')==='false'"),'Escape closes mobile menu');
      await click('#menu-toggle');await click('#navigation [data-nav="blog"]');await waitFor("document.body.dataset.page==='blog'",'mobile navigation');
      check(await evaluate("!document.querySelector('#main').inert && !document.documentElement.classList.contains('menu-open')"),'mobile navigation restores content and closes menu');
    }
  }
  await cdp.send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await go('/blog.html');await click('[data-category="月面观察"]');
  check(await evaluate("document.querySelectorAll('#archive-list .transmission').length===1 && new URL(location.href).searchParams.get('cat')==='月面观察'"),'category filtering syncs to URL');
  await fill('#archive-search','不存在的信号XYZ');
  check(await evaluate("document.querySelectorAll('#archive-list .transmission').length===0 && !!document.querySelector('#reset-search')"),'search empty state is actionable');
  await click('#reset-search');check(await evaluate(`document.querySelectorAll('#archive-list .transmission').length===${SITE.posts.length} && !location.search`),'reset restores all notes and clean URL');
  await go('/blog.html?cat='+encodeURIComponent('星野摄影')+'&q='+encodeURIComponent('星野'));check(await evaluate("document.querySelectorAll('#archive-list .transmission').length===1 && document.querySelector('#archive-search').value==='星野'"),'direct archive query restores filters');
  await evaluate('window.__sameDocument=42');await click('#navigation [data-nav="projects"]');await waitFor("document.body.dataset.page==='projects'",'SPA projects');
  check(await evaluate('window.__sameDocument===42'),'navigation preserves document and WebGL context');
  await click('[data-project-filter="hw"]');check(await evaluate("document.querySelectorAll('.project-entry').length===2"),'project category filtering');
  await evaluate('history.back()');await waitFor("document.body.dataset.page==='blog'",'history back');check(await evaluate("document.querySelectorAll('#archive-list .transmission').length===1"),'browser back restores filtered archive');
  await go('/post.html?slug=read-the-night-sky');check(await evaluate("!document.querySelector('#toc').hidden && document.querySelectorAll('#toc a').length===4"),'article table of contents generated');
  await click('#toc a:nth-of-type(2)');check(await evaluate("location.hash.length>1 && scrollY>0"),'TOC scrolls to anchored section');
  await click('#post-navigation a');await waitFor("location.search.includes('walk-on-the-moon')",'adjacent note');checks.push('adjacent article navigation');
  await go('/post.html?slug=keep-an-observing-log');await click('.copy-code');await waitFor("document.querySelector('#toast').textContent.includes('已复制')",'code copy');checks.push('code copy succeeds');
  await go('/contact.html');await click('[data-copy]');await waitFor("document.querySelector('#toast').textContent.includes('复制')",'contact copy');checks.push('contact sharing feedback');
  await go('/');await click('#motion-toggle');check(await evaluate("localStorage.getItem('xingxu-motion')==='off' && document.documentElement.classList.contains('motion-paused')"),'motion pause applies and persists');
  await sleep(650);
  const clip=await evaluate(`(()=>{const r=document.querySelector('.hero-stage').getBoundingClientRect();return {x:Math.max(0,Math.min(innerWidth-280,r.x+r.width/2-140)),y:Math.max(0,Math.min(innerHeight-180,r.y+r.height/2-90)),width:280,height:180,scale:1}})()`);
  const capturePlanet=async()=> (await cdp.send('Page.captureScreenshot',{format:'png',clip})).data;
  const frozenA=await capturePlanet();await sleep(850);const frozenB=await capturePlanet();check(frozenA===frozenB,'paused celestial scene remains pixel-identical across time');
  await go('/');check(await evaluate("document.querySelector('#motion-toggle').getAttribute('aria-pressed')==='true'"),'motion preference survives direct reload');await click('#motion-toggle');await sleep(400);
  const movingA=await capturePlanet();await sleep(1000);const movingB=await capturePlanet();check(movingA!==movingB,'planet rotation resumes when motion is enabled');
  await go('/write.html');await fill('#title','今晚的月面');await fill('#slug','acceptance-moon-log');await fill('#body','## 观测记录\n\n今晚记录了月面明暗的边界。');
  await waitFor("document.querySelector('#pv-body h2')?.textContent==='观测记录'",'writer preview');check(await evaluate("document.querySelector('#pv-title').textContent==='今晚的月面'"),'Markdown writer preview updates');
  await click('[data-fmt="html"]');await fill('#body','<h2>安全预览</h2><script>window.unwantedScript=1</script>');
  check(await evaluate("!document.querySelector('#pv-body script') && !window.unwantedScript"),'HTML preview sanitized');
  await click('[data-fmt="md"]');await fill('#body','## 观测记录\n\n今晚记录了月面明暗的边界。');await click('#draft-save');
  await go('/write.html');check(await evaluate("document.querySelector('#title').value==='今晚的月面' && document.querySelector('#body').value.includes('月面明暗')"),'writer draft restored on reload');
  await click('#publish');await waitFor("document.querySelector('#write-log').textContent.includes('已导出')",'Markdown export');
  let exported;for(let i=0;i<30;i++){const files=await readdir(downloads);exported=files.find(f=>f==='acceptance-moon-log.md');if(exported)break;await sleep(100);}
  assert.ok(exported,'Downloaded Markdown file absent');const md=await readFile(path.join(downloads,exported),'utf8');check(md.includes('title: "今晚的月面"')&&md.includes('## 观测记录'),'downloaded Markdown contains frontmatter and full body');
  await evaluate("localStorage.removeItem('xingxu-motion');localStorage.removeItem('xingxu-writer-draft-v1')");
  await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});await go('/');
  check(await evaluate("document.documentElement.classList.contains('motion-paused')"),'system reduced-motion preference respected');
  await cdp.send('Emulation.setEmulatedMedia',{features:[]});
  await cdp.send('Page.navigate',{url:base+'/?boot'});await waitFor("!!window.asterBoot && !window.asterBoot.done && document.documentElement.classList.contains('booting')",'cosmic opening');await sleep(3100);
  const openingShot=await cdp.send('Page.captureScreenshot',{format:'jpeg',quality:88});await writeFile(path.join(evidence,'cosmic-opening.jpg'),Buffer.from(openingShot.data,'base64'));
  await waitFor("window.asterBoot.done && !document.documentElement.classList.contains('booting') && document.querySelector('#visual-world').dataset.loadState==='ready'",'automatic cosmic arrival',25000);checks.push('3D cosmic journey automatically reveals the page');
  await cdp.send('Page.navigate',{url:base+'/?boot'});await waitFor("!!window.asterBoot && document.documentElement.classList.contains('booting')",'forced opening');
  await cdp.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});await cdp.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await waitFor("!document.documentElement.classList.contains('booting') && document.querySelector('#visual-world').dataset.loadState==='ready'",'opening handoff');checks.push('opening replay, Escape skip and scene handoff');
  await go('/');await evaluate(`(()=>{const canvas=document.querySelector('.astronomy-canvas'),gl=canvas.getContext('webgl2')||canvas.getContext('webgl');const ext=gl.getExtension('WEBGL_lose_context');if(!ext)throw new Error('Context-loss extension unavailable');ext.loseContext()})()`);
  await waitFor("document.querySelector('#visual-world').dataset.renderer==='canvas'",'Canvas fallback after GPU loss');check(await evaluate("document.querySelector('#visual-world').dataset.loadState==='ready' && !!document.querySelector('h1')"),'WebGL context loss falls back to Canvas without hiding content');await screenshot('canvas-fallback');
  await go('/blog.html');
  const rss=await evaluate("fetch('feed.xml').then(r=>r.text()).then(t=>{const d=new DOMParser().parseFromString(t,'application/xml');return {errors:d.querySelectorAll('parsererror').length,items:d.querySelectorAll('item').length}})");check(rss.errors===0&&rss.items===SITE.posts.length,'RSS parses as XML and contains every note');
  const reading=await go('/post.html?slug=read-the-night-sky');check(await evaluate("Number(getComputedStyle(document.querySelector('#visual-world')).opacity)<.2"),'reading view dims astronomy background below text');
  const layoutIssues=await evaluate(`Array.from(document.querySelectorAll('button,input,textarea')).filter(e=>e.getClientRects().length).filter(e=>e.getBoundingClientRect().right>innerWidth+1).length`);check(layoutIssues===0,'reading controls stay within viewport');
  check(errors.length===0,'zero console or page errors');check(failed.length===0,'zero failed asset requests');check(external.length===0,'zero external resource requests');
  for(const url of ['/not-a-page','/mirror/index.html','/%2e%2e%5cmirror/index.html']){const response=await fetch(base+url);assert.equal(response.status,404,url+' should return 404');}
  checks.push('HTTP 404 and source-directory isolation');
  const head=await fetch(base+'/',{method:'HEAD'});assert.equal(head.status,200);assert.equal((await head.text()).length,0);assert.match(head.headers.get('x-robots-tag'),/noindex/);checks.push('HEAD support and noindex headers');
  report.status='passed';report.finishedAt=new Date().toISOString();
}catch(error){report.status='failed';report.failure=error.stack;process.exitCode=1;console.error(error.stack);}
finally{await writeFile(reportPath,JSON.stringify(report,null,2));cdp?.close();chrome.reap();}
console.log(`Acceptance ${report.status}: ${routeResults.length} route/viewport states, ${checks.length} checks. Evidence: ${reportPath}`);
