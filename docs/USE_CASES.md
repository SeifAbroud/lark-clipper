# Using Lark Clipper: 4 everyday workflows

Each workflow is a few minutes of one-time setup, then one click (or `Alt+Shift+K`) every time.

**Three things to know first**
- **Form mode for Base tables:** when you add a Base, choose *"Use this table's own columns"*. When you clip, the popup shows your table's columns, pre-filled from the page.
- **Build a record from several pieces:** right-click → *Add selection to → Name*, *Add image to → Photo*, *Add screenshot to → Proof*… Each piece goes into a **draft** shown in the side panel, which saves automatically. Fill the rest, then **Send to Lark**. The ⤓ button next to any column pulls in whatever you've selected on the page, and `Alt+Shift+K` drops the selection into the next empty column.
- **Teach it once:** the form remembers where you put things. If you move the selected text into the *Name* column once, every later clip, including right-click quick clips, puts it there.

| Workflow | Destination | Best for |
|---|---|---|
| [1. Fill a Base from web pages](#1-fill-a-base-from-web-pages) | Base (form mode) | reading lists, research, competitor watch, job/PFE offers |
| [2. Capture names now, complete later](#2-capture-names-from-conversations-complete-later) | Base (form mode) | leads, contacts, candidates, people mentioned in chats |
| [3. Collect social media feedback](#3-collect-social-media-feedback-with-screenshots) | Base (form mode + screenshot) | product feedback, testimonials, community monitoring |
| [4. Brainstorm ideas](#4-brainstorm-ideas) | Whiteboard or Doc | idea inboxes, mood boards, research mapping |

---

## 1. Fill a Base from web pages

**Example:** a reading list, a market or competitor tracker, or a list of internship offers.

### Set up the table in Lark Base
| Column | Type | Filled by the clipper |
|---|---|---|
| **Title** (first column) | Text | page title |
| Link | URL | page link |
| Summary | Text | the text you selected |
| Status | Single select: *To read · Reading · Done* | you pick |
| Topics | Multi select | you pick or type |
| Added | Date | now |
| Added by | Person | you |
| Screenshot | Attachment | optional |

### Connect it
Copy the table's link (address bar while the table is open) → Lark Clipper ⚙︎ → paste → **Check** → choose **"Use this table's own columns"** → **Add destination**.

### Clip
1. On any page, **select the key paragraph**. This is optional; without a selection, the page description is used.
2. Press **`Alt+Shift+L`**. The form opens with Title, Link, Summary, Added and Added by already filled.
3. Choose a Status and Topics, then click **Clip**.

**Faster:** right-click → *Clip to Lark → Clip selection* saves the row instantly with your remembered layout. Fill in Status later in Lark.

**Tip:** in Lark Base, add a **Kanban view grouped by Status** and a **Gallery view** to browse screenshots.

---

## 2. Capture names from conversations, complete later

**Example:** someone mentions a person, company or contact in a chat, a LinkedIn thread, an email or a web page. Capture the name in two seconds and fill in the details later.

### Set up the table
| Column | Type | Filled by the clipper |
|---|---|---|
| **Name** (first column) | Text | the text you selected |
| Found on | URL | page link |
| Context | Text | you, optional: "met at…", "mentioned by…" |
| Company · Role · Email · Phone | Text / Phone | later, in Lark |
| Status | Single select: *To complete · Contacted · Done* | *To complete* |
| Added | Date | now |

### Teach it once (30 seconds)
1. Select a name on any page and open the popup (`Alt+Shift+L`).
2. The page title is in **Name** and your selection is in another column. Fix it: paste the selection into **Name**, and clear any column you don't want auto-filled.
3. Set Status to **To complete** and click **Clip**.

The clipper now remembers that your selection goes into Name.

### Every time after
Double-click or select a name → **right-click → Clip to Lark → Clip selection**. A new row with the name, link and date is created. No popup needed.

### Complete later
In Lark Base, create a **grid view filtered to Status = To complete**. Work through it when you have time, adding company, email and role, then set Status to *Contacted*.

---

## 3. Collect social media feedback with screenshots

**Example:** customer comments on your Instagram, Facebook, X, LinkedIn or TikTok posts, saved with proof.

### Set up the table
| Column | Type | Filled by the clipper |
|---|---|---|
| **Comment** (first column) | Text | the comment text you selected |
| Author | Text | you type or paste it |
| Platform | Single select: *Instagram · Facebook · X · LinkedIn · TikTok* | you pick |
| Sentiment | Single select: *Positive · Neutral · Negative · Idea* | you pick |
| Link | URL | post link |
| Screenshot | Attachment | ✅ visible page |
| Date | Date | now |
| Collected by | Person | you |

### Clip a comment
1. Scroll so the comment is **visible on screen**. The screenshot captures exactly what you see.
2. **Select the comment text** → `Alt+Shift+L`.
3. The first time, make sure the selection is in **Comment**, then tick **Attach a screenshot**. Both are remembered.
4. Pick Platform and Sentiment, type the Author, and click **Clip**.

**Faster:** right-click → *Clip to Lark → Clip page + screenshot* captures the screen and page link instantly.

### Make it useful
- **Kanban by Sentiment** to triage, and a **Gallery** view to browse screenshots.
- A Lark Base **automation**: when Sentiment = *Negative*, send a message to your team's group chat.
- A **Dashboard** block counting comments by Platform and Sentiment.

> Be mindful of privacy: commenters' names and photos are personal data. Keep the table internal and delete entries you no longer need.

---

## 4. Brainstorm ideas

### Option A: a whiteboard (visual)
1. Create a Lark Doc called *Ideas* → **Insert → Whiteboard**.
2. Lark Clipper ⚙︎ → paste the doc link → choose **"Add cards to Whiteboard 1"**.
3. Clip anything that sparks an idea: a quote, an image page, a link. Write your thought in **Note**, and add **Tags** like `ux, pricing`.
4. Each clip lands as a card below the existing ones. Later, open the whiteboard and **drag cards into clusters**, connect them with arrows, or build a **mind map** around them.

### Option B: an idea inbox (a doc)
Paste a doc link and choose **"Append to the end of the document"**. Each clip is added as a linked title, a date · author · site line, the quote, your note and tags, and a divider. It works well as a running research journal you can skim or search.

### Option C: an ideas Base
Use workflow 1 with columns like *Idea · Source · Category · Impact (1–5) · Effort (1–5) · Status*. Then sort by Impact to pick what to work on.

**Switching between workflows:** right-click → *Clip to Lark* → pick the destination from the radio list. The last one you used stays active for the next clip and for `Alt+Shift+K`.

---

## Shortcuts
| Keys | Action |
|---|---|
| `Alt+Shift+L` | Open the popup (form) |
| `Alt+Shift+K` | Quick clip the selection, or the page if nothing is selected, to the active destination |
| Right-click → *Clip to Lark* | Clip selection / image / link / page / page + screenshot, or switch destination |

Change the shortcuts at `chrome://extensions/shortcuts`.
