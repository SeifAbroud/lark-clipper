// Pure helpers (no chrome.* APIs) — unit-tested in test/format.test.mjs.

export const BLOCK = {
  PAGE: 1, TEXT: 2, H1: 3, H2: 4, H3: 5, BULLET: 12, ORDERED: 13,
  QUOTE: 15, CALLOUT: 19, DIVIDER: 22, IMAGE: 27, BOARD: 43,
};

export const MAX_SELECTION = 20000;      // chars kept from a selection
const MAX_RUN = 4000;                    // chars per text run / block
const BOARD_TEXT_MAX = 1024;             // whiteboard node text limit

const pad = (n) => String(n).padStart(2, '0');

export function formatStamp(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

export function truncate(s, n) {
  s = s || '';
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

export function parseTags(input) {
  return [...new Set(String(input || '').split(/[,#\n]/).map((t) => t.trim()).filter(Boolean))].slice(0, 20);
}

/** Split text into non-empty lines/paragraphs, each at most MAX_RUN chars. */
export function paragraphs(text) {
  const out = [];
  for (const line of String(text || '').replace(/\r\n?/g, '\n').split('\n')) {
    const t = line.trim();
    for (let i = 0; i < t.length; i += MAX_RUN) out.push(t.slice(i, i + MAX_RUN));
  }
  return out;
}

// ── Lark URL parsing ────────────────────────────────────────

const PATH_KINDS = {
  docx: 'docx', base: 'base', wiki: 'wiki', board: 'board', whiteboard: 'board',
  mindnotes: 'mindnote', mindnote: 'mindnote', sheets: 'sheet', docs: 'legacy-doc', file: 'file',
};

export function parseLarkUrl(input) {
  let u;
  try { u = new URL(String(input || '').trim()); } catch { return { kind: 'invalid' }; }
  let region;
  // larkoffice.com is an alternate Feishu domain (e.g. bytedance.larkoffice.com)
  if (/(^|\.)(feishu\.cn|larkoffice\.com)$/.test(u.hostname)) region = 'feishu';
  else if (/(^|\.)larksuite\.com$/.test(u.hostname)) region = 'lark';
  else return { kind: 'not-lark' };
  const m = u.pathname.match(/^\/(docx|base|wiki|board|whiteboard|mindnotes?|sheets|docs|file)\/([A-Za-z0-9_-]+)/);
  if (!m) return { kind: 'unknown', region };
  return {
    kind: PATH_KINDS[m[1]],
    region,
    token: m[2],
    tableId: u.searchParams.get('table') || null,
    host: u.hostname,
  };
}

// ── Docs ────────────────────────────────────────────────────

/** A text run; `link` must be http(s) and gets URL-encoded as Lark requires. */
export function run(content, style = {}) {
  const s = {};
  if (style.bold) s.bold = true;
  if (style.italic) s.italic = true;
  if (style.link && /^https?:\/\//i.test(style.link)) s.link = { url: encodeURIComponent(style.link) };
  const r = { text_run: { content: String(content) } };
  if (Object.keys(s).length) r.text_run.text_element_style = s;
  return r;
}

const blk = (type, key, elements) => ({ block_type: type, [key]: { elements: elements.filter((e) => e.text_run.content) } });

/**
 * Plan for appending a clip to a doc: a list of `{block}` items and `{image: i}`
 * placeholders (images need create → upload → replace, so they're done separately).
 */
export function docPlan(clip, user) {
  const items = [];
  const add = (b) => { if (b.divider || b[Object.keys(b)[1]].elements.length) items.push({ block: b }); };
  const title = clip.title || clip.url || 'Untitled clip';

  add(blk(BLOCK.H3, 'heading3', [run('📎 '), run(truncate(title, 300), { link: clip.url, bold: true })]));

  const meta = [`🗓 ${formatStamp(clip.at)}`];
  if (user?.name) meta.push(`👤 ${user.name}`);
  const host = hostOf(clip.url);
  if (host) meta.push(`🌐 ${host}`);
  add(blk(BLOCK.TEXT, 'text', [run(meta.join('  ·  '), { italic: true })]));

  if (clip.kind === 'link' && clip.linkUrl) {
    add(blk(BLOCK.TEXT, 'text', [run('🔗 '), run(truncate(clip.linkText || clip.linkUrl, 500), { link: clip.linkUrl })]));
  }
  if (clip.kind === 'image' && clip.imageUrl && !/^data:/.test(clip.imageUrl)) {
    add(blk(BLOCK.TEXT, 'text', [run('🖼 '), run('Image source', { link: clip.imageUrl })]));
  }

  for (const p of paragraphs(truncate(clip.selection, MAX_SELECTION))) add(blk(BLOCK.QUOTE, 'quote', [run(p)]));

  paragraphs(clip.note).forEach((p, i) => add(blk(BLOCK.TEXT, 'text', [run(i === 0 ? '💬 ' : '   '), run(p)])));

  if (clip.tags?.length) add(blk(BLOCK.TEXT, 'text', [run('🏷 ' + clip.tags.map((t) => '#' + t.replace(/\s+/g, '-')).join(' '))]));

  (clip.images || []).forEach((_, i) => items.push({ image: i }));

  items.push({ block: { block_type: BLOCK.DIVIDER, divider: {} } });
  return items;
}

export function blockPlainText(b) {
  const key = Object.keys(b).find((k) => b[k] && Array.isArray(b[k].elements));
  return key ? b[key].elements.map((e) => e.text_run?.content || '').join('') : '';
}

// ── Base ────────────────────────────────────────────────────

// Lark Base field types: 1 text, 4 multi-select, 5 date, 15 URL, 17 attachment
export const BASE_FIELDS = [
  { key: 'url', name: 'URL', type: 15 },
  { key: 'content', name: 'Content', type: 1 },
  { key: 'note', name: 'Note', type: 1 },
  { key: 'tags', name: 'Tags', type: 4 },
  { key: 'clippedAt', name: 'Clipped at', type: 5, property: { date_formatter: 'yyyy/MM/dd HH:mm', auto_fill: false } },
  { key: 'clippedBy', name: 'Clipped by', type: 1 },
  { key: 'source', name: 'Source', type: 1 },
  { key: 'attachments', name: 'Attachments', type: 17 },
];

/** Decide which fields to reuse and which to create, given the table's current fields. */
export const CLIP_FIELD_LABELS = {
  url: 'URL (page link)', content: 'Content (selected text)', note: 'Note', tags: 'Tags',
  clippedAt: 'Clipped at (date)', clippedBy: 'Clipped by (you)', source: 'Source (website)', attachments: 'Attachments (screenshot / image)',
};
export const DEFAULT_CLIP_FIELDS = ['url', 'content'];
export const ALL_CLIP_FIELDS = BASE_FIELDS.map((f) => f.key);

/** `keys`: which optional clip columns to use (the title column is always used). */
export function planBaseFields(existing, keys = ALL_CLIP_FIELDS) {
  const byName = new Map(existing.map((f) => [f.field_name.trim().toLowerCase(), f]));
  const fieldMap = {};
  const toCreate = [];

  const primary = existing.find((f) => f.is_primary);
  if (primary && primary.type === 1) fieldMap.title = primary.field_name;
  else {
    const t = byName.get('title');
    if (t && t.type === 1) fieldMap.title = t.field_name;
    else { fieldMap.title = t ? 'Clip title' : 'Title'; toCreate.push({ field_name: fieldMap.title, type: 1 }); }
  }

  for (const spec of BASE_FIELDS) {
    if (!keys.includes(spec.key)) continue;
    const hit = byName.get(spec.name.toLowerCase());
    if (hit && hit.type === spec.type) { fieldMap[spec.key] = hit.field_name; continue; }
    const name = hit ? `${spec.name} (clip)` : spec.name;
    const hit2 = byName.get(name.toLowerCase());
    fieldMap[spec.key] = name;
    if (!(hit2 && hit2.type === spec.type)) {
      const f = { field_name: name, type: spec.type };
      if (spec.property) f.property = spec.property;
      toCreate.push(f);
    }
  }
  return { fieldMap, toCreate };
}

export function baseRecordFields(clip, user, fieldMap, fileTokens = []) {
  const f = {};
  const set = (key, val) => {
    if (!fieldMap[key]) return;
    if (val === undefined || val === null || val === '' || (Array.isArray(val) && !val.length)) return;
    f[fieldMap[key]] = val;
  };
  let content = clip.selection || '';
  if (clip.kind === 'link' && clip.linkUrl) content = `${clip.linkText ? clip.linkText + '\n' : ''}${clip.linkUrl}${content ? '\n\n' + content : ''}`;
  if (clip.kind === 'image' && clip.imageUrl && !/^data:/.test(clip.imageUrl)) content = content || clip.imageUrl;

  set('title', truncate(clip.title || clip.url || 'Untitled clip', 1000));
  if (/^https?:\/\//i.test(clip.url || '')) set('url', { link: clip.url, text: truncate(clip.title || clip.url, 200) });
  set('content', truncate(content, MAX_SELECTION));
  set('note', clip.note || '');
  set('tags', clip.tags || []);
  set('clippedAt', (clip.at || new Date()).getTime());
  set('clippedBy', user?.name || '');
  set('source', hostOf(clip.url));
  set('attachments', fileTokens.map((t) => ({ file_token: t })));
  return f;
}

// ── Whiteboard ──────────────────────────────────────────────

export const CARD_WIDTH = 380;

export function boardCardText(clip, user) {
  const lines = [];
  lines.push('📎 ' + truncate(clip.title || clip.url || 'Untitled clip', 160));
  const meta = [formatStamp(clip.at)];
  if (user?.name) meta.push(user.name);
  lines.push(meta.join(' · '));
  if (clip.kind === 'link' && clip.linkUrl) lines.push('🔗 ' + truncate(clip.linkUrl, 200));
  if (clip.kind === 'image' && clip.imageUrl && !/^data:/.test(clip.imageUrl)) lines.push('🖼 ' + truncate(clip.imageUrl, 200));
  if (clip.selection) lines.push('', '“' + truncate(clip.selection.replace(/\s+/g, ' ').trim(), 450) + '”');
  if (clip.note) lines.push('', '💬 ' + truncate(clip.note, 200));
  if (clip.tags?.length) lines.push('🏷 ' + clip.tags.map((t) => '#' + t).join(' '));
  if (clip.url) lines.push('', truncate(clip.url, 200));
  return truncate(lines.join('\n'), BOARD_TEXT_MAX);
}

/** Next free spot: below everything currently on the board, aligned to the left edge. */
export function nextBoardPosition(nodes, gap = 40) {
  const top = (nodes || []).filter((n) => !n.parent_id && Number.isFinite(n.y));
  if (!top.length) return { x: 0, y: 0 };
  const minX = Math.min(...top.map((n) => n.x || 0));
  const maxBottom = Math.max(...top.map((n) => (n.y || 0) + (n.height || 0)));
  return { x: Math.round(minX), y: Math.round(maxBottom + gap) };
}

export function boardCardNode(clip, user, pos) {
  const text = boardCardText(clip, user);
  const charsPerLine = 42;
  const lineCount = text.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / charsPerLine)), 0);
  return {
    type: 'composite_shape',
    x: pos.x,
    y: pos.y,
    width: CARD_WIDTH,
    height: Math.max(120, 32 + lineCount * 21),
    text: { text, font_size: 14, horizontal_align: 'left', vertical_align: 'top' },
    style: {
      fill_color: '#FFF6D6', fill_opacity: 100, fill_color_type: 1,
      border_color: '#F0B400', border_style: 'solid', border_width: 'narrow', border_color_type: 1,
    },
    composite_shape: { type: 'round_rect' },
  };
}
