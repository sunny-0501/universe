// Local astronomy writer. No tokens, external API calls, or remote publishing.
import {marked} from './vendor/marked.js';
const KEY='xingxu-writer-draft-v1';
const ids=['title','slug','type','category','date','readTime','tags','summary','body'];
export function initWriter({SITE,copy,clean,readStore,saveStore}){
  const $=s=>document.querySelector(s),form=$('#form'),controller=new AbortController();
  let format='md',timer,dirty=false;
  const on=(el,event,fn)=>el?.addEventListener(event,fn,{signal:controller.signal});
  const log=text=>{$('#write-log').textContent=text;};
  const values=()=>Object.fromEntries(ids.map(id=>[id,$('#'+id).value]));
  const persist=(announce=false)=>{
    const ok=saveStore(KEY,JSON.stringify({...values(),format}));
    if(announce)log(ok?'草稿已保存在当前浏览器。':'无法保存草稿，请导出文件备份。');
    return ok;
  };
  const preview=()=>{
    const v=values();$('#pv-title').textContent=v.title||'尚未命名的发现';
    $('#pv-type').textContent=SITE.contentTypes?.find(item=>item.id===v.type)?.label||v.type||'天文';$('#pv-cat').textContent=v.category||'未分类';$('#pv-date').textContent=v.date;
    const minutes=Number(v.readTime)||Math.max(1,Math.ceil(v.body.length/450));
    $('#pv-read').textContent=minutes+' 分钟阅读';
    $('#pv-body').innerHTML=clean(format==='md'?marked.parse(v.body):v.body);
  };
  const setFormat=value=>{format=value;document.querySelectorAll('[data-fmt]').forEach(b=>{const yes=b.dataset.fmt===value;b.classList.toggle('on',yes);b.setAttribute('aria-pressed',String(yes));});preview();};
  const now=new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);
  $('#date').value=now;$('#type').value='astronomy';$('#category').value='观测手记';
  try{const draft=JSON.parse(readStore(KEY)||'null');if(draft){for(const id of ids)if(typeof draft[id]==='string')$('#'+id).value=draft[id];format=draft.format==='html'?'html':'md';log('已恢复当前浏览器中的草稿。');}}catch{log('旧草稿无法读取。可以继续写作并重新保存。');}
  setFormat(format);
  on(form,'input',()=>{dirty=true;preview();clearTimeout(timer);timer=setTimeout(()=>{if(persist())log('草稿已自动保存到当前浏览器。');},700);});
  on($('#title'),'blur',()=>{if(!$('#slug').value){const ascii=$('#title').value.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');$('#slug').value=ascii||'note-'+$('#date').value;}});
  document.querySelectorAll('[data-fmt]').forEach(b=>on(b,'click',()=>{setFormat(b.dataset.fmt);dirty=true;persist();}));
  on($('#draft-save'),'click',()=>persist(true));
  on($('#copy-snippet'),'click',async()=>{const v=values();const post={...v,readTime:Number(v.readTime)||Math.max(1,Math.ceil(v.body.length/450)),tags:v.tags.split(/[,，]/).map(x=>x.trim()).filter(Boolean),body:clean(format==='md'?marked.parse(v.body):v.body)};const ok=await copy(JSON.stringify(post,null,2));if(!controller.signal.aborted)log(ok?'文章对象已复制，可加入 content/site-data.mjs 的 posts。':'复制未完成，请导出文件后保存。');});
  on(form,'submit',event=>{
    event.preventDefault();if(!form.reportValidity())return;
    const v=values();if(!v.body.trim()){log('先写一点正文，再导出这份记录。');$('#body').focus();return;}
    persist();
    const metadata=['---','title: '+JSON.stringify(v.title),'date: '+v.date,'slug: '+v.slug,'type: '+v.type,'category: '+JSON.stringify(v.category),'tags: '+JSON.stringify(v.tags.split(/[,，]/).map(x=>x.trim()).filter(Boolean)),'summary: '+JSON.stringify(v.summary),'format: '+format,'---',''];
    const blob=new Blob([metadata.join('\n')+v.body+'\n'],{type:'text/markdown;charset=utf-8'}),url=URL.createObjectURL(blob);
    const a=document.createElement('a');a.href=url;a.download=v.slug+'.md';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
    log('已导出 '+v.slug+'.md；草稿仍保留在当前浏览器。');
  });
  const beforeLeave=()=>{if(dirty)persist();};on(window,'pagehide',beforeLeave);
  return ()=>{clearTimeout(timer);beforeLeave();controller.abort();};
}
