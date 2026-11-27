import test from 'node:test';
import assert from 'node:assert/strict';
import { searchCatalogTags } from './catalog-tags.js';
import { completeSageTags, SageTagsBudgetError } from './sage-tags.js';

const source = { text: 'Щит', revision: 'test', profile: 'tags-v1', position: 1 };
const yes = { answer: 'yes', probability: 0.9 }, no = { answer: 'no', probability: 0.1 };
const products = (n: number) => Array.from({ length: n }, (_, i) => ({ id: String(i).padStart(3, '0'), name: 'Щит' }));

test('tags batches cover every candidate, including singleton tail, and preserve multiple matches', async () => {
  for (const n of [1, 120, 121, 240, 241]) {
    const sizes: number[] = [];
    const result = await searchCatalogTags(source, 'Щит', products(n), 0.5, async r => {
      if (r.operation === 'tags') {
        sizes.push(r.tags.length);
        return { tags: [...r.tags].reverse().map(t => ({ id: t.id, applies: t.id === '000' || t.id === String(n - 1).padStart(3, '0'), probability: t.id === '000' || t.id === String(n - 1).padStart(3, '0') ? 0.9 : 0.1 })) };
      }
      return yes;
    });
    assert.equal(sizes.reduce((a, b) => a + b, 0), n);
    assert.ok(sizes.every(s => s <= 120));
    assert.equal(sizes.length, Math.ceil(n / 120));
    assert.equal(result.matches.length, n === 1 ? 1 : 2);
    assert.equal(result.searchStatus, 'complete');
  }
});

test('negative gate short circuits; uncertain and contradictory outcomes remain unresolved', async () => {
  const ps = products(2);
  assert.equal((await searchCatalogTags(source, 'Щит', ps, 0.5, async () => no)).calls, 1);
  assert.equal((await searchCatalogTags(source, 'Щит', [], 0.5, async () => { throw Error('unused'); })).calls, 0);
  for (const applies of [false, null, undefined]) {
    const result = await searchCatalogTags(source, 'Щит', ps, 0.5, async r => r.operation === 'tags' ? { tags: r.tags.map(t => ({ id: t.id, applies, probability: 0.1 })) } : yes);
    assert.equal(result.unresolved.length, 2);
    assert.equal(result.searchStatus, 'unknown');
  }
});

test('missing or duplicate tag IDs fail closed', async () => {
  await assert.rejects(searchCatalogTags(source, 'Щит', products(2), 0.5, async r => r.operation === 'tags' ? { tags: [{ id: '000', applies: true, probability: 0.9 }] } : yes), /IDs/);
});

test('native adapter preserves applies null and never sends threshold or fabricated tags', async () => {
  const response = await completeSageTags({ operation: 'tags', context: source, question: 'Продукт?', tags: [{ id: 'a', name: 'Щит' }] }, {
    apiKey: 'test',
    fetchImpl: async (_, init) => {
      const body = JSON.parse(String(init?.body));
      assert.deepEqual(body.question.tags, [{ id: 'a', name: 'Щит' }]);
      assert.equal(body.question.kind, 'tags');
      return Response.json({ result: { tags: [{ id: 'a', probability: 0.5, applies: null }] } });
    },
  });
  assert.equal(response.value.tags[0]?.applies, null);
});

test('admission rejection splits only the rejected batch and keeps all candidates', async () => {
  const sizes: number[] = [];
  const result = await searchCatalogTags(source, 'Щит', products(121), 0.5, async r => {
    if (r.operation !== 'tags') return yes;
    sizes.push(r.tags.length);
    if (r.tags.length > 30) throw new SageTagsBudgetError();
    return { tags: r.tags.map(t => ({ id: t.id, applies: t.id === '120', probability: t.id === '120' ? 0.9 : 0.1 })) };
  });
  assert.equal(result.matches[0]?.id, '120');
  assert.deepEqual(sizes, [120, 60, 30, 30, 60, 30, 30, 1]);
  await assert.rejects(searchCatalogTags(source, 'Щит', products(1), 0.5, async r => { if (r.operation === 'tags') throw new SageTagsBudgetError(); return yes; }), /budget/);
});

test('confident negative yesno verification drops false-positive tag without marking unresolved', async () => {
  const filtered = await searchCatalogTags(source, 'Щит', [{ id: 'a', name: 'Щит' }, { id: 'b', name: 'Меч' }], 0.5, async r => {
    if (r.operation === 'tags') return { tags: r.tags.map(t => ({ id: t.id, applies: true, probability: 0.9 })) };
    if (r.operation === 'yesno' && r.question.startsWith('Есть ли')) return yes;
    if (r.operation === 'yesno' && r.question.includes('«Меч»')) return no;
    return yes;
  });
  assert.deepEqual(filtered.matches.map(m => m.id), ['a']);
  assert.equal(filtered.unresolved.length, 0);
  assert.equal(filtered.searchStatus, 'complete');

  const borderline = await searchCatalogTags(source, 'Щит', [{ id: 'a', name: 'Щит' }, { id: 'b', name: 'Меч' }], 0.5, async r => {
    if (r.operation === 'tags') return { tags: r.tags.map(t => ({ id: t.id, applies: true, probability: 0.9 })) };
    if (r.operation === 'yesno' && r.question.startsWith('Есть ли')) return yes;
    if (r.operation === 'yesno' && r.question.includes('«Меч»')) return { answer: 'no', probability: 0.5 };
    return yes;
  });
  assert.deepEqual(borderline.matches.map(m => m.id), ['a']);
  assert.deepEqual(borderline.unresolved.map(m => m.id), ['b']);
  assert.equal(borderline.searchStatus, 'unknown');
});
