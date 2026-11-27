# Maintainer guide (publishing Lark Clipper)

## 0. Replace the placeholders
Search the repo for these and replace them:
- `SeifAbroud`: your GitHub username or org (README, `docs/ADMIN_SETUP.md`, `extension/config.js` → `GUIDE_URL`)
- `OFFICIAL_EXTENSION_ID`: the Chrome Web Store ID, once you have it (README, `docs/ADMIN_SETUP.md`, `worker/wrangler.toml`)

```bash
grep -rn "SeifAbroud\|OFFICIAL_EXTENSION_ID" --exclude-dir=.git .
```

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
6. Once you have the store **ID**, replace `OFFICIAL_EXTENSION_ID` everywhere and push. New organizations deploying with the button then get the right `ALLOWED_EXTENSION_IDS` automatically.

> **Your own org's existing server:** add the store ID to its `ALLOWED_EXTENSION_IDS` (keep your dev ID too). Also add `https://<STORE_ID>.chromiumapp.org/` to your Lark app's redirect URLs.

## 2. Releases
`.github/workflows/release.yml` builds `lark-clipper-<version>.zip` whenever you push a tag like `v0.2.0`, and attaches it to a GitHub Release. People can load the zip manually, and you can upload the same zip to the Web Store.

```bash
# bump "version" in extension/manifest.json, then:
git commit -am "v0.2.0" && git tag v0.2.0 && git push --follow-tags
```

## 3. Private pre-connected team build (optional)
Set `DEFAULT_SERVER_URL` in `extension/config.js` to your org's worker. Teammates then just click **Sign in**, with nothing to paste. Don't publish that build publicly.

## 4. Going fully one-click later (Lark App Directory)
If you or a company register as a Lark **ISV**, you can create a *store app* and list it in the Lark App Directory. Each organization's admin then installs it in one click, with no app creation and no server per org. Changes needed:
- Run one central worker with the store app's ID and secret.
- Set `DEFAULT_SERVER_URL` to it in the public build. Keep the setup screen for orgs that prefer their own app.
