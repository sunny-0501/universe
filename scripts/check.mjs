import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import SITE from '../content/site-data.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const load=rel=>readFile(path.join(root,rel));
const text=async rel=>(await load(rel)).toString('utf8');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const manifest=JSON.parse(await text('mirror/mirror-manifest.json'));
const groups=new Map();
for(const [url,e]of Object.entries(manifest.files)){assert.ok(e.path,`Missing evidence ${url}`);const rows=groups.get(e.path)||[];rows.push({url,...e});groups.set(e.path,rows);}
let aliases=0;
for(const [file,rows]of groups)if(rows.length>1){
  assert.equal(file,'index.html','Unexpected evidence path collision');
  assert.deepEqual(rows.map(r=>r.url).sort(),['https://xiaoku2300.github.io/','https://xiaoku2300.github.io/index.html']);
  assert.equal(rows[0].sha256,rows[1].sha256);assert.equal(rows[0].bytes,rows[1].bytes);
  assert.equal(hash(await load('mirror/'+file)),rows[0].sha256);
  assert.equal(hash(await load('probe/a.html')),rows[0].sha256);assert.equal(hash(await load('probe/b.html')),rows[0].sha256);aliases++;
}
assert.equal(aliases,1);
const gate=spawnSync(process.execPath,[path.join(root,'scripts/verify-mirror.mjs'),'--mirror',path.join(root,'mirror'),'--origin','https://xiaoku2300.github.io','--skip','mapping'],{encoding:'utf8'});
if(gate.status!==0){process.stdout.write(gate.stdout||'');process.stderr.write(gate.stderr||'');throw new Error('Evidence gate failed');}
console.log('PASS: immutable original evidence, exact homepage alias, resource closure and authenticity.');
const preserved=Object.entries(manifest.files).filter(([url])=>{const p=new URL(url).pathname;return p.startsWith('/assets/observatory/fonts/')||p==='/assets/observatory/fonts.css'||p.startsWith('/assets/observatory/vendor/');});
for(const [url,entry]of preserved)assert.equal(hash(await load('src/'+new URL(url).pathname.slice(1))),entry.sha256,'Font/vendor drift: '+url);
const fonts=await readdir(path.join(root,'src/assets/observatory/fonts'));assert.equal(fonts.filter(f=>f.endsWith('.woff2')).length,113);
console.log(`PASS: all ${preserved.length} preserved fonts and vendor files retain their original bytes and notices.`);
const vendorGate=spawnSync(process.execPath,[path.join(root,'scripts/extract-three.mjs'),'--check'],{encoding:'utf8'});assert.equal(vendorGate.status,0,vendorGate.stderr||vendorGate.stdout);
const textures=JSON.parse(await text('docs/celestial-assets.json'));
for(const asset of textures.files){assert.equal(hash(await load('content/assets/'+asset.file)),asset.sha256,'Texture source drift: '+asset.file);assert.equal(hash(await load('src/assets/observatory/textures/'+asset.file)),asset.sha256,'Texture output drift: '+asset.file);}
const artifacts=JSON.parse(await text('docs/build-manifest.json'));assert.equal(artifacts.version,5);
for(const entry of artifacts.files){assert.equal(hash(await load('src/'+entry.path)),entry.outputSha256,'Generated file changed: '+entry.path);if(entry.source?.startsWith('content/'))assert.ok(existsSync(path.join(root,entry.source)),'Missing editable source '+entry.source);if(entry.kind==='astronomy-redesign')assert.equal(hash(await load(entry.source)),entry.outputSha256,'Stale authored asset '+entry.source);}
assert.ok(!existsSync(path.join(root,'src/assets/observatory/scene.bundle.js')),'Old armillary engine still shipped');
const active=['src/assets/observatory/site.js','src/assets/observatory/observatory.css','src/assets/observatory/astronomy-scene.js','src/assets/observatory/boot.js'];
for(const file of active){const s=await text(file);assert.ok(!/sound-lines|wire-frames|hud-frame|orbit-marquee|scene\.bundle\.js|XIAOKU2300|api\.github\.com|fandashabi26|1982975523/.test(s),'Retired effect or identity in '+file);}
const scene=await text('src/assets/observatory/astronomy-scene.js');assert.match(scene,/export async function createObservatory/);assert.ok(!/\bfetch\s*\(|https?:\/\//.test(scene),'Scene has network dependency');
const boot=await text('src/assets/observatory/boot.js');assert.match(boot,/createCosmicJourney/);assert.match(boot,/boottime/);
const journey=await text('src/assets/observatory/cosmic-journey.mjs');
assert.match(journey,/from '\.\/cosmic-warp\.mjs'/);assert.match(journey,/const DURATION = 12\.4;/);
assert.match(boot,/duration=instance\.duration/);assert.ok(!/time\/15|Math\.min\(15|time>=15/.test(boot),'Stale opening duration');
for(const selector of ['journey-flash','boot-revealing'])assert.ok(boot.includes(selector),'Missing opening integration '+selector);
assert.ok(!/journey-focus|目标锁定|已锁定|warp-earth|secondWarp/.test(boot+journey),'Retired target marker or second crossing');
assert.match(journey,/single-warp-gentle-approach/);assert.match(scene,/corner-crossfade/);
assert.ok(!/sphere-patch|DUST_VERTEX|dustSnapshot|makeDust/.test(scene),'Fragment transition code still active');
assert.match(scene,/travelling/);
const css=await text('src/assets/observatory/observatory.css');
for(const token of ['#050814','#e8edf8','#8ac7ed','#9d8bd5','#d8b786'])assert.ok(css.toLowerCase().includes(token),'Missing astronomy palette '+token);
function luminance(hex){const rgb=hex.replace('#','').match(/../g).map(v=>parseInt(v,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;}
function contrast(a,b){const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);}
for(const surface of ['#050814','#0c1226'])for(const ink of ['#e8edf8','#a2aec9','#8ac7ed','#7888a9'])assert.ok(contrast(ink,surface)>=4.5,`Insufficient text contrast ${ink} on ${surface}`);
console.log('PASS: cosmic UI freshness, local 3D assets, intact geometry transitions and contrast.');
assert.equal(new Set(SITE.posts.map(p=>p.slug)).size,SITE.posts.length);assert.ok(SITE.projects.length>0);
for(const p of SITE.posts){assert.match(p.slug,/^[a-z0-9]+(?:-[a-z0-9]+)*$/);assert.match(p.date,/^\d{4}-\d{2}-\d{2}$/);assert.ok((p.body.match(/<h2>/g)||[]).length>=2);assert.ok(p.tags.length>0);}
for(const page of ['index','blog','post','projects','about','contact','doc','write','credits','404']){const html=await text('src/'+page+'.html');assert.match(html,/noindex,nofollow/);assert.match(html,/#050814/);assert.match(html,/星序 Aster 首页/);assert.ok(!/\{\{\w+\}\}/.test(html));}
const writer=await text('src/assets/observatory/writer.js');assert.ok(!/\bfetch\s*\(/.test(writer));assert.ok(writer.includes('xingxu-writer-draft-v1'));
assert.equal((await text('src/feed.xml')).match(/<item>/g).length,SITE.posts.length);
const syntax=['scripts/build.mjs','scripts/dev-server.mjs','content/site-data.mjs','content/site-app.js','content/astronomy-scene.mjs','content/astronomy-boot.js','content/writer.mjs','src/assets/js/data.js','src/assets/observatory/site.js','src/assets/observatory/astronomy-scene.js','src/assets/observatory/boot.js','src/assets/observatory/writer.js','src/server.mjs'];
syntax.push('content/astronomy-primitives.mjs','src/assets/observatory/astronomy-primitives.mjs','scripts/extract-three.mjs','scripts/motion-acceptance.mjs');
syntax.push('content/saturn-rings.mjs','content/solar-system.mjs','src/assets/observatory/saturn-rings.mjs','src/assets/observatory/solar-system.mjs');
syntax.push('content/cosmic-bodies.mjs','content/cosmic-journey.mjs','src/assets/observatory/cosmic-bodies.mjs','src/assets/observatory/cosmic-journey.mjs');
syntax.push('content/cosmic-warp.mjs','src/assets/observatory/cosmic-warp.mjs');
for(const file of syntax){const r=spawnSync(process.execPath,['--check',path.join(root,file)],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);}
console.log('PASS: article data, all page shells, RSS, local drafts and JS syntax.');
console.log('All astronomy redesign static acceptance checks passed.');
