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

function isPlaceholderProduct(product: Product): boolean {
  const feat = product.features.find((f) => f.featureId === 'softline.isPlaceholder');
  return feat?.status === 'known' && feat.value === true;
}

function isVendorFallbackProduct(product: Product): boolean {
  const feat = product.features.find((f) => f.featureId === 'softline.isVendorFallback');
  return feat?.status === 'known' && feat.value === true;
}

function productValue(product: Product, featureId: string): string | number | boolean | null {
  if (featureId === 'license.kind') return product.licenseKind;
  if (featureId === 'license.metric') return product.unit;
  if (featureId === 'softline.mediaPack') return isMediaPackProduct(product);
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
    const wantsMediaPack = item.requirements.some(
      (req) => req.importance === 'mandatory' && req.featureId === 'softline.mediaPack' && req.value === true,
    );
    const viable = candidates.flatMap((product) => {
      const placeholder = isPlaceholderProduct(product);
      let unitNeedsReview: string | null = null;
      const failures: string[] = [];
      const unknowns: string[] = [];

      if (placeholder) {
        if (item.unit !== null) {
          const itemUnit = normalizeMetricUnit(item.unit);
          const prodUnit = normalizeMetricUnit(product.unit);
          if (itemUnit.canonical !== prodUnit.canonical) {
            unitNeedsReview = `Метрика закупки («${item.unit}») и конфигурация уточняются по запросу`;
          }
        }
        for (const requirement of item.requirements) {
          if (requirement.importance !== 'mandatory') continue;
          const result = checkRequirement(product, requirement);
          if (result !== 'pass') unknowns.push(requirement.id);
        }
        return [{ product, unknowns, unitNeedsReview, placeholder: true }];
      }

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
      for (const requirement of item.requirements) {
        if (requirement.importance !== 'mandatory') continue;
        const result = checkRequirement(product, requirement);
        if (result === 'fail') failures.push(requirement.id);
        if (result === 'unknown') unknowns.push(requirement.id);
      }
      return failures.length ? [] : [{ product, unknowns, unitNeedsReview, placeholder: false }];
    });
    viable.sort((a, b) => {
      if (a.placeholder !== b.placeholder) return Number(a.placeholder) - Number(b.placeholder);
      if (!wantsMediaPack) {
        const mediaCmp = Number(isMediaPackProduct(a.product)) - Number(isMediaPackProduct(b.product));
        if (mediaCmp !== 0) return mediaCmp;
      }
      const unknownCmp = a.unknowns.length - b.unknowns.length;
      if (unknownCmp !== 0) return unknownCmp;
      const unitCmp = Number(Boolean(a.unitNeedsReview)) - Number(Boolean(b.unitNeedsReview));
      if (unitCmp !== 0) return unitCmp;
      if (item.quantity !== null) {
        const packsA = Math.ceil(item.quantity / a.product.packSize);
        const packsB = Math.ceil(item.quantity / b.product.packSize);
        if (a.product.priceKopecks !== null && b.product.priceKopecks !== null) {
          const priceCmp = packsA * a.product.priceKopecks - packsB * b.product.priceKopecks;
          if (priceCmp !== 0) return priceCmp;
        }
        const overageA = packsA * a.product.packSize - item.quantity;
        const overageB = packsB * b.product.packSize - item.quantity;
        if (overageA !== overageB) return overageA - overageB;
        if (packsA !== packsB) return packsA - packsB;
      }
      return a.product.sku.localeCompare(b.product.sku);
    });
    const best = viable[0];
    if (!best) { unmatched = true; reasons.push(`Для позиции ${item.id} нет товара с подходящей метрикой и обязательными требованиями`); continue; }
    const packs = item.quantity === null ? 0 : Math.ceil(item.quantity / best.product.packSize);
    const quantity = packs * best.product.packSize;
    const totalKopecks = best.product.priceKopecks === null || item.quantity === null ? null : packs * best.product.priceKopecks;
    const lineReasons = best.placeholder
      ? [
          isVendorFallbackProduct(best.product)
            ? 'Вендор Softline определён, но редакция не указана в карточке — уточнить редакцию, артикул и цену'
            : 'Артикул и цена требуют уточнения в конфигураторе / у пресейла',
          ...(best.unitNeedsReview ? [best.unitNeedsReview] : []),
          ...(item.quantity === null ? ['Количество позиции неизвестно'] : []),
        ]
      : [
          ...best.unknowns.map((id) => `Неизвестно соответствие обязательному требованию ${id} для ${best.product.sku}`),
          ...(best.unitNeedsReview ? [best.unitNeedsReview] : []),
          ...(item.unit === null ? ['Метрика позиции неизвестна'] : []),
          ...(item.quantity === null ? ['Количество позиции неизвестно'] : []),
          ...(best.product.priceKopecks === null ? ['Подтверждённая цена недоступна'] : []),
          ...((best.product.taxTreatment === 'vat' || best.product.taxTreatment === 'unknown') && best.product.vatRate === null
            ? ['Подтверждённая ставка НДС недоступна']
            : []),
        ];
    if (lineReasons.length) review = true;
    lines.push({ itemId: item.id, product: best.product, packs, quantity, totalKopecks, reasons: lineReasons });
  }
  if (procurement.items.length === 0) { unmatched = true; reasons.push('В закупке нет извлечённых позиций'); }
  if (unmatched) {
    if (lines.length === 0) {
      return { procurementId: procurement.id, status: 'unmatched', lines, totalKopecks: null, reasons };
    }
    const partialReasons = [
      `Частичное покрытие лота: подобрано ${lines.length} из ${procurement.items.length} позиций`,
      ...reasons,
      ...lines.flatMap((line) => line.reasons),
    ];
    return {
      procurementId: procurement.id,
      status: 'needs-review',
      lines,
      totalKopecks: null,
      reasons: [...new Set(partialReasons)],
    };
  }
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
  return { procurementId: procurement.id, status: review ? 'needs-review' : 'ready', lines, totalKopecks, reasons: [...new Set(reasons)] };
}

export {
  buildProcurementProjection,
  buildCandidateIdsByItem,
  type BuildProjectionOptions,
} from './projection.js';
