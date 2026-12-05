/* Project-owned cosmic journey coordinator. The visible voyage is rendered in 3D.
 * The page prepares behind the camera; scene readiness and cinematic completion
 * meet at handoff. No fragmented logos, image slices or forced motion. */
(() => {
  'use strict';
  const root=document.documentElement,params=new URLSearchParams(location.search);
  let endedResolve,revealedResolve,journey=null,overlay=null,raf=0,last=0,time=0,duration=12.4;
  let captionName=null,captionNote=null,lastPhase='';
  let ended=false,done=false,sceneReady=false,closing=false,timer=0,failTimer=0,frozen=false;
  const cleanups=[],inertStates=[],previous=document.activeElement;
  const api={
    ended:new Promise(resolve=>endedResolve=resolve),revealed:new Promise(resolve=>revealedResolve=resolve),
    get done(){return done;},handoff(){sceneReady=true;if(ended)reveal();},skip(){finish(true);},
    getState(){return {time,phase:overlay?.dataset.phase||'complete',ready:Boolean(journey),ended,done,frozen,journey:journey?.getState()||null};}
  };
  window.asterBoot=api;
  function listen(node,type,handler,options){node.addEventListener(type,handler,options);cleanups.push(()=>node.removeEventListener(type,handler,options));}
  function stop(){cancelAnimationFrame(raf);raf=0;last=0;}
  function disposeJourney(){try{journey?.dispose();}catch{}journey=null;}
  function release(){
    if(done)return;done=true;closing=false;clearTimeout(timer);clearTimeout(failTimer);stop();disposeJourney();
    overlay?.remove();overlay=null;root.classList.remove('booting','boot-revealing');
    for(const[node,inert]of inertStates)if(node.isConnected)node.inert=inert;
    cleanups.splice(0).forEach(fn=>fn());
    const target=previous&&previous!==document.body&&previous.isConnected?previous:document.querySelector('main');
    if(inertStates.length&&target&&!target.inert){const tab=target.getAttribute('tabindex');if(tab===null)target.setAttribute('tabindex','-1');try{target.focus({preventScroll:true});}catch{}if(tab===null)target.removeAttribute('tabindex');}
    endedResolve();revealedResolve();
  }
  function reveal(){
    if(done||closing||!ended)return;closing=true;clearTimeout(failTimer);
    if(!overlay){release();return;}
    root.classList.add('boot-revealing');overlay.dataset.state='revealing';overlay.classList.add('is-revealing');
    timer=setTimeout(release,850);
  }
  function finish(skipped=false){
    if(done||ended)return;ended=true;stop();clearTimeout(failTimer);endedResolve();
    if(overlay){overlay.dataset.state='arrived';overlay.dataset.skipped=String(skipped);}
    if(skipped)disposeJourney();
    if(sceneReady)reveal();else failTimer=setTimeout(reveal,2500);
  }
  function updatePhase(value){
    if(!overlay)return;
    if(value.phase!==lastPhase){
      lastPhase=value.phase;overlay.dataset.phase=value.phase;
      captionName.textContent=value.title||'';captionNote.textContent=value.subtitle||'';
    }
    overlay.style.setProperty('--journey-flash',Math.max(0,Math.min(1,value.flash||0)).toFixed(3));
  }
  function frame(){
    journey.render(time);
    if(overlay){overlay.dataset.time=time.toFixed(3);overlay.style.setProperty('--journey-progress',Math.min(1,time/duration));}
  }
  function tick(now){
    raf=0;if(done||ended||frozen||document.hidden)return;
    if(last)time=Math.min(duration,time+Math.max(0,(now-last)/1000));last=now;
    try{frame();}catch(error){console.warn('[cosmic-journey]',error);finish(true);return;}
    if(time>=duration)finish();else raf=requestAnimationFrame(tick);
  }
  if(!root.classList.contains('booting')){ended=true;release();return;}
  let motionOff=false;
  try{motionOff=localStorage.getItem('xingxu-motion')==='off';sessionStorage.setItem('xingxu-boot','seen');}catch{}
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  if(motionOff||reduced.matches){ended=true;release();return;}
  overlay=document.createElement('div');overlay.className='boot cosmic-boot';overlay.dataset.phase='loading';overlay.dataset.state='loading';
  overlay.setAttribute('role','dialog');overlay.setAttribute('aria-modal','true');overlay.setAttribute('aria-label','从银河到地球的宇宙航行');
  overlay.innerHTML='<canvas class="journey-canvas" aria-hidden="true"></canvas><div class="journey-vignette" aria-hidden="true"></div><div class="journey-flash" aria-hidden="true"></div><a class="journey-brand" aria-hidden="true" tabindex="-1">星序<small>Aster</small></a><div class="journey-caption" aria-hidden="true"><p class="journey-overline">一场归航</p><p class="journey-name">从很远的光开始</p><p class="journey-note">正在打开一扇通往宇宙的窗。</p></div><button class="boot-skip" type="button" aria-keyshortcuts="Escape Enter Space">跳过航行 <span aria-hidden="true">↗</span></button><div class="journey-progress" aria-hidden="true"><i></i></div>';
  captionName=overlay.querySelector('.journey-name');captionNote=overlay.querySelector('.journey-note');
  document.body.appendChild(overlay);
  for(const node of document.querySelectorAll('body > header,body > main,body > footer,body > #back-top')){inertStates.push([node,node.inert]);node.inert=true;}
  const skip=overlay.querySelector('.boot-skip');skip.focus({preventScroll:true});
  listen(skip,'click',()=>finish(true));
  listen(window,'keydown',event=>{
    if(done||closing)return;
    if(['Escape','Enter',' ','Spacebar'].includes(event.key)){event.preventDefault();event.stopPropagation();finish(true);}
    else if(event.key==='Tab'){event.preventDefault();skip.focus({preventScroll:true});}
  },true);
  listen(document,'focusin',event=>{if(!done&&!closing&&!overlay?.contains(event.target))skip.focus({preventScroll:true});},true);
  listen(window,'xingxu-motion-change',event=>{if(event.detail?.paused)finish(true);});
  listen(reduced,'change',event=>{if(event.matches)finish(true);});
  listen(document,'visibilitychange',()=>{
    stop();clearTimeout(failTimer);
    if(!document.hidden&&!done){
      if(ended){if(!closing)failTimer=setTimeout(reveal,2500);}
      else if(!frozen){failTimer=setTimeout(()=>finish(true),30000);if(journey)raf=requestAnimationFrame(tick);}
    }
  });
  listen(window,'resize',()=>{journey?.resize();if(journey&&!done)frame();},{passive:true});
  failTimer=setTimeout(()=>finish(true),30000);
  import('./cosmic-journey.mjs?v=5').then(async({createCosmicJourney})=>{
    if(done||ended||!overlay)return;
    const instance=await createCosmicJourney(overlay.querySelector('canvas'),{onPhase:updatePhase});
    if(done||ended){instance.dispose();return;}
    journey=instance;duration=instance.duration;overlay.dataset.state='playing';
    const sample=params.get('boottime'),legacy=params.get('bootframe');
    const freeze=sample!==null?Number(sample):legacy!==null?Number(legacy)/30:NaN;
    if(Number.isFinite(freeze)&&freeze>=0){time=Math.min(duration,freeze);frozen=true;overlay.dataset.frozen='true';clearTimeout(failTimer);}
    if(frozen)api.seek=seconds=>{time=Math.max(0,Math.min(duration,Number(seconds)||0));frame();return api.getState();};
    frame();if(!frozen&&!document.hidden)raf=requestAnimationFrame(tick);
  }).catch(error=>{console.warn('[cosmic-journey]',error);finish(true);});
})();
