import { genericTitle, linkTitle } from './link-title.js';
export function initAssist(form, api, covers) {
  const { url, title, category, aiDescription } = form.elements;
  const button = document.getElementById('suggest');
  const detail = document.getElementById('ai-detail');
  const status = document.getElementById('assist-status');
  let pending;
  const auto = new Set();
  const fields = [title,category,aiDescription];
  const change = input => input.dispatchEvent(new Event('input'));
  function cancel() {
    pending?.abort();
    pending = null;
    button.disabled = false;
    status.textContent = '';
  }
  for (const input of fields) input.addEventListener('input',()=>auto.delete(input));
  let lastUrl = '', fallback = '';
  title.addEventListener('input',()=>{fallback='';});
  function clearSuggestions(newSource=false) {
    cancel();
    for (const input of fields) {
      if (auto.has(input) || (newSource && input===aiDescription)) {
        input.value = '';
        change(input);
      }
    }
    detail.hidden = !aiDescription.value;
  }
  form.addEventListener('coverchange',()=>clearSuggestions());
  form.addEventListener('acceptfallback',()=>{fallback=title.value;});
  url.addEventListener('input',()=>{
    if (url.value.trim()===lastUrl) return;
    lastUrl = url.value.trim();
    clearSuggestions(true);
  });
  document.getElementById('editor').addEventListener('close',cancel);
  button.onclick = async () => {
    const value = url.value.trim();
    if (!/^https?:\/\//i.test(value) || !url.validity.valid) {
      status.textContent = 'Paste a public link first.';
      url.focus();
      return;
    }
    const controller = new AbortController();
    pending = controller;
    button.disabled = true;
    status.textContent = 'Checking the preview…';
    const wait = setTimeout(()=>{if(controller===pending) status.textContent='Still reading. You can choose a discipline and save now.';},4500);
    try {
      if (!await covers.ready() || controller!==pending) return;
      const preview=covers.current();
      status.textContent=preview?'Reading the artwork…':'Reading the page…';
      const body={url:value};
      if (preview || covers.removed()) body.preview=preview;
      const result = await api('/suggest',{method:'POST',body:JSON.stringify(body),signal:controller.signal});
      if (controller !== pending || url.value.trim() !== value) return;
      const preserved = [];
      for (const [input, suggestion] of [[title,result.title],[category,result.category],[aiDescription,result.description]]) {
        if (!input.value.trim() || auto.has(input) || (input===title && title.value===fallback)) {
          input.value = suggestion;
          change(input);
          auto.add(input);
        } else if (input!==aiDescription && input.value!==suggestion) preserved.push(suggestion);
      }
      detail.hidden = false;
      status.textContent = preserved.length ? 'Your entries were kept. AI also suggested “'+preserved.join('” and “')+'”.' : 'Review the suggestions before saving.';
    } catch (error) {
      if (controller === pending) status.textContent = error.message;
    } finally {
      clearTimeout(wait);
      if (controller === pending) { pending=null;button.disabled=false; }
    }
  };
  return {open(item) {
    cancel();
    lastUrl = url.value.trim();
    auto.clear();
    fallback = item && (genericTitle(title.value) || title.value===linkTitle(lastUrl)) ? title.value : '';
    if (item?.aiDescription) auto.add(aiDescription);
    aiDescription.value = item?.aiDescription || '';
    detail.hidden = !aiDescription.value;
  }};
}
