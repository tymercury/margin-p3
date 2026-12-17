import { matches } from './search.js';
import { initAssist } from './assist.js';
import { initCovers, showCover } from './covers.js';
import { samples } from './samples.js';
const $ = selector => document.querySelector(selector);
const categories = ['Typography', 'Branding', 'Packaging', 'UI & Web', 'Editorial', 'Motion'];
let items = [], discipline = '', editing = null, removing = null, lastRemoved = null;
let loading = false, loadError = false;
let ranking = null, searchVersion = 0, previousSort = 'newest';
let signedIn = false, authReady = false, libraryKey = '';
const account = $('#account');
const status = $('#auth-status');
const editor = $('#editor');
const form = $('#reference-form');
const covers = initCovers(form, api);
const assist = initAssist(form, api, covers);
const toast = $('#toast');
const dateFormat = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' });
function notify(message, undo = false) {
  $('#toast-message').textContent = message;
  $('#undo').hidden = !undo;
  toast.hidden = false;
}
async function api(path = '', options = {}) {
  const response = await fetch(['/preview','/suggest'].includes(path) ? '/api'+path : `/api/references${path}`, { ...options, headers: { 'Content-Type': 'application/json', 'X-Margin-Library': libraryKey, ...options.headers } });
  if (response.status === 412) { location.replace('/'); throw new Error('Account changed.'); }
  if (response.status === 401) {
    location.replace('/?authError=expired');
    throw new Error('Your session ended. Sign in again.');
  }
  if (response.status === 204) return;
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Something went wrong. Try again.');
  return data;
}
function resetSearch() {
  searchVersion++;
  ranking = null;
  $('#semantic-status').textContent = '';
  $('#semantic').disabled = false;
  if ($('#sort').value==='relevance') $('#sort').value=previousSort;
  $('#sort option[value="relevance"]')?.remove();
  $('#sort').disabled = false;
}
async function byMeaning() {
  resetSearch();
  const query = $('#search').value.trim();
  const status = $('#semantic-status');
  if (!query || query.length > 300) {
    status.textContent = 'Describe what you remember in 1–300 characters.';
    $('#search').focus();
    render();
    return;
  }
  const version = searchVersion;
  $('#semantic').disabled = true;
  status.textContent = 'Finding related references…';
  try {
    const result = await api('/semantic', {method:'POST',body:JSON.stringify({query})});
    if (version !== searchVersion) return;
    ranking = new Map(result.ids.map((id,i)=>[id,i]));
    previousSort = $('#sort').value;
    $('#sort').add(new Option('Best match','relevance',false,true));
    $('#sort').disabled = true;
    status.textContent = 'Closest matches first. Edit the search to return to keywords.';
  } catch (error) {
    if (version === searchVersion) status.textContent = error.message;
  } finally {
    if (version === searchVersion) { $('#semantic').disabled = false; render(); }
  }
}
$('#semantic').onclick = byMeaning;
function render() {
  const query = $('#search').value.toLowerCase().trim();
  const project = $('#project-filter').value;
  const filtered = items.filter(item => (!discipline || item.category === discipline) && (!project || item.project === project) &&
    (ranking ? ranking.has(item._id) : matches([item.title, item.note, item.project, item.category, item.aiDescription].join(' '),query)));
  if (ranking) filtered.sort((a,b)=>ranking.get(a._id)-ranking.get(b._id));
  else if ($('#sort').value === 'title') filtered.sort((a, b) => a.title.localeCompare(b.title));
  $('#grid').replaceChildren(...filtered.map(item => {
    const fragment = $('#card').content.cloneNode(true);
    showCover(fragment.querySelector('.thumbnail'),item,api);
    fragment.querySelector('.category-pill').textContent = item.category;
    if (!signedIn) fragment.querySelector('.card-date').remove();
    else fragment.querySelector('.card-date').textContent = `Saved ${dateFormat.format(new Date(item.createdAt))}`;
    const link = fragment.querySelector('.source'); link.textContent = item.title; link.href = item.url;
    fragment.querySelector('.source-domain').textContent = new URL(item.url).hostname.replace(/^www\./, '');
    const note = fragment.querySelector('.card-note');
    if (item.note) note.textContent = note.title = item.note;
    else if (signedIn) {
      const add = document.createElement('button');
      add.type = 'button';
      add.textContent = 'Add a note';
      add.setAttribute('aria-label', 'Add a note to ' + item.title);
      add.onclick = () => { openEditor(item); form.elements.note.focus(); };
      note.append(add);
    }
    fragment.querySelector('.project-tag').textContent = item.project || 'Unassigned';
    if (!signedIn) {
      fragment.querySelector('.card-actions').remove();
      return fragment;
    }
    const edit = fragment.querySelector('.edit'); edit.setAttribute('aria-label', `Edit ${item.title}`); edit.onclick = () => openEditor(item);
    const remove = fragment.querySelector('.remove'); remove.setAttribute('aria-label', `Remove ${item.title}`); remove.onclick = () => {
      removing = item; $('#delete-description').textContent = `“${item.title}” will be removed from the library.`; $('#delete-status').textContent = ''; $('#delete-dialog').showModal();
    };
    return fragment;
  }));
  $('#count').textContent = filtered.length; const count = items.length;
  $('#tools').hidden = !count;
  $('.list-heading').hidden = !filtered.length;
  $('.list-heading span:last-child').hidden = !signedIn;
  $('#new').hidden = !signedIn || !count || loading || loadError;
  $('.library-count').textContent = signedIn
    ? (loadError || loading ? 'Private library' : count + ' saved reference' + (count === 1 ? '' : 's') + (count ? ' · Only you can see this library.' : ''))
    : (authReady ? 'Read-only examples. Sign in to save your own references.' : 'Read-only examples.');
  $('#empty').hidden = loading || loadError || filtered.length > 0;
  $('#empty h2').textContent = items.length ? 'No matching references' : 'Save your first reference';
  $('#empty p').textContent = items.length ? (query && !ranking && !$('#semantic').hidden ? 'Try Search by meaning to find related references without an exact keyword.' : 'Try another search, project or discipline.') : 'Paste a link and choose a discipline. Add notes whenever you like. Only you can see your saved references.';
  $('#empty-add').hidden = !signedIn || items.length > 0;
  $('#empty-add').className = 'primary';
  $('#filter-summary').textContent = discipline || 'All disciplines';
  document.querySelectorAll('nav button').forEach(button => { button.classList.toggle('active', button.dataset.category === discipline); button.setAttribute('aria-pressed', String(button.dataset.category === discipline)); });
}
function refreshProjects() {
  const selected = $('#project-filter').value;
  const projects = [...new Set(items.map(item => item.project).filter(Boolean))].sort();
  $('#project-filter').replaceChildren(new Option('All projects', ''), ...projects.map(p => new Option(p, p)));
  $('#project-filter').value = projects.includes(selected) ? selected : '';
  $('#projects').replaceChildren(...projects.map(p => new Option(p, p)));
}
async function load() {
  loading = true; loadError = false; $('#retry').hidden = true; $('#empty').hidden = true; $('#load-state').hidden = false; $('#load-state').textContent = 'Loading references…';
  try {
    const response = await fetch('/api/auth/session', { cache: 'no-store' });
    if (!response.ok) throw new Error('Could not check your account.');
    const { user, configured, aiEnabled, libraryKey: currentKey } = await response.json();
    libraryKey = currentKey || '';
    resetSearch();
    for (const id of ['#assist','#semantic','#semantic-help']) $(id).hidden = !aiEnabled || !user;
    $('#search').placeholder = user ? 'Keyword or visual detail' : 'Try “orange”, “big letter” or “blue flower”';
    items = [];
    authReady = configured;
    signedIn = Boolean(user);
    document.body.classList.toggle('guest', !signedIn);
    $('.auth-links').hidden = signedIn || !configured;
    $('#welcome').hidden = signedIn;
    $('.start').hidden = !configured;
    account.hidden = !signedIn;
    $('#account-name').textContent = user?.name || 'Account';
    $('#account-email').textContent = user?.email || '';
    $('#account-email').hidden = !user?.email;
    $('#collection-title').textContent = signedIn ? 'My library' : 'Sample library';
    if (!configured) showStatus('Preview only. Sign-in will be available once Auth0 is connected.');
    items = signedIn ? await api() : samples;
    refreshProjects();
    $('#load-state').hidden = true;
    if (!signedIn && location.hash === '#examples') requestAnimationFrame(() => $('#examples').scrollIntoView());
  }
  catch(error) {
    loadError = true;
    $('#load-state').textContent = (signedIn ? 'You’re signed in. ' : '') + error.message;
    $('#retry').hidden = false;
  }
  finally { loading = false; render(); }
}
function openEditor(item = null) {
  if (!signedIn) return;
  editing = item; form.reset(); $('#form-status').textContent = '';
  form.querySelectorAll('.field-error').forEach(element => element.textContent = '');
  form.querySelectorAll('[aria-invalid]').forEach(element => element.removeAttribute('aria-invalid'));
  if (item) for (const key of ['title','url','category','project','note']) form.elements[key].value = item[key] || '';
  $('#editor-title').textContent = item ? 'Edit your reference' : 'Save a reference';
  $('#save').textContent = item ? 'Save changes' : 'Save reference';
  covers.open(item);
  assist.open(item);
  editor.showModal(); editor.scrollTop=0;
  (item ? form.elements.title : form.elements.url).focus();
}
function validate(input) {
  input.setCustomValidity('');
  if (input.required && !input.value.trim()) input.setCustomValidity('Please fill in this field.');
  if (input.name === 'url' && input.value) {
    try { const url = new URL(input.value); if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) input.setCustomValidity('Use a public http or https link.'); }
    catch { input.setCustomValidity('Enter a complete link beginning with https://.'); }
  }
  const valid = input.checkValidity();
  input.setAttribute('aria-invalid', String(!valid));
  $(`#${input.name}-error`).textContent = valid ? '' : input.validationMessage;
  return valid;
}
for (const name of ['title','url','category','project','note']) form.elements[name].addEventListener('input', event => { if (event.target.hasAttribute('aria-invalid')) validate(event.target); });
form.onsubmit = async event => {
  event.preventDefault();
  const controls = ['title','url','category','project','note'].map(name => form.elements[name]);
  const valid = controls.map(validate);
  if (valid.includes(false)) { controls[valid.indexOf(false)].focus(); return; }
  if ($('#save').disabled) return;
  $('#save').disabled=true;
  $('#form-status').textContent='Preparing your reference…';
  const ready=await covers.ready();
  $('#save').disabled=false;
  $('#form-status').textContent='';
  if (!ready || !editor.open) return;
  if (!controls.map(validate).every(Boolean)) return;
  const body = Object.fromEntries(new FormData(form));
  if (!body.title.trim()) body.title = covers.suggestion();
  if (!body.aiDescription && !editing?.aiDescription) delete body.aiDescription;
  const existing = editing;
  const preview = covers.value();
  if (preview !== undefined) {
    body.preview = preview;
    body.previewRemoved = covers.removed();
  }
  if (existing) body.__v = existing.__v;
  $('#save').disabled = true; $('#form-status').textContent = 'Saving your reference…';
  try {
    const saved = await api(existing ? `/${existing._id}` : '', { method: existing ? 'PUT' : 'POST', body: JSON.stringify(body) });
    items = existing ? items.map(item => item._id === saved._id ? saved : item) : [saved, ...items];
    resetSearch(); discipline = ''; $('#search').value = ''; $('#project-filter').value = ''; refreshProjects(); render();
    editor.close(); notify(existing ? 'Your changes are saved.' : 'Saved to your private library.');
  } catch(error) { $('#form-status').textContent = `${error.message} Your form is kept here. Check the library before retrying if the connection dropped.`; }
  finally { $('#save').disabled = false; }
};
$('#delete-confirm').onclick = async () => {
  const item = removing; $('#delete-confirm').disabled = true;
  try { await api(`/${item._id}`, { method: 'DELETE' }); items = items.filter(row => row._id !== item._id); lastRemoved = item; refreshProjects(); render(); $('#delete-dialog').close(); notify('Reference removed from the library.', true); }
  catch(error) { $('#delete-status').textContent = error.message; }
  finally { $('#delete-confirm').disabled = false; }
};
$('#undo').onclick = async () => {
  $('#undo').disabled = true;
  try { const restored = await api(`/${lastRemoved._id}/restore`, { method: 'POST' }); resetSearch(); items = [restored, ...items.filter(item => item._id !== restored._id)].sort((a,b)=>new Date(b.createdAt)-new Date(a.createdAt)); refreshProjects(); render(); notify('Reference restored.'); }
  catch(error) { notify(error.message, true); }
  finally { $('#undo').disabled = false; }
};
$('#all').dataset.category = '';
$('#all').onclick = () => { discipline = ''; render(); };
for (const category of categories) {
  form.elements.category.add(new Option(category, category));
  const button = document.createElement('button'); button.dataset.category = category;
  button.textContent = category; button.onclick = () => { discipline = discipline === category ? '' : category; render(); }; $('#categories').append(button);
}
$('#new').onclick = $('#empty-add').onclick = () => openEditor();
$('#close').onclick = $('#cancel').onclick = () => editor.close();
$('#delete-cancel').onclick = () => $('#delete-dialog').close();
$('#toast-close').onclick = () => toast.hidden = true;
$('#search').oninput = () => { resetSearch(); render(); };
$('#project-filter').onchange = $('#sort').onchange = render;
$('#retry').onclick = load;
$('#explore').addEventListener('click', () => $('#collection-title').focus({preventScroll:true}));
function showStatus(message) {
  status.textContent = message;
  status.hidden = false;
}
document.addEventListener('click', event => { if (!account.contains(event.target)) account.open = false; });
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && account.open) { account.open = false; $('#account summary').focus(); }
});
const authError = new URLSearchParams(location.search).get('authError');
if (authError) {
  const messages = { login: 'Sign-in did not finish. Please try again.', logout: 'Sign-out did not finish. Please try again.', expired: 'Your session ended. Sign in again.' };
  showStatus(messages[authError] || 'Please try again.');
  history.replaceState(null, '', '/');
}
// Hide private content on return until the session has been checked again.
document.addEventListener('visibilitychange', async () => {
  if (document.hidden) {
    if (signedIn) document.body.style.visibility = 'hidden';
    return;
  }
  if (!loading) {
    try {
      const response = await fetch('/api/auth/session', { cache: 'no-store' });
      if (!response.ok || ((await response.json()).libraryKey || '') !== libraryKey) return location.reload();
    } catch {
      if (signedIn) return location.reload();
    }
  }
  document.body.style.visibility = '';
});
window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
load();
