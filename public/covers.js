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
  if (item.study || item.hasPreview === false) return;
  box.loadCover = async () => {
    if (item.hasPreview) return draw(box,await stored(item,api),item.url);
    // P3 records saved before previews existed. Never change a saved note in the background.
    const key = 'legacy:' + item._id;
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
  const ratio = Math.min(400/image.width,300/image.height,1);
  canvas.width=Math.max(1,Math.round(ratio*image.width));
  canvas.height=Math.max(1,Math.round(ratio*image.height));
  canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
  image.close();
  const data=canvas.toDataURL('image/webp',0.76);
  if (!/^data:image\/(webp|png)/.test(data) || data.length > 100000) throw Error();
  return data;
}
export function initCovers(form,api) {
  const { url,title } = form.elements;
  const hint = $('title-status'), use = $('use-title'), info = $('image-info');
  let generation=0, controller, timer, suggested='', preview, manual=false;
  const reset=()=>{
    clearTimeout(timer);
    controller?.abort();
    generation++;
  };
  function paint(data,message) {
    preview=data;
    draw($('cover'),data,url.value);
    info.textContent=message;
    $('upload').textContent=data?'Replace image':'Choose image';
    $('reset-cover').hidden=!data;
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
    if (!manual) paint('', 'Preview image');
    try {
      const address=new URL(value);
      if (!/^https?:$/.test(address.protocol) || !address.hostname.includes('.') || address.username || address.password) return;
    } catch {return;}
    if (!manual) info.textContent='Checking the page…';
    timer=setTimeout(async()=>{
      controller=new AbortController();
      const result=await lookup(api,value,controller.signal).catch(()=>({}));
      if (token!==generation || url.value.trim()!==value) return;
      suggested=result.title || linkTitle(value);
      hintTitle();
      if (!manual) paint(result.preview||'',result.preview?'Page preview':'No page image found. Add your own if you like.');
    },380);
  }
  url.addEventListener('input', refresh);
  $('upload').onclick=()=>$('image-file').click();
  $('image-file').onchange=async e=>{
    const file=e.target.files[0], token=generation;
    if (!file) return;
    e.target.value='';
    try {
      const data=await upload(file);
      if (generation===token) {manual=true;paint(data,'Your image');}
    } catch {if(generation===token)info.textContent='Choose a JPEG, PNG or WebP under 10 MB.';}
  };
  $('reset-cover').onclick=()=>{manual=true;paint('','Preview removed');};
  $('editor').addEventListener('close', reset);
  return {
    open(item) {
      reset();manual=false;suggested=linkTitle(url.value);hintTitle();paint(undefined,'Preview image');
      const token=generation;
      if (item?.hasPreview) stored(item,api).then(data=>{
        if (generation!==token || manual || !data) return;
        paint(data,'Saved preview');
        preview=undefined;
      });
      else if (item && item.hasPreview===undefined) refresh();
    },
    value:()=>preview, suggestion:()=>suggested || linkTitle(url.value)
  };
}
