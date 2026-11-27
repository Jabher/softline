import test from 'node:test';
import assert from 'node:assert/strict';
import { locateGroundedQuote, normalizeCurrencyCode } from './quote.js';

test('locateGroundedQuote matches exact slices and rejects blank/fabricated quotes', () => {
  const source = 'Поставка ПО Dr.Web Desktop Security — 1 шт. Стоимость: 45 000,00 ₽.';
  assert.deepEqual(locateGroundedQuote(source, 'Dr.Web Desktop Security'), {
    quote: 'Dr.Web Desktop Security',
    exact: true,
  });
  assert.equal(locateGroundedQuote(source, ''), null);
  assert.equal(locateGroundedQuote(source, '   \n\t '), null);
  assert.equal(locateGroundedQuote(source, 'Kaspersky Endpoint Security'), null);
});

test('locateGroundedQuote resolves 1:1 typographic differences and returns verbatim source slice', () => {
  const curlySource = 'Комплектация: «Komplete 26 Collector’s Edition» — 1\u00A0шт.';
  const asciiQuote = '"Komplete 26 Collector\'s Edition" - 1 шт.';
  const grounded = locateGroundedQuote(curlySource, asciiQuote);
  assert.deepEqual(grounded, {
    quote: '«Komplete 26 Collector’s Edition» — 1\u00A0шт.',
    exact: false,
  });
  assert.ok(curlySource.includes(grounded.quote));
});

test('locateGroundedQuote never ignores real wording or punctuation substitutions outside typography', () => {
  const source = 'Лицензия на 12 месяцев.';
  assert.equal(locateGroundedQuote(source, 'Лицензия на 24 месяца.'), null);
  assert.equal(locateGroundedQuote(source, 'Лицензия, на 12 месяцев.'), null);
});

test('normalizeCurrencyCode normalizes common symbols to ISO-4217 while preserving unknown non-empty codes', () => {
  assert.equal(normalizeCurrencyCode(null), null);
  assert.equal(normalizeCurrencyCode('   '), null);
  assert.equal(normalizeCurrencyCode('₽'), 'RUB');
  assert.equal(normalizeCurrencyCode(' руб. '), 'RUB');
  assert.equal(normalizeCurrencyCode('Р'), 'RUB');
  assert.equal(normalizeCurrencyCode('RUR'), 'RUB');
  assert.equal(normalizeCurrencyCode('$'), 'USD');
  assert.equal(normalizeCurrencyCode('€'), 'EUR');
  assert.equal(normalizeCurrencyCode('CNY'), 'CNY');
});
