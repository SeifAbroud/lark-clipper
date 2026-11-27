import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editableFields, skippedFields, guessSource, autoValues, columnRecord, learnMapping, clipSources, FT } from '../extension/lib/columns.js';

const fields = [
  { field_name: 'Status', type: FT.SELECT, property: { options: [{ name: 'To read' }, { name: 'Done' }] } },
  { field_name: 'Article', type: FT.TEXT, is_primary: true },
  { field_name: 'Link', type: FT.URL },
  { field_name: 'Summary', type: FT.TEXT },
  { field_name: 'Topics', type: FT.MULTI, property: { options: [{ name: 'AI' }] } },
  { field_name: 'Added', type: FT.DATE },
  { field_name: 'Owner', type: FT.USER },
  { field_name: 'Rating', type: FT.NUMBER },
  { field_name: 'Files', type: FT.ATTACHMENT },
  { field_name: 'Score', type: 20 }, // formula
  { field_name: 'Created', type: 1001 },
];
const clip = { title: 'Big AI paper', url: 'https://arxiv.org/x', selection: 'We show that…', tags: ['AI'], at: new Date(1764200000000) };
const user = { name: 'Seif', open_id: 'ou_1' };

test('editable vs skipped, primary first', () => {
  assert.deepEqual(editableFields(fields).map((f) => f.field_name).slice(0, 2), ['Article', 'Status']);
  assert.deepEqual(skippedFields(fields), ['Score', 'Created']);
});

test('guesses', () => {
  const g = Object.fromEntries(fields.map((f) => [f.field_name, guessSource(f)]));
  assert.equal(g.Article, 'title');
  assert.equal(g.Link, 'url');
  assert.equal(g.Summary, 'selection');
  assert.equal(g.Topics, 'tags');
  assert.equal(g.Added, 'date');
  assert.equal(g.Owner, 'me');
  assert.equal(g.Status, null);
  assert.equal(guessSource({ field_name: 'Website', type: FT.TEXT }), 'domain');
  assert.equal(guessSource({ field_name: 'My thoughts', type: FT.TEXT }), 'note');
});

test('auto values → API record', () => {
  const raw = autoValues(fields, {}, clipSources(clip, user));
  raw.Status = 'To read';
  raw.Rating = '4,5';
  const rec = columnRecord(fields, raw, { userOpenId: 'ou_1', attachmentTokens: ['ft1'] });
  assert.equal(rec.Article, 'We show that…'); // selection → first column (hybrid)
  assert.deepEqual(rec.Link, { link: 'https://arxiv.org/x', text: 'https://arxiv.org/x' });
  assert.ok(!('Summary' in rec));
  assert.deepEqual(rec.Topics, ['AI']);
  assert.equal(rec.Added, 1764200000000);
  assert.deepEqual(rec.Owner, [{ id: 'ou_1' }]);
  assert.equal(rec.Status, 'To read');
  assert.equal(rec.Rating, 4.5);
  assert.ok(!('Files' in rec)); // not ticked
  assert.ok(!('Score' in rec) && !('Created' in rec));
  const rec2 = columnRecord(fields, { ...raw, Files: true }, { attachmentTokens: ['ft1'] });
  assert.deepEqual(rec2.Files, [{ file_token: 'ft1' }]);
  assert.ok(!('Owner' in rec2)); // no open_id → skipped
});

test('empty values are skipped; dates from datetime-local strings', () => {
  const rec = columnRecord(fields, { Article: '  ', Summary: '', Rating: 'abc', Added: '2026-11-27T21:40', Link: 'not a url', Topics: [] });
  assert.deepEqual(Object.keys(rec), ['Added']);
  assert.equal(rec.Added, new Date('2026-11-27T21:40').getTime());
});

test('learnMapping remembers where the user put things', () => {
  const sources = clipSources(clip, user);
  const raw = { Article: 'We show that…', Summary: 'Big AI paper', Link: '', Added: '2026-11-27T21:40', Owner: false, Files: true, Status: 'Done' };
  const m = learnMapping(fields, raw, sources, { Link: 'url' });
  assert.equal(m.Article, 'selection');
  assert.equal(m.Summary, 'title');
  assert.equal(m.Link, null);  // cleared on purpose
  assert.equal(m.Added, 'date');
  assert.equal(m.Owner, null);
  assert.equal(m.Files, 'screenshot');
  const next = autoValues(fields, m, sources);
  assert.equal(next.Article, 'We show that…');
  assert.equal(next.Link, '');
  assert.equal(next.Files, true);
});

import { planSources, draftDefaults, firstEmptyTextField, valueFromText } from '../extension/lib/columns.js';

test('hybrid: selection goes to the first column instead of the page title', () => {
  const withSel = planSources(fields, {}, clipSources(clip, user));
  assert.equal(withSel.Article, 'selection');
  assert.equal(withSel.Summary, null);         // not duplicated
  assert.equal(withSel.Link, 'url');
  const noSel = planSources(fields, {}, clipSources({ ...clip, selection: '' }, user));
  assert.equal(noSel.Article, 'title');
  assert.equal(noSel.Summary, 'selection');
  const learned = planSources(fields, { Article: 'title' }, clipSources(clip, user));
  assert.equal(learned.Article, 'title');      // what the user taught wins
});

test('new drafts only pre-fill page facts', () => {
  const d = draftDefaults(fields, {}, clipSources(clip, user));
  assert.deepEqual(Object.keys(d).sort(), ['Added', 'Link', 'Owner']);
  assert.equal(d.Link, 'https://arxiv.org/x');
});

test('next empty column + converting selected text', () => {
  assert.equal(firstEmptyTextField(fields, {}).field_name, 'Article');
  assert.equal(firstEmptyTextField(fields, { Article: 'x' }).field_name, 'Summary');
  const f = (type) => ({ field_name: 'x', type });
  assert.equal(valueFromText(f(FT.NUMBER), 'Price: 1 299,50 TND', ''), '1299.50');
  assert.deepEqual(valueFromText(f(FT.MULTI), 'AI, ML', ['AI']), ['AI', 'ML']);
  assert.equal(valueFromText(f(FT.URL), 'not a link', 'https://keep.me'), 'https://keep.me');
  assert.equal(valueFromText(f(FT.TEXT), '  Seif Abroud \n'), 'Seif Abroud');
});

test('attachments by column', () => {
  const rec = columnRecord(fields, { Article: 'x' }, { attachmentsByField: { Files: ['a', 'b'] } });
  assert.deepEqual(rec.Files, [{ file_token: 'a' }, { file_token: 'b' }]);
});
