// Reproducible source downloads, kept local at runtime. Attribution is recorded.
import {mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const dest=path.join(root,'content/assets');await mkdir(dest,{recursive:true});
const origin='https://www.solarsystemscope.com';
const page=await fetch(origin+'/textures/',{signal:AbortSignal.timeout(30000)});if(!page.ok)throw new Error('Texture listing unavailable');
const html=await page.text();
const candidates=[...html.matchAll(/href=["']([^"']+)["']/g)].map(m=>new URL(m[1],origin+'/textures/').href);
const names=['2k_saturn.jpg','2k_saturn_ring_alpha.png','2k_moon.jpg','2k_earth_daymap.jpg','2k_earth_clouds.jpg'];
const files=[];
for(const name of names){
  const url=candidates.find(u=>new URL(u).pathname.endsWith('/'+name));if(!url)throw new Error('Not on source listing: '+name);
  const response=await fetch(url,{signal:AbortSignal.timeout(45000)});if(!response.ok)throw new Error(`HTTP ${response.status} ${url}`);
  const bytes=Buffer.from(await response.arrayBuffer());
  if(bytes.length<1024||(!/^image\//.test(response.headers.get('content-type')||'')))throw new Error('Not an image '+url);
  const target=name.replace('2k_','');await writeFile(path.join(dest,target),bytes);
  files.push({file:target,url,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),creator:'Solar System Scope / INOVE',license:'CC BY 4.0',source:origin+'/textures/',changes:'Used as local 3D textures; color managed at render time'});
  console.log(`${target}: ${bytes.length} bytes`);await new Promise(r=>setTimeout(r,1000));
}
await writeFile(path.join(root,'docs/celestial-assets.json'),JSON.stringify({retrievedAt:new Date().toISOString(),files},null,2));
