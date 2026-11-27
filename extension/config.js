// ─────────────────────────────────────────────────────────────
//  Lark Clipper — build-time defaults
//  Nothing here is secret. Each organization connects the extension
//  from the popup (Settings), so the public build needs no edits.
// ─────────────────────────────────────────────────────────────
export const CONFIG = {
  // Optional: pre-connect a private team build to your auth server, so teammates
  // don't have to paste anything. Leave '' for the public Chrome Web Store build.
  DEFAULT_SERVER_URL: '',
  // Optional, with DEFAULT_SERVER_URL: also bake in the App ID + platform so the
  // server's /config isn't needed (works with older auth servers).
  DEFAULT_APP_ID: '',
  DEFAULT_REGION: 'lark',

  // Shown to admins during setup. Point it at your GitHub repo's setup guide.
  GUIDE_URL: 'https://github.com/SeifAbroud/lark-clipper/blob/main/docs/ADMIN_SETUP.md',

  // User-token scopes requested at sign-in. Each must ALSO be enabled in the
  // Lark/Feishu app (Permissions & Scopes), or sign-in fails.
  SCOPES: [
    'offline_access',               // refresh token, so people stay signed in
    'docx:document',                // read doc blocks + append clips to docs
    'bitable:app',                  // read tables/fields, add fields + records in Base
    'board:whiteboard:node:read',   // find free space on a whiteboard
    'board:whiteboard:node:create', // add clip cards to whiteboards
    'wiki:wiki:readonly',           // resolve wiki links to the doc/Base behind them
    'docs:document.media:upload',   // upload screenshots/images into docs and Base
  ],
};

export const REGIONS = {
  lark: { name: 'Lark', openApi: 'https://open.larksuite.com', accounts: 'https://accounts.larksuite.com', console: 'https://open.larksuite.com/app' },
  feishu: { name: 'Feishu', openApi: 'https://open.feishu.cn', accounts: 'https://accounts.feishu.cn', console: 'https://open.feishu.cn/app' },
};
