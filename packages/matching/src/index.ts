import type { Offer, OfferLine, Procurement, Product, Requirement } from '@forge/domain';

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
      if (item.unit !== null && item.unit !== product.unit) return [];
      const failures: string[] = [];
      const unknowns: string[] = [];
      for (const requirement of item.requirements) {
        if (requirement.importance !== 'mandatory') continue;
        const result = checkRequirement(product, requirement);
        if (result === 'fail') failures.push(requirement.id);
        if (result === 'unknown') unknowns.push(requirement.id);
      }
      return failures.length ? [] : [{ product, unknowns }];
    });
    viable.sort((a, b) => a.unknowns.length - b.unknowns.length || (item.quantity === null ? Number.MAX_SAFE_INTEGER : Math.ceil(item.quantity / a.product.packSize) * (a.product.priceKopecks ?? Number.MAX_SAFE_INTEGER)) - (item.quantity === null ? Number.MAX_SAFE_INTEGER : Math.ceil(item.quantity / b.product.packSize) * (b.product.priceKopecks ?? Number.MAX_SAFE_INTEGER)));
    const best = viable[0];
    if (!best) { unmatched = true; reasons.push(`Для позиции ${item.id} нет товара с подходящей метрикой и обязательными требованиями`); continue; }
    const packs = item.quantity === null ? 0 : Math.ceil(item.quantity / best.product.packSize);
    const quantity = packs * best.product.packSize;
    const totalKopecks = best.product.priceKopecks === null || item.quantity === null ? null : packs * best.product.priceKopecks;
    const lineReasons = best.unknowns.map((id) => `Неизвестно соответствие обязательному требованию ${id} для ${best.product.sku}`);
    if (item.unit === null) lineReasons.push('Метрика позиции неизвестна');
    if (item.quantity === null) lineReasons.push('Количество позиции неизвестно');
    if (best.product.priceKopecks === null) lineReasons.push('Подтверждённая цена недоступна');
    if (best.product.vatRate === null) lineReasons.push('Подтверждённая ставка НДС недоступна');
    if (lineReasons.length) review = true;
    lines.push({ itemId: item.id, product: best.product, packs, quantity, totalKopecks, reasons: lineReasons });
  }
  if (procurement.items.length === 0) { unmatched = true; reasons.push('В закупке нет извлечённых позиций'); }
  if (unmatched) return { procurementId: procurement.id, status: 'unmatched', lines, totalKopecks: null, reasons };
  const totals = lines.map((line) => line.totalKopecks);
  const totalKopecks = totals.every((amount) => amount !== null) ? totals.reduce<number>((sum, amount) => sum + (amount ?? 0), 0) : null;
  if (totalKopecks !== null && procurement.amountKopecks !== null && totalKopecks > procurement.amountKopecks) { review = true; reasons.push('Стоимость предложения превышает НМЦ'); }
  for (const line of lines) reasons.push(...line.reasons);
  return { procurementId: procurement.id, status: review ? 'needs-review' : 'ready', lines, totalKopecks, reasons };
}
