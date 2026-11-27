import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  productSchema,
  type FeatureValue,
  type Product,
  type TaxBasis,
  type TaxTreatment,
} from '@forge/domain';

/** Catalog imports remain explicitly sourced; unknown price and VAT stay null. */
export function parseCatalog(input: unknown): Product[] {
  const products = productSchema.array().parse(input);
  const ids = new Set<string>();
  const skus = new Set<string>();
  for (const product of products) {
    if (ids.has(product.id) || skus.has(product.sku)) {
      throw new Error(`Duplicate catalog id or SKU: ${product.sku}`);
    }
    ids.add(product.id);
    skus.add(product.sku);
  }
  return products;
}

export function catalogById(products: readonly Product[]): Map<string, Product> {
  return new Map(products.map((product) => [product.id, product]));
}

export type SoftlineCurationOptions = {
  rawHtmlByFile?: ReadonlyMap<string, string>;
};

export type SoftlineCurationStats = {
  totalRawSkus: number;
  curatedCount: number;
  excludedInsufficientData: number;
  duplicateSkusSkipped: number;
};

export type CuratedSoftlineCatalog = {
  products: Product[];
  stats: SoftlineCurationStats;
};

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function nestedSourceUrl(value: unknown): string | null {
  if (!isRecord(value)) return null;
  return nonEmptyString(value.sourceUrl);
}

function isInStock(availability: unknown): boolean {
  if (typeof availability !== 'string') return false;
  const trimmed = availability.trim();
  return trimmed === 'InStock' || /(?:^|\/|#)InStock$/u.test(trimmed);
}

function parseLicenseKind(text: string): 'new' | 'renewal' | 'upgrade' {
  if (/продлен/iu.test(text)) return 'renewal';
  if (/переход|расшир|апгрейд|миграц/iu.test(text)) return 'upgrade';
  return 'new';
}

const PACK_COUNT_PATTERN =
  /на\s+(\d+)\s+(?:(?:управляемых|защищаемых|подключаемых)\s+)?(устройств[ао]?|сервер(?:а|ов)?|пользовател(?:я|ей)|рабоч(?:ее|их)\s+мест[ао]?|АМ|АРМ(?:а|ов)?|ПК|хост(?:а|ов)?|учетн(?:ую|ых)\s+запис(?:ь|ей)|лиценз(?:ия|ии|ий)?)/iu;

const INLINE_PACK_COUNT_PATTERN =
  /(?:^|[\s,(])(\d+)\s+(ПК|АРМ(?:а|ов)?|хост(?:а|ов)?|устройств[ао]?|сервер(?:а|ов)?|пользовател(?:я|ей)|рабоч(?:ее|их)\s+мест[ао]?)(?=$|[\s,.)])/iu;

function normalizeUnitToken(token: string): string {
  const lower = token.toLocaleLowerCase('ru');
  if (
    lower.startsWith('устройств') ||
    lower.startsWith('рабоч') ||
    lower.startsWith('хост') ||
    lower.startsWith('арм') ||
    lower === 'ам' ||
    lower === 'пк'
  ) {
    return 'устройство';
  }
  if (lower.startsWith('сервер')) return 'сервер';
  if (lower.startsWith('пользовател') || lower.startsWith('учетн')) return 'пользователь';
  if (lower.startsWith('лиценз')) return 'лицензия';
  return 'шт';
}

function parsePackAndUnit(text: string): { packSize: number; unit: string } {
  const packMatch = PACK_COUNT_PATTERN.exec(text) ?? INLINE_PACK_COUNT_PATTERN.exec(text);
  let packSize = 1;
  let unit: string | null = null;
  if (packMatch) {
    const parsed = Number.parseInt(packMatch[1] ?? '', 10);
    if (Number.isSafeInteger(parsed) && parsed >= 1) packSize = parsed;
    if (packMatch[2]) unit = normalizeUnitToken(packMatch[2]);
  }
  if (!unit) {
    if (/(?<!\p{L})(?:устройств[ао]?|рабоч(?:ее|их)\s+мест[ао]?|АМ|АРМ(?:а|ов)?|ПК|хост(?:а|ов)?)(?!\p{L})/iu.test(text)) {
      unit = 'устройство';
    } else if (/(?<!\p{L})сервер(?:а|ов|ы|ные)?(?!\p{L})/iu.test(text)) {
      unit = 'сервер';
    } else if (/(?<!\p{L})(?:пользовател(?:ь|я|ей|ю)|учетн(?:ая|ую|ых)\s+запис(?:ь|и|ей))(?!\p{L})/iu.test(text)) {
      unit = 'пользователь';
    } else if (/(?<!\p{L})лицензи(?:я|и|й|ю)(?!\p{L})/iu.test(text)) {
      unit = 'лицензия';
    } else {
      unit = 'шт';
    }
  }
  return { packSize, unit };
}

function parseTaxInfo(text: string): {
  taxTreatment: TaxTreatment;
  vatRate: number | null;
  taxBasis: TaxBasis;
} {
  if (/НДС\s*22\s*%/iu.test(text)) {
    const taxBasis: TaxBasis =
      /(?:без\s+учета\s+НДС|без\s+НДС|сверх\s+цены\s+НДС)/iu.test(text)
        ? 'excluded'
        : /(?:с\s+НДС|в\s*т\.?\s*ч\.?\s*НДС|включая\s+НДС)/iu.test(text)
          ? 'included'
          : 'unknown';
    return { taxTreatment: 'vat', vatRate: 22, taxBasis };
  }
  if (/НДС\s*20\s*%/iu.test(text)) {
    const taxBasis: TaxBasis =
      /(?:без\s+учета\s+НДС|без\s+НДС|сверх\s+цены\s+НДС)/iu.test(text)
        ? 'excluded'
        : /(?:с\s+НДС|в\s*т\.?\s*ч\.?\s*НДС|включая\s+НДС)/iu.test(text)
          ? 'included'
          : 'unknown';
    return { taxTreatment: 'vat', vatRate: 20, taxBasis };
  }
  if (
    /(?:реестр[а-я\s]*российского\s+(?:ПО|программного\s+обеспечения)|ЕРРП)/iu.test(text) &&
    /НДС\s*0\s*%/iu.test(text)
  ) {
    return { taxTreatment: 'vat-0', vatRate: 0, taxBasis: 'unknown' };
  }
  if (/(?<!\p{L})(?:без\s+НДС|НДС\s+не\s+облагается)(?!\p{L})/iu.test(text)) {
    return { taxTreatment: 'no-vat', vatRate: null, taxBasis: 'unknown' };
  }
  if (/(?<!\p{L})(?:с\s+НДС|в\s*т\.?\s*ч\.?\s*НДС|включая\s+НДС)(?!\p{L})/iu.test(text)) {
    return { taxTreatment: 'vat', vatRate: null, taxBasis: 'included' };
  }
  return { taxTreatment: 'unknown', vatRate: null, taxBasis: 'unknown' };
}

function parseFeatures(
  skuName: string,
  skuDescription: string | null,
  familyId: string | null,
  sourceUrl: string,
  observedAt: string,
  documentId: string,
): FeatureValue[] {
  const features: FeatureValue[] = [];
  if (familyId) {
    features.push({
      featureId: 'softline.familyId',
      status: 'known',
      value: familyId,
      evidence: [{ sourceUrl, quote: familyId, observedAt, documentId }],
    });
  }
  const combined = skuDescription ? `${skuName} ${skuDescription}` : skuName;
  const monthMatch = /(?:на|до)\s+(\d+)\s+мес\.?/iu.exec(combined);
  const yearMatch =
    /(?:на|до|срок(?:ом)?(?:\s+на)?)\s+(\d+)\s+(?:год(?:а|ов)?|лет)(?!\p{L})/iu.exec(combined) ??
    /(?<!\p{L})(\d+)\s+(?:год(?:а|ов)?|лет)(?!\p{L})/iu.exec(combined);
  const annualWordMatch = /(?<!\p{L})годов(?:ая|ой|ую|ые|ых)(?!\p{L})/iu.exec(combined);
  if (monthMatch) {
    features.push({
      featureId: 'license.term',
      status: 'known',
      value: `P${monthMatch[1]}M`,
      evidence: [{ sourceUrl, quote: monthMatch[0], observedAt, documentId }],
    });
  } else if (yearMatch) {
    const years = Number.parseInt(yearMatch[1] ?? '', 10);
    if (Number.isSafeInteger(years) && years > 0) {
      features.push({
        featureId: 'license.term',
        status: 'known',
        value: `P${years * 12}M`,
        evidence: [{ sourceUrl, quote: yearMatch[0], observedAt, documentId }],
      });
    }
  } else if (annualWordMatch) {
    features.push({
      featureId: 'license.term',
      status: 'known',
      value: 'P12M',
      evidence: [{ sourceUrl, quote: annualWordMatch[0], observedAt, documentId }],
    });
  } else {
    const perpetualMatch = /бессрочн[а-я]*/iu.exec(combined);
    if (perpetualMatch) {
      features.push({
        featureId: 'license.term',
        status: 'known',
        value: 'perpetual',
        evidence: [
          { sourceUrl, quote: perpetualMatch[0], observedAt, documentId },
        ],
      });
    }
  }
  const mediaMatch = /медиа-?пак|media[\s-]?pack|дистрибутив\s+на\s+(?:DVD|CD|диск)|BOX-WSFULL/iu.exec(skuName);
  if (mediaMatch) {
    features.push({
      featureId: 'softline.mediaPack',
      status: 'known',
      value: true,
      evidence: [{ sourceUrl, quote: mediaMatch[0], observedAt, documentId }],
    });
  }
  const supportMatch = /техническ(?:ая|ой)\s+поддержк|сертификат\s+(?:активации\s+)?(?:сервиса\s+)?поддержк|обновлен(?:ие|ия)\s+и\s+поддержк/iu.exec(skuName);
  if (supportMatch) {
    features.push({
      featureId: 'softline.isSupport',
      status: 'known',
      value: true,
      evidence: [{ sourceUrl, quote: supportMatch[0], observedAt, documentId }],
    });
  }
  return features;
}

/**
 * Curates raw store.softline.ru catalog JSON into validated `@forge/domain` Product records.
 * Retail storefront prices are intentionally excluded (`priceKopecks: null`); commercial pricing is requested separately.
 * SKUs missing required identity/availability fields (SKU, name, url, InStock) are excluded.
 */
export function curateSoftlineCatalog(
  rawCatalog: unknown,
  options?: SoftlineCurationOptions,
): CuratedSoftlineCatalog {
  if (!isRecord(rawCatalog)) {
    throw new Error('Expected raw Softline catalog to be an object');
  }
  const observedAt =
    nonEmptyString(rawCatalog.capturedAt) ??
    nonEmptyString(rawCatalog.collectedAt) ??
    new Date().toISOString();

  const fileByUrl = new Map<string, string>();
  if (Array.isArray(rawCatalog.rawIndex)) {
    for (const entry of rawCatalog.rawIndex) {
      if (!isRecord(entry)) continue;
      const file = nonEmptyString(entry.file);
      if (!file) continue;
      const finalUrl = nonEmptyString(entry.finalUrl);
      const requestedUrl = nonEmptyString(entry.requestedUrl);
      if (finalUrl) fileByUrl.set(finalUrl, file);
      if (requestedUrl) fileByUrl.set(requestedUrl, file);
    }
  }

  const rawHtmlByFile = options?.rawHtmlByFile;
  const lookupHtml = (candidates: (string | null)[]): string => {
    if (!rawHtmlByFile) return '';
    for (const candidate of candidates) {
      if (!candidate) continue;
      const direct = rawHtmlByFile.get(candidate);
      if (direct) return direct;
      const mappedFile = fileByUrl.get(candidate);
      if (mappedFile) {
        const mapped = rawHtmlByFile.get(mappedFile);
        if (mapped) return mapped;
      }
    }
    return '';
  };

  const rawProducts = Array.isArray(rawCatalog.products)
    ? rawCatalog.products
    : [];
  const products: Product[] = [];
  const seenSkus = new Set<string>();
  let totalRawSkus = 0;
  let excludedInsufficientData = 0;
  let duplicateSkusSkipped = 0;

  for (const rawProduct of rawProducts) {
    if (!isRecord(rawProduct)) continue;
    const skus = Array.isArray(rawProduct.skus) ? rawProduct.skus : [];
    const familyId = nonEmptyString(rawProduct.familyId);
    const productUrl = nonEmptyString(rawProduct.url);
    const productDesc = nonEmptyString(rawProduct.description);
    const productSourceUrl = nestedSourceUrl(rawProduct.evidence);
    const productRawFile = nonEmptyString(rawProduct.rawFile);
    const category =
      nonEmptyString(rawProduct.vendorKey) ??
      nonEmptyString(rawProduct.vendor) ??
      'software';

    for (const rawSku of skus) {
      totalRawSkus++;
      if (!isRecord(rawSku)) {
        excludedInsufficientData++;
        continue;
      }
      const skuCode = nonEmptyString(rawSku.sku);
      const skuName = nonEmptyString(rawSku.name);
      const skuUrl = nonEmptyString(rawSku.url) ?? productUrl;
      if (
        !skuCode ||
        !skuName ||
        !skuUrl ||
        !isInStock(rawSku.availability)
      ) {
        excludedInsufficientData++;
        continue;
      }
      if (seenSkus.has(skuCode)) {
        duplicateSkusSkipped++;
        continue;
      }
      seenSkus.add(skuCode);

      const skuDesc = nonEmptyString(rawSku.description);
      const skuSpecificDesc =
        skuDesc && skuDesc !== productDesc ? skuDesc : null;
      const parseText = skuSpecificDesc
        ? `${skuName} ${skuSpecificDesc}`
        : skuName;
      const skuSourceUrl = nestedSourceUrl(rawSku.evidence);
      const skuRawFile = nonEmptyString(rawSku.rawFile);
      const htmlText = lookupHtml([
        skuRawFile,
        skuUrl,
        skuSourceUrl,
        productRawFile,
        productUrl,
        productSourceUrl,
      ]);
      const vatText = [skuName, skuDesc, productDesc, htmlText]
        .filter(Boolean)
        .join(' ');
      const { taxTreatment, vatRate, taxBasis } = parseTaxInfo(vatText);
      const { packSize, unit } = parsePackAndUnit(parseText);
      const licenseKind = parseLicenseKind(skuName);
      const sourceUrl = skuSourceUrl ?? productSourceUrl ?? skuUrl;
      const features = parseFeatures(
        skuName,
        skuSpecificDesc,
        familyId,
        sourceUrl,
        observedAt,
        familyId ?? skuCode,
      );

      products.push(
        productSchema.parse({
          id: `softline:${skuCode}`,
          sku: skuCode,
          name: skuName,
          url: skuUrl,
          category,
          licenseKind,
          unit,
          packSize,
          priceKopecks: null,
          vatRate,
          taxTreatment,
          taxBasis,
          observedAt,
          provenance: 'live',
          features,
        }),
      );
    }
  }

  return {
    products,
    stats: {
      totalRawSkus,
      curatedCount: products.length,
      excludedInsufficientData,
      duplicateSkusSkipped,
    },
  };
}

export type SoftlineFamilyEntry = {
  id: string;
  name: string;
  vendor?: string;
};

const GENERIC_FAMILY_NAME_PREFIX =
  /^(?:сертификат|лицензи|поддержк|обновлен|модуль|пакет|подписк|продлен|услуг)/iu;

/** Build workflow family entries while disambiguating generic vendor-less catalog titles (e.g. `Сертификаты технической поддержки` -> `... (CryptoPro)`). */
export function buildSoftlineFamilyEntries(rawCatalog: unknown): SoftlineFamilyEntry[] {
  if (!isRecord(rawCatalog) || !Array.isArray(rawCatalog.products)) return [];
  const entries: SoftlineFamilyEntry[] = [];
  for (const item of rawCatalog.products) {
    if (!isRecord(item) || item.kind !== 'family') continue;
    const familyId = nonEmptyString(item.familyId);
    const rawName = nonEmptyString(item.name);
    if (!familyId || !rawName) continue;
    const vendor = nonEmptyString(item.vendor);
    const vendorKey = nonEmptyString(item.vendorKey);
    const lowerName = rawName.toLocaleLowerCase('ru');
    const alreadyBranded =
      (vendor && lowerName.includes(vendor.toLocaleLowerCase('ru'))) ||
      (vendorKey && lowerName.includes(vendorKey.toLocaleLowerCase('ru')));
    const name =
      vendor && !alreadyBranded && GENERIC_FAMILY_NAME_PREFIX.test(rawName)
        ? `${rawName} (${vendor})`
        : rawName;
    entries.push({
      id: `softline:${familyId}`,
      name,
      ...(vendor ? { vendor } : {}),
    });
  }
  return entries;
}

/**
 * Builds price-free `'По запросу'` placeholder Product templates for every Softline catalog family.
 * Enables draft quotation generation when a matched family has no public SKUs or lacks a requested variant SKU.
 */
export function buildSoftlineFamilyPlaceholders(rawCatalog: unknown): Product[] {
  if (!isRecord(rawCatalog) || !Array.isArray(rawCatalog.products)) return [];
  const observedAt =
    nonEmptyString(rawCatalog.capturedAt) ??
    nonEmptyString(rawCatalog.collectedAt) ??
    new Date().toISOString();
  const entriesById = new Map(
    buildSoftlineFamilyEntries(rawCatalog).map((entry) => [entry.id, entry]),
  );
  const placeholders: Product[] = [];
  const seenFamilyIds = new Set<string>();

  for (const item of rawCatalog.products) {
    if (!isRecord(item) || item.kind !== 'family') continue;
    const familyId = nonEmptyString(item.familyId);
    if (!familyId || seenFamilyIds.has(familyId)) continue;
    seenFamilyIds.add(familyId);

    const entry = entriesById.get(`softline:${familyId}`);
    const name = entry?.name ?? nonEmptyString(item.name);
    const url =
      nonEmptyString(item.url) ??
      nonEmptyString(item.canonicalUrl) ??
      nestedSourceUrl(item.evidence);
    if (!name || !url) continue;

    const category =
      nonEmptyString(item.vendorKey) ??
      nonEmptyString(item.vendor) ??
      'software';
    const sourceUrl = nestedSourceUrl(item.evidence) ?? url;

    placeholders.push(
      productSchema.parse({
        id: `softline:family:${familyId}`,
        sku: 'По запросу',
        name,
        url,
        category,
        licenseKind: 'new',
        unit: 'шт',
        packSize: 1,
        priceKopecks: null,
        vatRate: null,
        taxTreatment: 'unknown',
        taxBasis: 'unknown',
        observedAt,
        provenance: 'live',
        features: [
          {
            featureId: 'softline.familyId',
            status: 'known',
            value: familyId,
            evidence: [
              { sourceUrl, quote: familyId, observedAt, documentId: familyId },
            ],
          },
          {
            featureId: 'softline.isPlaceholder',
            status: 'known',
            value: true,
            evidence: [
              { sourceUrl, quote: name, observedAt, documentId: familyId },
            ],
          },
        ],
      }),
    );
  }
  return placeholders;
}

const SOFTLINE_VENDOR_MATCHERS: ReadonlyArray<{ vendorKey: string; defaultLabel: string; pattern: RegExp }> = [
  { vendorKey: 'kaspersky', defaultLabel: 'Kaspersky', pattern: /(?<!\p{L})(?:kaspersky|касперск\p{L}*)(?!\p{L})/iu },
  { vendorKey: 'drweb', defaultLabel: 'Dr.Web', pattern: /(?<!\p{L})(?:dr\.?\s*web|доктор\s+веб)(?!\p{L})/iu },
  { vendorKey: 'astra', defaultLabel: 'ГК Астра (Astra Linux)', pattern: /(?<!\p{L})(?:astra\s*linux|гк\s+астра|астра\s+линукс|ald\s*pro|alse)(?!\p{L})/iu },
  { vendorKey: 'cryptopro', defaultLabel: 'CryptoPro (КриптоПро)', pattern: /(?<!\p{L})(?:cryptopro|криптопро)(?!\p{L})/iu },
  { vendorKey: 'cyberprotect', defaultLabel: 'Cyberprotect (Кибер Бэкап)', pattern: /(?<!\p{L})(?:cyberprotect|киберпротект|кибер\s+бэкап)(?!\p{L})/iu },
  { vendorKey: 'contentai', defaultLabel: 'ContentAI', pattern: /(?<!\p{L})(?:content\s*ai|contentreader|contentcapture)(?!\p{L})/iu },
  { vendorKey: 'pro32', defaultLabel: 'Pro32', pattern: /(?<!\p{L})pro32(?!\p{L})/iu },
  { vendorKey: 'usergate', defaultLabel: 'UserGate', pattern: /(?<!\p{L})usergate(?!\p{L})/iu },
  { vendorKey: 'yandex', defaultLabel: 'Yandex / Яндекс', pattern: /(?<!\p{L})(?:яндекс\s*(?:360|облак\p{L}*)|yandex\s*(?:360|cloud))(?!\p{L})/iu },
  { vendorKey: 'basealt', defaultLabel: 'Базальт СПО', pattern: /(?<!\p{L})(?:базальт\s+спо|basealt|альт\s+(?:линукс|рабочая\s+станция|сервер|образование|сп))(?!\p{L})/iu },
  { vendorKey: 'positive-technologies', defaultLabel: 'Positive Technologies', pattern: /(?<!\p{L})(?:positive\s+technologies|maxpatrol|pt\s+(?:nad|edr|sandbox|siem|af|xdr)|xspider)(?!\p{L})/iu },
  { vendorKey: 'redsoft', defaultLabel: 'РедСофт', pattern: /(?<!\p{L})(?:ре[дт]\s*софт|red\s*soft|ред\s+ос|red\s*os)(?!\p{L})/iu },
];

/** Matches a Softline catalog vendorKey when a procurement mentions a known vendor without specifying an edition. */
export function matchSoftlineVendorKey(text: string): string | null {
  if (!text || !text.trim()) return null;
  for (const entry of SOFTLINE_VENDOR_MATCHERS) {
    if (entry.pattern.test(text)) return entry.vendorKey;
  }
  return null;
}

/**
 * Builds vendor-level `'По запросу'` placeholder Product templates so procurements mentioning
 * a Softline vendor without an exact edition (e.g. "антивирусное ПО Kaspersky") still produce a draft line.
 */
export function buildSoftlineVendorPlaceholders(rawCatalog: unknown): Product[] {
  if (!isRecord(rawCatalog) || !Array.isArray(rawCatalog.products)) return [];
  const observedAt =
    nonEmptyString(rawCatalog.capturedAt) ??
    nonEmptyString(rawCatalog.collectedAt) ??
    new Date().toISOString();
  const byVendorKey = new Map<string, { vendorLabel: string; url: string; sourceUrl: string }>();

  for (const item of rawCatalog.products) {
    if (!isRecord(item) || item.kind !== 'family') continue;
    const vendorKey = nonEmptyString(item.vendorKey);
    const url =
      nonEmptyString(item.url) ??
      nonEmptyString(item.canonicalUrl) ??
      nestedSourceUrl(item.evidence);
    if (!vendorKey || !url || byVendorKey.has(vendorKey)) continue;
    const vendorLabel =
      nonEmptyString(item.vendor) ??
      SOFTLINE_VENDOR_MATCHERS.find((m) => m.vendorKey === vendorKey)?.defaultLabel ??
      vendorKey;
    const sourceUrl = nestedSourceUrl(item.evidence) ?? url;
    byVendorKey.set(vendorKey, { vendorLabel, url, sourceUrl });
  }

  const placeholders: Product[] = [];
  for (const [vendorKey, info] of byVendorKey) {
    placeholders.push(
      productSchema.parse({
        id: `softline:vendor:${vendorKey}`,
        sku: 'По запросу',
        name: `${info.vendorLabel} (уточнить редакцию / продукт)`,
        url: info.url,
        category: vendorKey,
        licenseKind: 'new',
        unit: 'шт',
        packSize: 1,
        priceKopecks: null,
        vatRate: null,
        taxTreatment: 'unknown',
        taxBasis: 'unknown',
        observedAt,
        provenance: 'live',
        features: [
          {
            featureId: 'softline.vendorKey',
            status: 'known',
            value: vendorKey,
            evidence: [
              { sourceUrl: info.sourceUrl, quote: vendorKey, observedAt, documentId: vendorKey },
            ],
          },
          {
            featureId: 'softline.isPlaceholder',
            status: 'known',
            value: true,
            evidence: [
              { sourceUrl: info.sourceUrl, quote: info.vendorLabel, observedAt, documentId: vendorKey },
            ],
          },
          {
            featureId: 'softline.isVendorFallback',
            status: 'known',
            value: true,
            evidence: [
              { sourceUrl: info.sourceUrl, quote: info.vendorLabel, observedAt, documentId: vendorKey },
            ],
          },
        ],
      }),
    );
  }
  return placeholders;
}

/** Reads saved Softline HTML snapshots from `<catalogDir>/raw/` into a map keyed by `'raw/<file>'`. */
export async function loadSoftlineRawHtmlMap(catalogDir: string): Promise<Map<string, string>> {
  const htmlByFile = new Map<string, string>();
  const rawDir = join(catalogDir, 'raw');
  let entries: string[];
  try {
    entries = await readdir(rawDir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return htmlByFile;
    throw error;
  }
  await Promise.all(
    entries
      .filter((name) => name.endsWith('.html'))
      .map(async (name) => {
        const html = await readFile(join(rawDir, name), 'utf8');
        htmlByFile.set(`raw/${name}`, html);
      }),
  );
  return htmlByFile;
}
