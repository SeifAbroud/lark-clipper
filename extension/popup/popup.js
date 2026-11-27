import { editableFields, skippedFields, planSources, prefillValue, valueFromText, FT } from '../lib/columns.js';
import { getDraft, saveDraft, clearDraft, newDraft, onDraftChange } from '../lib/draft.js';
import { CLIP_FIELD_LABELS, DEFAULT_CLIP_FIELDS, ALL_CLIP_FIELDS } from '../lib/format.js';

/** Checkbox list of optional clip columns. Returns the element; read with readClipFieldBoxes(el). */
function clipFieldBoxes(selected) {
  const box = document.createElement('div');
  box.className = 'clip-fields';
  for (const key of ALL_CLIP_FIELDS) {
    const l = document.createElement('label');
    l.className = 'chip';
    const cb = Object.assign(document.createElement('input'), { type: 'checkbox', value: key, checked: selected.includes(key) });
    l.append(cb, document.createTextNode(CLIP_FIELD_LABELS[key]));
    box.append(l);
  }
  return box;
}
const readClipFieldBoxes = (el) => [...el.querySelectorAll('input:checked')].map((c) => c.value);
/** Clip columns a destination currently uses (older destinations used all of them). */
const destClipFields = (d) => d.clipFields || (d.fieldMap ? ALL_CLIP_FIELDS.filter((k) => d.fieldMap[k]) : DEFAULT_CLIP_FIELDS);

const $ = (id) => document.getElementById(id);
const TYPE_ICON = { doc: '📄', base: '🗂', board: '🧩' };
const TYPE_NAME = { doc: 'Doc', base: 'Base table', board: 'Whiteboard' };

let state = null;
let tab = null;
let resolved = null;
let page = {};          // info about the current tab (title, url, selection…)
let columns = null;     // { destId, fields, mapping, user } for "use this table's columns" Bases

async function send(type, payload) {
  const res = await chrome.runtime.sendMessage({ type, payload });
  if (!res?.ok) {
    const err = new Error(res?.error || 'Something went wrong');
    err.notSignedIn = res?.notSignedIn;
    throw err;
  }
  return res.data;
}

function status(el, text, kind = '') {
  el.className = `status ${kind}`;
  el.textContent = text;
}

function show(view) {
  for (const v of ['config', 'signin', 'clip', 'manage']) $(`view-${v}`).hidden = v !== view;
}

async function refresh() {
  state = await send('getState');
  $('user').textContent = state.user?.name || '';
  $('footer-user').textContent = state.user ? `Signed in as ${state.user.name}` : '';
  for (const el of document.querySelectorAll('.region-name')) el.textContent = state.settings?.regionName || 'Lark';
  fillSettingsForm();
  if (!state.configured || location.hash === '#setup') return show('config');
  if (!state.signedIn) return show('signin');
  renderDestSelect();
  renderDestList();
  if (location.hash === '#manage' || !state.destinations.length) return show('manage');
  show('clip');
}

// ── Setup / connection settings ──

let setupMode = 'server';
function setMode(mode) {
  setupMode = mode;
  $('tab-server').classList.toggle('active', mode === 'server');
  $('tab-direct').classList.toggle('active', mode === 'direct');
  $('pane-server').hidden = mode !== 'server';
  $('pane-direct').hidden = mode !== 'direct';
}
$('tab-server').addEventListener('click', () => setMode('server'));
$('tab-direct').addEventListener('click', () => setMode('direct'));

function fillSettingsForm() {
  $('redirect-uri').textContent = state.redirectUri;
  $('ext-id').textContent = state.extensionId;
  $('guide-link').href = state.guideUrl;
  const s = state.settings;
  $('btn-disconnect').hidden = !s;
  $('btn-settings-back').hidden = !state.configured;
  if (!s) { $('settings-current').textContent = ''; return; }
  setMode(s.mode);
  if (s.mode === 'server') $('s-server').value = s.serverUrl;
  else {
    $('s-region').value = s.region;
    $('s-appid').value = s.appId;
    $('s-secret').placeholder = s.hasSecret ? 'Saved — leave blank to keep' : '••••••••';
  }
  $('settings-current').textContent = s.mode === 'server'
    ? `Connected to ${s.orgName || s.serverUrl} (${s.regionName}).`
    : `Using your own ${s.regionName} app ${s.appId}.`;
}

$('btn-save-settings').addEventListener('click', async () => {
  const st = $('settings-status');
  const btn = $('btn-save-settings');
  btn.disabled = true;
  status(st, setupMode === 'server' ? 'Checking server…' : 'Saving…');
  try {
    const input = setupMode === 'server'
      ? { mode: 'server', serverUrl: $('s-server').value }
      : { mode: 'direct', region: $('s-region').value, appId: $('s-appid').value, appSecret: $('s-secret').value };
    await send('saveSettings', input);
    $('s-secret').value = '';
    status(st, '✓ Connected', 'ok');
    if (location.hash === '#setup') history.replaceState(null, '', location.pathname);
    await refresh();
  } catch (e) {
    status(st, e.message, 'err');
  } finally {
    btn.disabled = false;
  }
});

$('btn-settings-back').addEventListener('click', () => refresh());

$('btn-disconnect').addEventListener('click', async () => {
  await send('disconnect');
  $('s-server').value = ''; $('s-appid').value = ''; $('s-secret').value = '';
  await refresh();
});

const openSettings = () => { fillSettingsForm(); status($('settings-status'), ''); show('config'); };
$('btn-settings').addEventListener('click', openSettings);
$('btn-to-settings').addEventListener('click', openSettings);

// ── Clip view ──

function renderDestSelect() {
  const sel = $('dest-select');
  sel.innerHTML = '';
  for (const d of state.destinations) {
    const o = document.createElement('option');
    o.value = d.id;
    o.textContent = `${TYPE_ICON[d.type] || ''} ${d.name}`;
    if (d.id === state.activeId) o.selected = true;
    sel.append(o);
  }
}

async function prefill() {
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) return;
  $('f-title').value = tab.title || '';
  try {
    const info = await send('pageInfo', { tabId: tab.id });
    page = info || {};
    if (info.title) $('f-title').value = info.title;
    if (info.selection) $('f-selection').value = info.selection.trim();
  } catch { /* restricted page */ }
  page = { title: page.title || tab.title || '', url: page.url || tab.url || '', selection: (page.selection || '').trim(), description: page.description || '' };
  await renderFormForDest();
}

$('dest-select').addEventListener('change', async (e) => {
  await send('setActive', { id: e.target.value });
  await renderFormForDest();
});

// ── "Use this table's columns" form, backed by an auto-saved draft ──

// Popup closes when you click the page; the side panel (or a tab) stays open.
const IS_POPUP = chrome.extension.getViews({ type: 'popup' }).includes(window);
const currentDest = () => state?.destinations.find((d) => d.id === $('dest-select').value);
const isFormDest = (d) => d?.type === 'base' && d.baseMode === 'columns';
const SOURCE_LABEL = { title: 'page title', url: 'page link', selection: 'selected text', note: 'note', domain: 'website', date: 'now', me: 'you', tags: 'tags' };
let draft = null;          // saved draft for the current destination, or null
let ownWrites = new Set(); // updatedAt stamps of drafts this window saved (to ignore our own change events)

async function activeTab() {
  const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return t || tab;
}

function pageSources() {
  let domain = '';
  try { domain = new URL(page.url).hostname.replace(/^www\./, ''); } catch {}
  return {
    title: page.title || '', url: page.url || '', selection: page.selection || '', note: '', domain, tags: [],
    date: Date.now(), me: !!columns?.user?.open_id, screenshot: false,
  };
}

async function renderFormForDest() {
  const d = currentDest();
  const formMode = isFormDest(d);
  $('standard-form').hidden = formMode;
  $('columns-form').hidden = !formMode;
  $('btn-clip').textContent = formMode ? 'Send to Lark' : 'Clip';
  $('btn-panel').hidden = !formMode || !IS_POPUP;
  // "Clip columns" Base: only show inputs for the columns it fills.
  const used = d?.type === 'base' && !formMode ? destClipFields(d) : ALL_CLIP_FIELDS;
  $('f-note').closest('.field').hidden = !used.includes('note');
  $('f-tags').closest('.field').hidden = !used.includes('tags');
  $('f-selection').closest('.field').hidden = !used.includes('content');
  $('f-shot').closest('.check').hidden = !used.includes('attachments');
  if (!formMode) return;

  $('columns-fields').innerHTML = '';
  $('columns-skipped').textContent = '';
  $('draft-bar').hidden = true;
  $('columns-status').className = 'small muted';
  $('columns-status').textContent = 'Loading columns…';
  try {
    const res = await send('baseColumns', { destId: d.id });
    if (currentDest()?.id !== d.id) return; // switched while loading
    columns = { destId: d.id, ...res };
  } catch (e) {
    status($('columns-status'), e.message, 'err');
    return;
  }
  $('columns-status').textContent = '';
  draft = await getDraft(d.id);
  renderColumnsForm();
}

function renderColumnsForm() {
  const box = $('columns-fields');
  box.innerHTML = '';
  const fields = editableFields(columns.fields);
  let values = {};
  let plan = {};
  if (draft) values = draft.values || {};
  else {
    const sources = pageSources();
    plan = planSources(columns.fields, columns.mapping, sources);
    for (const f of fields) values[f.field_name] = prefillValue(f, plan[f.field_name], sources);
  }
  for (const f of fields) box.append(renderColumn(f, values[f.field_name], plan[f.field_name]));
  renderDraftBar();
  const skipped = skippedFields(columns.fields);
  $('columns-skipped').textContent = skipped.length ? `Not editable here (formulas, links, auto fields…): ${skipped.join(', ')}` : '';
}

function renderDraftBar() {
  const bar = $('draft-bar');
  if (!draft) { bar.hidden = true; return; }
  bar.hidden = false;
  let host = '';
  try { host = new URL(draft.page.url).hostname.replace(/^www\./, ''); } catch {}
  const n = draft.images?.length || 0;
  $('draft-info').textContent = `📝 Draft saved${host ? ` · from ${host}` : ''}${n ? ` · ${n} image${n > 1 ? 's' : ''}` : ''}`;
}

function toLocalInput(v) {
  if (typeof v === 'string') return v;
  const d = new Date(v);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

const GRABBABLE = new Set([FT.TEXT, FT.NUMBER, FT.PHONE, FT.URL, FT.MULTI, FT.SELECT]);

function renderColumn(f, v, source) {
  const wrap = document.createElement('div');
  wrap.className = 'field';
  wrap.dataset.name = f.field_name;
  wrap.dataset.type = f.type;
  const head = document.createElement('div');
  head.className = 'field-head';
  const label = document.createElement('span');
  label.textContent = f.field_name;
  if (f.is_primary) label.append(Object.assign(document.createElement('span'), { className: 'star', textContent: ' ★' }));
  if (source && SOURCE_LABEL[source]) label.append(Object.assign(document.createElement('span'), { className: 'hint-src', textContent: `← ${SOURCE_LABEL[source]}` }));
  head.append(label);
  if (GRABBABLE.has(f.type)) {
    const grab = Object.assign(document.createElement('button'), { className: 'grab', type: 'button', textContent: '⤓ selection', title: 'Put the text you selected on the page into this column' });
    grab.onclick = () => grabSelection(wrap, f);
    head.append(grab);
  }
  if (f.type === FT.ATTACHMENT) {
    const shot = Object.assign(document.createElement('button'), { className: 'grab', type: 'button', textContent: '📷 screenshot', title: 'Add a screenshot of the visible page to this column' });
    shot.onclick = () => addScreenshot(f.field_name, shot);
    head.append(shot);
  }
  wrap.append(head);

  let input;
  const opts = (f.property?.options || []).map((o) => o.name);
  switch (f.type) {
    case FT.TEXT:
      input = document.createElement(source === 'selection' || source === 'note' || /desc|note|content|comment|summary|message|text/i.test(f.field_name) ? 'textarea' : 'input');
      if (input.tagName === 'TEXTAREA') input.rows = 3;
      break;
    case FT.NUMBER: input = Object.assign(document.createElement('input'), { type: 'number', step: 'any' }); break;
    case FT.PHONE: input = Object.assign(document.createElement('input'), { type: 'tel' }); break;
    case FT.URL: input = Object.assign(document.createElement('input'), { type: 'url', placeholder: 'https://…' }); break;
    case FT.DATE: input = Object.assign(document.createElement('input'), { type: 'datetime-local' }); break;
    case FT.SELECT:
      input = document.createElement('select');
      input.append(new Option('—', ''));
      for (const o of opts) input.append(new Option(o, o));
      break;
    case FT.MULTI: {
      input = document.createElement('div');
      const chips = document.createElement('div');
      chips.className = 'chips';
      for (const o of opts) {
        const c = document.createElement('label');
        c.className = 'chip';
        c.append(Object.assign(document.createElement('input'), { type: 'checkbox', value: o }), document.createTextNode(o));
        chips.append(c);
      }
      const extra = Object.assign(document.createElement('input'), { placeholder: opts.length ? 'Other (comma-separated)' : 'Values (comma-separated)' });
      extra.dataset.role = 'extra';
      input.append(chips, extra);
      break;
    }
    case FT.CHECKBOX:
    case FT.USER: {
      input = document.createElement('label');
      input.className = 'check';
      const cb = Object.assign(document.createElement('input'), { type: 'checkbox' });
      const text = f.type === FT.USER ? `Me${columns.user?.name ? ` (${columns.user.name})` : ''}` : 'Yes';
      input.append(cb, document.createTextNode(' ' + text));
      if (f.type === FT.USER && !columns.user?.open_id) cb.disabled = true;
      break;
    }
    case FT.ATTACHMENT:
      input = document.createElement('div');
      input.className = 'thumbs';
      break;
    default: return document.createDocumentFragment();
  }
  wrap.append(input);
  setFieldValue(wrap, v);
  wrap.addEventListener('input', () => scheduleSave(wrap));
  wrap.addEventListener('change', () => scheduleSave(wrap));
  return wrap;
}

function setFieldValue(w, v) {
  const type = Number(w.dataset.type);
  if (type === FT.MULTI) {
    const arr = Array.isArray(v) ? v : [];
    const opts = [];
    for (const cb of w.querySelectorAll('.chips input')) { cb.checked = arr.includes(cb.value); opts.push(cb.value); }
    w.querySelector('input[data-role="extra"]').value = arr.filter((x) => !opts.includes(x)).join(', ');
  } else if (type === FT.CHECKBOX || type === FT.USER) {
    const cb = w.querySelector('input[type="checkbox"]');
    cb.checked = !!v && !cb.disabled;
  } else if (type === FT.ATTACHMENT) {
    renderThumbs(w);
  } else if (type === FT.DATE) {
    w.querySelector('input').value = v ? toLocalInput(v) : '';
  } else {
    const el = w.querySelector('input, textarea, select');
    if (el.tagName === 'SELECT' && v && ![...el.options].some((o) => o.value === v)) el.append(new Option(v, v));
    el.value = v ?? '';
  }
}

function readField(w) {
  const type = Number(w.dataset.type);
  if (type === FT.MULTI) {
    const picked = [...w.querySelectorAll('.chips input:checked')].map((c) => c.value);
    const extra = w.querySelector('input[data-role="extra"]').value.split(',').map((s) => s.trim()).filter(Boolean);
    return [...new Set([...picked, ...extra])];
  }
  if (type === FT.CHECKBOX || type === FT.USER) return w.querySelector('input[type="checkbox"]').checked;
  if (type === FT.ATTACHMENT) return undefined;
  return w.querySelector('input, textarea, select').value;
}

function readAll() {
  const values = {};
  for (const w of $('columns-fields').querySelectorAll('.field[data-name]')) {
    const v = readField(w);
    if (v !== undefined) values[w.dataset.name] = v;
  }
  return values;
}

function renderThumbs(w) {
  const box = w.querySelector('.thumbs');
  box.innerHTML = '';
  const imgs = (draft?.images || []).filter((i) => i.field === w.dataset.name);
  if (!imgs.length) { box.append(Object.assign(document.createElement('span'), { className: 'small muted', textContent: 'Right-click an image → Add image to…, or use 📷' })); return; }
  for (const i of imgs) {
    const t = document.createElement('div');
    t.className = 'thumb';
    const im = Object.assign(document.createElement('img'), { src: i.dataUrl, alt: i.name, title: i.name });
    const x = Object.assign(document.createElement('button'), { type: 'button', textContent: '×', title: 'Remove' });
    x.onclick = () => mutateDraft((d) => { d.images = d.images.filter((m) => m.id !== i.id); });
    t.append(im, x);
    box.append(t);
  }
}

/** Load the latest draft from storage, change it, save it, refresh the UI. */
async function mutateDraft(fn) {
  const d = currentDest();
  let cur = (await getDraft(d.id)) || { ...newDraft(page), values: readAll() };
  fn(cur);
  cur = await saveDraft(d.id, cur);
  ownWrites.add(cur.updatedAt);
  draft = cur;
  renderDraftBar();
  for (const w of $('columns-fields').querySelectorAll('.field[data-type="17"]')) renderThumbs(w);
}

const saveTimers = new Map();
function scheduleSave(w) {
  clearTimeout(saveTimers.get(w.dataset.name));
  saveTimers.set(w.dataset.name, setTimeout(() => {
    const v = readField(w);
    if (v !== undefined) mutateDraft((d) => { d.values[w.dataset.name] = v; });
  }, 250));
}
async function flushSaves() {
  if (!saveTimers.size) return;
  for (const t of saveTimers.values()) clearTimeout(t);
  saveTimers.clear();
  const values = readAll();
  await mutateDraft((d) => { d.values = { ...d.values, ...values }; });
}

async function grabSelection(w, f) {
  const st = $('clip-status');
  try {
    const t = await activeTab();
    const info = await send('pageInfo', { tabId: t.id });
    const text = (info.selection || '').trim();
    if (!text) return status(st, 'Select some text on the page first, then click ⤓.', 'err');
    const next = valueFromText(f, text, readField(w));
    setFieldValue(w, next);
    await mutateDraft((d) => { d.values[f.field_name] = next; if (!d.page.url) d.page = { title: info.title || '', url: info.url || '' }; });
    status(st, `Added to “${f.field_name}”.`, 'ok');
  } catch (e) {
    status(st, e.message, 'err');
  }
}

async function addScreenshot(field, btn) {
  const st = $('clip-status');
  btn.disabled = true;
  try {
    await flushSaves();
    const t = await activeTab();
    await send('draftAdd', { tabId: t.id, kind: 'shot', field });
    draft = await getDraft(currentDest().id);
    renderColumnsForm();
    status(st, `Screenshot added to “${field}”.`, 'ok');
  } catch (e) {
    status(st, e.message, 'err');
  } finally {
    btn.disabled = false;
  }
}

// Background (right-click "Add … to") changed the draft → show it.
onDraftChange((destId, next) => {
  if (!columns || destId !== currentDest()?.id) return;
  if (next && ownWrites.has(next.updatedAt)) return;
  draft = next;
  const focused = document.activeElement?.closest?.('.field[data-name]');
  if (!next) { renderColumnsForm(); return; }
  for (const w of $('columns-fields').querySelectorAll('.field[data-name]')) {
    if (w === focused) continue;
    const v = next.values?.[w.dataset.name];
    if (Number(w.dataset.type) === FT.ATTACHMENT || v !== undefined) setFieldValue(w, v);
  }
  renderDraftBar();
});

$('btn-discard').addEventListener('click', async () => {
  const d = currentDest();
  await clearDraft(d.id);
  draft = null;
  const t = await activeTab();
  if (t) { try { const info = await send('pageInfo', { tabId: t.id }); page = { title: info.title || t.title || '', url: info.url || t.url || '', selection: (info.selection || '').trim() }; } catch {} }
  renderColumnsForm();
  status($('clip-status'), 'Draft discarded.', '');
});

$('btn-panel').addEventListener('click', async () => {
  try {
    await flushSaves();
    await chrome.sidePanel.open({ windowId: tab.windowId });
    window.close();
  } catch (e) {
    status($('clip-status'), 'Side panel needs Chrome 116 or newer.', 'err');
  }
});

// In the side panel, follow the active tab while there's no draft yet.
if (!IS_POPUP) {
  chrome.tabs.onActivated.addListener(async () => {
    if (draft || !columns) return;
    const t = await activeTab();
    tab = t;
    try { const info = await send('pageInfo', { tabId: t.id }); page = { title: info.title || t.title || '', url: info.url || t.url || '', selection: (info.selection || '').trim() }; } catch {}
    if (isFormDest(currentDest())) renderColumnsForm();
  });
}

$('btn-clip').addEventListener('click', async () => {
  const btn = $('btn-clip');
  const st = $('clip-status');
  if (!tab) return status(st, 'No active tab.', 'err');
  btn.disabled = true;
  status(st, 'Sending…');
  try {
    const d = currentDest();
    let res;
    if (isFormDest(d)) {
      if (!columns || columns.destId !== d.id) throw new Error('Columns are still loading…');
      // Save exactly what's on screen, then send the draft.
      const values = readAll();
      await mutateDraft((x) => { x.values = values; if (!x.page.url) x.page = { title: page.title, url: page.url }; });
      res = await send('sendDraft', { destId: d.id });
      draft = null;
    } else {
      res = await send('clip', {
        tabId: tab.id,
        destId: $('dest-select').value,
        title: $('f-title').value.trim(),
        selection: $('f-selection').value.trim(),
        note: $('f-note').value.trim(),
        tags: $('f-tags').value,
        screenshot: $('f-shot').checked,
      });
    }
    st.className = 'status ok';
    st.textContent = `✓ Sent to ${res.destName}. `;
    const a = document.createElement('a');
    a.href = res.url; a.target = '_blank'; a.textContent = 'Open';
    st.append(a);
    if (res.warnings?.length) {
      const w = document.createElement('div');
      w.className = 'muted'; w.textContent = res.warnings.join(' ');
      st.append(w);
    }
    if (isFormDest(d)) {
      columns.mapping = (await send('getState')).destinations.find((x) => x.id === d.id)?.mapping || columns.mapping;
      page.selection = '';
      renderColumnsForm(); // fresh, empty form for the next record
    }
    if (IS_POPUP && !res.warnings?.length) setTimeout(() => window.close(), 1800);
  } catch (e) {
    status(st, e.message, 'err');
    if (e.notSignedIn) setTimeout(refresh, 1200);
  } finally {
    btn.disabled = false;
  }
});

$('btn-manage').addEventListener('click', () => show('manage'));
$('btn-back').addEventListener('click', () => { location.hash = ''; state.destinations.length ? show('clip') : null; });

// ── Sign in / out ──

$('btn-signin').addEventListener('click', async () => {
  const st = $('signin-status');
  $('btn-signin').disabled = true;
  status(st, 'Opening Lark sign-in…');
  try {
    await send('login');
    await refresh();
    await prefill();
  } catch (e) {
    status(st, e.message, 'err');
  } finally {
    $('btn-signin').disabled = false;
  }
});

$('btn-signout').addEventListener('click', async () => { await send('logout'); await refresh(); });

// ── Manage destinations ──

function renderDestList() {
  const ul = $('dest-list');
  ul.innerHTML = '';
  for (const d of state.destinations) {
    const li = document.createElement('li');
    const name = document.createElement('span');
    name.className = 'name' + (d.id === state.activeId ? ' active' : '');
    name.textContent = `${TYPE_ICON[d.type]} ${d.name}`;
    name.title = `${TYPE_NAME[d.type]} — ${d.url}`;

    const use = document.createElement('button');
    use.textContent = d.id === state.activeId ? 'Active' : 'Use';
    use.disabled = d.id === state.activeId;
    use.onclick = async () => { await send('setActive', { id: d.id }); await refresh(); show('manage'); };

    const ren = document.createElement('button');
    ren.textContent = 'Rename';
    ren.onclick = async () => {
      const n = prompt('Destination name', d.name); // eslint-disable-line no-alert
      if (n) { await send('renameDestination', { id: d.id, name: n }); await refresh(); show('manage'); }
    };

    const del = document.createElement('button');
    del.textContent = '✕';
    del.title = 'Remove';
    del.onclick = async () => { await send('removeDestination', { id: d.id }); await refresh(); show('manage'); };

    const extra = [];
    if (d.type === 'base') {
      const mode = document.createElement('button');
      const isCols = d.baseMode === 'columns';
      mode.textContent = isCols ? 'Form ✓' : 'Form';
      mode.title = isCols ? 'Using this table’s own columns. Click to switch to clip columns.' : 'Switch to filling this table’s own columns';
      mode.onclick = async () => {
        mode.disabled = true;
        try { await send('setBaseMode', { id: d.id, mode: isCols ? 'clip' : 'columns' }); await refresh(); show('manage'); }
        catch (e) { status($('manage-status'), e.message, 'err'); mode.disabled = false; }
      };
      extra.push(mode);
      if (!isCols) {
        const cols = document.createElement('button');
        cols.textContent = 'Columns';
        cols.title = 'Choose which clip columns to fill';
        cols.onclick = () => {
          const open = li.nextElementSibling?.classList.contains('clip-edit');
          for (const e of ul.querySelectorAll('.clip-edit')) e.remove();
          if (open) return;
          const row = document.createElement('li');
          row.className = 'clip-edit';
          const picker = clipFieldBoxes(destClipFields(d));
          const save = Object.assign(document.createElement('button'), { className: 'primary', textContent: 'Save' });
          const note = Object.assign(document.createElement('div'), { className: 'small muted', textContent: 'Ticked columns are added to the table if missing. Unticked ones stay in your table but are no longer filled.' });
          save.onclick = async () => {
            save.disabled = true;
            try { await send('setClipFields', { id: d.id, keys: readClipFieldBoxes(picker) }); await refresh(); show('manage'); status($('manage-status'), `✓ Columns updated for “${d.name}”.`, 'ok'); }
            catch (e) { status($('manage-status'), e.message, 'err'); save.disabled = false; }
          };
          row.append(picker, note, save);
          li.after(row);
        };
        extra.push(cols);
      }
    }
    li.append(name, ...extra, use, ren, del);
    ul.append(li);
  }
}

function choice(name, value, label, checked) {
  const l = document.createElement('label');
  l.className = 'choice';
  const i = document.createElement('input');
  i.type = 'radio'; i.name = name; i.value = value; i.checked = checked;
  const s = document.createElement('span');
  s.textContent = label;
  l.append(i, s);
  return l;
}

$('btn-resolve').addEventListener('click', async () => {
  const st = $('manage-status');
  const link = $('add-link').value.trim();
  if (!link) return status(st, 'Paste a Lark link first.', 'err');
  $('btn-resolve').disabled = true;
  $('add-options').hidden = true;
  status(st, 'Checking link…');
  try {
    resolved = await send('resolveLink', { link });
    const box = $('add-choices');
    box.innerHTML = '';
    $('add-name').value = resolved.title;

    if (resolved.kind === 'docx') {
      box.append(Object.assign(document.createElement('div'), { className: 'small muted', textContent: 'Where in this doc?' }));
      box.append(choice('target', 'doc', '📄 Append to the end of the document', true));
      for (const b of resolved.boards) box.append(choice('target', b.id, `🧩 Add cards to ${b.label}`, false));
    } else if (resolved.kind === 'base') {
      const l = document.createElement('label');
      l.className = 'field';
      l.innerHTML = '<span>Table</span>';
      const sel = document.createElement('select');
      sel.id = 'add-table';
      for (const t of resolved.tables) {
        const o = new Option(t.name, t.id, false, t.id === resolved.tableId);
        sel.append(o);
      }
      l.append(sel);
      box.append(l);
      box.append(Object.assign(document.createElement('div'), { className: 'small muted', textContent: 'How should clips fill this table?' }));
      box.append(choice('baseMode', 'columns', '✍️ Use this table’s own columns: a form with your columns appears when you clip (pre-filled where possible)', true));
      box.append(choice('baseMode', 'clip', '➕ Add clip columns: the page title plus the columns you tick below are added and filled automatically', false));
      const picker = clipFieldBoxes(DEFAULT_CLIP_FIELDS);
      picker.id = 'add-clip-fields';
      picker.hidden = true;
      box.append(picker);
      for (const r of box.querySelectorAll('input[name="baseMode"]')) r.addEventListener('change', () => { picker.hidden = document.querySelector('input[name="baseMode"]:checked')?.value !== 'clip'; });
    } else if (resolved.kind === 'board') {
      box.append(Object.assign(document.createElement('div'), { className: 'small muted', textContent: '🧩 Each clip becomes a card below the existing content.' }));
    }
    $('add-options').hidden = false;
    status(st, '');
  } catch (e) {
    status(st, e.message, 'err');
  } finally {
    $('btn-resolve').disabled = false;
  }
});

$('btn-add').addEventListener('click', async () => {
  const st = $('manage-status');
  if (!resolved) return;
  $('btn-add').disabled = true;
  status(st, resolved.kind === 'base' && document.querySelector('input[name="baseMode"]:checked')?.value === 'clip' ? 'Setting up the table…' : 'Saving…');
  try {
    const target = document.querySelector('input[name="target"]:checked')?.value;
    const tableId = $('add-table')?.value;
    const baseMode = document.querySelector('input[name="baseMode"]:checked')?.value;
    const clipFields = $('add-clip-fields') ? readClipFieldBoxes($('add-clip-fields')) : undefined;
    const dest = await send('addDestination', { resolved, choice: { name: $('add-name').value.trim(), target, tableId, baseMode, clipFields } });
    resolved = null;
    $('add-link').value = '';
    $('add-options').hidden = true;
    await refresh();
    show('manage');
    status($('manage-status'), `✓ Added “${dest.name}” and made it active.`, 'ok');
  } catch (e) {
    status(st, e.message, 'err');
  } finally {
    $('btn-add').disabled = false;
  }
});

// ── Boot ──
(async () => {
  try {
    if (location.hash === '#setup' || location.hash === '#manage') document.body.classList.add('page');
    if (!chrome.extension.getViews({ type: 'popup' }).includes(window)) document.body.classList.add('wide');
    await refresh();
    if (state?.signedIn) await prefill();
  } catch (e) {
    document.body.append(Object.assign(document.createElement('p'), { className: 'status err', textContent: e.message }));
  }
})();
