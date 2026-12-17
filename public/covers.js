import { linkTitle } from './link-title.js';
const $ = id => document.getElementById(id);
const cache = new Map();
const palette = ['#dee8ee','#ece6d9','#e8e2f0','#dce9df','#f5e0d7'];
function draw(box, src, url) {
  box.replaceChildren();
  if (src) {
    const img = new Image();
    img.alt = '';
    img.src = src;
    box.style.background = '';
    box.append(img);
  } else {
    let host = '';
    try { host = new URL(url).hostname.replace(/^www\./,''); } catch {}
    box.textContent = host.slice(0,2).toUpperCase();
    box.style.background = host ? palette[Array.from(host).reduce((sum,c)=>sum+c.charCodeAt(0),0)%palette.length] : '';
  }
}
function stored(item, api) {
  const key = item._id + ':' + item.__v;
  if (!cache.has(key)) {
    if (cache.size > 150) cache.delete(cache.keys().next().value);
    cache.set(key,api('/'+item._id+'/preview').then(x=>x.preview).catch(()=>{cache.delete(key);return '';}));
  }
  return cache.get(key);
}
const observer = new IntersectionObserver(entries=>{
  for (const {target,isIntersecting} of entries) if (isIntersecting) {
    observer.unobserve(target);
    target.loadCover();
  }
},{rootMargin:'240px'});
export function showCover(box,item,api) {
  box.href = item.url;
  draw(box,item.study ? item.url : '',item.url);
  if (item.study || item.previewRemoved) return;
  if (item.hasPreview === false && !/(^|\.)(pinterest\.[a-z.]+|pin\.it|behance\.net)$/.test(new URL(item.url).hostname)) return;
  box.loadCover = async () => {
    if (item.hasPreview) return draw(box,await stored(item,api),item.url);
    // P3 records saved before previews existed. Never change a saved note in the background.
    const key = 'legacy:' + item._id + ':' + item.__v;
    if (!cache.has(key)) cache.set(key,lookup(api,item.url).then(x=>x.preview).catch(()=>''));
    draw(box,await cache.get(key),item.url);
  };
  observer.observe(box);
}
function lookup(api,url,signal) {
  return api('/preview',{method:'POST',body:JSON.stringify({url}),signal});
}
async function upload(file) {
  if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size>10000000) throw Error();
  const image = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  const ratio = Math.min(600/image.width,600/image.height,1);
  canvas.width=Math.max(1,Math.round(ratio*image.width));
  canvas.height=Math.max(1,Math.round(ratio*image.height));
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#fff';
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(image,0,0,canvas.width,canvas.height);
  image.close();
  for (const quality of [0.82,0.65,0.45,0.28]) {
    let data=canvas.toDataURL('image/webp',quality);
    if (!data.startsWith('data:image/webp;')) data=canvas.toDataURL('image/jpeg',quality);
    if (data.length<=100000) return data;
  }
  throw Error();
}
export function initCovers(form,api) {
  const { url,title } = form.elements;
  const hint = $('title-status'), use = $('use-title'), info = $('image-info');
  let generation=0, controller, timer, finish, pending, current, suggested='', preview, manual=false;
  const reset=()=>{
    clearTimeout(timer);
    finish?.();
    finish=pending=null;
    controller?.abort();
    generation++;
  };
  function paint(data,message) {
    current=preview=data;
    draw($('cover'),data,url.value);
    info.textContent=message;
    $('upload').textContent=data?'Replace image':'Choose image';
    $('reset-cover').hidden=!data;
    $('suggest').textContent=data && manual ? 'Use image with AI' : 'Suggest with AI';
  }
  function hintTitle() {
    title.placeholder=suggested || 'Suggested from your link';
    use.hidden=!suggested || !!title.value.trim();
    hint.textContent=use.hidden?'':'Tab to fill, or save as shown';
  }
  function accept() {
    if (title.value.trim() || !suggested) return;
    title.value=suggested;
    title.dispatchEvent(new Event('input'));
    if (suggested===linkTitle(url.value)) form.dispatchEvent(new Event('acceptfallback'));
  }
  title.addEventListener('input',hintTitle);
  title.addEventListener('keydown',e=>{
    if (e.key==='Tab' && !e.shiftKey && !e.isComposing) accept();
  });
  use.onclick=()=>{accept();title.focus();};
  function refresh() {
    reset();
    const token=generation, value=url.value.trim();
    suggested=linkTitle(value);hintTitle();
    if (!manual) paint('', 'Paste or drop an image');
    try {
      const address=new URL(value);
      if (!/^https?:$/.test(address.protocol) || !address.hostname.includes('.') || address.username || address.password) return;
    } catch {return;}
    if (!manual) info.textContent='Checking the page…';
    if (!manual) pending=new Promise(resolve=>{finish=resolve;});
    timer=setTimeout(async()=>{
      controller=new AbortController();
      const deadline=setTimeout(()=>{if(generation===token)controller.abort();},10500);
      const result=await lookup(api,value,controller.signal).catch(()=>({}));
      clearTimeout(deadline);
      if (token!==generation) return;
      if (url.value.trim()!==value) return finish?.();
      suggested=result.title || linkTitle(value);
      hintTitle();
      if (!manual) paint(result.preview||'',result.preview?'Page preview':'Paste or drop a screenshot');
      if (!manual) finish?.();
    },380);
  }
  url.addEventListener('input', refresh);
  $('upload').onclick=()=>$('image-file').click();
  const row=form.querySelector('.cover-row');
  function replace(file) {
    if (!file) return;
    reset();
    const token=generation;
    form.dispatchEvent(new Event('coverchange'));
    info.textContent='Preparing preview…';
    pending=upload(file).then(data=>{
      if (generation===token) {manual=true;paint(data,'Shared with Cloudflare only if you use AI');}
    }).catch(()=>{if(generation===token)info.textContent='Choose a JPEG, PNG or WebP under 10 MB.';});
  }
  $('image-file').onchange=e=>{replace(e.target.files[0]);e.target.value='';};
  form.addEventListener('paste',e=>{
    const file=Array.from(e.clipboardData?.files || []).find(f=>f.type.startsWith('image/'));
    if (file) {e.preventDefault();replace(file);}
  });
  form.addEventListener('dragover',e=>{
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();row.classList.add('drag');
  });
  form.addEventListener('dragleave',e=>{if(!form.contains(e.relatedTarget))row.classList.remove('drag');});
  form.addEventListener('drop',e=>{
    row.classList.remove('drag');
    if (e.dataTransfer.files.length) {e.preventDefault();replace(e.dataTransfer.files[0]);}
  });
  $('reset-cover').onclick=()=>{
    reset();manual=true;paint('','Paste or drop an image');
    form.dispatchEvent(new Event('coverchange'));
  };
  $('editor').addEventListener('close', reset);
  return {
    open(item) {
      reset();manual=false;suggested=linkTitle(url.value);hintTitle();paint(undefined,'Paste or drop an image');
      const token=generation;
      if (item?.hasPreview) pending=stored(item,api).then(data=>{
        if (generation!==token || manual || !data) return;
        paint(data,'Saved preview · AI uses this image');
        preview=undefined;
      });
      else if (item && !item.previewRemoved) refresh();
    },
    async ready() {
      const token=generation;
      await pending;
      return token===generation;
    },
    current:()=>current, removed:()=>manual && preview==='', value:()=>preview, suggestion:()=>suggested || linkTitle(url.value)
  };
}
