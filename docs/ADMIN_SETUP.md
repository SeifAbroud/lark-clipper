# Admin setup (about 10 minutes, once per organization)

You'll create a **Lark app** for your organization, deploy a tiny **auth server** with one click, and share its URL with your team.

**You need:**
- A Lark or Feishu account that can create apps (usually an admin or developer). Free plans and personal editions can't create custom apps.
- A free Cloudflare account.
- Lark Clipper installed. Its popup shows the exact values you'll copy below.

---

## Step 1: Create the Lark app

1. Open the Developer Console: **Lark** → https://open.larksuite.com/app · **Feishu** → https://open.feishu.cn/app
2. Click **Create Custom App**. Name it **Lark Clipper**, add a short description, and upload [this icon](../extension/icons/icon128.png).
3. Open **Credentials & Basic Info** and copy the **App ID** (`cli_…`) and **App Secret**. You'll need both in step 2.

### Permissions
Open **Permissions & Scopes** and add these **user-token** scopes:

| Scope | Why |
|---|---|
| `offline_access` | stay signed in |
| `docx:document` | read docs and append clips |
| `bitable:app` | add fields and records in Base |
| `board:whiteboard:node:read` | find free space on whiteboards |
| `board:whiteboard:node:create` | add cards to whiteboards |
| `wiki:wiki:readonly` | open wiki links |
| `docs:document.media:upload` | upload screenshots and images |

### Redirect URL
Open **Security Settings** → **Redirect URLs** and add:

```
https://oojdaheifjhjhgdemdagaedggocickin.chromiumapp.org/
```

You can also copy it from the extension: Lark Clipper → *Setting this up for your organization?*

### Release
Open **Version Management & Release** → **Create a version**. Set **Availability** to all members (or the teams who'll use it) and submit. A Lark admin approves it in the Admin Console (*App Review*). If you're the admin, approve it yourself.

---

## Step 2: Deploy the auth server (one click)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/SeifAbroud/lark-clipper/tree/main/worker)

1. Click the button and sign in to Cloudflare (it's free).
2. When it asks for settings, fill in:
   - `LARK_APP_ID`: your App ID (`cli_…`)
   - `LARK_REGION`: `lark` for larksuite.com, or `feishu` for feishu.cn
   - `ORG_NAME`: optional, shown to your team
   - `ALLOWED_EXTENSION_IDS`: leave the default
   - `LARK_APP_SECRET`: your App Secret, which is stored encrypted
3. Click **Deploy**, then open the worker's URL (`https://lark-clipper-auth.<you>.workers.dev`).

The URL shows a status page. All checks should be ✅. If one isn't, the page tells you how to fix it.

<details>
<summary>Prefer the command line?</summary>

```bash
git clone https://github.com/SeifAbroud/lark-clipper && cd lark-clipper/worker
# edit wrangler.toml: LARK_APP_ID, LARK_REGION, ORG_NAME
npx wrangler login
npx wrangler secret put LARK_APP_SECRET
npx wrangler deploy
```
</details>

---

## Step 3: Share with your team

Send everyone this message:

> Install **Lark Clipper**: https://chromewebstore.google.com/detail/OFFICIAL_EXTENSION_ID
> Open it → **My team has a server URL** → paste `https://lark-clipper-auth.<you>.workers.dev` → **Sign in**.

Then test it yourself: connect, sign in, add a doc as a destination (⚙︎ → paste link), and clip something.

---

## Solo setup (no server)

For one person, you can skip the server:

1. Do **Step 1** above.
2. In Lark Clipper, choose **Just me** → pick **Lark** or **Feishu** → paste the App ID and App Secret → **Connect** → **Sign in**.

The App Secret is kept only in your browser's local storage. Don't share it with your team; set up a server for them instead.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| Lark sign-in page says the redirect URL is invalid | Step 1 → Security Settings: the redirect URL must match exactly, including the trailing `/`. |
| "Doesn't allow this copy of the extension" | You're using a different build, such as one loaded unpacked. Add its ID (shown in the popup) to `ALLOWED_EXTENSION_IDS`, comma-separated. |
| "missing an API permission" (99991672) | Add the scope **and release a new app version**. Scopes only take effect after a release. |
| "You haven't granted a permission" (99991679) | After adding scopes, people must sign out and sign in again. |
| "You don't have edit access…" | The person clipping needs edit rights on that doc, Base or whiteboard. |
| "server_not_configured" | Open the worker URL; its status page shows what's missing. |
| Variables disappear after a redeploy | Put `LARK_APP_ID` etc. in `wrangler.toml` (or the Deploy form) and keep the secret as a **secret**. |
