import { createHash } from 'node:crypto';
import { procurementSchema, type Procurement } from '@forge/domain';
import type { Observation, EvidenceRef } from '@forge/source-contract';

export function semanticHash(observation: Observation): string {
  return createHash('sha256').update(JSON.stringify(observation.records, (key, value) => key === 'evidence' ? undefined : value)).digest('hex');
}
export function projectObservation(observation: Observation, readError: string | null = null): Procurement[] {
  const value = <T>(field: { state: string; value?: T }): T | null => field.state === 'known' ? field.value ?? null : null;
  return observation.records.flatMap(record => {
    if (record.kind !== 'procurement') return [];
    const p = record.data;
    const price = p.prices.entries.find(price => price.scope.kind === 'procedure' && ['ceiling', 'initial'].includes(price.kind));
    const amount = price ? value(price.amount) : null;
    let amountKopecks: number | null = null;
    if (price?.currency.state === 'known' && price.currency.value === 'RUB' && typeof amount === 'string' && /^\d+(\.\d{1,2})?$/u.test(amount)) { const [whole, fraction = ''] = amount.split('.'); const integer = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0')); if (integer <= BigInt(Number.MAX_SAFE_INTEGER)) amountKopecks = Number(integer); }
    const ev = (evidence: EvidenceRef[]) => evidence.map(e => ({ sourceUrl: observation.sourceUrl, quote: e.quote ?? '', observedAt: observation.observedAt, documentId: observation.observationId }));
    const features = [];
    const fixed = [ ['fixed.title', p.title], ['fixed.payment', p.terms.payment], ['fixed.delivery', p.terms.delivery], ['procedure.method', p.procedure.method], ['procedure.purpose', p.procedure.purpose], ['source.origin', record.identity.originPlatform] ] as const;
    for (const [featureId, field] of fixed) if (field.state === 'known') features.push({ featureId, status: 'known', value: field.value, evidence: ev(field.evidence) });
    if (price?.amount.state === 'known') features.push({ featureId: 'price.amount', status: 'known', value: price.amount.value, evidence: ev(price.amount.evidence) });
    if (price?.tax.state === 'known') features.push({ featureId: 'price.tax-basis', status: 'known', value: price.tax.value.basis, evidence: ev(price.tax.evidence) });
    const quantities = p.unassignedItems.entries.flatMap(item => item.quantity.state === 'known' ? [{ id: item.id, value: item.quantity.value, evidence: item.quantity.evidence }] : []);
    if (quantities.length) features.push({ featureId: 'items.source-quantities', status: 'known', value: JSON.stringify(quantities.map(({ id, value }) => ({ id, value }))), evidence: ev(quantities.flatMap(item => item.evidence)) });
    const itemContext = p.unassignedItems.entries.map((item, index) => {
      const title = value(item.title);
      const description = value(item.description);
      const prices = item.prices.entries.flatMap(price => price.amount.state === 'known' && ['unit', 'line-total'].includes(price.kind)
        ? [`${price.kind === 'unit' ? 'Цена за единицу' : 'Сумма позиции'}: ${price.amount.evidence[0]?.quote ?? price.amount.value}`] : []).join('\n');
      return `Позиция ${index + 1}: ${title ?? 'Название не указано'}\nКоличество по карточке: ${value(item.quantity) ?? 'не указано'} ${value(item.unit)?.raw ?? ''}\n${prices}\n${description ?? 'Описание не опубликовано'}`;
    });
    if (itemContext.length) features.push({ featureId: 'items.source-context', status: 'known', value: ['Перечень позиций карточки:', ...p.unassignedItems.entries.map((item, index) => `Позиция ${index + 1}: ${value(item.title) ?? 'Название не указано'}`), 'Подробные данные по тем же позициям:', ...itemContext].join('\n'), evidence: ev(p.unassignedItems.entries.flatMap(item => [item.title, item.description, item.quantity, item.unit, ...item.prices.entries.map(price => price.amount)].flatMap(field => field.state === 'known' ? field.evidence : []))) });
    if (p.description.state === 'known') {
      const context = features.find(f => f.featureId === 'items.source-context');
      if (context) context.value = `${p.description.value}\n${context.value}`;
      else features.push({featureId:'items.source-context',status:'known',value:p.description.value,evidence:ev(p.description.evidence)});
    }
    if (observation.observedVia.platform !== 'b2b-center') features.push({featureId:'source.partial',status:'known',value:true,evidence:[]});
    const organizer = p.parties.entries.find(party => party.role === 'organizer');
    if (organizer?.name.state === 'known') features.push({ featureId: 'party.organizer', status: 'known', value: organizer.name.value, evidence: ev(organizer.name.evidence) });
    const deadline = value(p.dates.submissionEndsAt)?.instantUtc ?? null;
    if (p.dates.submissionEndsAt.state === 'known') features.push({ featureId: 'fixed.deadline', status: 'known', value: deadline ?? p.dates.submissionEndsAt.value.raw, evidence: ev(p.dates.submissionEndsAt.evidence) });
    if (readError) features.push({ featureId: 'scan.read-error', status: 'known', value: readError, evidence: [] });
    const method = value(p.procedure.method);
    const explicitCompetition = (typeof method === 'string' && /аукцион|конкурс/iu.test(method)) || value(p.procedure.purpose) === 'prequalification';
    const stage = value(p.stage);
    return [procurementSchema.parse({
      id: record.identity.sourceRecordKey, externalId: record.identity.identifiers[0]?.value ?? record.identity.sourceRecordKey,
      sourceId: observation.observedVia.platform, url: value(record.identity.canonicalUrl) ?? observation.sourceUrl, title: value(p.title) ?? 'Не разобрано',
      customer: value(p.parties.entries.find(party => party.role === 'buyer')?.name ?? { state: 'unknown' }),
      observedAt: observation.observedAt, publishedAt: value(p.dates.publishedAt)?.instantUtc ?? null, deadline,
      provenance: observation.provenance, documentId: observation.observationId,
      status: readError ? 'unknown' : stage === 'accepting' ? 'open' : stage && ['completed', 'cancelled', 'failed', 'archived'].includes(stage) ? 'closed' : 'unknown',
      amountKopecks, currency: price ? value(price.currency) : null,
      isSoftware: null, simplified: explicitCompetition ? false : null, mspOnly: null, hasSpecification: null,
      payment: value(p.terms.payment), contract: value(p.terms.contract), delivery: value(p.terms.delivery), quoteValidUntil: null,
      attachments: p.attachments.entries.map(a => ({ id: a.id, name: value(a.name) ?? 'Без имени', url: value(a.url) })),
      features, items: p.unassignedItems.entries.map(item => ({ id: item.id, name: value(item.title) ?? 'Неизвестно', quantity: item.quantity.state === 'known' && Number.isFinite(Number(item.quantity.value)) && Number(item.quantity.value) > 0 ? Number(item.quantity.value) : null, unit: value(item.unit)?.raw ?? null, requirements: [] })),
    })];
  });
}
