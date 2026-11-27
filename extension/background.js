// Lark Clipper — background service worker: context menus, shortcuts, and all Lark calls.
import { CONFIG } from './config.js';
import { login, logout, getAuth, NotSignedInError } from './lib/auth.js';
import { getSettings, saveSettings, clearSettings, isComplete, publicView } from './lib/settings.js';
import { performClip } from './lib/clip.js';
import { resolveLink, buildDestination, listBaseFields, ensureBaseFields } from './lib/destinations.js';
import { parseTags } from './lib/format.js';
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

async function buildMenus() {
  await chrome.contextMenus.removeAll();
  const { destinations, activeId } = await store.getState();
  const all = ['page', 'selection', 'image', 'link'];
  const active = destinations.find((d) => d.id === activeId) || destinations[0];
  await mk({ id: 'root', title: active ? `Clip to Lark → ${active.name}` : 'Lark Clipper', contexts: all });
  await mk({ id: 'clip-selection', parentId: 'root', title: 'Clip selection', contexts: ['selection'] });
  await mk({ id: 'clip-image', parentId: 'root', title: 'Clip image', contexts: ['image'] });
  await mk({ id: 'clip-link', parentId: 'root', title: 'Clip link', contexts: ['link'] });
  await mk({ id: 'clip-page', parentId: 'root', title: 'Clip page', contexts: ['page'] });
  await mk({ id: 'clip-page-shot', parentId: 'root', title: 'Clip page + screenshot', contexts: ['page'] });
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

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const id = String(info.menuItemId);
  if (id.startsWith('dest:')) return store.setActive(id.slice(5));
  if (id === 'add-dest' || id === 'manage') return openPopup('manage');
  const kinds = { 'clip-selection': 'selection', 'clip-image': 'image', 'clip-link': 'link', 'clip-page': 'page', 'clip-page-shot': 'page' };
  if (kinds[id]) quickClip(tab, { kind: kinds[id], info, screenshot: id === 'clip-page-shot' });
});

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== 'quick-clip') return;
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
    else if (!d.fieldMap) next.fieldMap = await ensureBaseFields(d.appToken, d.tableId);
    await store.updateDestination(next);
    return next;
  },
  /** Columns of a "use this table's columns" Base destination, for the popup form. */
  async baseColumns({ destId }) {
    const { destinations } = await store.getState();
    const dest = destinations.find((d) => d.id === destId);
    if (!dest || dest.type !== 'base') throw new Error('Not a Base destination.');
    const auth = await getAuth();
    const fields = await listBaseFields(dest.appToken, dest.tableId);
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
