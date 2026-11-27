import { editableFields, skippedFields, sourceFor, prefillValue, FT } from '../lib/columns.js';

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

// ── "Use this table's columns" form ──

const currentDest = () => state?.destinations.find((d) => d.id === $('dest-select').value);
const SOURCE_LABEL = { title: 'page title', url: 'page link', selection: 'selected text', note: 'note', domain: 'website', date: 'now', me: 'you', tags: 'tags' };

async function renderFormForDest() {
  const d = currentDest();
  const colMode = d?.type === 'base' && d.baseMode === 'columns';
  $('standard-form').hidden = colMode;
  $('columns-form').hidden = !colMode;
  if (!colMode) return;

  const box = $('columns-fields');
  box.innerHTML = '';
  $('columns-skipped').textContent = '';
  status($('columns-status'), 'Loading columns…');
  $('columns-status').className = 'small muted';
  try {
    const res = await send('baseColumns', { destId: d.id });
    if (currentDest()?.id !== d.id) return; // switched while loading
    columns = { destId: d.id, ...res };
  } catch (e) {
    status($('columns-status'), e.message, 'err');
    return;
  }
  $('columns-status').textContent = '';
  const sources = {
    title: page.title, url: page.url, selection: page.selection || page.description || '',
    note: '', domain: (() => { try { return new URL(page.url).hostname.replace(/^www\./, ''); } catch { return ''; } })(),
    tags: [], date: Date.now(), me: !!columns.user?.open_id, screenshot: true,
  };
  for (const f of editableFields(columns.fields)) box.append(renderColumn(f, sourceFor(f, columns.mapping), sources));
  const skipped = skippedFields(columns.fields);
  if (skipped.length) $('columns-skipped').textContent = `Not editable here (formulas, links, auto fields…): ${skipped.join(', ')}`;
}

function toLocalInput(ms) {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function renderColumn(f, source, sources) {
  const v = prefillValue(f, source, sources);
  const wrap = document.createElement('div');
  wrap.className = 'field';
  wrap.dataset.name = f.field_name;
  wrap.dataset.type = f.type;
  const label = document.createElement('span');
  label.textContent = f.field_name;
  if (f.is_primary) label.append(Object.assign(document.createElement('span'), { className: 'star', textContent: ' ★' }));
  if (source && SOURCE_LABEL[source] && f.type !== FT.ATTACHMENT) label.append(Object.assign(document.createElement('span'), { className: 'hint-src', textContent: `← ${SOURCE_LABEL[source]}` }));
  wrap.append(label);

  let input;
  const opts = (f.property?.options || []).map((o) => o.name);
  switch (f.type) {
    case FT.TEXT:
      input = document.createElement(source === 'selection' || source === 'note' || /desc|note|content|comment|summary/i.test(f.field_name) ? 'textarea' : 'input');
      if (input.tagName === 'TEXTAREA') input.rows = 3;
      input.value = v;
      break;
    case FT.NUMBER: input = Object.assign(document.createElement('input'), { type: 'number', step: 'any', value: v }); break;
    case FT.PHONE: input = Object.assign(document.createElement('input'), { type: 'tel', value: v }); break;
    case FT.URL: input = Object.assign(document.createElement('input'), { type: 'url', value: v, placeholder: 'https://…' }); break;
    case FT.DATE: input = Object.assign(document.createElement('input'), { type: 'datetime-local', value: v ? toLocalInput(v) : '' }); break;
    case FT.SELECT:
      input = document.createElement('select');
      input.append(new Option('—', ''));
      for (const o of opts) input.append(new Option(o, o, false, o === v));
      break;
    case FT.MULTI: {
      input = document.createElement('div');
      const chips = document.createElement('div');
      chips.className = 'chips';
      for (const o of opts) {
        const c = document.createElement('label');
        c.className = 'chip';
        const cb = Object.assign(document.createElement('input'), { type: 'checkbox', value: o, checked: v.includes(o) });
        c.append(cb, document.createTextNode(o));
        chips.append(c);
      }
      const extra = Object.assign(document.createElement('input'), { placeholder: opts.length ? 'Other (comma-separated)' : 'Values (comma-separated)', value: v.filter((x) => !opts.includes(x)).join(', ') });
      extra.dataset.role = 'extra';
      input.append(chips, extra);
      break;
    }
    case FT.CHECKBOX:
    case FT.USER:
    case FT.ATTACHMENT: {
      input = document.createElement('label');
      input.className = 'check';
      const cb = Object.assign(document.createElement('input'), { type: 'checkbox', checked: !!v });
      const text = f.type === FT.USER ? `Me${columns.user?.name ? ` (${columns.user.name})` : ''}` : f.type === FT.ATTACHMENT ? 'Attach a screenshot of the visible page' : 'Yes';
      input.append(cb, document.createTextNode(' ' + text));
      if (f.type === FT.USER && !columns.user?.open_id) { cb.disabled = true; cb.checked = false; }
      break;
    }
    default: return document.createDocumentFragment();
  }
  input.classList?.add('col-input');
  wrap.append(input);
  return wrap;
}

function readColumns() {
  const values = {};
  let screenshot = false;
  for (const w of $('columns-fields').querySelectorAll('.field[data-name]')) {
    const type = Number(w.dataset.type);
    const name = w.dataset.name;
    if (type === FT.MULTI) {
      const picked = [...w.querySelectorAll('.chips input:checked')].map((c) => c.value);
      const extra = w.querySelector('input[data-role="extra"]').value.split(',').map((s) => s.trim()).filter(Boolean);
      values[name] = [...new Set([...picked, ...extra])];
    } else if (type === FT.CHECKBOX || type === FT.USER || type === FT.ATTACHMENT) {
      values[name] = w.querySelector('input[type="checkbox"]').checked;
      if (type === FT.ATTACHMENT && values[name]) screenshot = true;
    } else {
      const el = w.querySelector('input, textarea, select');
      values[name] = el.value;
    }
  }
  return { values, screenshot };
}

$('btn-clip').addEventListener('click', async () => {
  const btn = $('btn-clip');
  const st = $('clip-status');
  if (!tab) return status(st, 'No active tab.', 'err');
  btn.disabled = true;
  status(st, 'Clipping…');
  try {
    const d = currentDest();
    let payload;
    if (d?.type === 'base' && d.baseMode === 'columns') {
      if (!columns || columns.destId !== d.id) throw new Error('Columns are still loading…');
      const { values, screenshot } = readColumns();
      payload = { tabId: tab.id, destId: d.id, title: page.title, selection: page.selection, screenshot, columnValues: values };
    } else {
      payload = {
        tabId: tab.id,
        destId: $('dest-select').value,
        title: $('f-title').value.trim(),
        selection: $('f-selection').value.trim(),
        note: $('f-note').value.trim(),
        tags: $('f-tags').value,
        screenshot: $('f-shot').checked,
      };
    }
    const res = await send('clip', payload);
    st.className = 'status ok';
    st.textContent = `✓ Clipped to ${res.destName}. `;
    const a = document.createElement('a');
    a.href = res.url; a.target = '_blank'; a.textContent = 'Open';
    st.append(a);
    if (res.warnings?.length) {
      const w = document.createElement('div');
      w.className = 'muted'; w.textContent = res.warnings.join(' ');
      st.append(w);
    } else {
      setTimeout(() => window.close(), 1800);
    }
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
      box.append(choice('baseMode', 'clip', '➕ Add clip columns: adds URL, Content, Note, Tags, Clipped at, Clipped by, Source, Attachments', false));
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
    const dest = await send('addDestination', { resolved, choice: { name: $('add-name').value.trim(), target, tableId, baseMode } });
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
    await refresh();
    if (state?.signedIn) await prefill();
  } catch (e) {
    document.body.append(Object.assign(document.createElement('p'), { className: 'status err', textContent: e.message }));
  }
})();
