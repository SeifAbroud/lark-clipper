// Minimal Lark Open API client using the signed-in user's token.
import { getAccessToken, forceRefresh } from './auth.js';
import { region } from './settings.js';

export class LarkError extends Error {
  constructor(message, code, status) { super(message); this.name = 'LarkError'; this.code = code; this.status = status; }
}

const HINTS = {
  99991672: 'The Lark app is missing an API permission. Enable it under Permissions & Scopes and release a new app version.',
  99991679: 'You haven’t granted a permission this needs. Sign out and sign in again to approve it.',
  99991663: 'Your Lark session is invalid. Please sign in again.',
  1770032: 'You don’t have edit access to this document.',
  1770002: 'Document not found — check the link.',
  91403: 'You don’t have edit access to this Base.',
  1254040: 'Base not found — check the link.',
  1254041: 'Table not found — it may have been deleted.',
  1254045: 'A clip field is missing from the table.',
  131006: 'You don’t have access to this wiki page.',
  2890003: 'Whiteboard not found.',
  2890005: 'You don’t have access to this whiteboard.',
};
const TOKEN_ERRORS = new Set([99991663, 99991668, 99991677, 20005]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function lark(path, { method = 'GET', query, body, form, retries = 3 } = {}, isRetryAfterRefresh = false) {
  const token = await getAccessToken();
  const url = new URL((await region()).openApi + path);
  for (const [k, v] of Object.entries(query || {})) if (v !== undefined && v !== null) url.searchParams.set(k, v);

  const headers = { Authorization: `Bearer ${token}` };
  let payload;
  if (form) payload = form;
  else if (body !== undefined) { headers['Content-Type'] = 'application/json; charset=utf-8'; payload = JSON.stringify(body); }

  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { method, headers, body: payload });
    let json;
    try { json = await res.json(); } catch { json = { code: -1, msg: `HTTP ${res.status}` }; }
    if (json.code === 0) return json.data ?? {};

    const rateLimited = res.status === 429 || json.code === 99991400 || json.code === 2890006;
    if (rateLimited && attempt < retries) { await sleep(600 * 2 ** attempt); continue; }

    if (TOKEN_ERRORS.has(json.code) && !isRetryAfterRefresh) {
      await forceRefresh();
      return lark(path, { method, query, body, form, retries }, true);
    }
    const hint = HINTS[json.code];
    throw new LarkError(hint ? `${hint} (Lark ${json.code})` : `${json.msg || 'Lark API error'} (Lark ${json.code})`, json.code, res.status);
  }
}

/** Upload a file into a doc or Base. Returns file_token. Max 20 MB. */
export async function uploadMedia(blob, fileName, parentType, parentNode, extra) {
  if (blob.size > 20 * 1024 * 1024) throw new Error(`${fileName} is larger than 20 MB`);
  const form = new FormData();
  form.append('file_name', fileName);
  form.append('parent_type', parentType);
  form.append('parent_node', parentNode);
  form.append('size', String(blob.size));
  if (extra) form.append('extra', JSON.stringify(extra));
  form.append('file', blob, fileName);
  const data = await lark('/open-apis/drive/v1/medias/upload_all', { method: 'POST', form });
  return data.file_token;
}

/** Fetch all pages of a paginated list endpoint. */
export async function listAll(path, query = {}, itemsKey = 'items', maxPages = 20) {
  const out = [];
  let page_token;
  for (let i = 0; i < maxPages; i++) {
    const d = await lark(path, { query: { ...query, page_token } });
    out.push(...(d[itemsKey] || []));
    if (!d.has_more || !d.page_token) break;
    page_token = d.page_token;
  }
  return out;
}
