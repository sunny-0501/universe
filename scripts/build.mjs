// Build the user's astronomy redesign. mirror/ remains immutable evidence;
// active UI and effects now live in content/, following the redesign brief.
import {readFile,writeFile,mkdir,rm,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import SITE,{quotes} from '../content/site-data.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const mirror=path.join(root,'mirror'),out=path.join(root,'src');
const ledger=JSON.parse(await readFile(path.join(mirror,'mirror-manifest.json'),'utf8'));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const files=[];
const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
async function write(relative,data,origin={}){
  const target=path.join(out,relative);await mkdir(path.dirname(target),{recursive:true});await writeFile(target,data);
  files.push({path:relative,...origin,outputSha256:sha(data)});
}
// Validate the source before any generated-file writes. This is independent of
// whether the redesigned application uses a particular original file.
for(const [url,entry] of Object.entries(ledger.files)){
  if(!entry.path)throw new Error('Missing evidence '+url);
  if(sha(await readFile(path.join(mirror,entry.path.replaceAll('\\', '/'))))!==entry.sha256)throw new Error('Changed evidence '+entry.path);
}
const contentFiles={
  'content/astronomy.css':'assets/observatory/observatory.css',
  'content/site-app.js':'assets/observatory/site.js',
  'content/astronomy-scene.mjs':'assets/observatory/astronomy-scene.js',
  'content/astronomy-primitives.mjs':'assets/observatory/astronomy-primitives.mjs',
  'content/saturn-rings.mjs':'assets/observatory/saturn-rings.mjs',
  'content/solar-system.mjs':'assets/observatory/solar-system.mjs',
  'content/cosmic-bodies.mjs':'assets/observatory/cosmic-bodies.mjs',
  'content/cosmic-journey.mjs':'assets/observatory/cosmic-journey.mjs',
  'content/cosmic-warp.mjs':'assets/observatory/cosmic-warp.mjs',
  'content/astronomy-boot.js':'assets/observatory/boot.js',
  'content/astronomy-boot.css':'assets/observatory/boot.css',
  'content/writer.mjs':'assets/observatory/writer.js',
  'content/vendor/three.module.js':'assets/observatory/vendor/three.module.js'
};
// Read every editable source up front, so an incomplete in-progress redesign
// cannot leave a half-written site on the local preview server.
const sources=await Promise.all(Object.entries(contentFiles).map(async([source,target])=>({source,target,bytes:await readFile(path.join(root,source))})));
const shell=await readFile(path.join(root,'content/shell.html'),'utf8');
for(const [url,entry]of Object.entries(ledger.files)){
  const pathname=new URL(url).pathname;
  if(!pathname.startsWith('/assets/observatory/fonts/')&&!['/assets/observatory/fonts.css','/assets/observatory/vendor/gsap.min.js','/assets/observatory/vendor/purify.min.js','/assets/observatory/vendor/marked.js'].includes(pathname))continue;
  await write(pathname.slice(1),await readFile(path.join(mirror,entry.path.replaceAll('\\', '/'))),{source:url,sourceSha256:entry.sha256,kind:'preserved-font-or-vendor'});
}
for(const {source,target,bytes}of sources)await write(target,bytes,{source,sourceSha256:sha(bytes),kind:'astronomy-redesign'});
const assetManifest=JSON.parse(await readFile(path.join(root,'docs/celestial-assets.json'),'utf8'));
for(const asset of assetManifest.files){const bytes=await readFile(path.join(root,'content/assets',asset.file));if(sha(bytes)!==asset.sha256)throw new Error('Celestial texture changed: '+asset.file);await write('assets/observatory/textures/'+asset.file,bytes,{source:asset.url,sourceSha256:asset.sha256,license:asset.license,kind:'celestial-texture'});}
const pageMap={'index.html':'home','blog.html':'blog','post.html':'post','projects.html':'projects','about.html':'about','contact.html':'contact','write.html':'write','doc.html':'doc','credits.html':'credits','404.html':'notfound'};
const titles={home:'星序 · Aster — 天文观测札记',blog:'观测札记 · 星序',post:'阅读札记 · 星序',projects:'探索计划 · 星序',about:'关于星序',contact:'星际来信 · 星序',write:'写作室 · 星序',doc:'观测指南 · 星序',credits:'来源与致谢 · 星序',notfound:'信号未抵达 · 星序'};
for(const [relative,page]of Object.entries(pageMap)){
  const html=shell.replaceAll('{{page}}',page).replaceAll('{{title}}',escape(titles[page])).replaceAll('{{description}}',escape(SITE.profile.intro));
  if(/\{\{\w+\}\}/.test(html))throw new Error('Unresolved shell token '+relative);
  await write(relative,html,{source:'content/shell.html',sourceSha256:sha(shell),kind:'astronomy-shell'});
}
await write('assets/js/data.js','// Generated from content/site-data.mjs\nconst SITE = '+JSON.stringify(SITE,null,2)+';\n',{source:'content/site-data.mjs',kind:'site-content'});
await write('assets/observatory/quotes.js','window.OBSERVATORY_QUOTES = '+JSON.stringify(quotes)+';\n',{source:'content/site-data.mjs',kind:'site-content'});
await write('assets/observatory/mark.svg','<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" rx="9" fill="#050814"/><ellipse cx="20" cy="20" rx="17" ry="6" transform="rotate(-30 20 20)" fill="none" stroke="#8ac7ed"/><circle cx="20" cy="20" r="7" fill="#e8edf8"/><circle cx="32" cy="13" r="2" fill="#d8b786"/></svg>',{kind:'astronomy-mark'});
const siteUrl=new URL(process.env.SITE_URL||'http://127.0.0.1:4321/').href.replace(/\/?$/,'/');
await write('feed.xml',`<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>星序 · 天文观测札记</title><link>${escape(siteUrl)}</link><description>${escape(SITE.profile.intro)}</description><language>zh-CN</language>${SITE.posts.map(p=>`<item><title>${escape(p.title)}</title><link>${escape(siteUrl+'post.html?slug='+p.slug)}</link><guid isPermaLink="true">${escape(siteUrl+'post.html?slug='+p.slug)}</guid><pubDate>${new Date(p.date+'T12:00:00+08:00').toUTCString()}</pubDate><description>${escape(p.summary)}</description></item>`).join('')}</channel></rss>`,{kind:'local-rss'});
await write('robots.txt','User-agent: *\nDisallow: /\n',{kind:'local-default'});
const server=await readFile(path.join(root,'scripts/dev-server.mjs'),'utf8');
await write('server.mjs',server.replace("'../src'","'.'"),{source:'scripts/dev-server.mjs',sourceSha256:sha(server),kind:'standalone-server'});
await write('package.json',JSON.stringify({name:'xingxu-astronomy-blog',version:'3.0.0',private:true,type:'module',engines:{node:'>=22'},scripts:{start:'node server.mjs'}},null,2),{kind:'standalone-package'});
await write('README.md','# 星序 · Aster\n\n这是可独立运行的天文主题站点。Node.js 22+，无需安装依赖，运行 npm.cmd start 后打开 http://127.0.0.1:4321/ 。\n\n完整项目中的 content/ 是页面、配色、天体和写作室的维护入口；重新构建会覆盖本目录的生成文件。文章内容来自 content/site-data.mjs。署名与第三方说明见 credits.html。本站默认本地运行与 noindex。\n',{kind:'standalone-doc'});
// Retire only known generated application artifacts from the earlier version.
await rm(path.join(out,'assets/observatory/scene.bundle.js'),{force:true});
await rm(path.join(out,'assets/xw-arch.md'),{force:true});
await mkdir(path.join(root,'docs'),{recursive:true});
await writeFile(path.join(root,'docs/build-manifest.json'),JSON.stringify({version:5,sourceOrigin:'https://xiaoku2300.github.io',siteUrl,design:'docs/cosmic-journey.md',files},null,2));
console.log(`Built cosmic observatory: ${files.length} files, cinematic 3D voyage and intact orbital transitions.`);
