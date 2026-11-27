import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSoftlineFamilyEntries,
  buildSoftlineFamilyPlaceholders,
  buildSoftlineVendorPlaceholders,
  curateSoftlineCatalog,
  matchSoftlineVendorKey,
  parseCatalog,
} from './index.js';

test('catalog rejects duplicate SKU and preserves unknown price', () => {
  const product = {
    id: 'p1',
    sku: 'SKU',
    name: 'License',
    url: 'https://example.org/p1',
    category: 'software',
    licenseKind: 'new',
    unit: 'user',
    packSize: 1,
    priceKopecks: null,
    vatRate: null,
    observedAt: '2026-11-26T00:00:00Z',
    provenance: 'replay',
    features: [],
  };
  assert.equal(parseCatalog([product])[0]?.priceKopecks, null);
  assert.throws(() => parseCatalog([product, { ...product, id: 'p2' }]));
});

test('curateSoftlineCatalog filters insufficient SKUs and parses Softline excerpt deterministically', () => {
  const rawCatalog = {
    schemaVersion: 1,
    collectedAt: '2026-11-26T19:44:15.161Z',
    source: 'https://store.softline.ru',
    rawIndex: [
      {
        requestedUrl: 'https://store.softline.ru/astralinux/ald-pro/',
        finalUrl: 'https://store.softline.ru/astralinux/ald-pro/',
        file: 'raw/ald-pro.html',
      },
      {
        requestedUrl: 'https://store.softline.ru/vendor/svc/',
        finalUrl: 'https://store.softline.ru/vendor/svc/',
        file: 'raw/svc.html',
      },
    ],
    products: [
      {
        vendorKey: 'astra',
        vendor: 'ГК Астра (Rusbitech)',
        familyId: '287015',
        name: 'ALD Pro',
        url: 'https://store.softline.ru/astralinux/ald-pro/',
        description: 'Автоматизирует решение задач администратора',
        skus: [
          {
            sku: 'AD2100X8610DIG1D8SR02-SO12',
            name: 'Группа Астра Программный комплекс ALD Pro, Лицензия на 8 управляемых устройств, на 12 мес.',
            description: 'Автоматизирует решение задач администратора',
            url: 'https://store.softline.ru/astralinux/ad2100x8610dig1d8sr02-so12-445083/',
            price: '121480',
            priceCurrency: 'RUB',
            availability: 'https://schema.org/InStock',
            evidence: {
              sourceUrl: 'https://store.softline.ru/astralinux/ald-pro/',
            },
          },
          {
            sku: 'BAD-OUTOFSTOCK',
            name: 'Нет в наличии',
            url: 'https://store.softline.ru/astralinux/bad/',
            price: '1000',
            priceCurrency: 'RUB',
            availability: 'OutOfStock',
          },
          {
            sku: 'BAD-USD',
            name: 'Валюта не RUB',
            url: 'https://store.softline.ru/astralinux/usd/',
            price: '100',
            priceCurrency: 'USD',
            availability: 'InStock',
          },
          {
            sku: 'BAD-ZERO',
            name: 'Нулевая цена',
            url: 'https://store.softline.ru/astralinux/zero/',
            price: '0',
            priceCurrency: 'RUB',
            availability: 'InStock',
          },
          {
            sku: '',
            name: 'Без SKU',
            url: 'https://store.softline.ru/astralinux/nosku/',
            price: '100',
            priceCurrency: 'RUB',
            availability: 'InStock',
          },
        ],
      },
      {
        vendorKey: 'vendor',
        vendor: 'Вендор',
        familyId: '999',
        name: 'Сервис',
        url: 'https://store.softline.ru/vendor/svc/',
        description: 'Продление подписки',
        skus: [
          {
            sku: 'RENEW-25U',
            name: 'Продление лицензии на 25 пользователей, бессрочная',
            url: 'https://store.softline.ru/vendor/renew-25u/',
            price: 45000.5,
            priceCurrency: 'RUB',
            availability: 'InStock',
            evidence: {
              sourceUrl: 'https://store.softline.ru/vendor/svc/',
            },
          },
          {
            sku: 'AD2100X8610DIG1D8SR02-SO12',
            name: 'Дублирующий SKU',
            url: 'https://store.softline.ru/vendor/dup/',
            price: '121480',
            priceCurrency: 'RUB',
            availability: 'InStock',
          },
        ],
      },
      {
        vendorKey: 'other',
        vendor: 'Другой вендор',
        familyId: '1001',
        name: 'Миграция',
        url: 'https://store.softline.ru/other/mig/',
        skus: [
          {
            sku: 'UPG-1',
            name: 'Переход на новую версию, на 5 серверов',
            url: 'https://store.softline.ru/other/upg-1/',
            price: '30000',
            priceCurrency: 'RUB',
            availability: 'InStock',
          },
        ],
      },
    ],
  };

  const rawHtmlByFile = new Map<string, string>([
    [
      'raw/ald-pro.html',
      '<div>Включено в Единый реестр российского ПО (ЕРРП), НДС 0%</div>',
    ],
    ['raw/svc.html', '<div>Цена указана с НДС 22%</div>'],
  ]);

  const result = curateSoftlineCatalog(rawCatalog, { rawHtmlByFile });
  assert.equal(result.stats.totalRawSkus, 8);
  assert.equal(result.stats.excludedInsufficientData, 2);
  assert.equal(result.stats.duplicateSkusSkipped, 1);
  assert.equal(result.stats.curatedCount, 5);

  assert.equal(parseCatalog(result.products).length, 5);

  const ald = result.products[0]!;
  assert.equal(ald.sku, 'AD2100X8610DIG1D8SR02-SO12');
  assert.equal(ald.priceKopecks, null);
  assert.equal(ald.licenseKind, 'new');
  assert.equal(ald.unit, 'устройство');
  assert.equal(ald.packSize, 8);
  assert.equal(ald.taxTreatment, 'vat-0');
  assert.equal(ald.vatRate, 0);
  assert.equal(ald.observedAt, '2026-11-26T19:44:15.161Z');
  assert.equal(ald.provenance, 'live');
  assert.equal(
    ald.features.find((f) => f.featureId === 'softline.familyId')?.value,
    '287015',
  );
  assert.equal(
    ald.features.find((f) => f.featureId === 'license.term')?.value,
    'P12M',
  );

  // Retail prices are stripped across all SKUs (including BAD-USD / BAD-ZERO which remain valid in-stock SKUs once price filtering is removed).
  const renew = result.products.find((p) => p.sku === 'RENEW-25U')!;
  assert.equal(renew.licenseKind, 'renewal');
  assert.equal(renew.unit, 'пользователь');
  assert.equal(renew.packSize, 25);
  assert.equal(renew.priceKopecks, null);
  assert.equal(renew.taxTreatment, 'vat');
  assert.equal(renew.vatRate, 22);
  assert.equal(renew.taxBasis, 'included');
  assert.equal(
    renew.features.find((f) => f.featureId === 'license.term')?.value,
    'perpetual',
  );

  const upg = result.products.find((p) => p.sku === 'UPG-1')!;
  assert.equal(upg.licenseKind, 'upgrade');
  assert.equal(upg.unit, 'сервер');
  assert.equal(upg.packSize, 5);
  assert.equal(upg.priceKopecks, null);
  assert.equal(upg.taxTreatment, 'unknown');
  assert.equal(upg.vatRate, null);
});

test('curateSoftlineCatalog handles Cyrillic boundaries, year terms, inline ПК packs, media packs, no-vat, and skuDescription isolation', () => {
  const rawCatalog = {
    schemaVersion: 1,
    collectedAt: '2026-11-26T19:44:15.161Z',
    products: [
      {
        familyId: '22268',
        name: 'Dr.Web Security Space',
        url: 'https://store.softline.ru/drweb/ss/',
        skus: [
          {
            sku: 'DW-3PC-1Y',
            name: 'Dr.Web Security Space (антивирус + антиспам), 3 ПК на 1 год',
            url: 'https://store.softline.ru/drweb/dw-3pc-1y/',
            price: '2990',
            priceCurrency: 'RUB',
            availability: 'InStock',
          },
          {
            sku: '+0257017',
            name: 'КриптоПро CSP 5.0 бессрочная лицензия',
            description: 'При желании можно продлить поддержку позже',
            url: 'https://store.softline.ru/cryptopro/0257017/',
            price: '2700',
            priceCurrency: 'RUB',
            availability: 'InStock',
          },
          {
            sku: 'BOX-WSFULL',
            name: 'Медиа-пак Dr.Web Enterprise Security Suite',
            url: 'https://store.softline.ru/drweb/box/',
            price: '1450',
            priceCurrency: 'RUB',
            availability: 'InStock',
          },
          {
            sku: 'ASTRA-NOVAT',
            name: 'Astra Linux лицензия на 1 АРМ, без НДС',
            url: 'https://store.softline.ru/astra/novat/',
            price: '6000',
            priceCurrency: 'RUB',
            availability: 'InStock',
          },
        ],
      },
    ],
  };

  const curated = curateSoftlineCatalog(rawCatalog);
  const [dw, cp, box, astra] = curated.products;
  assert.equal(dw?.unit, 'устройство');
  assert.equal(dw?.packSize, 3);
  assert.equal(dw?.features.find((f) => f.featureId === 'license.term')?.value, 'P12M');

  assert.equal(cp?.unit, 'лицензия');
  assert.equal(cp?.licenseKind, 'new');
  assert.equal(cp?.features.find((f) => f.featureId === 'license.term')?.value, 'perpetual');

  assert.equal(box?.features.find((f) => f.featureId === 'softline.mediaPack')?.value, true);

  assert.equal(astra?.unit, 'устройство');
  assert.equal(astra?.taxTreatment, 'no-vat');
  assert.equal(astra?.vatRate, null);
});

test('buildSoftlineFamilyEntries appends vendor to generic-named families while keeping branded names intact', () => {
  const entries = buildSoftlineFamilyEntries({
    products: [
      { kind: 'family', familyId: '385325', name: 'Сертификаты технической поддержки', vendor: 'CryptoPro', vendorKey: 'cryptopro' },
      { kind: 'family', familyId: '121231', name: 'Astra Linux Special Edition', vendor: 'ГК Астра (Rusbitech)', vendorKey: 'astra' },
      { kind: 'family', familyId: '4069', name: 'Dr.Web Desktop Security Suite', vendor: 'Dr.Web', vendorKey: 'drweb' },
    ],
  });
  assert.deepEqual(entries, [
    { id: 'softline:385325', name: 'Сертификаты технической поддержки (CryptoPro)', vendor: 'CryptoPro' },
    { id: 'softline:121231', name: 'Astra Linux Special Edition', vendor: 'ГК Астра (Rusbitech)' },
    { id: 'softline:4069', name: 'Dr.Web Desktop Security Suite', vendor: 'Dr.Web' },
  ]);
});

test('buildSoftlineFamilyPlaceholders emits price-free По запросу templates for each family', () => {
  const placeholders = buildSoftlineFamilyPlaceholders({
    collectedAt: '2026-11-27T10:00:00Z',
    products: [
      {
        kind: 'family',
        familyId: '3953',
        name: 'Kaspersky Endpoint Security для бизнеса Стандартный',
        vendor: 'Лаборатория Касперского',
        vendorKey: 'kaspersky',
        url: 'https://store.softline.ru/kaspersky/kes/',
      },
      {
        kind: 'family',
        familyId: '385325',
        name: 'Сертификаты технической поддержки',
        vendor: 'CryptoPro',
        vendorKey: 'cryptopro',
        url: 'https://store.softline.ru/cryptopro/support/',
      },
    ],
  });
  assert.equal(placeholders.length, 2);
  assert.equal(placeholders[0]?.id, 'softline:family:3953');
  assert.equal(placeholders[0]?.sku, 'По запросу');
  assert.equal(placeholders[0]?.priceKopecks, null);
  assert.equal(placeholders[0]?.taxTreatment, 'unknown');
  assert.equal(
    placeholders[0]?.features.find((f) => f.featureId === 'softline.isPlaceholder')?.value,
    true,
  );
  assert.equal(
    placeholders[0]?.features.find((f) => f.featureId === 'softline.familyId')?.value,
    '3953',
  );
  assert.equal(placeholders[1]?.name, 'Сертификаты технической поддержки (CryptoPro)');
});

test('matchSoftlineVendorKey and buildSoftlineVendorPlaceholders support vendor-level fallback without guessing editions', () => {
  assert.equal(matchSoftlineVendorKey('Антивирусное программное обеспечение Kaspersky'), 'kaspersky');
  assert.equal(matchSoftlineVendorKey('Лаборатория Касперского'), 'kaspersky');
  assert.equal(matchSoftlineVendorKey('Astra Linux Special Edition'), 'astra');
  assert.equal(matchSoftlineVendorKey('СКЗИ КриптоПро CSP 5.0'), 'cryptopro');
  assert.equal(matchSoftlineVendorKey('КонсультантПлюс'), null);

  const vendors = buildSoftlineVendorPlaceholders({
    collectedAt: '2026-11-27T10:00:00Z',
    products: [
      {
        kind: 'family',
        familyId: '3953',
        name: 'Kaspersky Endpoint Security',
        vendor: 'Kaspersky',
        vendorKey: 'kaspersky',
        url: 'https://store.softline.ru/kaspersky/kes/',
      },
      {
        kind: 'family',
        familyId: '3935',
        name: 'Kaspersky Endpoint Security Advanced',
        vendor: 'Kaspersky',
        vendorKey: 'kaspersky',
        url: 'https://store.softline.ru/kaspersky/kes-adv/',
      },
    ],
  });
  assert.equal(vendors.length, 1);
  assert.equal(vendors[0]?.id, 'softline:vendor:kaspersky');
  assert.equal(vendors[0]?.sku, 'По запросу');
  assert.equal(vendors[0]?.priceKopecks, null);
  assert.match(vendors[0]?.name ?? '', /уточнить редакцию/i);
  assert.equal(vendors[0]?.features.find((f) => f.featureId === 'softline.isVendorFallback')?.value, true);
});
