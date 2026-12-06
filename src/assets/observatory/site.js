(() => {
  'use strict';
  const $ = (s, root = document) => root.querySelector(s);
  const $$ = (s, root = document) => [...root.querySelectorAll(s)];
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const clean = html => DOMPurify.sanitize(html, { ADD_ATTR: ['target'] });
  const arrow = '<svg class="arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.2" aria-hidden="true"><path d="M5 19 19 5M5 5h14v14"/></svg>';
  const backArrow = '<svg class="arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.2" aria-hidden="true"><path d="M19 12H5m7-7-7 7 7 7"/></svg>';
  const allPosts = [...SITE.posts].sort((a,b) => b.date.localeCompare(a.date));
  // Page-scoped labels are descriptive; no simulated live sky measurements.
  function hudLinesFor(page){
    return {home:['星环与远方'],blog:['观测札记',`${allPosts.length} 篇记录`],projects:['探索计划',`${SITE.projects.length} 个入口`],about:['关于星序'],contact:['星际来信'],post:['阅读札记'],doc:['观测指南'],write:['写下新的发现']}[page] || [];
  }
  const main = $('#main');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const readStore = key => { try{return localStorage.getItem(key);}catch{return null;} };
  const saveStore = (key,value) => {try{localStorage.setItem(key,value);return true;}catch{return false;} };
  const quotes=window.OBSERVATORY_QUOTES;
  let quoteDeck=[],lastQuote=-1;
  try{const saved=JSON.parse(sessionStorage.getItem('xingxu-quote-deck')||'null');if(saved&&Array.isArray(saved.deck)){quoteDeck=[...new Set(saved.deck)].filter(i=>Number.isInteger(i)&&quotes[i]);lastQuote=Number.isInteger(saved.last)?saved.last:-1;}}catch{}
  function nextQuote(){
    if(!quoteDeck.length){quoteDeck=quotes.map((_,i)=>i);for(let i=quoteDeck.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[quoteDeck[i],quoteDeck[j]]=[quoteDeck[j],quoteDeck[i]];}if(quoteDeck.at(-1)===lastQuote)[quoteDeck[0],quoteDeck[quoteDeck.length-1]]=[quoteDeck.at(-1),quoteDeck[0]];}
    lastQuote=quoteDeck.pop();try{sessionStorage.setItem('xingxu-quote-deck',JSON.stringify({deck:quoteDeck,last:lastQuote}));}catch{}
    return {...quotes[lastQuote],id:lastQuote};
  }
  function fitHeadline(){
    const title=$('.hero-title');if(!title)return;
    title.style.fontSize='';const base=parseFloat(getComputedStyle(title).fontSize),available=title.clientWidth-6;
    const widest=Math.max(...$$('.quote-ink',title).map(ink=>ink.offsetWidth));
    if(widest>available)title.style.fontSize=(Math.floor(base*available/widest*10)/10)+'px';
  }
  let motionPaused = readStore('xingxu-motion') === 'off' || (readStore('xingxu-motion') === null && reduced.matches);
  let scene, animationContext, revealObserver, graphicObserver, tocObserver, pageCleanup, navigationId = 0, navigating = false;
  let currentPage = 'home', currentAddress = location.pathname+location.search, pageReady = Promise.resolve(), toastTimer, scrollQueued = false;
  const routes = { 'index.html':'home','blog.html':'blog','post.html':'post','projects.html':'projects','about.html':'about','contact.html':'contact','doc.html':'doc','write.html':'write','credits.html':'credits','404.html':'notfound' };
  const pagePath = () => location.pathname.split('/').pop() || 'index.html';
  const route = () => routes[pagePath()] || (document.body.dataset.page==='notfound'?'notfound':'home');
  const scenePage = page => page==='credits'?'about':page==='notfound'?'contact':page;
  const postURL = post => `post.html?slug=${encodeURIComponent(post.slug)}`;
  const link = (href,label,cls='text-link') => `<a class="${cls}" href="${esc(href)}"><span>${label}</span>${arrow}</a>`;
  const tags = values => `<div class="work-tags">${values.map(t=>`<span>${esc(t)}</span>`).join('')}</div>`;
  const dateLabel = date => String(date || '').replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$1 年 $2 月 $3 日');
  const contentTypes = SITE.contentTypes || [{id:'astronomy',label:'天文',description:'观星与宇宙'}];
  const typeForPost = post => post.type || (['观星入门','月面观察','星野摄影','深空探索','观测手记'].includes(post.category) ? 'astronomy' : 'essay');
  const typeLabel = type => contentTypes.find(item=>item.id===type)?.label || type;
  const typeDescription = type => contentTypes.find(item=>item.id===type)?.description || '';
  const typeCount = type => allPosts.filter(post=>typeForPost(post)===type).length;
  const themePresets={
    nebula:{label:'星云蓝',vars:{'--void':'#050814','--surface':'#0c1226','--surface-raised':'#111a32','--paper':'#e8edf8','--ink':'#e8edf8','--muted':'#a2aec9','--faint':'#7888a9','--blue':'#8ac7ed','--celadon':'#8ac7ed','--violet':'#9d8bd5','--gold':'#d8b786','--red':'#f0a8ae','--line':'rgba(153,176,218,.2)'}},
    forest:{label:'森林青',vars:{'--void':'#071312','--surface':'#0e201d','--surface-raised':'#14302b','--paper':'#eef5ee','--ink':'#eef5ee','--muted':'#a8c0b3','--faint':'#789a8a','--blue':'#83d1b5','--celadon':'#83d1b5','--violet':'#a7c5a3','--gold':'#e2c27d','--red':'#e9a698','--line':'rgba(146,201,174,.2)'}},
    sunset:{label:'暮光橙',vars:{'--void':'#130b11','--surface':'#24131b','--surface-raised':'#351b25','--paper':'#fff0e7','--ink':'#fff0e7','--muted':'#d1a9a0','--faint':'#a97b77','--blue':'#ffb18f','--celadon':'#ffb18f','--violet':'#d8a0d4','--gold':'#f4cc80','--red':'#ff9d9d','--line':'rgba(225,164,151,.22)'}},
    lunar:{label:'月面紫',vars:{'--void':'#0d0b19','--surface':'#18142a','--surface-raised':'#241d3b','--paper':'#f3efff','--ink':'#f3efff','--muted':'#bdb4d5','--faint':'#8f85ae','--blue':'#aeb4ff','--celadon':'#aeb4ff','--violet':'#d3a7ef','--gold':'#e2c28c','--red':'#f2a8c3','--line':'rgba(184,175,237,.22)'}}
  };
  function applyThemePreset(name,persist=true){const key=themePresets[name]?name:'nebula';const preset=themePresets[key];Object.entries(preset.vars).forEach(([variable,value])=>document.documentElement.style.setProperty(variable,value));document.documentElement.dataset.theme=key;$$('[data-theme-preset]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.themePreset===key)));if(persist)saveStore('xingxu-theme',key);}
  const savedTheme=readStore('xingxu-theme');
  applyThemePreset(savedTheme&&themePresets[savedTheme]?savedTheme:'nebula',false);
  function searchEntries(query){const q=query.trim().toLocaleLowerCase();if(!q)return [];return allPosts.map(post=>{const kind=typeForPost(post);const haystack=[post.title,post.summary,post.category,typeLabel(kind),...post.tags].join(' ').toLocaleLowerCase();const titleMatch=post.title.toLocaleLowerCase().includes(q);return {...post,kind,score:titleMatch?2:haystack.includes(q)?1:0};}).filter(post=>post.score>0).sort((a,b)=>b.score-a.score||b.date.localeCompare(a.date)).slice(0,8);}
  function renderSearchResults(){const dialog=$('#site-search'),input=$('#global-search-input'),status=$('#search-status'),results=$('#search-results');if(!dialog||!input||!status||!results)return;const query=input.value.trim();const matches=searchEntries(query);results.innerHTML='';if(!query){status.textContent='输入一个词，开始寻找。';return;}status.textContent=matches.length?`找到 ${matches.length} 篇相关文章`:`没有找到与“${query}”相关的文章`;matches.forEach(post=>{const item=document.createElement('a');item.className='search-result';item.href=postURL(post);item.innerHTML=`<span class="search-result-type">${esc(typeLabel(post.kind))} · ${esc(post.category)} · ${post.readTime} 分钟</span><strong>${esc(post.title)}</strong><p>${esc(post.summary)}</p>${arrow}`;results.append(item);});}
  function openSearch(){const dialog=$('#site-search');if(!dialog)return;if(!dialog.open)dialog.showModal();$('#global-search-input')?.focus();renderSearchResults();}
  function closeSearch(){const dialog=$('#site-search');if(dialog?.open)dialog.close();}
  function initGlobalControls(){const appearance=$('#appearance-panel'),appearanceToggle=$('#appearance-toggle'),appearanceClose=$('#appearance-close'),search=$('#global-search-toggle'),searchClose=$('#search-close'),input=$('#global-search-input');appearanceToggle?.addEventListener('click',event=>{event.stopPropagation();const open=appearance.hidden;appearance.hidden=!open;appearanceToggle.setAttribute('aria-expanded',String(open));if(open)appearance.querySelector('[data-theme-preset]')?.focus();});appearanceClose?.addEventListener('click',()=>{appearance.hidden=true;appearanceToggle?.setAttribute('aria-expanded','false');appearanceToggle?.focus();});$$('[data-theme-preset]').forEach(button=>button.addEventListener('click',()=>{applyThemePreset(button.dataset.themePreset);}));search?.addEventListener('click',openSearch);searchClose?.addEventListener('click',closeSearch);input?.addEventListener('input',renderSearchResults);$('#site-search')?.addEventListener('click',event=>{if(event.target.id==='site-search')closeSearch();});document.addEventListener('click',event=>{if(appearance&&!appearance.hidden&&!appearance.contains(event.target)&&!appearanceToggle?.contains(event.target)){appearance.hidden=true;appearanceToggle?.setAttribute('aria-expanded','false');}});document.addEventListener('keydown',event=>{if(event.key==='Escape'){if(appearance&&!appearance.hidden){appearance.hidden=true;appearanceToggle?.setAttribute('aria-expanded','false');appearanceToggle?.focus();}else closeSearch();}if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='k'){event.preventDefault();openSearch();}});}
  initGlobalControls();
  document.addEventListener('click',event=>{if(event.target.closest('.search-result'))closeSearch();});
  function applyLayoutMode(mode,persist=true){const key=mode==='grid'?'grid':'list';document.body.classList.toggle('layout-grid',key==='grid');$$('[data-layout-mode]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.layoutMode===key)));if(persist)saveStore('xingxu-layout',key);}
  applyLayoutMode(readStore('xingxu-layout')||'list',false);
  $$('[data-layout-mode]').forEach(button=>button.addEventListener('click',()=>applyLayoutMode(button.dataset.layoutMode)));
  function toast(text){clearTimeout(toastTimer);const el=$('#toast');el.textContent=text;el.classList.add('visible');toastTimer=setTimeout(()=>el.classList.remove('visible'),2600);}
  async function copy(text){
    try { await navigator.clipboard.writeText(text); return true; }
    catch {
      const field=document.createElement('textarea');field.value=text;field.style.cssText='position:fixed;left:-9999px;top:0';document.body.appendChild(field);field.select();
      let result=false;try{result=document.execCommand('copy');}catch{}field.remove();return result;
    }
  }
  function cosmicHero(kind,title,subtitle){
    const earth=kind==='earth';
    return `<header class="cosmic-hero ${earth?'earth-hero':'galaxy-hero'}"><div class="cosmic-intro"><p class="eyebrow intro-motion">${earth?'一颗蓝色星球上的回音':'在亿万星光之间'}</p><h1 class="page-title intro-motion">${title}</h1><p class="page-description intro-motion">${subtitle}</p><p class="cosmic-lead intro-motion">${earth?'穿过漫长的黑夜，<br>每一次相遇，都是信号的抵达。':'从遥远的旋臂，到眼前的一束光。<br>把好奇心，留给更大的世界。'}</p></div><div class="cosmic-stage" data-celestial-anchor aria-label="${earth?'可旋转的地球、云层与月球':'可旋转观察的银河旋臂与核球'}"><div class="cosmic-caption">${earth?'我们共同的坐标':'光汇成河，尘织成岸'}<small>${earth?'地球与月球 · 艺术化距离':'银河系 · 艺术化视角'}</small></div><div class="cosmic-controls"><span>拖动环视 · 滚轮靠近</span><button type="button" data-scene-reset>复位视角</button></div></div></header>`;
  }
  function pageHead(number,title,subtitle,caption=''){
    if(title==='关于星序')return cosmicHero('galaxy',title,subtitle);
    if(title==='星际来信')return cosmicHero('earth',title,subtitle);
    const names={'01':'月光下的记录','02':'让好奇有处可去','03':'同一片星空下','04':'让信号抵达','05':'属于你的观测日志','404':'偏离了这条轨道'};
    return `<header class="page-head"><div class="eyebrow intro-motion">${names[number] || '星序观测站'}</div><h1 class="page-title intro-motion">${title}</h1><p class="page-description intro-motion">${subtitle}</p>${caption?`<p class="page-caption intro-motion">${caption}</p>`:''}<div class="page-orbit-slot" data-celestial-anchor aria-hidden="true"></div></header>`;
  }
  function transmission(p,i){const kind=typeForPost(p);return `<a class="transmission reveal" href="${postURL(p)}"><div class="transmission-date"><time datetime="${esc(p.date)}">${esc(p.date.slice(5).replace('-','.'))}<span class="sr-year">${esc(p.date.slice(0,4))}</span></time></div><div class="transmission-content"><h3>${esc(p.title)}</h3><div class="transmission-meta"><span class="content-type-tag" data-type="${esc(kind)}">${esc(typeLabel(kind))}</span><span class="category-tag">${esc(p.category)}</span><span>${p.readTime} 分钟阅读</span></div></div><p class="transmission-summary">${esc(p.summary)}</p>${arrow}</a>`;}
  let graphicId=0;
  function workGraphic(type='constellation'){
    const id='sky-art-'+(++graphicId);
    const stars=Array.from({length:24},(_,i)=>`<circle cx="${30+(i*127%440)}" cy="${18+(i*71%240)}" r="${i%5===0?1.4:.6}" fill="currentColor" opacity="${.2+(i%4)*.13}"/>`).join('');
    let drawing='';
    if(type==='moon')drawing=`<defs><radialGradient id="${id}" cx=".28" cy=".2" r=".9"><stop stop-color="#e8edf8"/><stop offset=".48" stop-color="#8b9fbd"/><stop offset="1" stop-color="#283653"/></radialGradient><clipPath id="${id}-clip"><circle cx="250" cy="140" r="82"/></clipPath></defs><circle cx="250" cy="140" r="82" fill="url(#${id})"/><g clip-path="url(#${id}-clip)" fill="none" stroke="#263755" stroke-opacity=".42">${[[216,108,17],[244,172,23],[284,110,11],[228,142,7],[271,202,17],[203,191,13],[284,150,8]].map(([x,y,r])=>`<circle cx="${x}" cy="${y}" r="${r}" stroke-width="3"/><circle cx="${x-2}" cy="${y-2}" r="${r}" stroke="#d7e4f2" stroke-width="1" stroke-opacity=".22"/>`).join('')}<ellipse cx="292" cy="140" rx="54" ry="88" fill="#050814" fill-opacity=".82" stroke="none"/></g><circle cx="250" cy="140" r="94" fill="none" stroke="currentColor" stroke-opacity=".15"/><path d="M140 140h-36m292 0h-36" stroke="currentColor" stroke-opacity=".35"/>`;
    else if(type==='orbits')drawing=`<g fill="none" stroke="currentColor" transform="rotate(-18 250 140)">${[0,1,2].map(i=>`<ellipse cx="250" cy="140" rx="${70+i*55}" ry="${28+i*25}" stroke-opacity="${.5-i*.13}"/>`).join('')}<g class="orbit-planet"><circle cx="375" cy="140" r="7" fill="#9d8bd5" stroke="none"/><circle cx="180" cy="140" r="4" fill="#8ac7ed" stroke="none"/></g></g><circle cx="250" cy="140" r="16" fill="#d8b786"/><circle cx="250" cy="140" r="25" fill="none" stroke="#d8b786" stroke-opacity=".18"/><circle cx="250" cy="140" r="40" fill="none" stroke="#d8b786" stroke-opacity=".08"/>`;
    else if(type==='optics')drawing=`<g fill="none" stroke="currentColor" stroke-width="1.2"><ellipse cx="270" cy="140" rx="35" ry="83" stroke-opacity=".6"/><ellipse cx="290" cy="140" rx="35" ry="83" stroke-opacity=".25"/>${[76,106,174,204].map(y=>`<path d="M70 ${y}H270L405 140" stroke-opacity=".45"/>`).join('')}<path d="M60 140h350" stroke-dasharray="3 7" stroke-opacity=".2"/><path d="M270 57h20M270 223h20" stroke-opacity=".5"/></g><circle cx="405" cy="140" r="4" fill="#d8b786"/><circle cx="405" cy="140" r="12" fill="#d8b786" opacity=".1"/>`;
    else drawing=`<g fill="none" stroke="currentColor"><circle cx="250" cy="140" r="106" stroke-opacity=".12"/><ellipse cx="250" cy="140" rx="106" ry="44" stroke-opacity=".1"/><path d="M144 140h212M250 34v212" stroke-opacity=".08"/><path class="constellation-line" d="m186 70 92 21-37 48 76 72m-131-141 26 91-53 45m53-45 29-22m-82 67 158 5" stroke-opacity=".65"/></g><g fill="#d9e7ff">${[[186,70,4],[278,91,3],[241,139,4],[317,211,3],[212,161,2.5],[159,206,3]].map(([x,y,r])=>`<circle cx="${x}" cy="${y}" r="${r+6}" opacity=".06"/><circle cx="${x}" cy="${y}" r="${r}"/>`).join('')}</g><path d="M330 60h12m-6-6v12" stroke="#d8b786" stroke-opacity=".6"/>`;
    return `<svg viewBox="0 0 500 280" fill="none" aria-hidden="true" data-astro-art="${type}">${stars}${drawing}</svg>`;
  }
  function renderHome(){
    const first=SITE.projects[0],phrase=nextQuote();
    main.innerHTML=`<div class="shell"><section class="home-hero" aria-label="星序的私人观测站">
      <div class="hero-intro"><p class="eyebrow hero-kicker intro-motion">星序 · 一座私人观测站</p><h1 class="hero-title"><span class="line"><span class="word"><span class="quote-ink">借一束星光，</span></span></span><span class="line"><span class="word"><span class="quote-ink">看见更远。</span></span></span></h1><p class="hero-english intro-motion" lang="en">${esc(phrase.en.join(' '))}</p><p class="hero-caption intro-motion">在日常与宇宙之间，留一扇向外的窗。<br>记录观星、随笔、项目与阅读，也记录每一次抬头的好奇。</p><div class="hero-actions intro-motion">${link('blog.html','开始阅读','primary-link')}${link('about.html','关于星序')}</div></div>
      <div class="hero-stage" data-celestial-anchor aria-label="可拖动观察的土星"><div class="scene-orbit-mark" aria-hidden="true">星环与远方</div><div class="scene-caption"><div>一颗行星的慢时间<small lang="en">A world in slow orbit.</small></div></div><div class="scene-controls"><span>拖动旋转 · 滚轮缩放</span><button type="button" data-scene-reset aria-label="复位天体视角">复位视角</button></div></div>
      <div class="hero-bottom"><a class="scroll-cue" href="#transmissions"><svg viewBox="0 0 28 32" fill="none" aria-hidden="true"><ellipse cx="14" cy="12" rx="10" ry="5" transform="rotate(-25 14 12)" stroke="currentColor" stroke-opacity=".4"/><path d="M14 3v23m-4-4 4 4 4-4" stroke="currentColor" stroke-width="1.1"/></svg><span>向下，接收新的发现</span></a><div class="hero-note"><span lang="en">Under the same sky.</span>天文 · 随笔 · 项目 · 阅读</div></div>
    </section><section class="section blog-overview" aria-labelledby="blog-overview-title"><div class="section-head reveal"><div><div class="section-number">一座真正可以回来的个人博客</div><h2 class="section-title" id="blog-overview-title">先读一篇，再去看世界。</h2><p class="section-sub">天文只是其中一扇窗。随笔、项目和阅读，也都值得被认真留下。</p></div><div class="blog-stats" aria-label="博客统计"><div><strong>${allPosts.length}</strong><span>篇文章</span></div><div><strong>${new Set(allPosts.map(p=>typeForPost(p))).size}</strong><span>种内容</span></div><div><strong>RSS</strong><span>可订阅</span></div></div></div><div class="content-type-grid" aria-label="按内容类型浏览">${contentTypes.map(t=>`<a class="content-type-card" data-type="${esc(t.id)}" href="blog.html?type=${encodeURIComponent(t.id)}"><strong>${esc(t.label)}</strong><span>${esc(t.description)}</span><small>${typeCount(t.id)} 篇</small></a>`).join('')}</div><div class="category-rail reveal" aria-label="按主题浏览"><span>按主题浏览</span>${[...new Set(allPosts.map(p=>p.category))].map(c=>`<a href="blog.html?cat=${encodeURIComponent(c)}">${esc(c)}<small>${allPosts.filter(p=>p.category===c).length}</small></a>`).join('')}</div></section><section class="section" id="transmissions"><div class="section-head reveal"><div><div class="section-number">最近写下的</div><h2 class="section-title">来自这座博客的文章</h2><p class="section-sub">不赶路，慢慢看。每一个问题，都值得留下。</p></div>${link('blog.html','全部文章')}</div><div class="transmission-list">${allPosts.slice(0,5).map(transmission).join('')}</div></section>
    <section class="section featured-work"><div class="section-head reveal"><div><div class="section-number">把好奇变成一次出发</div><h2 class="section-title">下一站，看哪里？</h2><p class="section-sub">从身边的夜空开始，向遥远的光走近一点。</p></div>${link('projects.html','探索计划')}</div><div class="work-grid"><article class="work reveal"><a class="work-art-link" href="${esc(first.link)}"><div class="work-art">${workGraphic('constellation')}</div><div class="work-topline"><span class="mono">观星入门 / 找到你的第一颗星</span>${arrow}</div><h3>${esc(first.name)}</h3></a><p>${esc(first.desc)}</p>${tags(first.tags)}</article><article class="work reveal"><a class="work-art-link" href="post.html?slug=walk-on-the-moon"><div class="work-art">${workGraphic('moon')}</div><div class="work-topline"><span class="mono">月面观察 / 沿着光与影的边界</span>${arrow}</div><h3>去月面，散一次步</h3></a><p>把整轮月亮，变成一片可以慢慢阅读的风景。先画下轮廓，再认识那些遥远的名字。</p>${tags(['月球','晨昏线','观察'])}</article></div></section>
    <section class="fragments"><div class="reveal"><div class="section-number">关于这座观测站</div><h2 class="fragment-heading">宇宙很大，<br>从一颗星开始。</h2><p class="fragment-intro">用眼睛认识夜空，用镜头收藏微光，用文字留下发现。那些看似遥远的事，也能从今晚开始。</p>${link('about.html','认识星序')}</div><div class="reveal"><div class="interest-line"><strong>认识夜空</strong><span>星图 / 星座 / 寻星</span></div><div class="interest-line"><strong>走近月光</strong><span>月面 / 阴影 / 草图</span></div><div class="interest-line"><strong>收藏远方</strong><span>星云 / 星系 / 星野摄影</span></div><div class="touhou-note"><span class="seal" aria-hidden="true">星光</span><p>不必一次看懂宇宙。<br>给好奇心，多一点时间。</p></div></div></section></div><div class="sky-ribbon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none"><path d="M12 2v20M2 12h20M5 5l14 14M5 19 19 5" stroke="currentColor" stroke-width=".8"/></svg><span lang="en">Stay curious. The sky is not the limit.</span></div>`;
    main.innerHTML=`<div class="shell blog-home"><section class="blog-home-head" aria-label="sunny 的个人博客"><div class="blog-home-copy"><p class="eyebrow intro-motion">sunny / personal blog</p><h1 class="blog-home-title intro-motion">记录正在发生的事。</h1><p class="blog-home-lead intro-motion">我是 sunny。这里写天文，也写生活里的片段、正在做的项目和读完之后仍然留下的问题。</p><div class="blog-home-actions intro-motion">${link('blog.html','浏览文章','primary-link')}${link('write.html','写下一篇')}</div><div class="blog-home-meta intro-motion"><span>${allPosts.length} 篇文章</span><span>${contentTypes.length} 种内容</span><span>RSS 可订阅</span></div></div><div class="blog-home-art" data-celestial-anchor aria-label="sunny 博客的天体装饰"><div class="blog-art-label">today, somewhere<br>under the same sky</div><div class="scene-controls"><span>拖动旋转 · 滚轮缩放</span><button type="button" data-scene-reset aria-label="复位天体视角">复位视角</button></div></div></section><div class="blog-home-grid"><div class="blog-main"><section class="blog-section" id="transmissions" aria-labelledby="latest-title"><div class="section-head"><div><div class="section-number">LATEST NOTES / 最近更新</div><h2 class="section-title" id="latest-title">最近写下的文章</h2><p class="section-sub">从今天开始读，或者从一个你感兴趣的词开始。</p></div>${link('blog.html','查看全部')}</div><div class="transmission-list">${latest.map(transmission).join('')}</div></section><section class="blog-type-strip" aria-labelledby="type-title"><div class="section-number">CONTENT / 内容</div><h2 class="section-title" id="type-title">这个博客写些什么？</h2><div class="content-type-grid">${contentTypes.map(t=>`<a class="content-type-card" href="blog.html?type=${encodeURIComponent(t.id)}"><strong>${esc(t.label)}</strong><span>${esc(t.description)}</span><small>${typeCount(t.id)} 篇</small></a>`).join('')}</div></section></div><aside class="blog-sidebar" aria-label="sunny 博客侧栏"><section class="sidebar-card sunny-card"><div class="sidebar-label">ABOUT SUNNY / 关于</div><div class="sunny-avatar" aria-hidden="true">s</div><h2>你好，我是 sunny。</h2><p>我在这里记录看到的、正在做的，以及还没有想明白的事。</p>${link('about.html','了解更多')}</section><section class="sidebar-card sidebar-topics"><div class="sidebar-label">BROWSE / 浏览</div><div class="sidebar-topic-list">${contentTypes.map(t=>`<a href="blog.html?type=${encodeURIComponent(t.id)}"><span>${esc(t.label)}</span><small>${typeCount(t.id)} 篇</small></a>`).join('')}</div></section><section class="sidebar-card sidebar-write"><div class="sidebar-label">WRITE / 写作</div><h2>今天想留下什么？</h2><p>从一个具体的片段开始，写给未来的自己。</p>${link('write.html','打开写作室','primary-link')}</section></aside></div></div>`;
  }
  function renderBlog(){
    const cats=['全部主题',...new Set(allPosts.map(p=>p.category))];
    const tagFilters=['全部标签',...new Set(allPosts.flatMap(p=>p.tags))];
    const typeFilters=[{id:'all',label:'全部内容',description:'所有文章'},...contentTypes];
    const params=new URLSearchParams(location.search);let contentType=typeFilters.some(item=>item.id===params.get('type'))?params.get('type'):'all';let category=cats.includes(params.get('cat'))?params.get('cat'):'全部主题';let tag=tagFilters.includes(params.get('tag'))?params.get('tag'):'全部标签';let query=params.get('q')||'';
    main.innerHTML=`<div class="shell">${pageHead('01','博客','天文只是其中一扇窗，随笔、项目和阅读也在这里发生。','按内容类型、主题或标签找到你想读的东西，也可以搜索一个词。')}<section class="page-content"><div class="archive-toolbar intro-motion"><div class="archive-filters"><div class="filter-group type-filter-row"><span class="filter-label">内容类型</span><div class="filters" aria-label="内容类型">${typeFilters.map(t=>`<button class="filter type-filter" data-type="${esc(t.id)}" aria-pressed="${t.id===contentType}">${esc(t.label)}<span>${t.id==='all'?allPosts.length:typeCount(t.id)}</span></button>`).join('')}</div></div><div class="filter-group"><span class="filter-label">主题</span><div class="filters" aria-label="文章主题">${cats.map(c=>`<button class="filter" data-category="${esc(c)}" aria-pressed="${c===category}">${esc(c)}<span>${c==='全部主题'?allPosts.length:allPosts.filter(p=>p.category===c).length}</span></button>`).join('')}</div></div><div class="filter-group"><span class="filter-label">标签</span><div class="filters" aria-label="文章标签">${tagFilters.map(t=>`<button class="filter tag-filter" data-tag="${esc(t)}" aria-pressed="${t===tag}">${esc(t)}<span>${t==='全部标签'?allPosts.length:allPosts.filter(p=>p.tags.includes(t)).length}</span></button>`).join('')}</div></div></div><label class="search-field"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/></svg><input id="archive-search" type="search" value="${esc(query)}" placeholder="搜索标题、摘要或标签" aria-label="搜索文章"></label></div><p class="results-caption" id="results-count" role="status" aria-live="polite"></p><div class="archive-list" id="archive-list"></div></section></div>`;
    function update(sync=true){
      const q=query.trim().toLocaleLowerCase();const found=allPosts.filter(p=>(contentType==='all'||typeForPost(p)===contentType)&&(category==='全部主题'||p.category===category)&&(tag==='全部标签'||p.tags.includes(tag))&&(!q||[p.title,p.summary,p.category,typeLabel(typeForPost(p)),...p.tags].join(' ').toLocaleLowerCase().includes(q)));
      $('#results-count').textContent=`${found.length} 篇文章 / ${contentType==='all'?'全部内容':typeLabel(contentType)}${category!=='全部主题'?' / '+category:''}${tag!=='全部标签'?' / #'+tag:''}${q?' / '+query:''}`;
      $('#archive-list').innerHTML=found.length?found.map(transmission).join(''):`<div class="empty-state"><h2>No signal, yet.</h2><p>没有找到对应的文章，试试换一个类型、主题或关键词。</p><button class="text-link" id="reset-search">清除筛选 ${arrow}</button></div>`;
      $$('.filter[data-type]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.type===contentType)));
      $$('.filter[data-category]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.category===category)));
      $$('.filter[data-tag]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.tag===tag)));
      if(sync){const u=new URL(location.href);if(contentType==='all')u.searchParams.delete('type');else u.searchParams.set('type',contentType);if(category==='全部主题')u.searchParams.delete('cat');else u.searchParams.set('cat',category);if(tag==='全部标签')u.searchParams.delete('tag');else u.searchParams.set('tag',tag);if(query)u.searchParams.set('q',query);else u.searchParams.delete('q');history.replaceState(history.state,'',u);currentAddress=u.pathname+u.search;}
      if(!motionPaused&&sync)gsap.fromTo('#archive-list .transmission',{opacity:0,y:10},{opacity:1,y:0,duration:.4,stagger:.035,overwrite:true});
      $('#reset-search')?.addEventListener('click',()=>{contentType='all';category='全部主题';tag='全部标签';query='';$('#archive-search').value='';update();});
    }
    update(false);
    $$('.filter[data-type]').forEach(b=>b.addEventListener('click',()=>{contentType=b.dataset.type;update();}));
    $$('.filter[data-category]').forEach(b=>b.addEventListener('click',()=>{category=b.dataset.category;update();}));
    $$('.filter[data-tag]').forEach(b=>b.addEventListener('click',()=>{tag=b.dataset.tag;update();}));
    $('#archive-search').addEventListener('input',e=>{query=e.target.value;update();});
  }
  function renderProjects(){
    const groups=[['all','全部'],['bot','星图与工具'],['sys','观测与计划'],['hw','器材与摄影']];
    main.innerHTML=`<div class="shell"><header class="solar-hero"><div class="solar-intro"><div class="eyebrow intro-motion">从太阳，走向远方</div><h1 class="page-title intro-motion">探索计划</h1><p class="page-description intro-motion">让关于宇宙的好奇，<br>有一个出发的方向。</p><p class="page-caption intro-motion">穿过岩石行星与小行星带，<br>到更远的冰巨星。下一次发现，从这里开始。</p></div><div class="solar-stage" data-celestial-anchor aria-label="可拖动观察的太阳系，包含太阳和八颗行星"><div class="solar-caption"><span>太阳与八颗行星</span><small>距离与大小经视觉压缩</small></div><div class="solar-controls"><span>拖动环视 · 滚轮缩放</span><button type="button" data-scene-reset aria-label="复位太阳系视角">复位视角</button></div></div></header><section class="page-content"><div class="filters project-filter-row intro-motion" aria-label="项目分类">${groups.map(([id,name])=>`<button class="filter" data-project-filter="${id}" aria-pressed="${id==='all'}">${name}</button>`).join('')}</div><div class="project-list" id="project-list"></div></section></div>`;
    const render=group=>{
      const rows=SITE.projects.map((p,i)=>({...p,index:i})).filter(p=>group==='all'||p.tone===group);
      $('#project-list').innerHTML=rows.map(p=>`<article class="project-entry reveal"><div class="project-art">${workGraphic(p.index===1?'moon':p.tone==='hw'?'optics':p.tone==='sys'?'orbits':'constellation')}</div><span class="project-no">${esc(p.year)}</span><span class="project-status"><i class="status-dot" aria-hidden="true"></i>${esc(p.status)}</span><h2>${esc(p.name)}</h2><p>${esc(p.desc)}</p>${tags(p.tags)}${p.link?`<a class="text-link" href="${esc(p.link)}"><span>开始探索</span>${arrow}</a>`:`<span class="mono muted">等待下一个晴夜</span>`}</article>`).join('');
    };
    render('all');$$('[data-project-filter]').forEach(b=>b.addEventListener('click',()=>{$$('[data-project-filter]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));render(b.dataset.projectFilter);if(!motionPaused)gsap.from('#project-list .project-entry',{opacity:0,y:12,duration:.45,stagger:.04});}));
  }
  function renderAbout(){
    const a=SITE.about;
    main.innerHTML=`<div class="shell">${pageHead('03','关于 sunny','在日常之外，也给自己留一点时间。')}<section class="page-content about-layout"><aside class="about-side intro-motion"><div class="about-monogram" aria-hidden="true">${workGraphic('orbits')}</div><h2>sunny</h2><p>${esc(SITE.profile.grade)}</p><p>${esc(SITE.profile.location)}</p>${link('contact.html','留一个信号')}</aside><div><div class="bio">${a.bio.map(t=>`<p class="reveal">${clean(t)}</p>`).join('')}</div><div class="about-memo reveal"><span>给好奇心，多一点时间</span><p>${esc(a.memo.text)}</p></div><section class="about-section"><div class="section-number reveal">一份小小的观察清单</div><h2 class="reveal">通往夜空的几种方式</h2><div class="inventory">${a.inventory.map(g=>`<div class="inventory-entry reveal"><h3>${esc(g.group)}</h3>${tags(g.items)}<p>${esc(g.note)}</p></div>`).join('')}</div></section><section class="about-section"><div class="section-number reveal">当日常再次展开</div><h2 class="reveal">把一个日子，慢慢过好</h2><ol class="timeline">${a.timeline.map(t=>`<li class="reveal"><time>${esc(t.year)}</time><p>${esc(t.text)}</p></li>`).join('')}</ol></section><p class="page-caption reveal" style="margin-top:35px">${esc(a.aside)}</p></div></section></div>`;
  }
  function contactChannels(){return SITE.socials.filter(s=>s.url||s.copy).map(s=>{const name=s.icon==='mail'?'Email':s.label==='QQ'?'QQ / Say hello':s.label;const label=s.copy||s.url.replace(/^mailto:/,'').replace('https://github.com/','github.com/');const inside=`<div><div class="channel-name">${esc(name)}</div><div class="channel-address">${esc(label)}${s.copy?' · 点击复制':''}</div></div>${arrow}`;return s.copy?`<button class="contact-channel" data-copy="${esc(s.copy)}">${inside}</button>`:`<a class="contact-channel" href="${esc(s.url)}"${s.url.startsWith('http')?' target="_blank" rel="noopener noreferrer"':''}>${inside}</a>`;}).join('');}
  function renderContact(){main.innerHTML=`<div class="shell">${pageHead('04','星际来信','宇宙很大，信号也可以从这里开始。')}<section class="contact-layout page-content"><div class="intro-motion"><p class="contact-intro">交换一张星空的照片，<br>或一个尚未想明白的问题。</p><div class="contact-notes">${SITE.about.contactNotes.map(t=>`<p>${esc(t)}</p>`).join('')}</div><div class="touhou-note"><span class="seal" aria-hidden="true">来信</span><p>来自同一片星空，<br>很高兴与你相遇。</p></div></div><div class="intro-motion">${contactChannels()}</div></section></div>`;}
  function renderCredits(){main.innerHTML=`<div class="shell">${pageHead('03','来源与致谢','sunny 个人博客的内容与视觉来源。')}<section class="page-content article-body" style="max-width:820px"><h2>天体视觉与页面基础</h2><p>博客保留了本项目已有的本地天体场景、互动视角和相关资源说明。天文内容、随笔、项目和阅读内容由本项目维护，页面不提供实时天象数据。</p><h2>关于博客结构</h2><p>现在的首页以 sunny 的文章流为中心，支持按内容类型、主题、标签与关键词浏览。外观设置支持亮色、暗色和跟随系统，并将偏好保存在当前浏览器。</p><h2>天体贴图与工具</h2><p>土星、星环、月球、地球表面及云层贴图来源、许可和哈希见项目 docs/celestial-assets.json。第三方运行库与原始证据说明见项目文档。</p><p>${link('index.html','回到 sunny 的博客')}</p></section></div>`;}
  function renderNotFound(){main.innerHTML=`<div class="shell">${pageHead('404','这条信号，还未抵达。','也许是地址有误，也许是还未写下的下一篇。')}<section class="page-content">${link('blog.html','返回博客','primary-link')}</section></div>`;document.title='页面未找到 · sunny';}
  function articleMarkup(p,body){return `<div class="shell"><header class="article-header"><a class="article-back intro-motion" href="blog.html">${backArrow}返回博客</a><div class="eyebrow intro-motion">${esc(typeLabel(typeForPost(p)))} · ${esc(p.category)}</div><h1 class="article-title intro-motion">${esc(p.title)}</h1><div class="article-meta intro-motion"><time datetime="${esc(p.date||'')}" >${dateLabel(p.date||'2026')}</time><span>${p.readTime?`${p.readTime} 分钟阅读`:'观测指南'}</span><span>作者 / sunny</span></div>${p.summary?`<p class="article-summary intro-motion">${esc(p.summary)}</p>`:''}</header><div class="article-layout"><article class="article-body" id="article-body">${body}</article><nav class="toc" id="toc" aria-label="文章目录" hidden></nav></div><div class="article-end"><div class="article-actions"><button class="share-button" type="button" data-share>分享这篇</button><a class="text-link" href="feed.xml"><span>订阅 RSS</span>${arrow}</a></div><div class="tags">${(p.tags||[]).map(t=>`<a href="blog.html?tag=${encodeURIComponent(t)}">#${esc(t)}</a>`).join('')}</div><div class="end-signature" lang="en">Until the next discovery.</div><div id="post-navigation"></div></div></div>`;}
  function renderPost(){
    const slug=new URLSearchParams(location.search).get('slug');const index=allPosts.findIndex(p=>p.slug===slug);const p=allPosts[index];
    if(!p){main.innerHTML=`<div class="shell">${pageHead('404','这篇文章暂时找不到。','文章链接可能有误，也许能在博客目录里重新找到它。')}<div class="page-content">${link('blog.html','返回博客')}</div></div>`;document.title='文章未找到 · sunny';return;}
    document.title=`${p.title} · sunny`;setDescription(p.summary);main.innerHTML=articleMarkup(p,clean(p.body));
    const prev=allPosts[index-1],next=allPosts[index+1];
    const related=allPosts.filter((candidate,i)=>i!==index&&(candidate.category===p.category||candidate.tags.some(tag=>p.tags.includes(tag)))).slice(0,3);
    $('#post-navigation').innerHTML=`<nav class="post-nav" aria-label="相邻文章">${prev?`<a href="${postURL(prev)}"><span class="mono">← NEWER NOTE / 上一篇</span><p>${esc(prev.title)}</p></a>`:'<span></span>'}${next?`<a href="${postURL(next)}"><span class="mono">OLDER NOTE / 下一篇 →</span><p>${esc(next.title)}</p></a>`:''}</nav><section class="related-posts" aria-labelledby="related-title"><div class="section-number" id="related-title">继续探索</div><div class="related-grid">${related.map(item=>`<a class="related-card" href="${postURL(item)}"><span>${esc(item.category)} · ${item.readTime} 分钟</span><h3>${esc(item.title)}</h3><p>${esc(item.summary)}</p></a>`).join('')}</div></section>`;
    enhanceArticle();
  }
  async function renderDocument(id){const p=SITE.posts.find(p=>p.slug==='keep-an-observing-log');document.title=p.title+' · sunny';main.innerHTML=articleMarkup(p,clean(p.body));enhanceArticle();}
  function enhanceArticle(doc=false){
    const body=$('#article-body');if(!body)return;
    const headings=$$(doc?'h1,h2':'h2',body);headings.forEach((h,i)=>{if(!h.id)h.id=doc?'ch-'+(i+1):'sec-'+i;});
    const toc=$('#toc');let used=headings;if(doc){const chapter=headings.filter(h=>/^(第.+章|导读|附录)/.test(h.textContent.trim()));if(chapter.length)used=chapter;}
    if(used.length>=2){toc.hidden=false;toc.innerHTML=`<div class="toc-title">ON THIS PAGE / 目录</div>${used.map(h=>`<a href="#${encodeURIComponent(h.id)}">${esc(h.textContent)}</a>`).join('')}`;
      const update=()=>{let current=used[0];for(const h of used){if(h.getBoundingClientRect().top<=innerHeight*.3)current=h;}$$('a',toc).forEach(a=>a.classList.toggle('active',a.hash==='#'+encodeURIComponent(current.id)));};
      addEventListener('scroll',update,{passive:true});pageCleanup=()=>removeEventListener('scroll',update);update();
    }
    $$('pre',body).forEach(pre=>{const code=$('code',pre);if(!code)return;const b=document.createElement('button');b.className='copy-code';b.textContent='COPY / 复制';b.setAttribute('aria-label','复制代码');b.addEventListener('click',async()=>{const ok=await copy(code.textContent);toast(ok?'代码已复制':'复制失败，请选择代码手动复制');});pre.appendChild(b);});
    $$('a[href^="http"]',body).forEach(a=>{a.target='_blank';a.rel='noopener noreferrer';});
  }
  function writerMarkup(){return `<div class="shell">${pageHead('05','写作室','把今天的发现，留给以后的自己。')}<section class="page-content"><p class="page-caption writer-gate">草稿仅保存在当前浏览器。写好后可导出 Markdown，或复制文章片段加入文章库。文章可以是天文、随笔、项目或阅读。</p><div class="writer-grid"><form class="writer-form" id="form" autocomplete="off"><div class="write-row"><label>标题<input id="title" required placeholder="今晚，又发现了什么？"></label><label>网址标识 / Slug<input id="slug" required pattern="[a-z0-9]+(?:-[a-z0-9]+)*" placeholder="a-night-of-discovery"></label></div><div class="write-row3"><label>内容类型<select id="type" required>${contentTypes.map(t=>`<option value="${esc(t.id)}">${esc(t.label)} · ${esc(t.description)}</option>`).join('')}</select></label><label>主题 / 分类<input id="category" list="cats" required placeholder="例如：观星入门、工作记录"><datalist id="cats">${[...new Set(allPosts.map(p=>p.category))].map(c=>`<option value="${esc(c)}">`).join('')}</datalist></label><label>日期<input id="date" type="date" required></label></div><div class="write-row3"><label>阅读分钟<input id="readTime" type="number" min="1" max="999" placeholder="自动"></label><label class="write-tags-field">标签 / 用逗号分隔<input id="tags" placeholder="月球, 观测日志"></label></div><label>摘要<textarea id="summary" placeholder="留下一两句，作为这份文章的入口。"></textarea></label><label for="body">正文</label><div class="fmt" role="group" aria-label="正文格式"><button type="button" class="on" data-fmt="md" aria-pressed="true">Markdown</button><button type="button" data-fmt="html" aria-pressed="false">HTML</button></div><textarea id="body" aria-label="文章正文" placeholder="## 今天想留下什么&#10;&#10;从一个具体的片段开始……"></textarea><div class="write-actions"><button class="action-button primary" type="submit" id="publish">导出 Markdown</button><button class="action-button" type="button" id="draft-save">保存草稿</button><button class="action-button" type="button" id="copy-snippet">复制文章片段</button></div><p class="write-log" id="write-log" role="status" style="margin-top:15px"></p></form><article class="writer-preview"><div class="preview-label">实时预览 / 文字在这里成形</div><span class="eyebrow" id="pv-type">天文</span><h2 id="pv-title">尚未命名的发现</h2><div class="article-meta"><span id="pv-cat"></span><span id="pv-date"></span><span id="pv-read"></span></div><div class="article-body" id="pv-body"></div></article></div></section></div>`;}
  async function renderWriter(id){
    main.innerHTML=writerMarkup();
    try{const {initWriter}=await import('./writer.js');if(id!==navigationId)return;pageCleanup=initWriter({SITE,copy,clean,readStore,saveStore});}
    catch{if(id!==navigationId)return;$('#write-log').textContent='写作工具暂时未能加载，请刷新后重试。';$('#publish').disabled=true;}
  }
  function footer(){
    $('#site-footer').innerHTML=`<div class="shell"><div class="footer-main"><div><a class="footer-invitation" href="contact.html">给 sunny，留个回音。${arrow}</a><p class="footer-quote">愿每一次记录，都让未来更容易回到今天。</p></div><div class="footer-socials"><a href="feed.xml">RSS 订阅</a><a href="blog.html">博客归档</a><a href="write.html">写作室</a></div></div><div class="footer-bottom"><span>© 2026 sunny · personal blog</span><span class="coordinate" lang="en">Keep a note. Keep going.</span><span><a href="about.html">关于 sunny</a><a href="credits.html">来源与致谢</a></span></div></div>`;
  }
  function setDescription(text){$('meta[name="description"]')?.setAttribute('content',text);}
  let bootWaiting=false;
  function animatePage(){
    if(motionPaused)return;
    const boot=window.asterBoot;
    if(boot&&!boot.done){if(!bootWaiting){bootWaiting=true;boot.revealed.then(()=>{bootWaiting=false;animationContext?.revert();animationContext=null;revealObserver?.disconnect();animatePage();});}return;}
    animationContext=gsap.context(()=>{
      // Source timing: mirror site@@v=7.js L151–155; retained as the motion benchmark.
      gsap.from('.intro-motion',{y:22,opacity:0,filter:'blur(5px)',duration:.85,stagger:.07,ease:'power3.out',clearProps:'transform,opacity,filter'});
      if(currentPage==='home')gsap.from('.hero-title .word',{y:30,opacity:0,filter:'blur(8px)',rotationX:-10,transformPerspective:900,duration:1.15,stagger:.13,delay:.12,ease:'power3.out',clearProps:'transform,opacity,filter'});
    },main);
    revealObserver=new IntersectionObserver(entries=>{for(const e of entries)if(e.isIntersecting){if(!motionPaused)gsap.fromTo(e.target,{opacity:0,y:22},{opacity:1,y:0,duration:.8,ease:'power3.out',clearProps:'opacity,transform'});revealObserver.unobserve(e.target);}},{rootMargin:'0px 0px -25px 0px',threshold:.04});
    $$('.reveal',main).forEach(el=>revealObserver.observe(el));
  }
  function updateMotion(){
    document.documentElement.classList.toggle('motion-paused',motionPaused);
    const b=$('#motion-toggle');b.setAttribute('aria-pressed',String(motionPaused));b.setAttribute('aria-label',motionPaused?'开启动效':'暂停动效');$('#motion-label').textContent=motionPaused?'动效已暂停':'星空动效';
    scene?.setPaused(motionPaused);
    window.dispatchEvent(new CustomEvent('xingxu-motion-change',{detail:{paused:motionPaused}}));
    animationContext?.revert();animationContext=null;revealObserver?.disconnect();graphicObserver?.disconnect();
    gsap.set('.reveal',{clearProps:'transform,opacity'});
    if(!motionPaused)animatePage();
  }
  function setMenu(open){
    document.documentElement.classList.toggle('menu-open',open);
    const button=$('#menu-toggle');button.setAttribute('aria-expanded',String(open));button.setAttribute('aria-label',open?'关闭导航菜单':'打开导航菜单');
    const booting=Boolean(window.asterBoot&&!window.asterBoot.done);
    main.inert=open||booting;$('#site-footer').inert=open||booting;$('#back-top').inert=open;
    if(open)$('#navigation a')?.focus({preventScroll:true});
  }
  function closeMenu(){setMenu(false);}
  function savePosition(){history.replaceState({...history.state,observatory:true,scrollY},'',location.href);}
  function restoreHash(focus=false){
    if(!location.hash)return;let id;try{id=decodeURIComponent(location.hash.slice(1));}catch{return;}
    const target=document.getElementById(id);if(!target)return;
    target.scrollIntoView({behavior:'instant'});
    if(focus){if(!target.hasAttribute('tabindex'))target.setAttribute('tabindex','-1');target.focus({preventScroll:true});}
  }
  function render({focus=false,scrollTop=true,restoreY}={}){
    const id=++navigationId;animationContext?.revert();animationContext=null;revealObserver?.disconnect();graphicObserver?.disconnect();tocObserver?.disconnect();pageCleanup?.();pageCleanup=null;
    currentPage=route();currentAddress=location.pathname+location.search;document.body.dataset.page=currentPage;
    $$('[data-nav]').forEach(a=>{const active=a.dataset.nav===currentPage||(currentPage==='post'||currentPage==='doc')&&a.dataset.nav==='blog';a.classList.toggle('active',active);if(active)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');});
    const titles={home:'sunny · personal blog',blog:'博客 · sunny',projects:'项目 · sunny',about:'关于 sunny',contact:'来信 · sunny',write:'写作室 · sunny',credits:'来源与致谢 · sunny',notfound:'页面未找到 · sunny'};
    document.title=titles[currentPage]||'sunny · personal blog';setDescription(SITE.profile.intro);
    let pending;
    if(currentPage==='home')renderHome();else if(currentPage==='blog')renderBlog();else if(currentPage==='projects')renderProjects();else if(currentPage==='about')renderAbout();else if(currentPage==='contact')renderContact();else if(currentPage==='post')renderPost();else if(currentPage==='doc')pending=renderDocument(id);else if(currentPage==='write')pending=renderWriter(id);else if(currentPage==='credits')renderCredits();else renderNotFound();
    if(currentPage==='home'){fitHeadline();document.fonts?.ready.then(fitHeadline);}closeMenu();if(scrollTop)window.scrollTo({top:0,behavior:'instant'});scene?.setPage(scenePage(currentPage));scene?.setHud?.(hudLinesFor(currentPage));animatePage();onScroll();
    main.setAttribute('tabindex','-1');if(focus)main.focus({preventScroll:true});
    if(!pending&&Number.isFinite(restoreY))window.scrollTo({top:restoreY,behavior:'instant'});
    // Restore only after asynchronous content and fonts establish the document height.
    pageReady=Promise.resolve(pending).then(()=>document.fonts?.ready).then(()=>{
      if(id!==navigationId)return;
      if(Number.isFinite(restoreY))window.scrollTo({top:restoreY,behavior:'instant'});else restoreHash();
      onScroll();
    });
    return pageReady;
  }
  async function navigate(url,pop=false){
    closeMenu();
    if(pop&&url.pathname+url.search===currentAddress){
      const restoreY=history.state?.scrollY;await pageReady;if(location.href!==url.href)return;
      if(Number.isFinite(restoreY))window.scrollTo({top:restoreY,behavior:'instant'});else restoreHash();
      onScroll();return;
    }
    const ticket=++navigationId;navigating=true;
    const destination=routes[url.pathname.split('/').pop()||'index.html'];scene?.setPage(scenePage(destination||'home'),{replay:true});
    const restoreY=pop?history.state?.scrollY:undefined;
    if(!pop)savePosition();
    gsap.killTweensOf(main);gsap.killTweensOf('.transition-rule');
    if(!motionPaused){
      await new Promise(resolve=>{
        gsap.timeline({onComplete:resolve,onInterrupt:resolve})
          .to(main,{opacity:0,y:-9,filter:'blur(3px)',duration:.28,ease:'power2.in'},0);
      });
    }
    if(ticket!==navigationId)return;
    if(!pop)history.pushState({observatory:true,scrollY:0},'',url);
    gsap.set(main,{clearProps:'transform,opacity,filter'});
    const ready=render({focus:true,scrollTop:!pop,restoreY});const renderedId=navigationId;
    if(!motionPaused)gsap.fromTo(main,{opacity:0,y:12,filter:'blur(3px)'},{opacity:1,y:0,filter:'blur(0px)',duration:.75,ease:'power3.out',clearProps:'transform,opacity,filter'});
    await ready;if(renderedId===navigationId)navigating=false;
  }
  function onScroll(){if(scrollQueued)return;scrollQueued=true;requestAnimationFrame(()=>{scrollQueued=false;document.documentElement.classList.toggle('scrolled',scrollY>25);document.documentElement.classList.toggle('scrolled-far',scrollY>600);const max=document.documentElement.scrollHeight-innerHeight;const read=currentPage==='post'||currentPage==='doc';$('#reading-progress').style.transform=`scaleX(${read&&max>0?Math.min(scrollY/max,1):0})`;const extent=currentPage==='home'?($('.home-hero')?.offsetHeight||innerHeight):(currentPage==='projects'?($('.solar-hero')?.offsetHeight||innerHeight):($('.page-head')?.offsetHeight||innerHeight));const fade=(read||currentPage==='write') ? .7 : Math.max(.16,1-scrollY/Math.max(500,extent*1.3));$('#visual-world').style.setProperty('--world-fade',fade.toFixed(3));});}
  document.addEventListener('click',async e=>{
    const reset=e.target.closest('[data-scene-reset]');if(reset){scene?.resetView?.();return;}
    const shareButton=e.target.closest('[data-share]');if(shareButton){const shareData={title:document.title,text:$('.article-summary')?.textContent||document.title,url:location.href};try{if(navigator.share)await navigator.share(shareData);else{const ok=await copy(location.href);toast(ok?'文章链接已复制':'复制失败，请手动复制。');}}catch(error){if(error?.name!=='AbortError')toast('分享暂时不可用，请复制地址栏链接。');}return;}
    const copyButton=e.target.closest('[data-copy]');if(copyButton){toast(await copy(copyButton.dataset.copy)?'已复制，期待你的来信。':'复制失败，请手动复制。');return;}
    const a=e.target.closest('a[href]');if(!a||e.defaultPrevented||e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||a.target==='_blank'||a.hasAttribute('download'))return;
    const url=new URL(a.href,location.href);if(url.origin!==location.origin)return;
    if(url.pathname===location.pathname&&url.search===location.search&&url.hash){
      e.preventDefault();closeMenu();savePosition();if(url.href!==location.href)history.pushState({observatory:true},'',url);
      restoreHash(true);savePosition();return;
    }
    const name=url.pathname.split('/').pop()||'index.html';
    if(!routes[name]||url.pathname.substring(0,url.pathname.lastIndexOf('/'))!==location.pathname.substring(0,location.pathname.lastIndexOf('/')))return;
    e.preventDefault();navigate(url);
  });
  $('#menu-toggle').addEventListener('click',()=>setMenu(!document.documentElement.classList.contains('menu-open')));
  $('#motion-toggle').addEventListener('click',()=>{motionPaused=!motionPaused;saveStore('xingxu-motion',motionPaused?'off':'on');updateMotion();});
  reduced.addEventListener('change',()=>{if(readStore('xingxu-motion')===null){motionPaused=reduced.matches;updateMotion();}});
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&document.documentElement.classList.contains('menu-open')){closeMenu();$('#menu-toggle').focus({preventScroll:true});}
    if(e.key==='Tab'&&document.documentElement.classList.contains('menu-open')){const list=$$('a,button',$('#site-header')).filter(el=>el.getClientRects().length);const first=list[0],last=list[list.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}
  });
  addEventListener('popstate',()=>navigate(new URL(location.href),true));
  addEventListener('scroll',onScroll,{passive:true});
  addEventListener('resize',()=>{if(innerWidth>760)closeMenu();fitHeadline();onScroll();},{passive:true});
  addEventListener('pageshow',()=>{gsap.set(main,{clearProps:'transform,opacity,filter'});navigating=false;});
  $('#back-top').addEventListener('click',()=>scrollTo({top:0,behavior:motionPaused?'instant':'smooth'}));
  history.scrollRestoration='manual';footer();render();updateMotion();
  document.fonts?.addEventListener('loadingdone',()=>{fitHeadline();onScroll();});
  const host=$('#visual-world');
  async function loadScene(){
    // A slow download may finish later; the decorative fallback never gates content.
    const patience=setTimeout(()=>{host.dataset.loadState='fallback';},12000);
    try{
      const {createObservatory}=await import('./astronomy-scene.js?v=5');
      const booting=Boolean(window.asterBoot&&!window.asterBoot.done);
      scene=await createObservatory(host,{paused:motionPaused||booting});
      scene.setPage(scenePage(currentPage));scene.setHud?.(hudLinesFor(currentPage));
      if(booting)window.asterBoot.revealed.then(()=>scene.setPaused(motionPaused));else scene.setPaused(motionPaused);
      host.dataset.loadState=['webgl','canvas'].includes(host.dataset.renderer)?'ready':'fallback';
    }catch(error){host.dataset.renderer='fallback';host.dataset.loadState='fallback';host.dataset.phase='settled';host.dataset.failure=error?.message||'scene initialization';}
    finally{clearTimeout(patience);window.asterBoot?.handoff();}
  }
  requestAnimationFrame(()=>setTimeout(loadScene,0));
})();
