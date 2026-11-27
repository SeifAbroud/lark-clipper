// Lark OAuth (user_access_token) using PKCE + a tiny proxy that holds the app secret.
import { CONFIG, REGIONS } from '../config.js';
import { getSettings, isComplete, cleanUrl } from './settings.js';

const KEY = 'auth';

export class NotSignedInError extends Error {
  constructor(msg = 'Please sign in to Lark from the Lark Clipper popup.') { super(msg); this.name = 'NotSignedInError'; }
}
class ProxyError extends Error {}

function b64url(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
const randomString = (n = 32) => b64url(crypto.getRandomValues(new Uint8Array(n)));
const sha256 = async (str) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str)));

export async function getAuth() {
  return (await chrome.storage.local.get(KEY))[KEY] || null;
}
async function setAuth(a) {
  if (a) await chrome.storage.local.set({ [KEY]: a });
  else await chrome.storage.local.remove(KEY);
}

/**
 * Exchange a code / refresh token for tokens.
 * server mode → the org's auth server adds the secret; direct mode → call Lark with the locally stored secret.
 */
async function exchange(kind, body) {
  const s = await getSettings();
  if (!isComplete(s)) throw new NotSignedInError('Connect Lark Clipper to your organization first (open the popup).');
  let res;
  if (s.mode === 'server') {
    res = await fetch(cleanUrl(s.serverUrl) + (kind === 'code' ? '/token' : '/refresh'), {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
  } else {
    const r = REGIONS[s.region] || REGIONS.lark;
    res = await fetch(r.openApi + '/open-apis/authen/v2/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({
        grant_type: kind === 'code' ? 'authorization_code' : 'refresh_token',
        client_id: s.appId, client_secret: s.appSecret, ...body,
      }),
    });
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok || (json.code && json.code !== 0) || !json.access_token) {
    throw new ProxyError(json.error_description || json.msg || json.error || `Sign-in failed (HTTP ${res.status})`);
  }
  return json;
}

function toAuth(t, prev) {
  const now = Date.now();
  return {
    access_token: t.access_token,
    refresh_token: t.refresh_token || prev?.refresh_token || null,
    expires_at: now + (t.expires_in || 7200) * 1000,
    refresh_expires_at: t.refresh_token_expires_in ? now + t.refresh_token_expires_in * 1000 : prev?.refresh_expires_at || null,
    scope: t.scope || prev?.scope || '',
    user: prev?.user || null,
  };
}

async function fetchUser(token, region) {
  const r = await fetch(region.openApi + '/open-apis/authen/v1/user_info', { headers: { Authorization: `Bearer ${token}` } });
  const j = await r.json();
  if (j.code !== 0) throw new Error(j.msg || 'Could not load your Lark profile');
  return { name: j.data.name || j.data.en_name || 'Me', open_id: j.data.open_id, avatar: j.data.avatar_url || j.data.avatar_thumb, tenant_key: j.data.tenant_key };
}

export async function login() {
  const s = await getSettings();
  if (!isComplete(s)) throw new Error('Connect Lark Clipper to your organization first.');
  const region = REGIONS[s.region] || REGIONS.lark;
  const redirectUri = chrome.identity.getRedirectURL(); // https://<extension-id>.chromiumapp.org/
  const verifier = randomString(48);
  const challenge = b64url(await sha256(verifier));
  const state = randomString(16);

  const url = new URL(region.accounts + '/open-apis/authen/v1/authorize');
  url.search = new URLSearchParams({
    client_id: s.appId,
    redirect_uri: redirectUri,
    scope: CONFIG.SCOPES.join(' '),
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  }).toString();

  const finalUrl = await chrome.identity.launchWebAuthFlow({ url: url.toString(), interactive: true });
  const back = new URL(finalUrl);
  const err = back.searchParams.get('error');
  if (err) throw new Error(err === 'access_denied' ? 'Sign-in was cancelled.' : `Lark sign-in error: ${err}`);
  if (back.searchParams.get('state') !== state) throw new Error('Sign-in check failed (state mismatch). Please try again.');
  const code = back.searchParams.get('code');
  if (!code) throw new Error('Lark did not return an authorization code.');

  let tokens;
  try {
    tokens = await exchange('code', { code, code_verifier: verifier, redirect_uri: redirectUri });
  } catch (e) {
    throw new Error(friendlySignInError(e.message));
  }
  const auth = toAuth(tokens);
  await setAuth(auth);
  try { auth.user = await fetchUser(auth.access_token, region); await setAuth(auth); } catch { /* profile is optional */ }
  return auth;
}

function friendlySignInError(msg) {
  if (/not allowed by the auth/i.test(msg)) return 'Your organization’s Lark Clipper server doesn’t allow this extension yet. Ask your admin to add the extension ID to ALLOWED_EXTENSION_IDS.';
  if (/secret|client|app_id|invalid_client/i.test(msg)) return `The App ID / App Secret were rejected by Lark (${msg}). Check them in Settings.`;
  if (/redirect/i.test(msg)) return `Redirect URL problem (${msg}). The admin must add this extension’s Redirect URL to the Lark app’s Security Settings.`;
  return msg;
}

export async function logout() {
  await setAuth(null);
}

let refreshing = null;
export function forceRefresh() {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    const a = await getAuth();
    if (!a?.refresh_token) { await setAuth(null); throw new NotSignedInError(); }
    try {
      const t = await exchange('refresh', { refresh_token: a.refresh_token });
      const next = toAuth(t, a);
      await setAuth(next);
      return next.access_token;
    } catch (e) {
      if (e instanceof ProxyError) { // refresh token rejected → must sign in again
        await setAuth(null);
        throw new NotSignedInError('Your Lark session expired — please sign in again.');
      }
      throw e; // network hiccup: keep tokens, surface the error
    }
  })().finally(() => { refreshing = null; });
  return refreshing;
}

export async function getAccessToken() {
  const a = await getAuth();
  if (!a) throw new NotSignedInError();
  if (a.expires_at - 120000 > Date.now()) return a.access_token;
  return forceRefresh();
}
