// Lark Clipper — background service worker: context menus, shortcuts, and all Lark calls.
import { CONFIG } from './config.js';
import { login, logout, getAuth, NotSignedInError } from './lib/auth.js';
import { getSettings, saveSettings, clearSettings, isComplete, publicView } from './lib/settings.js';
import { performClip } from './lib/clip.js';
import { resolveLink, buildDestination, listBaseFields, ensureBaseFields } from './lib/destinations.js';
import { parseTags, ALL_CLIP_FIELDS, DEFAULT_CLIP_FIELDS } from './lib/format.js';
import { editableFields, FT, clipSources, draftDefaults, firstEmptyTextField, valueFromText } from './lib/columns.js';
import { getDraft, saveDraft, clearDraft, newDraft, blobToDataUrl } from './lib/draft.js';
import * as store from './lib/storage.js';

const TYPE_ICON = { doc: '📄', base: '🗂', board: '🧩' };
const notifLinks = new Map();

// ── Context menus (includes a radio list to switch destination) ──

let menuQueue = Promise.resolve();
function rebuildMenus() {
  menuQueue = menuQueue.then(buildMenus).catch((e) => console.warn('menu build failed', e));
  return menuQueue;
}
const mk = (props) => new Promise((r) => chrome.contextMenus.create(props, () => { void chrome.runtime.lastError; r(); }));

// Columns of form-mode Bases, cached briefly so menus build fast.
const fieldsCache = new Map(); // destId → { fields, at }
async function getFields(dest, maxAgeMs = 60000) {
  const c = fieldsCache.get(dest.id);
  if (c && Date.now() - c.at < maxAgeMs) return c.fields;
  const fields = await listBaseFields(dest.appToken, dest.tableId);
  fieldsCache.set(dest.id, { fields, at: Date.now() });
  return fields;
}
const isFormBase = (d) => d?.type === 'base' && d.baseMode === 'columns';

async function buildMenus() {
  await chrome.contextMenus.removeAll();
  const { destinations, activeId } = await store.getState();
  const all = ['page', 'selection', 'image', 'link'];
  const active = destinations.find((d) => d.id === activeId) || destinations[0];
  await mk({ id: 'root', title: active ? `Clip to Lark → ${active.name}` : 'Lark Clipper', contexts: all });

  let formItems = false;
  if (isFormBase(active)) {
    try {
      const fields = editableFields(await getFields(active));
      const textish = fields.filter((f) => [FT.TEXT, FT.NUMBER, FT.PHONE, FT.URL, FT.MULTI, FT.SELECT].includes(f.type));
      const linkish = fields.filter((f) => [FT.URL, FT.TEXT].includes(f.type));
      const attach = fields.filter((f) => f.type === FT.ATTACHMENT);
      const group = async (id, title, contexts, list, kind) => {
        if (!list.length) return;
        await mk({ id, parentId: 'root', title, contexts });
        for (const f of list) await mk({ id: `add|${kind}|${f.field_name}`, parentId: id, title: `${f.is_primary ? '★ ' : ''}${f.field_name}`, contexts });
      };
      await group('grp-sel', 'Add selection to…', ['selection'], textish, 'sel');
      await group('grp-img', 'Add image to…', ['image'], attach, 'img');
      await group('grp-link', 'Add link to…', ['link'], linkish, 'link');
      await group('grp-page', 'Add page link to…', ['page'], linkish.filter((f) => f.type === FT.URL), 'page');
      await group('grp-shot', 'Add screenshot to…', ['page'], attach, 'shot');
      await mk({ id: 'open-form', parentId: 'root', title: 'Open form (side panel)', contexts: all });
      await mk({ id: 'send-draft', parentId: 'root', title: 'Send draft to Lark', contexts: all });
      await mk({ id: 'clip-selection', parentId: 'root', title: 'Quick clip selection (send now)', contexts: ['selection'] });
      formItems = true;
    } catch (e) {
      console.warn('Could not load columns for menu', e);
    }
  }
  if (!formItems) {
    await mk({ id: 'clip-selection', parentId: 'root', title: 'Clip selection', contexts: ['selection'] });
    await mk({ id: 'clip-image', parentId: 'root', title: 'Clip image', contexts: ['image'] });
    await mk({ id: 'clip-link', parentId: 'root', title: 'Clip link', contexts: ['link'] });
    await mk({ id: 'clip-page', parentId: 'root', title: 'Clip page', contexts: ['page'] });
    await mk({ id: 'clip-page-shot', parentId: 'root', title: 'Clip page + screenshot', contexts: ['page'] });
  }
  await mk({ id: 'sep', parentId: 'root', type: 'separator', contexts: all });
  if (!destinations.length) {
    await mk({ id: 'add-dest', parentId: 'root', title: 'Add a destination…', contexts: all });
    return;
  }
  for (const d of destinations) {
    await mk({ id: `dest:${d.id}`, parentId: 'root', type: 'radio', checked: d.id === active?.id, title: `${TYPE_ICON[d.type] || ''} ${d.name}`, contexts: all });
  }
  await mk({ id: 'manage', parentId: 'root', title: 'Manage destinations…', contexts: all });
}

chrome.runtime.onInstalled.addListener(rebuildMenus);
chrome.runtime.onStartup.addListener(rebuildMenus);
store.onChange(rebuildMenus);

// Must be called synchronously inside the click/shortcut handler (user gesture).
function openSidePanel(tab) {
  try { chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {}); } catch { /* older Chrome */ }
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const id = String(info.menuItemId);
  if (id.startsWith('add|') || id === 'open-form') openSidePanel(tab);
  if (id.startsWith('dest:')) return store.setActive(id.slice(5));
  if (id === 'add-dest' || id === 'manage') return openPopup('manage');
  if (id === 'open-form') return;
  if (id === 'send-draft') return sendDraftFromMenu();
  if (id.startsWith('add|')) {
    const [, kind, ...rest] = id.split('|');
    return addToDraftSafe(tab, kind, rest.join('|'), info);
  }
  const kinds = { 'clip-selection': 'selection', 'clip-image': 'image', 'clip-link': 'link', 'clip-page': 'page', 'clip-page-shot': 'page' };
  if (kinds[id]) quickClip(tab, { kind: kinds[id], info, screenshot: id === 'clip-page-shot' });
});

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== 'quick-clip') return;
  const active = await store.getActive();
  if (isFormBase(active) && tab) {
    // Form mode: put the selection into the next empty text column and show the form.
    openSidePanel(tab);
    return addToDraftSafe(tab, 'next', null, {});
  }
  tab = tab || (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  if (tab) quickClip(tab, { kind: 'auto', info: {} });
});

async function openPopup(hash = '') {
  try { await chrome.action.openPopup(); } catch {
    chrome.tabs.create({ url: chrome.runtime.getURL(`popup/popup.html${hash ? '#' + hash : ''}`) });
  }
}

// ── Page helpers ──

function collectPageInfo() {
  const meta = (n) => document.querySelector(`meta[property="${n}"],meta[name="${n}"]`)?.content || '';
  return {
    title: meta('og:title') || document.title || '',
    url: location.href,
    selection: String(window.getSelection?.() || ''),
    description: meta('og:description') || meta('description'),
  };
}

async function getPageInfo(tab) {
  try {
    const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: collectPageInfo });
    return res?.result || {};
  } catch {
    return { title: tab.title, url: tab.url, selection: '' }; // chrome:// pages, Web Store, PDFs…
  }
}

async function dataUrlToBlob(dataUrl) { return (await fetch(dataUrl)).blob(); }

async function screenshot(windowId) {
  const dataUrl = await chrome.tabs.captureVisibleTab(windowId, { format: 'jpeg', quality: 85 });
  return { blob: await dataUrlToBlob(dataUrl), name: `screenshot-${Date.now()}.jpg` };
}

async function fetchImage(src) {
  const res = await fetch(src);
  if (!res.ok) throw new Error(`Couldn’t download the image (HTTP ${res.status})`);
  const blob = await res.blob();
  const ext = (blob.type.split('/')[1] || 'png').replace('jpeg', 'jpg').replace(/\+.*/, '');
  let name = 'image';
  try { name = decodeURIComponent(new URL(src).pathname.split('/').pop() || 'image').replace(/\.[a-z0-9]+$/i, '') || 'image'; } catch {}
  return { blob, name: `${name.slice(0, 60)}.${ext}` };
}

// ── Clipping ──

async function buildClip(tab, { kind, info = {}, title, selection, note, tags, screenshot: withShot }) {
  const page = await getPageInfo(tab);
  if (kind === 'auto') kind = page.selection ? 'selection' : 'page';
  const clip = {
    kind,
    title: title ?? (page.title || tab.title || tab.url),
    url: page.url || tab.url,
    selection: selection ?? (kind === 'selection' ? (page.selection || info.selectionText || '') : kind === 'page' ? (page.selection || page.description || '') : ''),
    note: note || '',
    tags: tags || [],
    images: [],
    at: new Date(),
  };
  if (kind === 'link') { clip.linkUrl = info.linkUrl; clip.linkText = info.selectionText || ''; }
  if (kind === 'image' && info.srcUrl) {
    clip.imageUrl = info.srcUrl;
    clip.images.push(await fetchImage(info.srcUrl));
  }
  if (withShot) clip.images.push(await screenshot(tab.windowId));
  return clip;
}

async function runClip(dest, clip, opts = {}) {
  const auth = await getAuth();
  if (!auth) throw new NotSignedInError();
  const { warnings, dest: updated } = await performClip(dest, clip, auth.user, opts);
  if (updated !== dest) await store.updateDestination(updated);
  return { warnings, url: dest.url, destName: dest.name };
}

async function setBadge(text, color) {
  await chrome.action.setBadgeText({ text });
  if (color) await chrome.action.setBadgeBackgroundColor({ color });
  if (text) setTimeout(() => chrome.action.setBadgeText({ text: '' }), 4000);
}

function notify(title, message, url) {
  const id = `n${Date.now()}`;
  if (url) notifLinks.set(id, url);
  chrome.notifications.create(id, { type: 'basic', iconUrl: 'icons/icon128.png', title, message: message.slice(0, 250) });
}
chrome.notifications.onClicked.addListener((id) => {
  const url = notifLinks.get(id);
  if (url) chrome.tabs.create({ url });
  chrome.notifications.clear(id);
});

async function quickClip(tab, opts) {
  const dest = await store.getActive();
  if (!dest) { notify('Lark Clipper', 'Add a destination first — paste a Lark doc, Base or whiteboard link.'); return openPopup('manage'); }
  try {
    await setBadge('…', '#3370FF');
    const clip = await buildClip(tab, opts);
    const res = await runClip(dest, clip);
    await setBadge('✓', '#2EA121');
    notify(`Clipped to ${dest.name}`, res.warnings.length ? res.warnings.join(' ') : clip.title, dest.url);
  } catch (e) {
    await setBadge('!', '#D83931');
    notify('Clip failed', e.message, e instanceof NotSignedInError ? null : dest.url);
    if (e instanceof NotSignedInError) openPopup();
  }
}

// ── Drafts (Base form mode): collect several pieces, then send one record ──

async function startDraft(dest, tab) {
  const page = await getPageInfo(tab);
  const auth = await getAuth();
  const d = newDraft({ title: page.title || tab.title, url: page.url || tab.url });
  const fields = await getFields(dest);
  d.values = draftDefaults(fields, dest.mapping || {}, clipSources({ title: d.page.title, url: d.page.url, at: new Date() }, auth?.user));
  return d;
}

/** kind: sel | img | link | page | shot | next */
async function addToDraft(tab, kind, fieldName, info) {
  const dest = await store.getActive();
  if (!isFormBase(dest)) throw new Error('Pick a Base in form mode first.');
  if (!(await getAuth())) throw new NotSignedInError();
  const fields = editableFields(await getFields(dest, 15000));
  const d = (await getDraft(dest.id)) || (await startDraft(dest, tab));

  if (kind === 'img' || kind === 'shot') {
    const img = kind === 'img' ? await fetchImage(info.srcUrl) : await screenshot(tab.windowId);
    d.images.push({ id: crypto.randomUUID(), field: fieldName, name: img.name, dataUrl: await blobToDataUrl(img.blob) });
    await saveDraft(dest.id, d);
    return `Image added to “${fieldName}”`;
  }

  let text = '';
  if (kind === 'sel' || kind === 'next') {
    const page = await getPageInfo(tab);
    text = (page.selection || info.selectionText || '').trim();
    if (!text) { await saveDraft(dest.id, d); return 'Form opened — select text on the page to add it.'; }
  }
  if (kind === 'link') text = info.linkUrl || '';
  if (kind === 'page') text = tab.url || '';

  let field = fields.find((f) => f.field_name === fieldName);
  if (kind === 'next') field = firstEmptyTextField(fields, d.values) || fields.find((f) => f.type === FT.TEXT);
  if (!field) throw new Error('That column no longer exists — reopen the menu.');
  d.values[field.field_name] = valueFromText(field, text, d.values[field.field_name]);
  await saveDraft(dest.id, d);
  return `Added to “${field.field_name}”`;
}

async function addToDraftSafe(tab, kind, fieldName, info) {
  try {
    const msg = await addToDraft(tab, kind, fieldName, info);
    await setBadge('+', '#3370FF');
    return msg;
  } catch (e) {
    await setBadge('!', '#D83931');
    notify('Couldn’t add to the draft', e.message);
  }
}

async function sendDraft(destId) {
  const { destinations } = await store.getState();
  const dest = destinations.find((d) => d.id === destId);
  if (!dest) throw new Error('Destination not found.');
  const d = await getDraft(destId);
  if (!d) throw new Error('The draft is empty.');
  const attachments = [];
  for (const img of d.images || []) attachments.push({ field: img.field, name: img.name, blob: await (await fetch(img.dataUrl)).blob() });
  const values = { ...d.values };
  for (const a of attachments) values[a.field] = true; // lets the form learn "this column gets images"
  const clip = { kind: 'page', title: d.page.title, url: d.page.url, selection: '', images: [], at: new Date() };
  const res = await runClip(dest, clip, { columnValues: values, attachments });
  await clearDraft(destId);
  return res;
}

async function sendDraftFromMenu() {
  const dest = await store.getActive();
  try {
    const res = await sendDraft(dest.id);
    await setBadge('✓', '#2EA121');
    notify(`Sent to ${dest.name}`, res.warnings.length ? res.warnings.join(' ') : 'Record added.', dest.url);
  } catch (e) {
    await setBadge('!', '#D83931');
    notify('Couldn’t send the draft', e.message);
  }
}

// ── Messages from the popup ──

const handlers = {
  async getState() {
    const auth = await getAuth();
    const s = await store.getState();
    const settings = await getSettings();
    return {
      configured: isComplete(settings),
      settings: publicView(settings),
      signedIn: !!auth,
      user: auth?.user || null,
      redirectUri: chrome.identity.getRedirectURL(),
      extensionId: chrome.runtime.id,
      guideUrl: CONFIG.GUIDE_URL,
      scopes: CONFIG.SCOPES,
      ...s,
    };
  },
  async saveSettings(input) {
    const prev = await getSettings();
    // Keep the stored secret if the user left the field blank while editing.
    if (input.mode === 'direct' && !input.appSecret && prev?.mode === 'direct' && prev.appId === input.appId) input.appSecret = prev.appSecret;
    const next = await saveSettings(input);
    const changed = !prev || prev.mode !== next.mode || prev.appId !== next.appId || prev.serverUrl !== next.serverUrl || prev.region !== next.region;
    if (changed) await logout(); // tokens belong to the old app
    return publicView(next);
  },
  async disconnect() { await logout(); await clearSettings(); return true; },
  async login() { const a = await login(); return a.user; },
  async logout() { await logout(); return true; },
  async resolveLink({ link }) { return resolveLink(link); },
  async addDestination({ resolved, choice }) {
    const dest = await buildDestination(resolved, choice);
    await store.addDestination(dest);
    return dest;
  },
  async removeDestination({ id }) { return store.removeDestination(id); },
  async renameDestination({ id, name }) { return store.renameDestination(id, name); },
  async setActive({ id }) { return store.setActive(id); },
  async pageInfo({ tabId }) { return getPageInfo(await chrome.tabs.get(tabId)); },
  async clip({ tabId, destId, title, selection, note, tags, screenshot, columnValues }) {
    const { destinations } = await store.getState();
    const dest = destinations.find((d) => d.id === destId);
    if (!dest) throw new Error('Pick a destination first.');
    await store.setActive(dest.id);
    const tab = await chrome.tabs.get(tabId);
    const clip = await buildClip(tab, { kind: selection ? 'selection' : 'page', title, selection, note, tags: parseTags(tags), screenshot });
    return runClip(dest, clip, { columnValues });
  },
  async setBaseMode({ id, mode }) {
    const { destinations } = await store.getState();
    const d = destinations.find((x) => x.id === id);
    if (!d || d.type !== 'base') throw new Error('Not a Base destination.');
    const next = { ...d, baseMode: mode === 'columns' ? 'columns' : 'clip' };
    if (next.baseMode === 'columns') next.mapping = d.mapping || {};
    else if (!d.fieldMap) {
      next.clipFields = d.clipFields || DEFAULT_CLIP_FIELDS;
      next.fieldMap = await ensureBaseFields(d.appToken, d.tableId, next.clipFields);
    }
    await store.updateDestination(next);
    return next;
  },
  async sendDraft({ destId }) { return sendDraft(destId); },
  /** Choose which clip columns a "clip columns" Base uses. Missing ones are created; unticked ones are just no longer filled. */
  async setClipFields({ id, keys }) {
    const { destinations } = await store.getState();
    const d = destinations.find((x) => x.id === id);
    if (!d || d.type !== 'base') throw new Error('Not a Base destination.');
    const clipFields = (keys || []).filter((k) => ALL_CLIP_FIELDS.includes(k));
    const next = { ...d, clipFields, fieldMap: await ensureBaseFields(d.appToken, d.tableId, clipFields) };
    await store.updateDestination(next);
    return next;
  },
  async draftAdd({ tabId, kind, field }) {
    const tab = await chrome.tabs.get(tabId);
    return addToDraft(tab, kind, field, {});
  },
  /** Columns of a "use this table's columns" Base destination, for the popup form. */
  async baseColumns({ destId }) {
    const { destinations } = await store.getState();
    const dest = destinations.find((d) => d.id === destId);
    if (!dest || dest.type !== 'base') throw new Error('Not a Base destination.');
    const auth = await getAuth();
    const fields = await getFields(dest, 10000);
    return { fields, mapping: dest.mapping || {}, user: auth?.user || null };
  },
};

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  const h = handlers[msg?.type];
  if (!h) return false;
  Promise.resolve()
    .then(() => h(msg.payload || {}))
    .then((data) => sendResponse({ ok: true, data }))
    .catch((e) => sendResponse({ ok: false, error: e.message || String(e), notSignedIn: e instanceof NotSignedInError }));
  return true; // async response
});

// Open the setup screen right after install.
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason === 'install' && !isComplete(await getSettings())) {
    chrome.tabs.create({ url: chrome.runtime.getURL('popup/popup.html#setup') });
  }
});
