// How this browser connects to Lark/Feishu.
//   server mode: { mode:'server', serverUrl, appId, region }   ← teams (secret stays on the org's auth server)
//   direct mode: { mode:'direct', appId, appSecret, region }    ← one person, no server (secret kept in this browser)
import { CONFIG, REGIONS } from '../config.js';

const KEY = 'settings';

export const cleanUrl = (u) => String(u || '').trim().replace(/\/+$/, '');

export async function fetchServerConfig(serverUrl) {
  const url = cleanUrl(serverUrl);
  if (!/^https:\/\//i.test(url)) throw new Error('The server URL must start with https://');
  let res;
  try { res = await fetch(url + '/config', { cache: 'no-store' }); } catch { throw new Error('Couldn’t reach that server. Check the URL.'); }
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.app_id) throw new Error(j.error_description || 'That URL isn’t a Lark Clipper server (no /config). Check the URL with your admin.');
  if (!j.secret_configured) throw new Error('The server is missing its App Secret — ask your admin to set LARK_APP_SECRET.');
  if (j.extension_allowed === false) throw new Error(`This server doesn’t allow this copy of the extension. Ask your admin to add ${chrome.runtime.id} to ALLOWED_EXTENSION_IDS.`);
  return { appId: j.app_id, region: REGIONS[j.region] ? j.region : 'lark', orgName: j.org_name || '' };
}

export async function getSettings() {
  const s = (await chrome.storage.local.get(KEY))[KEY];
  if (s) return s;
  if (CONFIG.DEFAULT_SERVER_URL && CONFIG.DEFAULT_APP_ID) { // fully baked team build — no /config call needed
    return { mode: 'server', serverUrl: cleanUrl(CONFIG.DEFAULT_SERVER_URL), appId: CONFIG.DEFAULT_APP_ID, region: REGIONS[CONFIG.DEFAULT_REGION] ? CONFIG.DEFAULT_REGION : 'lark', orgName: '' };
  }
  if (CONFIG.DEFAULT_SERVER_URL) { // pre-connected team build
    try { return await saveSettings({ mode: 'server', serverUrl: CONFIG.DEFAULT_SERVER_URL }); } catch { /* offline: fall through */ }
  }
  return null;
}

export function isComplete(s) {
  if (!s) return false;
  if (s.mode === 'server') return !!(s.serverUrl && s.appId);
  if (s.mode === 'direct') return !!(s.appId && s.appSecret);
  return false;
}

/** Validate and store settings. Returns the stored object. */
export async function saveSettings(input) {
  let s;
  if (input.mode === 'server') {
    const cfg = await fetchServerConfig(input.serverUrl);
    s = { mode: 'server', serverUrl: cleanUrl(input.serverUrl), ...cfg };
  } else if (input.mode === 'direct') {
    const appId = String(input.appId || '').trim();
    const appSecret = String(input.appSecret || '').trim();
    if (!/^cli_[A-Za-z0-9]+$/.test(appId)) throw new Error('App ID should look like cli_a1b2c3…');
    if (appSecret.length < 16) throw new Error('Paste the full App Secret.');
    s = { mode: 'direct', appId, appSecret, region: REGIONS[input.region] ? input.region : 'lark' };
  } else {
    throw new Error('Choose how to connect.');
  }
  await chrome.storage.local.set({ [KEY]: s });
  return s;
}

export async function clearSettings() {
  await chrome.storage.local.remove(KEY);
}

export async function region() {
  const s = await getSettings();
  return REGIONS[s?.region] || REGIONS.lark;
}

/** Safe-to-display version (never sends the secret to the UI). */
export function publicView(s) {
  if (!s) return null;
  const { appSecret, ...rest } = s;
  return { ...rest, hasSecret: !!appSecret, regionName: (REGIONS[s.region] || REGIONS.lark).name };
}
