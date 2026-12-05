import http from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../src');
const position=process.argv.indexOf('--port');
const port=Number(position<0?(process.env.PORT||4321):process.argv[position+1]);
if(!Number.isInteger(port)||port<1024||port>65535)throw new Error('Port must be an integer from 1024 to 65535.');
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.woff2':'font/woff2','.xml':'application/rss+xml; charset=utf-8','.txt':'text/plain; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.md':'text/markdown; charset=utf-8'};
const server=http.createServer(async(req,res)=>{
  const send=(code,type,bytes)=>{res.writeHead(code,{'Content-Type':type,'X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow','Cache-Control':'no-cache'});res.end(req.method==='HEAD'?undefined:bytes);};
  if(!['GET','HEAD'].includes(req.method)){res.setHeader('Allow','GET, HEAD');return send(405,'text/plain; charset=utf-8','Method not allowed');}
  let pathname;try{pathname=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);}catch{return send(400,'text/plain','Bad URL');}
  if(pathname.includes('\0')||pathname.includes('\\')||pathname.split('/').includes('..'))return send(404,'text/plain','Not found');
  let relative=pathname.replace(/^\/+/,'')||'index.html';
  let file=path.resolve(root,relative);
  if(!file.startsWith(root+path.sep))return send(404,'text/plain','Not found');
  try{const entry=await stat(file);if(entry.isDirectory())file=path.join(file,'index.html');const bytes=await readFile(file);send(200,types[path.extname(file)]||'application/octet-stream',bytes);}
  catch(error){if(!['ENOENT','ENOTDIR'].includes(error.code)){console.error(error);return send(500,'text/plain','Server error');}const bytes=await readFile(path.join(root,'404.html'));send(404,'text/html; charset=utf-8',bytes);}
});
server.on('error',error=>{console.error(error.code==='EADDRINUSE'?`Port ${port} is in use. Choose another with --port.`:error);process.exitCode=1;});
server.listen(port,'127.0.0.1',()=>console.log(`星序 · Aster is ready at http://127.0.0.1:${port}/\nServing only src/. Press Ctrl+C to stop.`));
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>server.close(()=>process.exit(0)));
