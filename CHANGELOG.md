# Changelog

## 0.4.1
- **Choose your clip columns:** when a Base uses clip columns, tick which ones to add and fill (URL, Content, Note, Tags, Clipped at, Clipped by, Source, Attachments). New Bases start with just URL + Content. Change it any time in ⚙︎ → **Columns**. The popup hides inputs for columns you don't use.

## 0.4.0
- **Drafts for Base form mode:** collect several pieces from a page into one record (right-click → *Add selection / image / link / screenshot to → column*), then send. Drafts save automatically, so closing the popup loses nothing.
- **Side panel:** the form can stay open next to the page while you collect (⇥ Panel, or it opens automatically when you add something).
- **Selection goes to the first column** instead of the page title; ⤓ buttons pull the current selection into any column; `Alt+Shift+K` fills the next empty column.
- Multiple attachment columns, each with its own images and screenshots.

## 0.3.1
- Fixed extension ID (`oojdaheifjhjhgdemdagaedggocickin`) for every copy, so one redirect URL works for the whole team, including unpacked installs.
- Install instructions from GitHub Releases.

## 0.3.0
- **Base form mode:** use a table's own columns. The popup shows a form with your columns (text, number, select, multi-select, date, checkbox, person, phone, URL, attachment), pre-filled from the page.
- The form learns where you put things and reuses that layout, including for right-click quick clips.
- A Base destination can be switched between form mode and clip-columns mode at any time (⚙︎ → **Form**).

## 0.2.0
- Works for any organization: connect with a team server URL, or use solo mode with no server.
- Feishu 飞书 support.
- Auth server: `/config` endpoint, status page, and a Deploy to Cloudflare button.

## 0.1.0
- First version: clip to Lark Docs, Base tables and Whiteboards; right-click menu with destination switcher; screenshots; shortcuts.
