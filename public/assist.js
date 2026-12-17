export function initAssist(form, api) {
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
  let lastUrl = '';
  url.addEventListener('input',()=>{
    if (url.value.trim()===lastUrl) return;
    lastUrl = url.value.trim();
    cancel();
    for (const input of fields) {
      if (auto.has(input) || input===aiDescription) {
        input.value = '';
        change(input);
      }
    }
    detail.hidden = true;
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
    status.textContent = 'Reading the public page…';
    const wait = setTimeout(()=>{if(controller===pending) status.textContent='Still reading. You can choose a discipline and save now.';},4500);
    try {
      const result = await api('/suggest',{method:'POST',body:JSON.stringify({url:value}),signal:controller.signal});
      if (controller !== pending || url.value.trim() !== value) return;
      const preserved = [];
      for (const [input, suggestion] of [[title,result.title],[category,result.category],[aiDescription,result.description]]) {
        if (!input.value.trim() || auto.has(input)) {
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
    aiDescription.value = item?.aiDescription || '';
    detail.hidden = !aiDescription.value;
  }};
}
