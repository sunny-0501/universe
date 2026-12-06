// Real input, compact corner composition and one crossing with a gentle Earth approach.
// Reuses the project's isolated Chrome/CDP lifecycle; no installed test dependencies.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {findChrome,headlessArgs,launchChrome,preflightChrome} from './lib/chrome.mjs';
import {chromeSentinel,assertOwnBrowser} from './lib/ports.mjs';
import {connectCdp} from './lib/cdp.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const scratch=process.env.PI_SCRATCH_DIR||path.join(root,'Temp');
await mkdir(scratch,{recursive:true});process.env.TEMP=scratch;process.env.TMP=scratch;
const output=process.env.TEST_EVIDENCE_DIR||path.join(root,'docs/celestial-quality');await mkdir(output,{recursive:true});
if(process.platform==='win32'&&!process.env.CHROME_PATH)for(const f of ['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'])if(existsSync(f)){process.env.CHROME_PATH=f;break;}
const base=process.env.TEST_BASE||'http://127.0.0.1:4321',port=27016;
const report={version:6,startedAt:new Date().toISOString(),base,checks:[],states:[],opening:[],errors:[],failed:[],external:[]};
let cdp,context='startup';
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const check=(condition,label)=>{assert.ok(condition,label);report.checks.push(label);console.log('PASS '+label);};
await preflightChrome({role:'motion-acceptance',port,tool:'motion-acceptance.mjs'});
const sentinel=chromeSentinel(),chrome=launchChrome({bin:process.env.CHROME_PATH||await findChrome(),role:'motion-acceptance',port,tool:'motion-acceptance.mjs',args:[...headlessArgs({port,width:1440,height:900,sentinelUrl:sentinel.url}),'--hide-scrollbars']});
try{
  const target=await assertOwnBrowser({port,sentinel,tool:'motion-acceptance.mjs',pid:chrome.pid});
  cdp=await connectCdp(target.webSocketDebuggerUrl,{defaultTimeoutMs:25000});
  const evaluate=expression=>cdp.evaluate(expression);
  cdp.on('Runtime.exceptionThrown',p=>report.errors.push({context,message:p.exceptionDetails.exception?.description||p.exceptionDetails.text}));
  cdp.on('Runtime.consoleAPICalled',p=>{if(p.type==='error')report.errors.push({context,message:p.args.map(a=>a.value||a.description).join(' ')});});
  cdp.on('Log.entryAdded',p=>{if(p.entry.level==='error')report.errors.push({context,message:p.entry.text});});
  cdp.on('Network.responseReceived',p=>{if(p.response.status>=400)report.failed.push({context,url:p.response.url,status:p.response.status});});
  cdp.on('Network.loadingFailed',p=>{if(!p.canceled)report.failed.push({context,error:p.errorText});});
  cdp.on('Network.requestWillBeSent',p=>{if(/^https?:/.test(p.request.url)&&new URL(p.request.url).origin!==new URL(base).origin)report.external.push({context,url:p.request.url});});
  for(const domain of ['Page','Runtime','Network','Log'])await cdp.send(domain+'.enable');
  await cdp.send('Network.setCacheDisabled',{cacheDisabled:true});
  await cdp.send('Page.addScriptToEvaluateOnNewDocument',{source:"sessionStorage.setItem('xingxu-boot','seen')"});
  const until=async(expression,label,timeout=18000)=>{const start=Date.now();while(Date.now()-start<timeout){try{if(await evaluate(expression))return;}catch{}await wait(80);}throw new Error('Timed out: '+label);};
  const state=()=>evaluate('window.__astronomyScene.getState()');
  const record=async name=>{const value=await state();report.states.push({name,...value});return value;};
  const shot=async name=>{await evaluate('document.fonts.ready.then(()=>true)');const r=await cdp.send('Page.captureScreenshot',{format:'jpeg',quality:90});await writeFile(path.join(output,name+'.jpg'),Buffer.from(r.data,'base64'));};
  const go=async route=>{context=base+route;await cdp.send('Page.navigate',{url:context});await until("document.readyState==='complete' && !!window.__astronomyScene && document.querySelector('#visual-world')?.dataset.loadState==='ready'",'scene ready '+route);};
  const settled=()=>until("window.__astronomyScene?.getState().phase==='settled'",'assembled scene');
  const point=async(selector,scroll=true)=>{if(scroll)await evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'center',behavior:'instant'})`);await wait(180);return evaluate(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);};
  const mouse=async(type,p,extra={})=>cdp.send('Input.dispatchMouseEvent',{type,...p,...extra});
  const click=async selector=>{const p=await point(selector);await mouse('mousePressed',p,{button:'left',clickCount:1});await mouse('mouseReleased',p,{button:'left',clickCount:1});};
  const touch=async(type,p)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{...p,id:1,radiusX:1,radiusY:1,force:1}]});
  for(const viewport of [{name:'desktop',width:1440,height:900,mobile:false},{name:'mobile',width:390,height:844,mobile:true}]){
    console.log('MOTION VIEWPORT '+viewport.name);
    await cdp.send('Emulation.setDeviceMetricsOverride',{width:viewport.width,height:viewport.height,deviceScaleFactor:1,mobile:viewport.mobile});
    await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:viewport.mobile});
    await go('/?__probe');
    const forming=await record(viewport.name+'-forming');
    check(['revealing','settled'].includes(forming.phase)&&forming.transit.intact,viewport.name+' first reveal preserves an intact 3D world');
    await shot(viewport.name+'-revealing');await settled();await wait(1600);
    const idle=await record(viewport.name+'-idle');
    check(idle.textureReady&&idle.meshCount>=8&&idle.render?.calls>0&&idle.render.triangles>1000,viewport.name+' textured 3D geometry submits real draw calls');
    check(idle.assemblies.saturn===1&&idle.render.points>100,viewport.name+' complete planet and layered star field are rendered');
    await shot(viewport.name+'-idle');
    check(await evaluate("performance.getEntriesByType('resource').filter(e=>e.name.includes('/textures/')).length===5"),viewport.name+' all five texture files load locally');
    const p=await point('[data-celestial-anchor]');
    check(idle.ring?.particleCount>=(viewport.mobile?36000:110000)&&idle.ring.largeGrains>100,viewport.name+' ring contains dense grains and larger ice fragments');
    check(await evaluate("!document.querySelector('[data-scene-inspect]')"),viewport.name+' ring expansion control is removed');
    await wait(500);check((await state()).ring.orbitPhase>idle.ring.orbitPhase,viewport.name+' ring particles continue to orbit in a stable plane');
    if(!viewport.mobile){
      await mouse('mouseMoved',p);await mouse('mousePressed',p,{button:'left',clickCount:1});await wait(550);
      const held=await record('desktop-held');
      check(held.inspect===0&&held.selectionLocked&&JSON.stringify(held.ring.transform)===JSON.stringify(idle.ring.transform),'holding the planet preserves one continuous ring');
      const heading=await point('.hero-title',false);
      for(let i=1;i<=10;i++){await mouse('mouseMoved',{x:p.x+(heading.x-p.x)*i/10,y:p.y+(heading.y-p.y)*i/10},{buttons:1});await wait(15);}
      check(await evaluate("getSelection().toString()===''"),'dragging from planet across the title creates no text selection');
      await mouse('mouseReleased',heading,{button:'left',clickCount:1});
      check(!(await state()).selectionLocked&&!(await state()).pointerDown,'pointer release restores normal selection');
      const titlePoint=await evaluate("(()=>{const r=document.querySelector('.hero-title .quote-ink').getBoundingClientRect();return{x:r.x+65,y:r.y+r.height/2}})()");
      await mouse('mouseMoved',titlePoint);await wait(100);
      await mouse('mousePressed',titlePoint,{button:'left',clickCount:2});
      await mouse('mouseReleased',titlePoint,{button:'left',clickCount:2});
      check(await evaluate("getSelection().toString().length>0"),'native double-click text selection works after releasing the planet');
      await evaluate('getSelection().removeAllRanges()');
      await click('[data-scene-reset]');await until('Math.abs(window.__astronomyScene.getState().rotation.yaw)<.015','post-selection view reset');
    }
    const dragStart=await point('[data-celestial-anchor]');
    if(viewport.mobile)await touch('touchStart',dragStart);else {await mouse('mouseMoved',dragStart);await mouse('mousePressed',dragStart,{button:'left',clickCount:1});}
    check((await state()).pointerDown,viewport.name+' drag begins on the actual celestial stage');
    for(let i=1;i<=7;i++){const p2={x:dragStart.x+i*13,y:dragStart.y+i*2};if(viewport.mobile)await touch('touchMove',p2);else await mouse('mouseMoved',p2,{buttons:1});await wait(25);}
    if(viewport.mobile)await touch('touchEnd',dragStart);else await mouse('mouseReleased',{x:dragStart.x+91,y:dragStart.y+14},{button:'left',clickCount:1});
    await wait(220);const dragged=await record(viewport.name+'-dragged');
    check(Math.abs(dragged.rotation.yaw)>.2,viewport.name+' horizontal drag rotates the planet with inertia');
    if(!viewport.mobile){
      const p2=await point('[data-celestial-anchor]');await mouse('mouseWheel',p2,{deltaX:0,deltaY:-150});
      await until('window.__astronomyScene.getState().zoom>1.08','wheel zoom');check(true,'wheel near planet changes bounded zoom');
    }
    const preserved=await evaluate("(()=>{const before=window.__astronomyScene.getState();window.__astronomyScene.setPage('moon');return{before,after:window.__astronomyScene.getState()}})()");
    const departing=preserved.after.transit.worlds.find(world=>world.id==='saturn');
    check(Math.abs(departing.view.yaw-preserved.before.rotation.yaw)<1e-6&&Math.abs(departing.view.zoom-preserved.before.zoom)<1e-6,viewport.name+' departing world retains its dragged rotation and zoom');
    await wait(180);const smallMotion=await state();
    check(smallMotion.transit.worlds.every(world=>Math.abs(world.x)<=.036&&Math.abs(world.y)<=.009&&world.z===0&&world.scale===1),viewport.name+' crossfade uses only a small drift with no enlargement or depth jump');
    await evaluate("window.__astronomyScene.setPage('home')");await settled();
    check(Math.abs((await state()).rotation.yaw-preserved.before.rotation.yaw)<.01,viewport.name+' returning to a world restores its previous view');
    await click('[data-scene-reset]');await until('Math.abs(window.__astronomyScene.getState().rotation.yaw)<.015 && Math.abs(window.__astronomyScene.getState().zoom-1)<.015','view reset');
    if(viewport.mobile){
      const p2=await point('[data-celestial-anchor]'),before=await evaluate('scrollY');await touch('touchStart',p2);
      for(let i=1;i<=9;i++){await touch('touchMove',{x:p2.x,y:p2.y-i*17});await wait(30);}await touch('touchEnd',p2);await wait(400);
      check(await evaluate(`scrollY>${before+25}`),'mobile vertical swipe scrolls the page');
      check(Math.abs((await state()).rotation.yaw)<.04,'mobile vertical scrolling leaves drag rotation neutral');
    }
    await evaluate('scrollTo({top:0,behavior:"instant"});window.__originalCanvas=document.querySelector(".astronomy-canvas")');await wait(150);
    if(viewport.mobile)await click('#menu-toggle');
    await click('#navigation [data-nav="projects"]');await wait(130);
    const midway=await record(viewport.name+'-transition');
    check(midway.phase==='travelling'&&midway.progress>0&&midway.progress<1&&midway.transit.mode==='corner-crossfade'&&midway.transit.intact&&midway.transit.worlds.length>=2,viewport.name+' corner crossfade keeps both worlds intact');
    await shot(viewport.name+'-transition');await until("document.body.dataset.page==='projects'",'project navigation');await settled();
    check(await evaluate('window.__originalCanvas===document.querySelector(".astronomy-canvas")'),viewport.name+' navigation keeps one canvas and renderer');
    const solar=await record(viewport.name+'-orbits');
    check(solar.solar?.planets.length===8&&solar.solar.asteroids>=1000,viewport.name+' solar system contains eight planets and an asteroid belt');
    const solarLayout=await evaluate("(()=>{const el=document.querySelector('.solar-stage'),r=el.getBoundingClientRect(),intro=document.querySelector('.solar-intro').getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height,titleTop:intro.top,overflow:document.documentElement.scrollWidth-innerWidth}})()");
    const bodies=[solar.solar.sun,...solar.solar.planets];
    const span=Math.max(...bodies.map(p=>p.x+p.radius))-Math.min(...bodies.map(p=>p.x-p.radius));
    if(viewport.mobile){
      check(span/viewport.width>=.64&&span/viewport.width<=.76,viewport.name+' visible solar system fills about two thirds of the viewport');
      check(Math.max(...bodies.map(p=>p.y+p.radius))<solarLayout.titleTop-16&&solarLayout.overflow===0,viewport.name+' solar system clears the title and page bounds');
    }else{
      check(solarLayout.x+solarLayout.width/2>viewport.width*.6,viewport.name+' solar system retains its right-hand composition');
    }
    check(solar.solar.sun.radius>solarLayout.width*.055&&solar.solar.sun.radius>Math.max(...solar.solar.planets.map(p=>p.radius))*2,viewport.name+' the Sun is a dominant visible body');
    check(solar.solar.planets.every(p=>p.x-p.radius>0&&p.x+p.radius<viewport.width&&p.y-p.radius>85),viewport.name+' planets remain below the navigation and within the viewport');
    await shot(viewport.name+'-orbits');
    // Repeat the same public API call that render() makes after swapping the DOM.
    await evaluate("window.__astronomyScene.setPage('about')");await wait(650);
    const first=await state();await evaluate("window.__astronomyScene.setPage('about')");await wait(100);const same=await state();
    check(same.progress>first.progress,viewport.name+' duplicate destination does not restart the transition');
    // Compare the handoff atomically; a later CDP read may observe a valid fade frame.
    const interrupted=await evaluate("(()=>{const api=window.__astronomyScene,before=api.getState();api.setPage('contact');return{before,after:api.getState()}})()");
    check(interrupted.after.assemblies.nebula===interrupted.before.assemblies.nebula,viewport.name+' interruption retains in-flight assembly');
    await settled();await record(viewport.name+'-interrupted-final');
    check((await state()).assemblies.signals===1,viewport.name+' interrupted transition reaches the last target');
    await go('/about.html?__probe');await settled();await wait(700);
    const galaxy=await record(viewport.name+'-galaxy');check(galaxy.galaxy?.stars>=40000&&galaxy.galaxy.dust>=1000,viewport.name+' full galaxy contains dense stars and structured dust');await shot(viewport.name+'-galaxy');
    await go('/contact.html?__probe');await settled();await wait(700);
    const earth=await record(viewport.name+'-earth'),earthWidth=await evaluate("document.querySelector('[data-celestial-anchor]').getBoundingClientRect().width");
    check(earth.earth?.globe.radius>earthWidth*.22&&earth.earth.globe.radius<earthWidth*.28,viewport.name+' Earth keeps the reduced scale and surrounding breathing room');await shot(viewport.name+'-earth');
    check(earth.earth.moon.radius<earth.earth.globe.radius*.26&&earth.earth.moon.x-earth.earth.moon.radius>0&&earth.earth.moon.x+earth.earth.moon.radius<viewport.width&&earth.earth.moon.y-earth.earth.moon.radius>85,viewport.name+' subordinate Moon remains visible beside the compact Earth');
    await wait(1200);const lunarLive=await state();
    check(Math.hypot(lunarLive.earth.moon.x-earth.earth.moon.x,lunarLive.earth.moon.y-earth.earth.moon.y)>earthWidth*.015,viewport.name+' Moon visibly revolves during ordinary page playback');
    const lunarCycle=await evaluate("(()=>{const api=window.__astronomyScene;api.setPaused(true);const period=api.getState().earth.orbit.period;return Array.from({length:49},(_,i)=>api.seek(i*period/48).earth)})()");
    check(lunarCycle.every(value=>value.moon.x-value.moon.radius>0&&value.moon.x+value.moon.radius<viewport.width&&value.moon.y-value.moon.radius>85),viewport.name+' the complete lunar orbit stays inside the visible scene');
    check(lunarCycle.some(value=>value.moon.depth<value.globe.depth)&&lunarCycle.some(value=>value.moon.depth>value.globe.depth),viewport.name+' lunar revolution crosses both camera-depth sides of Earth');
    const lunarOrbit=earth.earth.orbit,lunarAt=phase=>((phase-lunarOrbit.phase+Math.PI*2)%(Math.PI*2))*lunarOrbit.period/(Math.PI*2);
    const lunarClip={x:Math.floor(Math.max(0,earth.earth.globe.x-earth.earth.globe.radius-4)),y:Math.floor(Math.max(0,earth.earth.globe.y-earth.earth.globe.radius-4)),width:Math.ceil(earth.earth.globe.radius*2+8),height:Math.ceil(earth.earth.globe.radius*2+8),scale:1};
    const lunarPixels=async()=> (await cdp.send('Page.captureScreenshot',{format:'png',clip:lunarClip})).data;
    await evaluate(`window.__astronomyScene.seek(${lunarAt(Math.PI/2)})`);const lunarBack=await record(viewport.name+'-lunar-behind');const backPixels=await lunarPixels();await shot(viewport.name+'-lunar-behind');
    await evaluate(`window.__astronomyScene.seek(${lunarAt(Math.PI/2)},{hideMoon:true})`);
    check(lunarBack.earth.moon.depth>lunarBack.earth.globe.depth&&backPixels===await lunarPixels(),viewport.name+' Earth fully occludes the Moon on the rear arc in actual GPU pixels');
    await evaluate(`window.__astronomyScene.seek(${lunarAt(Math.PI*1.5)})`);const lunarFront=await record(viewport.name+'-lunar-front');const frontPixels=await lunarPixels();await shot(viewport.name+'-lunar-front');
    await evaluate(`window.__astronomyScene.seek(${lunarAt(Math.PI*1.5)},{hideMoon:true})`);
    check(lunarFront.earth.moon.depth<lunarFront.earth.globe.depth&&frontPixels!==await lunarPixels(),viewport.name+' the foreground Moon draws visibly over Earth in actual GPU pixels');
    await evaluate("document.querySelector('.astronomy-canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()");
    await until("document.querySelector('#visual-world').dataset.renderer==='canvas'",'lunar Canvas fallback');
    await evaluate('window.__astronomyScene.seek(0)');const fallbackMoonA=(await cdp.send('Page.captureScreenshot',{format:'png'})).data;await evaluate('window.__astronomyScene.seek(12)');const fallbackMoonB=(await cdp.send('Page.captureScreenshot',{format:'png'})).data;
    check(fallbackMoonA!==fallbackMoonB&&(await state()).quality==='canvas',viewport.name+' Canvas fallback also animates the single orbiting Moon');
    await shot(viewport.name+'-lunar-canvas');
    await go('/blog.html?__probe');await settled();const moon=await record(viewport.name+'-moon-unchanged');
    const moonWidth=viewport.mobile?Math.min(viewport.width*.46,190):440,moonPadding=viewport.mobile?24:64;
    check(moon.scene==='moon'&&Math.abs(moon.layout.width-moonWidth)<.1&&moon.layout.height===(viewport.mobile?160:310)&&Math.abs(moon.layout.cx-(viewport.width-moonPadding-moonWidth/2))<.1&&Math.abs(moon.layout.cy-(viewport.mobile?170:285))<.1,viewport.name+' Moon keeps its exact previous stage size and position');
    await shot(viewport.name+'-moon-unchanged');
    await go('/?__probe');await settled();await click('#motion-toggle');
    const paused=await record(viewport.name+'-paused');await wait(500);const frozen=await state();
    check(paused.paused&&!paused.running&&paused.frameCount===frozen.frameCount,viewport.name+' pause cancels scene animation frames');
    await go('/?__probe');const staticStart=await state();
    check(staticStart.phase==='settled'&&staticStart.assemblies.saturn===1&&!staticStart.running,viewport.name+' paused reload shows an assembled planet');
    await evaluate('window.__astronomyScene.setInspect(true)');check((await state()).inspect===0,viewport.name+' static ring cannot be expanded by the old API');
    await click('[data-scene-reset]');check((await state()).inspect===0,viewport.name+' static reset preserves the complete ring');
    await evaluate("window.__astronomyScene.setPage('projects')");const staticPage=await state();
    check(staticPage.phase==='settled'&&staticPage.assemblies.orbits===1&&!staticPage.running,viewport.name+' paused navigation displays its complete target');
    await evaluate("localStorage.removeItem('xingxu-motion')");
  }
  await cdp.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await go('/?__probe&boot');
  const reduced=await record('reduced-motion');
  check(reduced.paused&&reduced.phase==='settled'&&reduced.assemblies.saturn===1&&!reduced.running&&await evaluate('!document.querySelector(".boot")'),'reduced motion bypasses opening and shows full geometry');
  await shot('mobile-reduced-motion');
  await cdp.send('Emulation.setEmulatedMedia',{features:[]});
  for(const viewport of [{name:'desktop',width:1440,height:900,mobile:false},{name:'mobile',width:390,height:844,mobile:true}]){
    await cdp.send('Emulation.setDeviceMetricsOverride',{width:viewport.width,height:viewport.height,deviceScaleFactor:1,mobile:viewport.mobile});
    context=base+'/?boot&boottime=1';await cdp.send('Page.navigate',{url:context});
    await until("document.querySelector('.boot')?.dataset.frozen==='true' && window.asterBoot?.getState().ready",'3D voyage ready');
    const voyageStates=[];
    for(const [seconds,phase]of [[1.2,'galaxy'],[2.37,'warp-solar'],[3.7,'solar'],[5.9,'approach-earth'],[7.85,'earth'],[9,'arrival']]){
      await evaluate(`window.asterBoot.seek(${seconds})`);const actual=await evaluate('window.asterBoot.getState()');
      check(actual.journey?.renderer==='webgl'&&actual.phase===phase&&await evaluate("document.querySelector('main').inert"),viewport.name+' voyage '+phase+' renders in 3D with page focus protected');
      report.opening.push({viewport:viewport.name,...actual});await shot(viewport.name+'-voyage-'+phase);
      voyageStates.push(actual.journey);
    }
    const distance=(a,b)=>Math.hypot(...a.map((value,index)=>value-b[index]));
    check(voyageStates.every((value,index)=>index===0||distance(value.camera.position,voyageStates[index-1].camera.position)>.01),viewport.name+' voyage moves the camera through real world-space positions');
    check(voyageStates.every(value=>value.render.calls>0&&(value.phase.startsWith('warp-')?value.render.triangles>=value.objects.trails*2:value.render.triangles>1000||value.render.points>10000)),viewport.name+' each voyage phase submits real GPU geometry');
    check(voyageStates.every(value=>value.warmed&&value.duration===9.2&&value.cameraPath==='single-warp-gentle-approach'),viewport.name+' every scene is prewarmed before the single-crossing voyage');
    check(voyageStates[1].warp.power>.9&&voyageStates[3].warp.power===0&&voyageStates[1].objects.trails===(viewport.mobile?216:420),viewport.name+' only the interstellar crossing renders depth streaks');
    await evaluate('window.asterBoot.seek(1.91)');const warpEarly=await evaluate('window.asterBoot.getState().journey.warp');
    await evaluate('window.asterBoot.seek(2.37)');const warpLate=await evaluate('window.asterBoot.getState().journey.warp');
    check(warpLate.speed>warpEarly.speed*4&&warpLate.distance>warpEarly.distance,viewport.name+' the single crossing accelerates through real depth');
    await evaluate('window.asterBoot.seek(2.91)');const braking=await evaluate('window.asterBoot.getState().journey.warp');
    check(braking.speed<warpLate.speed*.25&&braking.distance>warpLate.distance,viewport.name+' the crossing brakes continuously into the solar reveal');
    check(voyageStates[2].opacity.orbits===1&&voyageStates[3].opacity.orbits<.34,viewport.name+' orbit lines dim as the camera follows Earth');
    check(await evaluate("!document.querySelector('.journey-focus')&&!/定位中|已锁定|目标锁定/.test(document.querySelector('.boot').textContent)"),viewport.name+' opening has no target marker or lock label');
    const approach=await evaluate("(()=>{const samples=[];for(let t=4.45;t<=8.55;t+=.15){window.asterBoot.seek(t);samples.push(window.asterBoot.getState().journey)}return samples})()");
    check(approach.every(value=>value.warp.power===0&&value.warp.flash===0&&value.camera.fov===(viewport.mobile?54:48)),viewport.name+' the entire Earth approach has no second warp, flash or FOV surge');
    const ranges=approach.map(value=>distance(value.camera.position,value.earth.position));
    check(ranges.every((value,index)=>index===0||value<=ranges[index-1]+.001)&&ranges.at(-1)<ranges[0]*.04,viewport.name+' the camera continuously approaches Earth without a reverse jump');
    const steps=approach.slice(1).map((value,index)=>distance(value.camera.position,approach[index].camera.position));
    check(steps.at(-4)<steps[5]*.1,viewport.name+' Earth approach decelerates into a quiet arrival');
    await evaluate('window.asterBoot.seek(2.98)');const flash=await evaluate("Number(getComputedStyle(document.querySelector('.journey-flash')).opacity)");
    check(flash>0&&flash<=.10,viewport.name+' interstellar arrival retains a restrained exposure lift');await shot(viewport.name+'-flash-solar');
    for(const seconds of [0,1.8,2.37,3.25,4.45,5.9,6.97,7.85,9]){
      await evaluate(`window.asterBoot.seek(${seconds})`);
      check(await evaluate("Number(getComputedStyle(document.querySelector('.journey-flash')).opacity)===0"),viewport.name+' flash stays off outside arrivals at '+seconds);
    }
    await evaluate('window.asterBoot.seek(2.37)');const warpFrame=(await cdp.send('Page.captureScreenshot',{format:'png'})).data;
    await evaluate('window.asterBoot.seek(7.85);window.asterBoot.seek(2.37)');const replayFrame=(await cdp.send('Page.captureScreenshot',{format:'png'})).data;
    check(warpFrame===replayFrame,viewport.name+' reverse seek reproduces the same rendered warp frame');
    check(voyageStates.every(value=>JSON.stringify(value.resources)===JSON.stringify(voyageStates[0].resources)),viewport.name+' voyage reuses its owned resources across every scale');
    await evaluate('window.asterBoot.seek(6.95)');const beforeHandoff=await evaluate('window.asterBoot.getState().journey');
    await evaluate('window.asterBoot.seek(6.97)');const afterHandoff=await evaluate('window.asterBoot.getState().journey');
    check(!beforeHandoff.earth.handoff&&afterHandoff.earth.handoff&&distance(beforeHandoff.earth.position,afterHandoff.earth.position)<.02&&Math.abs(beforeHandoff.earth.radius-afterHandoff.earth.radius)<1e-6,viewport.name+' detailed Earth handoff preserves world position and radius');
    check(distance(beforeHandoff.camera.position,afterHandoff.camera.position)<.25,viewport.name+' camera stays continuous across the high-detail handoff');
    check(beforeHandoff.opacity.earth>0&&afterHandoff.opacity.earth<1&&beforeHandoff.opacity.solar===1&&afterHandoff.opacity.solar===1,viewport.name+' both Earth models overlap during the detail handoff without a visibility gap');
    await evaluate('window.asterBoot.seek(9)');const memory=await evaluate('window.asterBoot.getState().journey.render');
    await evaluate('for(let i=0;i<60;i++)window.asterBoot.seek(i%2?6.45:9)');const repeated=await evaluate('window.asterBoot.getState().journey.render');
    check(memory.geometries===repeated.geometries&&memory.textures===repeated.textures,viewport.name+' repeated scene renders keep GPU allocations stable');
    await cdp.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await cdp.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await until("window.asterBoot.done && !document.querySelector('main').inert && document.querySelector('#visual-world').dataset.loadState==='ready'",'accessible opening handoff');
    check(await evaluate("!document.querySelector('.boot') && !document.documentElement.classList.contains('booting')"),viewport.name+' Escape restores page and scene from a frozen opening');
    check(await evaluate("document.activeElement===document.querySelector('main')"),viewport.name+' opening returns keyboard focus to blog content');
  }
  context=base+'/?boot&__probe';await cdp.send('Page.navigate',{url:context});
  await until('window.asterBoot?.getState().ready && window.asterBoot.getState().time>.25','live voyage clock');
  await evaluate("Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'))");
  const hiddenTime=await evaluate('window.asterBoot.getState().time');await wait(450);
  check(await evaluate(`window.asterBoot.getState().time===${hiddenTime}`),'opening clock pauses on hidden-document notification');
  await evaluate("delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))");
  await until(`window.asterBoot.getState().time>${hiddenTime+.1}`,'resumed voyage clock');
  const clockStart=await evaluate('({time:window.asterBoot.getState().time,wall:performance.now()})');
  await evaluate('(()=>{const start=performance.now();while(performance.now()-start<260){}return true})()');await wait(250);
  const clockEnd=await evaluate('({time:window.asterBoot.getState().time,wall:performance.now()})');
  check(Math.abs((clockEnd.time-clockStart.time)-(clockEnd.wall-clockStart.wall)/1000)<.16,'opening clock follows elapsed time through a long frame');
  check(true,'opening clock resumes after visible-document notification');
  await click('.boot-skip');await until("document.querySelector('.boot')?.dataset.state==='revealing'",'opening fade starts');await wait(160);
  const fade=await evaluate("({picture:Number(getComputedStyle(document.querySelector('.boot')).opacity),veil:Number(getComputedStyle(document.body,'::before').opacity)})");
  check(fade.picture>0&&fade.picture<.95&&Math.abs(fade.picture-fade.veil)<.025,'opening picture and underlying veil fade together');
  await until('window.asterBoot.done','skip button handoff');
  check(await evaluate("!document.querySelector('main').inert && document.activeElement===document.querySelector('main')"),'skip button restores blog access and focus');
  await go('/?__probe');await settled();
  await evaluate('window.__astronomyScene.dispose()');
  check(await evaluate('!window.__astronomyScene && !document.querySelector(".astronomy-canvas")'),'dispose removes its canvas and query-scoped probe');
  check(report.errors.length===0,'motion states have zero console or runtime errors');
  check(report.failed.length===0,'motion states have zero failed asset requests');
  check(report.external.length===0,'motion states have zero external resource requests');
  report.status='passed';report.finishedAt=new Date().toISOString();
}catch(error){report.status='failed';report.failure=error.stack;process.exitCode=1;console.error(error.stack);}
finally{await writeFile(path.join(output,'acceptance.json'),JSON.stringify(report,null,2));cdp?.close();chrome.reap();}
console.log(`Celestial acceptance ${report.status}: ${report.checks.length} checks; ${path.join(output,'acceptance.json')}`);
