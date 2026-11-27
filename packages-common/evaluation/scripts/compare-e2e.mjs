import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const repoRoot = resolve(new URL('../../../', import.meta.url).pathname);
const qwenPath = resolve(repoRoot, process.argv[2] ?? 'outputs/e2e-eval/qwen4-max-hybrid/results.json');
const gigaPath = resolve(repoRoot, process.argv[3] ?? 'outputs/e2e-eval/gigachat4-hybrid/results.json');
const outPath = resolve(repoRoot, 'outputs/e2e-eval/comparison.md');

if (!existsSync(qwenPath) || !existsSync(gigaPath)) {
  throw new Error(`Missing E2E result files:\n- ${qwenPath}\n- ${gigaPath}`);
}

const qwen = JSON.parse(await readFile(qwenPath, 'utf8'));
const giga = JSON.parse(await readFile(gigaPath, 'utf8'));

function scoreSubset(rows) {
  const ok = rows.filter((r) => r.status === 'ok');
  let famTp = 0, famFp = 0, famFn = 0, exactSet = 0, goldSoftline = 0;
  for (const r of rows) {
    const gs = new Set(r.goldFamilies ?? []);
    const ps = new Set(r.predictedFamilies ?? []);
    if (gs.size > 0) goldSoftline++;
    if (gs.size === ps.size && [...gs].every((x) => ps.has(x))) exactSet++;
    for (const x of ps) if (gs.has(x)) famTp++; else famFp++;
    for (const x of gs) if (!ps.has(x)) famFn++;
  }
  const elig = ok.filter((r) => r.goldEligibility);
  const eligOk = elig.filter((r) => r.predictedEligibility === r.goldEligibility).length;
  const falseElig = elig.filter((r) => r.predictedEligibility === 'eligible' && r.goldEligibility !== 'eligible').length;
  const cost = { usd: 0, rub: 0, commRub: 0, inTok: 0, outTok: 0, calls: 0 };
  return {
    total: rows.length,
    ok: ok.length,
    errors: rows.length - ok.length,
    posExact: ok.filter((r) => r.predictedPositionsCount === r.goldPositionsCount).length,
    eligOk,
    eligTotal: elig.length,
    falseElig,
    goldSoftline,
    exactSet,
    famTp,
    famFp,
    famFn,
    prec: famTp + famFp > 0 ? famTp / (famTp + famFp) : null,
    rec: famTp + famFn > 0 ? famTp / (famTp + famFn) : null,
    skuMatched: rows.filter((r) => r.hasCuratedSkuCandidates).length,
    cost,
  };
}

function attachSubsetCost(rows, costSummary, target) {
  const byDoc = costSummary?.byDocument ?? {};
  for (const r of rows) {
    const dc = byDoc[r.id];
    if (!dc) continue;
    target.calls += dc.calls;
    target.inTok += dc.totalInputTokens;
    target.outTok += dc.outputTokens;
    target.usd += dc.costUsd;
    target.rub += dc.costRub;
    target.commRub += dc.commercialEstimateRub;
  }
}

const gigaIds = new Set(giga.results.map((r) => r.id));
const qwenCommonRows = qwen.results.filter((r) => gigaIds.has(r.id));
const qwenIds = new Set(qwenCommonRows.map((r) => r.id));
const gigaCommonRows = giga.results.filter((r) => qwenIds.has(r.id));

const qFull = qwen.summary;
const qCommon = scoreSubset(qwenCommonRows);
const gCommon = scoreSubset(gigaCommonRows);
attachSubsetCost(qwenCommonRows, qwen.summary.costSummary, qCommon.cost);
attachSubsetCost(gigaCommonRows, giga.summary.costSummary, gCommon.cost);

const pct = (n) => (n === null ? '—' : `${(n * 100).toFixed(1)}%`);

const lines = [
  '# Сравнение E2E-бенчмарка: `qwen4-max` vs `GigaChat-4` (контроль)',
  '',
  `- Сгенерировано: \`${new Date().toISOString()}\``,
  `- Основной прогон \`qwen4-max\`: **${qFull.counts.total}** закупок (dev-сплит \`real-annotated-evals\`)`,
  `- Контрольный прогон \`GigaChat-4\`: **${giga.summary.counts.total}** закупок`,
  `- Общее парное пересечение: **${qCommon.total}** закупок`,
  '',
  '## 1. Парное сравнение на общих закупках',
  '',
  '| Метрика | `qwen4-max` (общие) | `GigaChat-4` (общие) | `qwen4-max` (весь dev) |',
  '| --- | ---: | ---: | ---: |',
  `| Успешное завершение | **${qCommon.ok}/${qCommon.total}** (${pct(qCommon.ok / qCommon.total)}) | ${gCommon.ok}/${gCommon.total} (${pct(gCommon.ok / gCommon.total)}) | ${qFull.counts.ok}/${qFull.counts.total} (${pct(qFull.counts.okRate)}) |`,
  `| Точное число позиций | ${qCommon.posExact}/${qCommon.ok} ok | ${gCommon.posExact}/${gCommon.ok} ok | ${qFull.positionCountExact.exactAmongOk}/${qFull.counts.ok} ok |`,
  `| Квалификация совпала / falseEligible | ${qCommon.eligOk}/${qCommon.eligTotal} (false=${qCommon.falseElig}) | ${gCommon.eligOk}/${gCommon.eligTotal} (false=${gCommon.falseElig}) | ${qFull.qualification.correct}/${qFull.qualification.evaluated} (false=${qFull.qualification.falseEligible}) |`,
  `| Softline семейства (TP / FP / FN) | ${qCommon.famTp} / ${qCommon.famFp} / ${qCommon.famFn} | ${gCommon.famTp} / ${gCommon.famFp} / ${gCommon.famFn} | ${qFull.softlineMatching.familyInstanceTp} / ${qFull.softlineMatching.familyInstanceFp} / ${qFull.softlineMatching.familyInstanceFn} |`,
  `| Softline Precision / Recall | ${pct(qCommon.prec)} / ${pct(qCommon.rec)} | ${pct(gCommon.prec)} / ${pct(gCommon.rec)} | ${pct(qFull.softlineMatching.familyPrecision)} / ${pct(qFull.softlineMatching.familyRecall)} |`,
  `| Закупки с кандидатами SKU Softline | ${qCommon.skuMatched} | ${gCommon.skuMatched} | ${qFull.offerFunnel.diagnosticSoftlineWithSkuCandidates} |`,
  `| Вызовы API (на общих закупках) | ${qCommon.cost.calls} | ${gCommon.cost.calls} | ${qFull.costSummary.totals.calls} |`,
  `| Вход / выход токенов | ${Math.round(qCommon.cost.inTok).toLocaleString('en-US')} / ${Math.round(qCommon.cost.outTok).toLocaleString('en-US')} | ${Math.round(gCommon.cost.inTok).toLocaleString('en-US')} / ${Math.round(gCommon.cost.outTok).toLocaleString('en-US')} | ${Math.round(qFull.costSummary.totals.totalInputTokens).toLocaleString('en-US')} / ${Math.round(qFull.costSummary.totals.outputTokens).toLocaleString('en-US')} |`,
  `| Расчётная стоимость (RUB / комм.) | ${qCommon.cost.rub.toFixed(2)} ₽ | ${gCommon.cost.rub.toFixed(2)} ₽ (комм. ${gCommon.cost.commRub.toFixed(2)} ₽) | ${qFull.costSummary.totals.costRub.toFixed(2)} ₽ |`,
  `| На 1 закупку (RUB / комм.) | ${(qCommon.cost.rub / qCommon.total).toFixed(2)} ₽ | ${(gCommon.cost.rub / gCommon.total).toFixed(2)} ₽ (комм. ${(gCommon.cost.commRub / gCommon.total).toFixed(2)} ₽) | ${qFull.costSummary.totals.avgCostRubPerDoc.toFixed(2)} ₽ |`,
  '',
  '## 2. Расхождения на общих закупках',
  '',
];

const gById = new Map(gigaCommonRows.map((r) => [r.id, r]));
for (const qr of qwenCommonRows) {
  const gr = gById.get(qr.id);
  if (qr.status !== gr.status || JSON.stringify(qr.predictedFamilies) !== JSON.stringify(gr.predictedFamilies)) {
    lines.push(
      `- \`${qr.id}\` (gold fam: ${qr.goldFamilies.join(',') || 'нет'}): qwen4-max=${qr.status} [${qr.predictedFamilies.join(',')}] vs gigachat4=${gr.status} [${gr.predictedFamilies.join(',')}]`,
    );
  }
}

await mkdir(resolve(repoRoot, 'outputs/e2e-eval'), { recursive: true });
await writeFile(outPath, lines.join('\n') + '\n');
console.log(JSON.stringify({ outPath, qCommon, gCommon }, null, 2));
