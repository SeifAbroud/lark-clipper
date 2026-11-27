// "Use this table's columns" mode for Base destinations. Pure helpers (no chrome.*), unit-tested.
import { hostOf, truncate, MAX_SELECTION } from './format.js';

// Lark Base field types we can fill from the clipper.
export const FT = { TEXT: 1, NUMBER: 2, SELECT: 3, MULTI: 4, DATE: 5, CHECKBOX: 7, USER: 11, PHONE: 13, URL: 15, ATTACHMENT: 17 };
const EDITABLE = new Set(Object.values(FT));

/** Columns shown in the form: editable types only, primary column first, original order otherwise. */
export function editableFields(fields) {
  const ok = (fields || []).filter((f) => EDITABLE.has(f.type));
  return [...ok.filter((f) => f.is_primary), ...ok.filter((f) => !f.is_primary)];
}

export function skippedFields(fields) {
  return (fields || []).filter((f) => !EDITABLE.has(f.type)).map((f) => f.field_name);
}

/** Values available to pre-fill columns with. */
export function clipSources(clip, user) {
  return {
    title: clip.title || '',
    url: clip.url || '',
    selection: clip.selection || '',
    note: clip.note || '',
    domain: hostOf(clip.url),
    tags: clip.tags || [],
    date: (clip.at || new Date()).getTime(),
    me: !!user?.open_id,
    screenshot: true,
  };
}

const RX = {
  url: /\b(url|link|lien|href|website url|source url)\b/i,
  title: /\b(title|name|titre|nom|headline|subject|page)\b/i,
  selection: /\b(content|contents|quote|excerpt|text|description|desc|summary|résumé|resume|extrait|selection|body|snippet|highlight)\b/i,
  note: /\b(note|notes|comment|comments|remark|remarks|why|thoughts?)\b/i,
  domain: /\b(source|site|domain|website|publisher|origin)\b/i,
  tags: /\b(tags?|labels?|categor(y|ies)|topics?|keywords?)\b/i,
};

/** Best guess of which clip value belongs in a column (null = leave empty). */
export function guessSource(field) {
  const n = field.field_name || '';
  switch (field.type) {
    case FT.URL: return 'url';
    case FT.DATE: return 'date';
    case FT.USER: return 'me';
    case FT.ATTACHMENT: return null; // user ticks "attach screenshot"
    case FT.MULTI: return RX.tags.test(n) ? 'tags' : null;
    case FT.TEXT:
      if (RX.url.test(n)) return 'url';
      if (RX.selection.test(n)) return 'selection';
      if (RX.note.test(n)) return 'note';
      if (RX.domain.test(n)) return 'domain';
      if (field.is_primary || RX.title.test(n)) return 'title';
      return null;
    default: return null;
  }
}

/** Source for a column: what the user did last time wins, otherwise a guess. */
export function sourceFor(field, mapping = {}) {
  if (Object.prototype.hasOwnProperty.call(mapping, field.field_name)) return mapping[field.field_name];
  return guessSource(field);
}

/** Raw form value for a column (strings for inputs, arrays for multi, booleans for checkboxes). */
export function prefillValue(field, source, sources) {
  if (!source) return field.type === FT.MULTI ? [] : field.type === FT.CHECKBOX || field.type === FT.USER || field.type === FT.ATTACHMENT ? false : '';
  const v = sources[source];
  switch (field.type) {
    case FT.MULTI: return Array.isArray(v) ? v : v ? [String(v)] : [];
    case FT.DATE: return typeof v === 'number' ? v : '';
    case FT.USER: return source === 'me' && !!v;
    case FT.ATTACHMENT: return source === 'screenshot';
    case FT.CHECKBOX: return !!v;
    default: return Array.isArray(v) ? v.join(', ') : String(v ?? '');
  }
}

/** All columns pre-filled — used by right-click quick clips (no form). */
export function autoValues(fields, mapping, sources) {
  const plan = planSources(fields, mapping, sources);
  const out = {};
  for (const f of editableFields(fields)) out[f.field_name] = prefillValue(f, plan[f.field_name], sources);
  return out;
}

/** Convert raw form values to Lark API record values. Empty values are skipped. */
export function columnRecord(fields, raw, { userOpenId, attachmentTokens = [], attachmentsByField = {} } = {}) {
  const out = {};
  let attached = false;
  for (const f of editableFields(fields)) {
    const v = raw[f.field_name];
    const name = f.field_name;
    switch (f.type) {
      case FT.TEXT: case FT.PHONE: {
        const s = String(v ?? '').trim();
        if (s) out[name] = truncate(s, MAX_SELECTION);
        break;
      }
      case FT.NUMBER: {
        if (v === '' || v === null || v === undefined) break;
        const n = Number(String(v).replace(',', '.'));
        if (Number.isFinite(n)) out[name] = n;
        break;
      }
      case FT.SELECT: { const s = String(v ?? '').trim(); if (s) out[name] = s; break; }
      case FT.MULTI: {
        const arr = (Array.isArray(v) ? v : String(v ?? '').split(',')).map((x) => String(x).trim()).filter(Boolean);
        if (arr.length) out[name] = [...new Set(arr)];
        break;
      }
      case FT.DATE: {
        const t = typeof v === 'number' ? v : v ? new Date(v).getTime() : NaN;
        if (Number.isFinite(t)) out[name] = t;
        break;
      }
      case FT.CHECKBOX: if (v) out[name] = true; break;
      case FT.USER: if (v && userOpenId) out[name] = [{ id: userOpenId }]; break;
      case FT.URL: {
        const s = String(v ?? '').trim();
        if (/^https?:\/\//i.test(s)) out[name] = { link: s, text: truncate(s, 200) };
        break;
      }
      case FT.ATTACHMENT:
        if (attachmentsByField[name]?.length) out[name] = attachmentsByField[name].map((t) => ({ file_token: t }));
        else if (v && !attached && attachmentTokens.length) { out[name] = attachmentTokens.map((t) => ({ file_token: t })); attached = true; }
        break;
      default: break;
    }
  }
  return out;
}

/** Learn which source the user put in each column, so next time it's pre-filled the same way. */
export function learnMapping(fields, raw, sources, prev = {}) {
  const mapping = { ...prev };
  const textSources = ['title', 'url', 'selection', 'note', 'domain'];
  for (const f of editableFields(fields)) {
    const v = raw[f.field_name];
    const n = f.field_name;
    if (f.type === FT.TEXT || f.type === FT.URL || f.type === FT.PHONE) {
      const s = String(v ?? '').trim();
      if (!s) { mapping[n] = null; continue; }
      const hit = textSources.find((k) => sources[k] && String(sources[k]).trim() === s);
      if (hit) mapping[n] = hit;
      else delete mapping[n]; // typed by hand → keep guessing
    } else if (f.type === FT.DATE) mapping[n] = v ? 'date' : null;
    else if (f.type === FT.USER) mapping[n] = v ? 'me' : null;
    else if (f.type === FT.ATTACHMENT) mapping[n] = v ? 'screenshot' : null;
    else if (f.type === FT.MULTI) {
      const arr = Array.isArray(v) ? v : [];
      const tags = sources.tags || [];
      if (tags.length && arr.length === tags.length && arr.every((x) => tags.includes(x))) mapping[n] = 'tags';
    }
  }
  return mapping;
}

/**
 * Which source fills which column. Learned choices win. Otherwise, when text is
 * selected, the selection goes into the FIRST column (instead of the page title)
 * and isn't duplicated into other "content" columns.
 */
export function planSources(fields, mapping = {}, sources = {}) {
  const plan = {};
  const hasSel = !!String(sources.selection || '').trim();
  for (const f of editableFields(fields)) {
    const learned = Object.prototype.hasOwnProperty.call(mapping, f.field_name);
    let s = sourceFor(f, mapping);
    if (!learned && hasSel) {
      if (f.is_primary && f.type === FT.TEXT) s = 'selection';
      else if (s === 'selection') s = null;
    }
    plan[f.field_name] = s;
  }
  return plan;
}

/** Values for a brand-new draft: only page facts (link, date, me, website) — content columns stay empty. */
export function draftDefaults(fields, mapping, sources) {
  const plan = planSources(fields, mapping, { ...sources, selection: '' });
  const out = {};
  for (const f of editableFields(fields)) {
    const s = plan[f.field_name];
    if (['url', 'date', 'me', 'domain'].includes(s) && f.type !== FT.ATTACHMENT) out[f.field_name] = prefillValue(f, s, sources);
  }
  return out;
}

/** Next text column that's still empty (primary first) — used by the quick-add shortcut. */
export function firstEmptyTextField(fields, values = {}) {
  return editableFields(fields).find((f) => f.type === FT.TEXT && !String(values[f.field_name] ?? '').trim()) || null;
}

/** Put a piece of selected text into a column, converting it to that column's kind of value. */
export function valueFromText(field, text, current) {
  const t = String(text || '').trim();
  switch (field.type) {
    case FT.NUMBER: { const m = t.replace(/\s/g, '').match(/-?\d+(?:[.,]\d+)?/); return m ? m[0].replace(',', '.') : current ?? ''; }
    case FT.MULTI: return [...new Set([...(Array.isArray(current) ? current : []), ...t.split(/[,\n]/).map((x) => x.trim()).filter(Boolean)])];
    case FT.SELECT: return t;
    case FT.URL: return /^https?:\/\//i.test(t) ? t : current ?? '';
    default: return t;
  }
}
