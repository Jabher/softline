import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { procurementSchema } from '@forge/domain';
import { qualify, preFilterProcurement } from './index.js';

test('preFilterProcurement rejects only deterministic hard-fails and spares unknown fields', () => {
  assert.deepEqual(
    preFilterProcurement(
      { status: 'unknown', amountKopecks: null, currency: null, deadline: null },
      new Date('2026-11-26'),
    ),
    { reject: false, reasons: [] },
  );
  const overBudget = preFilterProcurement(
    { status: 'open', amountKopecks: 150_000_000, currency: 'RUB', deadline: '2026-12-01T00:00:00Z' },
    new Date('2026-11-26'),
  );
  assert.equal(overBudget.reject, true);
  assert.ok(overBudget.reasons.some((r) => r.includes('1 млн RUB')));

  const expired = preFilterProcurement(
    { deadline: '2026-11-25T00:00:00Z', amountKopecks: 50_000_000, currency: 'RUB' },
    new Date('2026-11-26'),
  );
  assert.equal(expired.reject, true);
  assert.ok(expired.reasons.some((r) => r.includes('Срок подачи истёк')));

  const preq = preFilterProcurement(
    { features: [{ featureId: 'procedure.purpose', status: 'known', value: 'prequalification', evidence: [] }] },
    new Date('2026-11-26'),
  );
  assert.equal(preq.reject, true);
});

const base = {
  id: 'p',
  externalId: 'p',
  sourceId: 'test',
  url: 'https://example.invalid/p',
  title: 'ПО',
  customer: null,
  observedAt: '2026-11-26T00:00:00Z',
  publishedAt: null,
  deadline: '2026-12-01T00:00:00Z',
  provenance: 'mock',
  documentId: 'd',
  status: 'open',
  amountKopecks: 100_000_000,
  currency: 'RUB',
  isSoftware: true,
  simplified: true,
  mspOnly: false,
  hasSpecification: false,
  payment: 'Постоплата',
  contract: null,
  delivery: null,
  quoteValidUntil: null,
  features: [],
  items: [],
};

test('inclusive amount boundary; unknown is not rejection; postpayment allowed', () => {
  assert.equal(
    qualify(procurementSchema.parse(base), new Date('2026-11-26')).kind,
    'eligible',
  );
  assert.equal(
    qualify(
      procurementSchema.parse({ ...base, mspOnly: null }),
      new Date('2026-11-26'),
    ).kind,
    'needs-review',
  );
  assert.equal(
    qualify(
      procurementSchema.parse({ ...base, mspOnly: true }),
      new Date('2026-11-26'),
    ).kind,
    'rejected',
  );
  assert.equal(
    qualify(procurementSchema.parse(base), new Date('2026-12-02')).kind,
    'rejected',
  );
});
