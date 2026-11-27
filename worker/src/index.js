// Lark Clipper auth server (Cloudflare Worker).
// Holds your Lark/Feishu App Secret so it never ships inside the extension.
//
//   GET  /          → setup/status page for the admin (what to share with the team)
//   GET  /config    → { app_id, region, org_name, secret_configured, extension_allowed }
//   POST /token     { code, code_verifier, redirect_uri } → user_access_token
//   POST /refresh   { refresh_token }                     → new tokens
//
// Settings (wrangler.toml [vars] or the Cloudflare dashboard):
//   LARK_APP_ID            cli_xxx
//   LARK_REGION            "lark" (larksuite.com) or "feishu" (feishu.cn)
//   ORG_NAME               optional, shown to your team in the extension
//   ALLOWED_EXTENSION_IDS  comma-separated Chrome extension IDs allowed to sign in
//   LARK_APP_SECRET        SECRET — `npx wrangler secret put LARK_APP_SECRET`

const OPEN_API = { lark: 'https://open.larksuite.com', feishu: 'https://open.feishu.cn' };

const regionOf = (env) => (env.LARK_REGION === 'feishu' ? 'feishu' : 'lark');
const allowedIds = (env) => String(env.ALLOWED_EXTENSION_IDS || '').split(',').map((s) => s.trim()).filter(Boolean);
const idAllowed = (id, env) => { const ids = allowedIds(env); return !!id && (!ids.length || ids.includes(id)); };
const appIdOk = (env) => /^cli_[A-Za-z0-9]+$/.test(env.LARK_APP_ID || '') && !/X{6}/.test(env.LARK_APP_ID);
const originId = (req) => (req.headers.get('Origin') || '').match(/^chrome-extension:\/\/([a-p]{32})$/)?.[1] || null;

function corsHeaders(req, env) {
  const id = originId(req);
  return id && idAllowed(id, env)
    ? { 'Access-Control-Allow-Origin': `chrome-extension://${id}`, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400', Vary: 'Origin' }
    : { Vary: 'Origin' };
}

function json(body, status, headers) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } });
}

function redirectAllowed(uri, env) {
  const m = String(uri || '').match(/^https:\/\/([a-p]{32})\.chromiumapp\.org\/?$/);
  return !!m && idAllowed(m[1], env);
}

async function callLark(payload, env) {
  const res = await fetch(`${OPEN_API[regionOf(env)]}/open-apis/authen/v2/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ client_id: env.LARK_APP_ID, client_secret: env.LARK_APP_SECRET, ...payload }),
  });
  const data = await res.json().catch(() => ({ error: 'bad_response', error_description: `Lark returned HTTP ${res.status}` }));
  return { status: res.ok && (data.code === 0 || data.code === undefined) && data.access_token ? 200 : 400, data };
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function setupPage(req, env) {
  const url = new URL(req.url).origin;
  const ids = allowedIds(env);
  const check = (ok, label, fix) => `<li class="${ok ? 'ok' : 'bad'}">${ok ? '✅' : '❌'} ${label}${ok ? '' : `<div class="fix">${fix}</div>`}</li>`;
  const region = regionOf(env);
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Lark Clipper server</title>
<style>body{font:15px/1.5 -apple-system,Segoe UI,Roboto,sans-serif;max-width:640px;margin:40px auto;padding:0 20px;color:#1f2329}
h1{font-size:22px}code,.url{font:13px ui-monospace,monospace;background:#f2f3f5;padding:2px 6px;border-radius:4px}
.url{display:block;padding:12px;font-size:15px;margin:8px 0;user-select:all;word-break:break-all}
ul{list-style:none;padding:0}li{margin:8px 0}.fix{color:#646a73;font-size:13px;margin-left:26px}.bad{color:#d83931}
.box{border:1px solid #dee0e3;border-radius:10px;padding:16px 20px;margin:20px 0}</style></head><body>
<h1>📎 Lark Clipper server${env.ORG_NAME ? ` · ${esc(env.ORG_NAME)}` : ''}</h1>
<div class="box"><strong>Share this URL with your team.</strong> They paste it in Lark Clipper → “My team has a server URL”:
<span class="url">${esc(url)}</span></div>
<div class="box"><strong>Status</strong><ul>
${check(appIdOk(env), `App ID set (<code>${esc(env.LARK_APP_ID || '—')}</code>) · platform: <code>${region === 'feishu' ? 'Feishu (feishu.cn)' : 'Lark (larksuite.com)'}</code>`, 'Set the LARK_APP_ID variable in Cloudflare → this Worker → Settings → Variables, then redeploy.')}
${check(!!env.LARK_APP_SECRET, 'App Secret set', 'Add a <b>secret</b> named LARK_APP_SECRET (Settings → Variables and Secrets), or run <code>npx wrangler secret put LARK_APP_SECRET</code>.')}
${check(ids.length > 0, `Allowed extension IDs: ${ids.length ? ids.map((i) => `<code>${esc(i)}</code>`).join(' ') : 'any'}`, 'Optional but recommended: set ALLOWED_EXTENSION_IDS to the Lark Clipper extension ID so only it can use this server.')}
</ul></div>
${ids.length ? `<div class="box"><strong>Redirect URL(s)</strong> to add in your Lark app → Security Settings:<br>${ids.map((i) => `<span class="url">https://${esc(i)}.chromiumapp.org/</span>`).join('')}</div>` : ''}
</body></html>`;
}

export default {
  async fetch(req, env) {
    const cors = corsHeaders(req, env);
    const { pathname } = new URL(req.url);

    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    if (req.method === 'GET' && pathname === '/') {
      return new Response(setupPage(req, env), { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
    }
    if (req.method === 'GET' && pathname === '/config') {
      if (!appIdOk(env)) return json({ error: 'server_not_configured', error_description: 'This server has no LARK_APP_ID yet — ask your admin to finish setup.' }, 500, { 'Access-Control-Allow-Origin': '*' });
      const id = originId(req);
      return json({
        app_id: env.LARK_APP_ID,
        region: regionOf(env),
        org_name: env.ORG_NAME || '',
        secret_configured: !!env.LARK_APP_SECRET,
        extension_allowed: id ? idAllowed(id, env) : null,
      }, 200, { 'Access-Control-Allow-Origin': '*' });
    }

    if (req.method !== 'POST') return json({ error: 'not_found' }, 404, cors);
    if (!appIdOk(env) || !env.LARK_APP_SECRET) return json({ error: 'server_not_configured', error_description: 'Set LARK_APP_ID and LARK_APP_SECRET on the worker.' }, 500, cors);

    let body;
    try { body = await req.json(); } catch { return json({ error: 'invalid_json' }, 400, cors); }

    if (pathname === '/token') {
      if (!body.code || !body.code_verifier) return json({ error: 'invalid_request', error_description: 'code and code_verifier are required' }, 400, cors);
      if (!redirectAllowed(body.redirect_uri, env)) return json({ error: 'invalid_redirect', error_description: 'This extension ID is not allowed by the auth server (ALLOWED_EXTENSION_IDS).' }, 403, cors);
      const r = await callLark({ grant_type: 'authorization_code', code: body.code, code_verifier: body.code_verifier, redirect_uri: body.redirect_uri }, env);
      return json(r.data, r.status, cors);
    }

    if (pathname === '/refresh') {
      if (!body.refresh_token) return json({ error: 'invalid_request', error_description: 'refresh_token is required' }, 400, cors);
      const r = await callLark({ grant_type: 'refresh_token', refresh_token: body.refresh_token }, env);
      return json(r.data, r.status, cors);
    }

    return json({ error: 'not_found' }, 404, cors);
  },
};
