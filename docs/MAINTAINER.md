# Maintainer guide (publishing Lark Clipper)

## 0. Replace the placeholders
Search the repo for these and replace them:
- `SeifAbroud`: your GitHub username or org (README, `docs/ADMIN_SETUP.md`, `extension/config.js` → `GUIDE_URL`)
- `OFFICIAL_EXTENSION_ID`: the Chrome Web Store ID, once you have it (README, `docs/ADMIN_SETUP.md`, `worker/wrangler.toml`)

```bash
grep -rn "OFFICIAL_EXTENSION_ID" --exclude-dir=.git .
```

## Extension ID (fixed)
`manifest.json` contains a public `"key"`, so every copy of Lark Clipper (unpacked, GitHub release or Web Store) has the same ID: **`oojdaheifjhjhgdemdagaedggocickin`**. The matching private key (`key.pem`) is **not** in this repo; keep it safe.

When you first upload to the Chrome Web Store, put `key.pem` at the root of the zip so the store keeps this ID. Remove `"key"` from the manifest in that upload if the dashboard asks you to.

## 1. Publish to the Chrome Web Store
1. Zip the **contents** of `extension/` (manifest at the zip root), or push a tag and let the GitHub Action build it (see below).
2. Go to https://chrome.google.com/webstore/devconsole. A one-time $5 developer registration applies.
3. Store listing: screenshots (1280×800), the 128px icon, a short description, and category **Productivity**.
4. Privacy tab:
   - Single purpose: "Save web content the user chooses into the user's Lark/Feishu workspace."
   - Permission justifications:
     - `<all_urls>` / `scripting`: read the selection and title of the page the user clips, and download the image they right-click
     - `identity`: Lark sign-in
     - `contextMenus`: right-click menu
     - `notifications`: clip confirmations
     - `storage`: settings, destinations and sign-in token
   - Data collected: *Authentication information* and *Website content*, used only to provide the feature and sent only to Lark/Feishu.
   - Privacy policy URL: link to `PRIVACY.md` on GitHub.
5. Visibility: **Public**. Submit for review, which usually takes a few days. Broad host permissions can make it take longer.
6. Once the listing is live, replace `OFFICIAL_EXTENSION_ID` (the store link in the README and admin guide) with the ID above and push.


## 2. Releases
Bump `"version"` in `extension/manifest.json`, add an entry to `CHANGELOG.md`, and push to `main`. The **Release** workflow runs the tests, creates the `vX.Y.Z` tag and a GitHub Release, and attaches `lark-clipper-vX.Y.Z.zip`. You can upload the same zip to the Chrome Web Store. You can also start it by hand: **Actions → Release → Run workflow**.

## 3. Private pre-connected team build (optional)
Set `DEFAULT_SERVER_URL` in `extension/config.js` to your org's worker. Teammates then just click **Sign in**, with nothing to paste. Don't publish that build publicly.

## 4. Going fully one-click later (Lark App Directory)
If you or a company register as a Lark **ISV**, you can create a *store app* and list it in the Lark App Directory. Each organization's admin then installs it in one click, with no app creation and no server per org. Changes needed:
- Run one central worker with the store app's ID and secret.
- Set `DEFAULT_SERVER_URL` to it in the public build. Keep the setup screen for orgs that prefer their own app.
