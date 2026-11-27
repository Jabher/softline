import type { Offer, OfferLine, Procurement, Product, Requirement, TaxBasis } from '@forge/domain';

function comparableLineTotal(line: OfferLine, procurementTaxBasis: TaxBasis): number | null {
  if (line.totalKopecks === null) return null;
  if (line.product.taxTreatment === 'no-vat' || line.product.taxTreatment === 'vat-0') return line.totalKopecks;
  if (procurementTaxBasis === 'unknown') return null;
  if (line.product.taxBasis === procurementTaxBasis) return line.totalKopecks;
  if (line.product.taxBasis === 'unknown' || line.product.vatRate === null) return null;
  if (procurementTaxBasis === 'excluded' && line.product.taxBasis === 'included') {
    return Math.round(line.totalKopecks * 100 / (100 + line.product.vatRate));
  }
  if (procurementTaxBasis === 'included' && line.product.taxBasis === 'excluded') {
    return Math.round(line.totalKopecks * (100 + line.product.vatRate) / 100);
  }
  return null;
}

type MetricUnitInfo = {
  kind: 'generic' | 'concrete';
  canonical: string;
};

const GENERIC_UNITS = new Set([
  'шт',
  'штука',
  'штук',
  'усл ед',
  'условная единица',
  'усл единица',
  'ед',
  'единица',
  'комплект',
  'компл',
  'набор',
  'пакет',
]);

function normalizeMetricUnit(unit: string): MetricUnitInfo {
  const cleaned = unit
    .trim()
    .replace(/\./gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
    .toLocaleLowerCase('ru');
  if (GENERIC_UNITS.has(cleaned)) {
    return { kind: 'generic', canonical: 'generic' };
  }
  if (/^(?:устройств[ао]?|device|пк|pc|арм|ам|рабоч(?:ее|их)\s+мест[ао]?|хост(?:а|ов)?|уз(?:ел|ла|лов))$/iu.test(cleaned)) {
    return { kind: 'concrete', canonical: 'устройство' };
  }
  if (/^(?:сервер(?:а|ов)?|server)$/iu.test(cleaned)) {
    return { kind: 'concrete', canonical: 'сервер' };
  }
  if (/^(?:пользовател(?:ь|я|ей|ю)?|user|учетн(?:ая|ую|ых)\s+запис(?:ь|и|ей))$/iu.test(cleaned)) {
    return { kind: 'concrete', canonical: 'пользователь' };
  }
  if (/^(?:лицензи(?:я|и|й|ю)?|license|lic)$/iu.test(cleaned)) {
    return { kind: 'concrete', canonical: 'лицензия' };
  }
  return { kind: 'concrete', canonical: cleaned };
}

function isMediaPackProduct(product: Product): boolean {
  const feat = product.features.find((f) => f.featureId === 'softline.mediaPack');
  return feat?.status === 'known' && feat.value === true;
}

function productValue(product: Product, featureId: string): string | number | boolean | null {
  if (featureId === 'license.kind') return product.licenseKind;
  if (featureId === 'license.metric') return product.unit;
  const feature = product.features.find((value) => value.featureId === featureId);
  return feature?.status === 'known' ? feature.value : null;
}

function checkRequirement(product: Product, requirement: Requirement): 'pass' | 'fail' | 'unknown' {
  const actual = productValue(product, requirement.featureId);
  if (actual === null) return 'unknown';
  const wanted = requirement.value;
  if (requirement.operator === 'eq') return actual === wanted ? 'pass' : 'fail';
  if (requirement.operator === 'contains') return typeof actual === 'string' && typeof wanted === 'string' ? (actual.toLocaleLowerCase('ru').includes(wanted.toLocaleLowerCase('ru')) ? 'pass' : 'fail') : 'unknown';
  if (typeof actual !== 'number' || typeof wanted !== 'number') return 'unknown';
  return requirement.operator === 'gte' ? (actual >= wanted ? 'pass' : 'fail') : (actual <= wanted ? 'pass' : 'fail');
}

/** candidateIdsByItem is a reviewed relevance shortlist. Without it, relevance remains unknown. */
export function matchOffer(procurement: Procurement, products: readonly Product[], candidateIdsByItem?: Readonly<Record<string, readonly string[]>>): Offer {
  const lines: OfferLine[] = [];
  const reasons: string[] = [];
  let unmatched = false;
  let review = false;
  if (procurement.features.find((feature) => feature.featureId === 'extraction.complete')?.value !== true) { review = true; reasons.push('Извлечение требований не завершено'); }
  for (const item of procurement.items) {
    const candidateIds = candidateIdsByItem?.[item.id];
    const normalize = (value: string): string => value.trim().replace(/\s+/gu, ' ').toLocaleLowerCase('ru');
    const candidates = candidateIds === undefined ? products.filter((product) => normalize(product.name) === normalize(item.name)) : products.filter((product) => candidateIds.includes(product.id));
    const viable = candidates.flatMap((product) => {
      let unitNeedsReview: string | null = null;
      if (item.unit !== null) {
        const itemUnit = normalizeMetricUnit(item.unit);
        const prodUnit = normalizeMetricUnit(product.unit);
        if (
          itemUnit.kind === 'concrete' &&
          prodUnit.kind === 'concrete' &&
          itemUnit.canonical !== prodUnit.canonical
        ) {
          return [];
        }
        if (itemUnit.canonical !== prodUnit.canonical) {
          unitNeedsReview = `Обобщённая единица закупки («${item.unit}») сопоставлена с «${product.unit}» — требуется проверка метрики`;
        }
      }
      const failures: string[] = [];
      const unknowns: string[] = [];
      for (const requirement of item.requirements) {
        if (requirement.importance !== 'mandatory') continue;
        const result = checkRequirement(product, requirement);
        if (result === 'fail') failures.push(requirement.id);
        if (result === 'unknown') unknowns.push(requirement.id);
      }
      return failures.length ? [] : [{ product, unknowns, unitNeedsReview }];
    });
    viable.sort(
      (a, b) =>
        Number(isMediaPackProduct(a.product)) - Number(isMediaPackProduct(b.product)) ||
        a.unknowns.length - b.unknowns.length ||
        Number(Boolean(a.unitNeedsReview)) - Number(Boolean(b.unitNeedsReview)) ||
        (item.quantity === null
          ? Number.MAX_SAFE_INTEGER
          : Math.ceil(item.quantity / a.product.packSize) * (a.product.priceKopecks ?? Number.MAX_SAFE_INTEGER)) -
          (item.quantity === null
            ? Number.MAX_SAFE_INTEGER
            : Math.ceil(item.quantity / b.product.packSize) * (b.product.priceKopecks ?? Number.MAX_SAFE_INTEGER)),
    );
    const best = viable[0];
    if (!best) { unmatched = true; reasons.push(`Для позиции ${item.id} нет товара с подходящей метрикой и обязательными требованиями`); continue; }
    const packs = item.quantity === null ? 0 : Math.ceil(item.quantity / best.product.packSize);
    const quantity = packs * best.product.packSize;
    const totalKopecks = best.product.priceKopecks === null || item.quantity === null ? null : packs * best.product.priceKopecks;
    const lineReasons = best.unknowns.map((id) => `Неизвестно соответствие обязательному требованию ${id} для ${best.product.sku}`);
    if (best.unitNeedsReview) lineReasons.push(best.unitNeedsReview);
    if (item.unit === null) lineReasons.push('Метрика позиции неизвестна');
    if (item.quantity === null) lineReasons.push('Количество позиции неизвестно');
    if (best.product.priceKopecks === null) lineReasons.push('Подтверждённая цена недоступна');
    if ((best.product.taxTreatment === 'vat' || best.product.taxTreatment === 'unknown') && best.product.vatRate === null) lineReasons.push('Подтверждённая ставка НДС недоступна');
    if (lineReasons.length) review = true;
    lines.push({ itemId: item.id, product: best.product, packs, quantity, totalKopecks, reasons: lineReasons });
  }
  if (procurement.items.length === 0) { unmatched = true; reasons.push('В закупке нет извлечённых позиций'); }
  if (unmatched) return { procurementId: procurement.id, status: 'unmatched', lines, totalKopecks: null, reasons };
  const totals = lines.map((line) => line.totalKopecks);
  const totalKopecks = totals.every((amount) => amount !== null) ? totals.reduce<number>((sum, amount) => sum + (amount ?? 0), 0) : null;
  if (totalKopecks !== null && procurement.amountKopecks !== null) {
    if (procurement.taxBasis === 'unknown') {
      if (totalKopecks > procurement.amountKopecks) {
        review = true;
        reasons.push('Стоимость предложения превышает НМЦ; базис НДС НМЦ неизвестен');
      }
    } else {
      const comparableTotals = lines.map((line) => comparableLineTotal(line, procurement.taxBasis));
      const comparableTotal = comparableTotals.every((amount) => amount !== null)
        ? comparableTotals.reduce<number>((sum, amount) => sum + (amount ?? 0), 0)
        : null;
      if (comparableTotal !== null) {
        if (comparableTotal > procurement.amountKopecks) {
          review = true;
          reasons.push('Стоимость предложения превышает НМЦ');
        }
      } else if (totalKopecks > procurement.amountKopecks) {
        review = true;
        reasons.push('Стоимость предложения превышает НМЦ; базис НДС товара неизвестен');
      }
    }
  }
  for (const line of lines) reasons.push(...line.reasons);
  return { procurementId: procurement.id, status: review ? 'needs-review' : 'ready', lines, totalKopecks, reasons };
}
