import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseLarkUrl, docPlan, planBaseFields, baseRecordFields, nextBoardPosition,
  boardCardNode, boardCardText, parseTags, formatStamp, BLOCK,
} from '../extension/lib/format.js';

const clip = {
  kind: 'selection', title: 'How Lark works', url: 'https://example.com/a?b=1',
  selection: 'First line\n\nSecond line', note: 'Useful for PFE', tags: ['research', 'lark'],
  images: [{ name: 'shot.jpg' }], at: new Date(2026, 10, 27, 3, 5),
};
const user = { name: 'Seif' };

test('parseLarkUrl', () => {
  assert.deepEqual(parseLarkUrl('https://acme.larksuite.com/docx/AbC123?from=x'), { kind: 'docx', region: 'lark', token: 'AbC123', tableId: null, host: 'acme.larksuite.com' });
  assert.equal(parseLarkUrl('https://acme.sg.larksuite.com/base/Bas3?table=tblX&view=v').tableId, 'tblX');
  assert.equal(parseLarkUrl('https://acme.larksuite.com/wiki/Wik1').kind, 'wiki');
  assert.equal(parseLarkUrl('https://acme.larksuite.com/mindnotes/M1').kind, 'mindnote');
  assert.equal(parseLarkUrl('https://acme.larksuite.com/board/B1').kind, 'board');
  assert.deepEqual(parseLarkUrl('https://x.feishu.cn/base/A?table=t1'), { kind: 'base', region: 'feishu', token: 'A', tableId: 't1', host: 'x.feishu.cn' });
  assert.equal(parseLarkUrl('https://x.larkoffice.com/docx/A').region, 'feishu');
  assert.equal(parseLarkUrl('https://google.com/docx/A').kind, 'not-lark');
  assert.equal(parseLarkUrl('nope').kind, 'invalid');
});

test('formatStamp + tags', () => {
  assert.equal(formatStamp(clip.at), '2026-11-27 03:05');
  assert.deepEqual(parseTags('a, b,#c, a'), ['a', 'b', 'c']);
});

test('docPlan builds ordered blocks with encoded link, quotes, image, divider', () => {
  const plan = docPlan(clip, user);
  const h = plan[0].block;
  assert.equal(h.block_type, BLOCK.H3);
  assert.equal(h.heading3.elements[1].text_run.text_element_style.link.url, encodeURIComponent(clip.url));
  assert.match(plan[1].block.text.elements[0].text_run.content, /2026-11-27 03:05 .*Seif .*example\.com/);
  const quotes = plan.filter((i) => i.block?.block_type === BLOCK.QUOTE);
  assert.equal(quotes.length, 2);
  assert.ok(plan.some((i) => i.image === 0));
  assert.equal(plan.at(-1).block.block_type, BLOCK.DIVIDER);
  // no empty text runs anywhere
  for (const i of plan) if (i.block && !i.block.divider) {
    const k = Object.keys(i.block)[1];
    for (const e of i.block[k].elements) assert.ok(e.text_run.content.length > 0);
  }
  assert.ok(plan.filter((i) => i.block).length <= 50);
});

test('docPlan: untitled page clip without selection', () => {
  const plan = docPlan({ kind: 'page', url: 'https://x.io', at: new Date() }, null);
  assert.equal(plan.filter((i) => i.block).length, 3); // heading, meta, divider
});

test('planBaseFields reuses matching fields and creates the rest', () => {
  const existing = [
    { field_name: 'Name', type: 1, is_primary: true },
    { field_name: 'URL', type: 15 },
    { field_name: 'Tags', type: 1 }, // wrong type → "Tags (clip)"
  ];
  const { fieldMap, toCreate } = planBaseFields(existing);
  assert.equal(fieldMap.title, 'Name');
  assert.equal(fieldMap.url, 'URL');
  assert.equal(fieldMap.tags, 'Tags (clip)');
  const names = toCreate.map((f) => f.field_name);
  assert.ok(!names.includes('URL'));
  assert.ok(names.includes('Tags (clip)') && names.includes('Clipped at') && names.includes('Attachments'));
  // idempotent second run
  const after = [...existing, ...toCreate.map((f) => ({ ...f }))];
  assert.equal(planBaseFields(after).toCreate.length, 0);
});

test('planBaseFields when primary is not text', () => {
  const { fieldMap, toCreate } = planBaseFields([{ field_name: 'ID', type: 1005, is_primary: true }]);
  assert.equal(fieldMap.title, 'Title');
  assert.ok(toCreate.some((f) => f.field_name === 'Title'));
});

test('baseRecordFields maps values', () => {
  const { fieldMap } = planBaseFields([{ field_name: 'Title', type: 1, is_primary: true }]);
  const f = baseRecordFields(clip, user, fieldMap, ['tok1']);
  assert.equal(f.Title, 'How Lark works');
  assert.deepEqual(f.URL, { link: clip.url, text: 'How Lark works' });
  assert.equal(f['Clipped at'], clip.at.getTime());
  assert.deepEqual(f.Tags, ['research', 'lark']);
  assert.deepEqual(f.Attachments, [{ file_token: 'tok1' }]);
  assert.equal(f['Clipped by'], 'Seif');
  assert.equal(f.Source, 'example.com');
  const g = baseRecordFields({ kind: 'page', url: 'chrome://newtab', at: new Date() }, null, fieldMap);
  assert.ok(!('URL' in g) && !('Tags' in g) && !('Attachments' in g));
});

test('whiteboard card placement and limits', () => {
  assert.deepEqual(nextBoardPosition([]), { x: 0, y: 0 });
  const pos = nextBoardPosition([
    { id: 'a', x: 100, y: 50, width: 10, height: 200 },
    { id: 'b', x: -20, y: 400, width: 10, height: 100 },
    { id: 'c', parent_id: 'a', x: 0, y: 9999, height: 10 },
  ]);
  assert.deepEqual(pos, { x: -20, y: 540 });
  const long = { ...clip, selection: 'x'.repeat(5000), note: 'y'.repeat(2000) };
  assert.ok(boardCardText(long, user).length <= 1024);
  const node = boardCardNode(clip, user, pos);
  assert.equal(node.type, 'composite_shape');
  assert.equal(node.composite_shape.type, 'round_rect');
  assert.ok(node.height >= 120);
});

test('planBaseFields only creates the clip columns you picked', async () => {
  const { planBaseFields: plan, ALL_CLIP_FIELDS } = await import('../extension/lib/format.js');
  const { fieldMap, toCreate } = plan([{ field_name: 'Name', type: 1, is_primary: true }], ['url', 'content']);
  assert.deepEqual(Object.keys(fieldMap).sort(), ['content', 'title', 'url']);
  assert.deepEqual(toCreate.map((f) => f.field_name), ['URL', 'Content']);
  const r = baseRecordFields({ kind: 'page', title: 'T', url: 'https://x.io', selection: 'S', note: 'N', tags: ['a'], at: new Date() }, { name: 'Me' }, fieldMap);
  assert.deepEqual(Object.keys(r).sort(), ['Content', 'Name', 'URL']); // no note/tags/date/author
  assert.equal(plan([], ALL_CLIP_FIELDS).toCreate.length, 9);
});
