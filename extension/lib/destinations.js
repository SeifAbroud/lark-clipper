// Turn a pasted Lark link into a clip destination.
import { lark, listAll } from './api.js';
import { getSettings } from './settings.js';
import { parseLarkUrl, planBaseFields, blockPlainText, BLOCK, ALL_CLIP_FIELDS, DEFAULT_CLIP_FIELDS } from './format.js';

const WIKI_TYPES = { docx: 'docx', bitable: 'base', mindnote: 'mindnote', board: 'board', whiteboard: 'board', sheet: 'sheet', doc: 'legacy-doc', file: 'file' };

const UNSUPPORTED = {
  mindnote: 'Lark’s API can’t write to Mindnotes yet. Tip: insert a Whiteboard into a doc (it does mind maps and flowcharts) and clip to that doc, or use a Doc or Base.',
  sheet: 'Sheets aren’t supported — use a Base table instead (it works much better for clips).',
  'legacy-doc': 'This is an old-format doc. Upgrade it to the new Docs format in Lark, then paste the new link.',
  file: 'That link is a file, not a doc, Base or whiteboard.',
  'not-lark': 'That doesn’t look like a Lark or Feishu link (expected …larksuite.com/… or …feishu.cn/…).',
  invalid: 'Paste a full link, starting with https://',
  unknown: 'Couldn’t recognize that link. Use a link to a doc, Base table, whiteboard or wiki page.',
};

export async function resolveLink(link) {
  const p = parseLarkUrl(link);
  let { kind, token } = p;
  let title = '';

  const s = await getSettings();
  if (p.region && s?.region && p.region !== s.region) {
    const names = { lark: 'Lark (larksuite.com)', feishu: 'Feishu (feishu.cn)' };
    throw new Error(`This is a ${names[p.region]} link, but Lark Clipper is connected to ${names[s.region]}.`);
  }

  if (kind === 'wiki') {
    const d = await lark('/open-apis/wiki/v2/spaces/get_node', { query: { token } });
    kind = WIKI_TYPES[d.node.obj_type] || d.node.obj_type;
    token = d.node.obj_token;
    title = d.node.title || '';
  }
  if (UNSUPPORTED[kind]) throw new Error(UNSUPPORTED[kind]);

  if (kind === 'docx') {
    const d = await lark(`/open-apis/docx/v1/documents/${token}`);
    return { kind: 'docx', url: link.trim(), documentId: token, title: d.document?.title || title || 'Untitled doc', boards: await listDocBoards(token) };
  }
  if (kind === 'base') {
    const app = await lark(`/open-apis/bitable/v1/apps/${token}`).catch(() => ({}));
    const tables = (await listAll(`/open-apis/bitable/v1/apps/${token}/tables`, { page_size: 100 })).map((t) => ({ id: t.table_id, name: t.name }));
    if (!tables.length) throw new Error('This Base has no tables.');
    return { kind: 'base', url: link.trim(), appToken: token, title: app.app?.name || title || 'Base', tables, tableId: p.tableId };
  }
  if (kind === 'board') {
    await lark(`/open-apis/board/v1/whiteboards/${token}/nodes`); // access check
    return { kind: 'board', url: link.trim(), whiteboardId: token, title: title || 'Whiteboard' };
  }
  throw new Error(UNSUPPORTED.unknown);
}

/** Whiteboards embedded in a doc (block_type 43), labelled by the heading above them. */
async function listDocBoards(documentId) {
  const blocks = await listAll(`/open-apis/docx/v1/documents/${documentId}/blocks`, { page_size: 500, document_revision_id: -1 });
  const boards = [];
  let lastHeading = '';
  for (const b of blocks) {
    if (b.block_type >= BLOCK.H1 && b.block_type <= 11) lastHeading = blockPlainText(b).trim();
    if (b.block_type === BLOCK.BOARD && b.board?.token) {
      boards.push({ id: b.board.token, label: `Whiteboard ${boards.length + 1}${lastHeading ? ` — under “${lastHeading.slice(0, 40)}”` : ''}` });
    }
  }
  return boards;
}

/** Make sure the Base table has the clip fields; create any that are missing. */
export async function ensureBaseFields(appToken, tableId, keys = ALL_CLIP_FIELDS) {
  const existing = await listAll(`/open-apis/bitable/v1/apps/${appToken}/tables/${tableId}/fields`, { page_size: 100 });
  const { fieldMap, toCreate } = planBaseFields(existing, keys);
  for (const f of toCreate) {
    await lark(`/open-apis/bitable/v1/apps/${appToken}/tables/${tableId}/fields`, { method: 'POST', body: f });
  }
  return fieldMap;
}

/** Build the stored destination object from a resolved link + the user's choices. */
export async function listBaseFields(appToken, tableId) {
  return listAll(`/open-apis/bitable/v1/apps/${appToken}/tables/${tableId}/fields`, { page_size: 100 });
}

export async function buildDestination(resolved, { name, target, tableId, baseMode, clipFields }) {
  const id = crypto.randomUUID();
  if (resolved.kind === 'docx' && target && target !== 'doc') {
    const board = resolved.boards.find((b) => b.id === target);
    return { id, type: 'board', name: name || `${resolved.title} · ${board?.label || 'Whiteboard'}`, url: resolved.url, whiteboardId: target };
  }
  if (resolved.kind === 'docx') {
    return { id, type: 'doc', name: name || resolved.title, url: resolved.url, documentId: resolved.documentId };
  }
  if (resolved.kind === 'base') {
    const tid = tableId || resolved.tableId || resolved.tables[0].id;
    const table = resolved.tables.find((t) => t.id === tid);
    const destName = name || `${resolved.title} · ${table?.name || 'Table'}`;
    if (baseMode === 'columns') {
      await listBaseFields(resolved.appToken, tid); // access check
      return { id, type: 'base', baseMode: 'columns', name: destName, url: resolved.url, appToken: resolved.appToken, tableId: tid, mapping: {} };
    }
    const keys = Array.isArray(clipFields) ? clipFields.filter((k) => ALL_CLIP_FIELDS.includes(k)) : DEFAULT_CLIP_FIELDS;
    const fieldMap = await ensureBaseFields(resolved.appToken, tid, keys);
    return { id, type: 'base', name: destName, url: resolved.url, appToken: resolved.appToken, tableId: tid, fieldMap, clipFields: keys };
  }
  if (resolved.kind === 'board') {
    return { id, type: 'board', name: name || resolved.title, url: resolved.url, whiteboardId: resolved.whiteboardId };
  }
  throw new Error('Unsupported destination');
}
