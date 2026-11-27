import test from 'node:test';
import assert from 'node:assert/strict';
import { procurementSourceText } from './source-text.js';

test('source context retains full requirements and amounts without introducing a second item enumeration', () => {
  const full = 'Позиция 1: ОС\n' + 'Требование '.repeat(100) + '\nЦена позиции 268 000,00 ₽\nШифрование обязательно';
  const rendered = procurementSourceText({ title: 'Поставка', items: [{ name: 'stale', quantity: null, unit: null }, { name: 'Неизвестно', quantity: null, unit: null }], features: [
    { featureId: 'items.source-context', value: full, evidence: [{ quote: 'Сокращённый фрагмент' }] },
    { featureId: 'items.source-quantities', value: '', evidence: [{ quote: '1. stale numbering' }] },
    { featureId: 'fixed.payment', value: 'После поставки', evidence: [{ quote: 'Оплата после поставки' }] },
  ] });
  assert.ok(rendered.includes(full));
  assert.ok(!rendered.includes('stale'));
  assert.ok(!rendered.includes('Сокращённый фрагмент'));
  assert.ok(rendered.includes('Оплата после поставки'));
});
