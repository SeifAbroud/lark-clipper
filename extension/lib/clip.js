// Send a clip to a destination (doc / Base / whiteboard).
import { lark, listAll, uploadMedia, LarkError } from './api.js';
import { clipSources, autoValues, columnRecord, learnMapping, editableFields, FT } from './columns.js';
import { ensureBaseFields } from './destinations.js';
import { docPlan, baseRecordFields, nextBoardPosition, boardCardNode, BLOCK } from './format.js';

/**
 * clip = { kind: 'page'|'selection'|'image'|'link', title, url, selection, note, tags[],
 *          linkUrl?, linkText?, imageUrl?, images: [{ blob, name }], at: Date }
 * Returns { warnings: string[], dest } — dest may be updated (e.g. refreshed Base field map).
 */
export async function performClip(dest, clip, user, { columnValues, attachments } = {}) {
  if (dest.type === 'doc') return clipToDoc(dest, clip, user);
  if (dest.type === 'base' && dest.baseMode === 'columns') return clipToBaseColumns(dest, clip, user, columnValues, attachments);
  if (dest.type === 'base') return clipToBase(dest, clip, user);
  if (dest.type === 'board') return clipToBoard(dest, clip, user);
  throw new Error(`Unknown destination type: ${dest.type}`);
}

async function clipToDoc(dest, clip, user) {
  const docId = dest.documentId;
  const childrenPath = `/open-apis/docx/v1/documents/${docId}/blocks/${docId}/children`;
  const warnings = [];
  let pending = [];

  const flush = async () => {
    for (let i = 0; i < pending.length; i += 50) {
      await lark(childrenPath, { method: 'POST', query: { document_revision_id: -1 }, body: { children: pending.slice(i, i + 50) } });
    }
    pending = [];
  };

  for (const item of docPlan(clip, user)) {
    if (item.block) { pending.push(item.block); continue; }
    await flush(); // keep order: text before the image
    const img = clip.images[item.image];
    try {
      const created = await lark(childrenPath, { method: 'POST', query: { document_revision_id: -1 }, body: { children: [{ block_type: BLOCK.IMAGE, image: {} }] } });
      const blockId = created.children[0].block_id;
      const fileToken = await uploadMedia(img.blob, img.name, 'docx_image', blockId, { drive_route_token: docId });
      await lark(`/open-apis/docx/v1/documents/${docId}/blocks/${blockId}`, { method: 'PATCH', query: { document_revision_id: -1 }, body: { replace_image: { token: fileToken } } });
    } catch (e) {
      warnings.push(`Image “${img.name}” wasn’t added: ${e.message}`);
    }
  }
  await flush();
  return { warnings, dest };
}

/**
 * Base table, "use this table's columns" mode.
 * `columnValues` come from the form/draft (or are auto-filled for quick clips).
 * `attachments` = [{ field, blob, name }] from a draft; otherwise clip.images go to the first ticked attachment column.
 */
async function clipToBaseColumns(dest, clip, user, columnValues, attachments) {
  const warnings = [];
  const fields = await listAll(`/open-apis/bitable/v1/apps/${dest.appToken}/tables/${dest.tableId}/fields`, { page_size: 100 });
  const sources = clipSources(clip, user);
  const raw = columnValues ? { ...columnValues } : autoValues(fields, dest.mapping || {}, sources);
  const attachFields = editableFields(fields).filter((f) => f.type === FT.ATTACHMENT);

  const upload = async (img) => {
    try { return await uploadMedia(img.blob, img.name, 'bitable_image', dest.appToken); }
    catch (e) { warnings.push(`Attachment “${img.name}” wasn’t added: ${e.message}`); return null; }
  };

  const byField = {};
  const tokens = [];
  if (attachments?.length) {
    for (const a of attachments) {
      if (!attachFields.some((f) => f.field_name === a.field)) { warnings.push(`Column “${a.field}” no longer exists, so “${a.name}” wasn’t added.`); continue; }
      const t = await upload(a);
      if (t) (byField[a.field] ||= []).push(t);
    }
  } else if (clip.images?.length) {
    if (!attachFields.length) warnings.push('This table has no attachment column, so the image/screenshot wasn’t saved.');
    else {
      if (!attachFields.some((f) => raw[f.field_name])) raw[attachFields[0].field_name] = true;
      for (const img of clip.images) { const t = await upload(img); if (t) tokens.push(t); }
    }
  }

  const record = columnRecord(fields, raw, { userOpenId: user?.open_id, attachmentTokens: tokens, attachmentsByField: byField });
  if (!Object.keys(record).length) throw new Error('Nothing to save: every column is empty.');
  await lark(`/open-apis/bitable/v1/apps/${dest.appToken}/tables/${dest.tableId}/records`, { method: 'POST', body: { fields: record } });

  if (columnValues) dest = { ...dest, mapping: learnMapping(fields, columnValues, sources, dest.mapping || {}) };
  return { warnings, dest };
}

async function clipToBase(dest, clip, user) {
  const warnings = [];
  const tokens = [];
  for (const img of clip.images || []) {
    try { tokens.push(await uploadMedia(img.blob, img.name, 'bitable_image', dest.appToken)); }
    catch (e) { warnings.push(`Attachment “${img.name}” wasn’t added: ${e.message}`); }
  }
  const recordsPath = `/open-apis/bitable/v1/apps/${dest.appToken}/tables/${dest.tableId}/records`;
  try {
    await lark(recordsPath, { method: 'POST', body: { fields: baseRecordFields(clip, user, dest.fieldMap, tokens) } });
  } catch (e) {
    // Someone renamed/deleted a field: re-create the mapping once and retry.
    if (!(e instanceof LarkError) || ![1254045, 1254015, 1254060, 1254061].includes(e.code)) throw e;
    dest = { ...dest, fieldMap: await ensureBaseFields(dest.appToken, dest.tableId, dest.clipFields) };
    await lark(recordsPath, { method: 'POST', body: { fields: baseRecordFields(clip, user, dest.fieldMap, tokens) } });
  }
  return { warnings, dest };
}

async function clipToBoard(dest, clip, user) {
  const warnings = [];
  const d = await lark(`/open-apis/board/v1/whiteboards/${dest.whiteboardId}/nodes`);
  const pos = nextBoardPosition(d.nodes || []);
  await lark(`/open-apis/board/v1/whiteboards/${dest.whiteboardId}/nodes`, { method: 'POST', body: { nodes: [boardCardNode(clip, user, pos)] } });
  if (clip.images?.length) warnings.push('Whiteboard cards are text-only — screenshots/images were not added.');
  return { warnings, dest };
}
