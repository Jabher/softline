import type { Eligibility, Procurement } from '@forge/domain';

export type PreFilterResult = {
  reject: boolean;
  reasons: string[];
};

/** Deterministic pre-LLM filter: rejects only confirmed hard-fail attributes, never nulls/unknowns. */
export function preFilterProcurement(p: Partial<Procurement>, now: Date): PreFilterResult {
  const reasons: string[] = [];
  if (
    p.features?.some(
      (f) => f.featureId === 'procedure.purpose' && f.value === 'prequalification',
    )
  ) {
    reasons.push('Предквалификация: включение в реестр, а не закупка с упрощённой подачей КП');
  }
  if (p.isSoftware === false) reasons.push('Программное обеспечение: критерий не выполнен');
  if (p.simplified === false) reasons.push('Упрощённая подача КП: критерий не выполнен');
  if (p.mspOnly === true) reasons.push('Только МСП: критерий не выполнен');
  if (p.status === 'closed') reasons.push('Приём закрыт');
  if (p.currency != null && p.currency !== 'RUB') reasons.push('Валюта не RUB');
  if (p.amountKopecks != null && p.amountKopecks > 100_000_000) {
    reasons.push('НМЦ превышает предел 1 млн RUB');
  }
  if (
    p.deadline != null &&
    Number.isFinite(Date.parse(p.deadline)) &&
    Date.parse(p.deadline) <= now.getTime()
  ) {
    reasons.push('Срок подачи истёк');
  }
  return { reject: reasons.length > 0, reasons };
}

export function qualify(p: Procurement, now: Date): Eligibility {
  const failures: string[] = [];
  const unknowns: string[] = [];
  for (const [label, value, wanted] of [
    ['Программное обеспечение', p.isSoftware, true],
    ['Упрощённая подача КП', p.simplified, true],
    ['Только МСП', p.mspOnly, false],
  ] as const) {
    if (value === null) unknowns.push(`${label}: неизвестно`);
    else if (value !== wanted) failures.push(`${label}: критерий не выполнен`);
  }
  if (p.status === 'closed') failures.push('Приём закрыт');
  else if (p.status === 'unknown') unknowns.push('Статус приёма неизвестен');
  if (p.amountKopecks === null || p.currency === null)
    unknowns.push('НМЦ или валюта неизвестны');
  else if (p.currency !== 'RUB' || p.amountKopecks > 100_000_000)
    failures.push('НМЦ не соответствует пределу 1 млн RUB');
  if (p.deadline === null || !Number.isFinite(Date.parse(p.deadline)))
    unknowns.push('Срок подачи неизвестен');
  else if (Date.parse(p.deadline) <= now.getTime())
    failures.push('Срок подачи истёк');
  return failures.length
    ? { kind: 'rejected', reasons: failures }
    : unknowns.length
      ? { kind: 'needs-review', reasons: unknowns }
      : {
          kind: 'eligible',
          reasons: ['Обязательные критерии закупки подтверждены'],
        };
}
