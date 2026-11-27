import { readFile, writeFile } from 'node:fs/promises';
const variant = process.argv[2] ?? 'cloudru-gigachat4';
if (!['cloudru-gigachat4', 'qwen3.8-flash-nothink', 'qwen4-max-nothink', 'qwen4-max', 'qwen3.8-flash'].includes(variant)) throw new Error('Unsupported report variant');
const dir = new URL(`../../../outputs/arrival-evals-${variant}-routing/`, import.meta.url);
const read = async name => JSON.parse(await readFile(new URL(name, dir), 'utf8'));
const gold = (await readFile(new URL('../../../packages-datasets/named-product-evals/gold.jsonl', import.meta.url), 'utf8')).trim().split('\n').map(JSON.parse);
const groups = {};
for (const name of ['all', 'named', 'findings']) {
  let rows;
  try { rows = await read(`${name}.json`); } catch (e) { if (e.code === 'ENOENT') continue; throw e; }
  const positions = rows.flatMap(r => r.result?.positions ?? []);
  groups[name] = {
    documents: rows.length, ok: rows.filter(r => r.status === 'ok').length,
    errors: rows.filter(r => r.status !== 'ok').map(r => ({ id: r.id, error: r.error })),
    emptyProcurements: rows.filter(r => r.status === 'ok' && Array.isArray(r.result?.positions) && !r.result.positions.length).map(r => r.id),
    positions: positions.length,
    routes: Object.fromEntries(['named-product', 'unknown', 'capability-based'].map(route => [route, positions.filter(p => (p.route ?? 'capability-based') === route).length])),
    namedMatches: positions.filter(p => p.route === 'named-product').map(p => ({ number: p.number, name: p.identity.name, matches: p.identity.matches?.map(m => m.id), unresolved: p.identity.unresolved?.length })),
  };
  if (name === 'named') {
    const comparisons = gold.map(g => {
      const row = rows.find(r => r.id === g.id);
      const positions = row?.result?.positions ?? [];
      const routes = new Set(positions.map(p => p.route ?? 'capability-based'));
      const actual = !row ? 'missing' : row.status !== 'ok' ? 'error' : !positions.length ? 'empty' : routes.has('unknown') ? 'unknown' : routes.size > 1 ? 'mixed' : [...routes][0];
      const predictedProducts = [...new Set(positions.flatMap(p => p.identity?.matches?.map(m => m.id) ?? []))].sort();
      const wantedProducts = [...new Set(g.expected.targets.flatMap(t => t.productIds))].sort();
      return { id: g.id, split: g.split, expected: g.expected.route, actual, routeCorrect: g.expected.route === actual, predictedProducts, wantedProducts };
    });
    groups[name].routing = { total: gold.length, correct: comparisons.filter(c => c.routeCorrect).length, comparisons };
  }
}
const usage = {};
for (const name of ['transport-cache', 'named-transport-cache', 'findings-transport-cache']) {
  let cache;
  try { cache = await read(`${name}.json`); } catch (e) { if (e.code === 'ENOENT') continue; throw e; }
  for (const item of Object.values(cache)) {
    const provider = ['yesno','choice','tags'].includes(item.request.operation) ? 'sage' : variant;
    const totals = usage[provider] ??= { calls: 0, inputTokens: 0, outputTokens: 0 };
    totals.calls++;
    const u = item.response?.meta?.usage ?? item.response?.usage ?? {};
    totals.inputTokens += u.billed_input_tokens ?? u.prompt_tokens ?? u.input_tokens ?? 0;
    totals.outputTokens += u.completion_tokens ?? u.output_tokens ?? 0;
  }
}
const summary = { usage, note: 'ok means execution completed, not semantic correctness. Routing projection only; no claim of passing full named-product contract or SKU matching.', groups };
await writeFile(new URL('summary.json', dir), JSON.stringify(summary, null, 2));
const lines = ['# Живой прогон маршрутизации', '', summary.note, '', '| Набор | Документов | Выполнены | Ошибки | Позиций |', '|---|---:|---:|---:|---:|'];
for (const [name,g] of Object.entries(groups)) lines.push(`| ${name} | ${g.documents} | ${g.ok} | ${g.errors.length} | ${g.positions} |`);
lines.push('', `Успешные ответы API в кэшах: ${JSON.stringify(usage)}. Это не число семантически правильных ответов.`);
for (const [name,g] of Object.entries(groups)) {
  lines.push('', `## ${name}`, '', `Маршруты позиций: ${JSON.stringify(g.routes)}. Пустые разборы: ${g.emptyProcurements.length}.`);
  if (g.routing) lines.push('', `Совпадение маршрута документа с gold: ${g.routing.correct}/${g.routing.total}. Это проекция маршрута, не полный eval-контракт.`, '', ...g.routing.comparisons.filter(c => !c.routeCorrect).map(c => `- ${c.id}: ожидался ${c.expected}, получен ${c.actual}.`));
  lines.push('', ...g.errors.map(e => `- Ошибка ${e.id}: ${e.error}`));
}
await writeFile(new URL('report.md', dir), lines.join('\n')+'\n');
console.log(JSON.stringify(Object.fromEntries(Object.entries(groups).map(([k,v])=>[k,{documents:v.documents,ok:v.ok,errors:v.errors.length,positions:v.positions,routes:v.routes,routingCorrect:v.routing?.correct}]))));
try {
  const findings = await read('findings.json');
  const source = JSON.parse(await readFile(new URL('../../../outputs/b2b-live/dataset.json', import.meta.url), 'utf8'));
  const review = ['# Разбор сохранённых закупок B2B', '', 'Это результат обработки сохранённого снимка, без чтения ТЗ и без подтверждения SKU/возможности подачи КП.', ''];
  for (const item of source.procurements) {
    const row = findings.find(r => r.id === item.id);
    review.push(`## ${item.title}`, '', `[Источник](${item.url}) · ${item.id}`, '');
    if (!row) review.push('Ещё не обработано.');
    else if (row.status !== 'ok') review.push(`Остановлено проверкой: ${row.error}.`);
    else if (!row.result.positions.length) review.push('Модель вернула ноль позиций — требуется проверка.');
    else for (const position of row.result.positions) {
      const identity = position.identity;
      review.push(`- Позиция ${position.number}: ${position.route ?? 'capability-based'}; ${position.status}.`);
      if (identity?.name) review.push(`  Извлечённое обозначение: ${JSON.stringify(identity.name.value)}.`);
      if (identity?.matches) review.push(`  Совпадения: ${identity.matches.map(m => `${m.name} (${m.id})`).join('; ') || 'нет'}. Нерешённые сравнения: ${identity.unresolved.length}.`);
      if (position.category) review.push(`  Категория: ${position.category}.`);
      if (position.details?.requirements) review.push(`  Требования: ${JSON.stringify(position.details.requirements)}.`);
    }
    review.push('');
  }
  await writeFile(new URL('findings-review.md', dir), review.join('\n'));
} catch (error) { if (error.code !== 'ENOENT') throw error; }
