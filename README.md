<p align="center"><img src="extension/icons/icon128.png" width="96" alt="Lark Clipper"></p>

<h1 align="center">Lark Clipper</h1>
<p align="center">A web clipper for <b>Lark</b> and <b>Feishu 飞书</b>. Save pages, text, images and links into your Docs, Base tables and Whiteboards in one click.</p>

<p align="center">
  <a href="https://github.com/SeifAbroud/lark-clipper/releases"><img alt="Release" src="https://img.shields.io/github/v/release/SeifAbroud/lark-clipper"></a>
  <a href="https://github.com/SeifAbroud/lark-clipper/actions/workflows/test.yml"><img alt="Tests" src="https://github.com/SeifAbroud/lark-clipper/actions/workflows/test.yml/badge.svg"></a>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-blue"></a>
  <img alt="Chrome MV3" src="https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4">
</p>

<p align="center"><img src="docs/images/popup.png" width="360" alt="Lark Clipper popup: pick a destination, edit the title, selected text, note and tags, then Clip"></p>

---

## Use cases

| | |
|---|---|
| 📚 **Fill a Base from web pages** | Reading lists, research, competitor watch, job offers. The title, link, selected text and date are filled in for you. |
| 👤 **Capture names, complete later** | Select a name in a chat or on a page → right-click → it's a new row. Add the details later. |
| 💬 **Collect social media feedback** | Comment text, platform, sentiment and a screenshot, all in one row. |
| 💡 **Brainstorm** | Clip ideas onto a whiteboard as cards, then cluster them into a mind map. |

👉 **[Step-by-step guides for each →](docs/USE_CASES.md)**

## What it does

- **Clip anything:** selected text, images, links, whole pages, and optionally a screenshot of the visible page.
- **Choose where it goes:**
  - 📄 **Docs:** each clip is appended as a linked title, a date · author · site line, the text as quotes, your note and tags, the images, and a divider.
  - 🗂 **Base tables**, either way you like:
    - **Form mode:** the popup shows *your table's own columns* as a form (text, select, multi-select, date, person, URL, attachment…), pre-filled from the page. It learns where you put things.
    - **Clip columns:** adds standard columns (URL, Content, Note, Tags, Clipped at, Clipped by, Source, Attachments) and fills them automatically.
  - 🧩 **Whiteboards**, including ones embedded in a doc: one card per clip. Use these for flowcharts and mind maps.
- **Switch destinations** from the popup, or right-click → *Clip to Lark* → pick one from the list.
- **Every clip is stamped** with the date/time and who clipped it.
- **Shortcuts:** `Alt+Shift+L` opens the popup. `Alt+Shift+K` quick-clips to the active destination.
- **Private by design:** everyone signs in with their own Lark account, clips go straight from the browser to Lark, and nothing is stored on any third-party server.

## Install

**[Get Lark Clipper from the Chrome Web Store](https://chromewebstore.google.com/detail/OFFICIAL_EXTENSION_ID)**. It also works in Edge, Brave and Arc.

> **Not on the Web Store yet?** Download `lark-clipper-vX.Y.Z.zip` from [Releases](https://github.com/SeifAbroud/lark-clipper/releases), unzip it, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and select the unzipped folder. Every copy has the same extension ID, so sign-in works on any computer.

Then choose your path:

| You are… | What to do | Time |
|---|---|---|
| 👥 **On a team whose admin already set it up** | Open Lark Clipper → **My team has a server URL** → paste the URL your admin shared → **Sign in** | 30 sec |
| 🛠 **The admin setting it up for your organization** | Follow **[Admin setup](docs/ADMIN_SETUP.md)**: create a Lark app, click **Deploy to Cloudflare**, share one URL | ~10 min, once |
| 🙋 **Just you, no server** | Follow **[Solo setup](docs/ADMIN_SETUP.md#solo-setup-no-server)**: create a Lark app, paste its App ID and Secret into the extension | ~7 min |

> **Why does each organization need its own setup?** Lark only lets an app sign in users from organizations that have that app. A one-click version for everyone would need Lark's App Directory, which is only open to registered service providers (ISVs). Until then, each organization creates its own free Lark app. This repo makes that as quick as possible.

## How it works

```
Browser extension ──(clips, with the user's own token)──▶ Lark / Feishu Open API
        │
        └──(sign-in code only)──▶ your org's auth server (Cloudflare Worker, holds the App Secret)
```

The auth server, in [`worker/`](worker), is about 150 lines. It exists only so the App Secret never sits on people's machines. It only exchanges sign-in codes for tokens and stores nothing.

## Limitations
- **Mindnotes:** Lark's API can't write to Mindnotes. Use a Whiteboard (it supports mind maps) or a Doc instead.
- **Whiteboard cards are text-only:** screenshots and images go to Docs and Base only.
- **Sheets** aren't supported. Use a Base table, which works much better for clips.

## Repo layout
```
extension/   Chrome extension (plain JavaScript, no build step)
worker/      Auth server for Cloudflare Workers (Deploy button ready)
docs/        Use cases, admin/solo setup, maintainer guide
test/        Unit tests: node --test
```

## Contributing
Issues and PRs are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) and the [changelog](CHANGELOG.md). Run `node --test` before sending a PR. To try your changes, load `extension/` unpacked from `chrome://extensions`, then use solo mode or your own worker.

## License
[MIT](LICENSE) · [Privacy policy](PRIVACY.md)

*Not affiliated with ByteDance, Lark or Feishu.*
