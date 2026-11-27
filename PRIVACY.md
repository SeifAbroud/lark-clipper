# Lark Clipper: Privacy Policy

_Last updated: November 2026_

Lark Clipper is a browser extension that saves web content **you choose** into **your own** Lark or Feishu workspace.

## What it accesses
- **The content you clip:** the page title and URL, any text you selected, the image or link you right-clicked, and, if you ask for one, a screenshot of the visible tab. A page is only read when you clip from it.
- **Your Lark/Feishu sign-in:** an access token and your display name. These are used to save clips under your name.

## Where data goes
- **Clips** go directly from your browser to the Lark or Feishu Open API (`open.larksuite.com` / `open.feishu.cn`), into the docs, Base tables or whiteboards you choose.
- **Sign-in codes and refresh tokens**:
  - In *team mode*, these go to **your organization's own** auth server (run by your admin), which forwards them to Lark/Feishu. The server stores nothing.
  - In *solo mode*, they go directly to Lark/Feishu.
- The extension's developer runs no servers that receive your data.
- There's no analytics or advertising, and no data is sold or shared.

## What is stored
- Sign-in tokens and connection settings (including the App Secret in solo mode) are stored locally in your browser (`chrome.storage.local`).
- Your list of destinations is stored in Chrome sync storage.
- Signing out, disconnecting or uninstalling removes them.

## Contact
Open an issue at https://github.com/SeifAbroud/lark-clipper/issues
