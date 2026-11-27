import type { Evidence, Procurement, Product, Requirement } from '@forge/domain';

type Item = Procurement['items'][number];

type TextQuote = {
  value?: unknown;
  quote?: string | null;
};

type WorkflowRequirement = {
  scope?: string;
  text?: string;
  quote?: string | null;
};

type WorkflowPosition = {
  number?: number;
  route?: string;
  category?: string | false | null;
  status?: string;
  identity?: {
    name?: TextQuote;
    matches?: Array<{ id: string | number; name?: string }>;
    unresolved?: unknown[];
  };
  metrics?: {
    quantity?: TextQuote;
    unit?: TextQuote;
    total?: TextQuote;
    'license-term'?: TextQuote;
    licenseTerm?: TextQuote;
    'support-term'?: TextQuote;
    supportTerm?: TextQuote;
  };
  extras?: {
    requirements?: WorkflowRequirement[];
  };
  details?: {
    requirements?: WorkflowRequirement[];
  };
};

type WorkflowResultLike = {
  requirements?: WorkflowRequirement[];
  lot?: {
    requirements?: WorkflowRequirement[];
  };
  positions?: WorkflowPosition[];
};

type SourceDocumentLike = {
  id?: string;
  externalId?: string;
  sourceId?: string;
  url?: string;
  title?: string;
  customer?: string | null;
  observedAt?: string;
  publishedAt?: string | null;
  deadline?: string | null;
  provenance?: Procurement['provenance'];
  documentId?: string;
  status?: Procurement['status'];
  amountKopecks?: number | null;
  currency?: string | null;
  taxBasis?: Procurement['taxBasis'];
  isSoftware?: boolean | null;
  simplified?: boolean | null;
  mspOnly?: boolean | null;
  hasSpecification?: boolean | null;
  text?: string | null;
  attachments?: Procurement['attachments'];
  attachmentTexts?: Array<{
    status?: string;
    markdown?: string;
    segments?: Array<{ text?: string }>;
  }>;
  payment?: string | null;
  contract?: string | null;
  delivery?: string | null;
  quoteValidUntil?: string | null;
  features?: Procurement['features'];
  items?: Array<{
    id?: string;
    name?: string;
    quantity?: number | null;
    unit?: string | null;
    requirements?: Requirement[];
  }>;
};

export type BuildProjectionOptions = {
  attachmentContextTruncated?: boolean;
};

function makeEvidence(
  quote: string | null | undefined,
  url: string,
  observedAt: string,
  documentId: string,
): Evidence[] {
  if (typeof quote !== 'string' || !quote.trim()) return [];
  return [{ sourceUrl: url, quote: quote.trim(), observedAt, documentId }];
}

function normalizeIsoDurationTerm(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().toUpperCase();
  const yearMatch = /^P(\d+)Y$/u.exec(trimmed);
  if (yearMatch) {
    const years = Number.parseInt(yearMatch[1] ?? '', 10);
    return Number.isSafeInteger(years) && years > 0 ? `P${years * 12}M` : null;
  }
  const monthMatch = /^P(\d+)M$/u.exec(trimmed);
  if (monthMatch) {
    const months = Number.parseInt(monthMatch[1] ?? '', 10);
    return Number.isSafeInteger(months) && months > 0 ? `P${months}M` : null;
  }
  if (/^P\d+D$/u.test(trimmed)) return trimmed;
  return null;
}

function isBareNumberString(value: string | null | undefined): boolean {
  return typeof value === 'string' && /^\s*\d+(?:[.,]\d+)?\s*$/u.test(value);
}

function parsePositiveNumberString(value: string | null | undefined): number | null {
  if (!isBareNumberString(value)) return null;
  const n = Number(String(value).trim().replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : null;
}

function extractRuOrIsoDate(text: string): string | null {
  const isoMatch = /\b(20\d{2}-\d{2}-\d{2})\b/u.exec(text);
  if (isoMatch?.[1]) return `${isoMatch[1]}T23:59:59Z`;
  const ruMatch = /\b(\d{2})\.(\d{2})\.(20\d{2})\b/u.exec(text);
  if (ruMatch) {
    const [, dd, mm, yyyy] = ruMatch;
    const candidate = `${yyyy}-${mm}-${dd}T23:59:59Z`;
    if (Number.isFinite(Date.parse(candidate))) return candidate;
  }
  return null;
}

function extractLotFieldsFromRequirements(
  lotRequirements: readonly WorkflowRequirement[],
): {
  payment: string | null;
  delivery: string | null;
  quoteValidUntil: string | null;
} {
  let payment: string | null = null;
  let delivery: string | null = null;
  let quoteValidUntil: string | null = null;

  for (const req of lotRequirements) {
    const text = typeof req.text === 'string' ? req.text.trim() : '';
    if (!text) continue;
    if (
      !quoteValidUntil &&
      /(?:срок\s+действия\s+(?:КП|предложения|заявки)|предложение\s+действительно)/iu.test(
        text,
      )
    ) {
      const parsedDate = extractRuOrIsoDate(text);
      if (parsedDate) quoteValidUntil = parsedDate;
    }
    if (
      !payment &&
      req.scope === 'commercial' &&
      /(?:оплат|аванс|постоплат|безналич|предоплат|расч[её]т)/iu.test(text)
    ) {
      payment = text;
    }
    if (
      !delivery &&
      /(?:срок\s+поставки|поставк|передачи\s+прав|лицензи[яи]\s+в\s+течение)/iu.test(
        text,
      ) &&
      !/(?:подачи|оплат)/iu.test(text)
    ) {
      delivery = text;
    }
  }
  return { payment, delivery, quoteValidUntil };
}

const NON_SIMPLIFIED_METHOD_RE =
  /(?<!\p{L})(?:открыт\p{L}*\s+конкурс\p{L}*|электронн\p{L}*\s+конкурс\p{L}*|конкурс\p{L}*\s+в\s+электронн\p{L}*\s+форм\p{L}*|конкурс|электронн\p{L}*\s+аукцион\p{L}*|открыт\p{L}*\s+аукцион\p{L}*|аукцион|закупк\p{L}*\s+у\s+единственного\s+поставщик\p{L}*|у\s+единственного\s+поставщик\p{L}*)(?!\p{L})/iu;

const SIMPLIFIED_METHOD_RE =
  /(?<!\p{L})(?:запрос\p{L}*\s+цен|запрос\p{L}*\s+котировок|закупк\p{L}*\s+малого\s+объ[её]м\p{L}*|мал\p{L}*\s+закупк\p{L}*|ценов\p{L}*\s+запрос|запрос\p{L}*\s+предложени\p{L}*|запрос\p{L}*\s+коммерческ\p{L}*\s+предложени\p{L}*|маркетингов\p{L}*\s+исследовани\p{L}*)(?!\p{L})/iu;

const MSP_ONLY_RE =
  /(?<!\p{L})(?:только\s+(?:для\s+)?(?:субъект\p{L}*\s+)?(?:С?МСП|СМП|малого\s+и\s+среднего\s+предпринимательства)|участник\p{L}*\s+(?:могут\s+быть|являются)\s+только\s+(?:субъект\p{L}*\s+)?(?:С?МСП|СМП))(?!\p{L})/iu;

const MSP_NEGATION_RE =
  /(?:не\s+только|не\s+является\s+ограничен|не\s+ограничен\p{L}*\s+только|отсутств\p{L}*\s+ограничен|без\s+ограничени\p{L}*)/iu;

function classifySimplifiedMethod(text: string): boolean | null {
  if (!text || !text.trim()) return null;
  const nonSimp = NON_SIMPLIFIED_METHOD_RE.test(text);
  const simp = SIMPLIFIED_METHOD_RE.test(text);
  if (nonSimp && !simp) return false;
  if (simp && !nonSimp) return true;
  if (nonSimp) return false;
  return null;
}

function deriveSimplifiedAndMsp(
  document: SourceDocumentLike,
  lotRequirements: readonly WorkflowRequirement[],
  positions: readonly WorkflowPosition[],
): { simplified: boolean | null; mspOnly: boolean | null } {
  const features = document.features ?? [];
  const methodFeat = features.find((f) => f.featureId === 'procedure.method');
  const methodValue =
    methodFeat?.status === 'known' && typeof methodFeat.value === 'string'
      ? methodFeat.value
      : null;

  const commercialReqsText = [
    ...lotRequirements,
    ...positions.flatMap((p) => [
      ...(p.extras?.requirements ?? []),
      ...(p.details?.requirements ?? []),
    ]),
  ]
    .filter((r) => r.scope === 'commercial' || r.scope === 'supplier')
    .map((r) => `${r.text ?? ''} ${r.quote ?? ''}`)
    .join('\n');

  let simplified: boolean | null = document.simplified ?? null;
  if (simplified === null) {
    simplified =
      (methodValue ? classifySimplifiedMethod(methodValue) : null) ??
      classifySimplifiedMethod(commercialReqsText);
  }

  let mspOnly: boolean | null = document.mspOnly ?? null;
  if (mspOnly === null) {
    const mspCandidates = [
      methodValue ?? '',
      ...lotRequirements.map((r) => `${r.text ?? ''} ${r.quote ?? ''}`),
      ...positions.flatMap((p) =>
        [...(p.extras?.requirements ?? []), ...(p.details?.requirements ?? [])].map(
          (r) => `${r.text ?? ''} ${r.quote ?? ''}`,
        ),
      ),
      document.text ?? '',
    ];
    for (const chunk of mspCandidates) {
      if (!chunk || !MSP_ONLY_RE.test(chunk)) continue;
      if (MSP_NEGATION_RE.test(chunk)) continue;
      mspOnly = true;
      break;
    }
  }

  return { simplified, mspOnly };
}

function cleanCustomerCandidate(raw: string): string | null {
  const cut = raw.split(
    /\s*(?:Адрес\s+заказчика|Место\s+нахождения|Почтовый\s+адрес|Контактное\s+лицо|Электронная\s+почта|Телефон|ИНН|КПП|ОГРН)\s*[:(]/iu,
  )[0];
  const cleaned = (cut ?? '').replace(/\s+/gu, ' ').trim();
  return cleaned.length >= 3 && cleaned.length <= 240 ? cleaned : null;
}

function extractCustomerFallback(document: SourceDocumentLike): string | null {
  if (typeof document.customer === 'string' && document.customer.trim()) {
    return document.customer.trim();
  }
  const organizerFeat = (document.features ?? []).find(
    (f) => f.featureId === 'party.organizer',
  );
  if (
    organizerFeat?.status === 'known' &&
    typeof organizerFeat.value === 'string' &&
    organizerFeat.value.trim()
  ) {
    return organizerFeat.value.trim();
  }
  const docTexts: string[] = [];
  for (const att of document.attachmentTexts ?? []) {
    if (typeof att.markdown === 'string' && att.markdown.trim()) {
      docTexts.push(att.markdown);
    } else if (Array.isArray(att.segments)) {
      const joined = att.segments
        .map((s) => (typeof s.text === 'string' ? s.text : ''))
        .filter(Boolean)
        .join('\n');
      if (joined.trim()) docTexts.push(joined);
    }
  }
  if (typeof document.text === 'string' && document.text.trim()) {
    docTexts.push(document.text);
  }
  for (const chunk of docTexts) {
    const m =
      /(?:^|\n|\|)\s*Заказчик(?:\s*\(Организатор\))?\s*:\s*([^\n|]+)/iu.exec(
        chunk,
      );
    if (m?.[1]) {
      const candidate = cleanCustomerCandidate(m[1]);
      if (candidate) return candidate;
    }
  }
  return null;
}

/**
 * Maps document + Arrival workflow result into a typed `@forge/domain` Procurement projection
 * ready for `qualify`, `matchOffer`, and `quotationReadiness`.
 */
export function buildProcurementProjection(
  document: SourceDocumentLike,
  result: WorkflowResultLike | null | undefined,
  options: BuildProjectionOptions = {},
): Procurement {
  const nowIso = new Date().toISOString();
  const observedAt = document.observedAt ?? nowIso;
  const docId = document.id ?? document.documentId ?? 'unknown';
  const documentId = document.documentId ?? docId;
  const url = document.url ?? '';
  const positions = result?.positions ?? [];
  const hasMatchedSoftware = positions.some(
    (p) =>
      (p.identity?.matches?.length ?? 0) > 0 ||
      (typeof p.category === 'string' && p.category.length > 0) ||
      p.route === 'named-product',
  );
  const hasAttachments =
    (document.attachmentTexts?.length ?? 0) > 0 ||
    (document.attachments?.length ?? 0) > 0;
  const allAttachmentsComplete = !(document.attachmentTexts ?? []).some(
    (file) => file.status !== 'complete',
  );
  const hasIncomplete = positions.some(
    (p) =>
      p.status === 'failed' ||
      p.route === 'unknown' ||
      (p.identity?.unresolved?.length ?? 0) > 0,
  );
  const extractionComplete =
    !options.attachmentContextTruncated &&
    allAttachmentsComplete &&
    positions.length > 0 &&
    !hasIncomplete;

  const features = [...(document.features ?? [])];
  if (!features.some((f) => f.featureId === 'extraction.complete')) {
    features.push({
      featureId: 'extraction.complete',
      status: 'known',
      value: extractionComplete,
      evidence: [],
    });
  }

  const lotRequirements = result?.requirements ?? result?.lot?.requirements ?? [];
  const extractedLot = extractLotFieldsFromRequirements(lotRequirements);
  const { simplified, mspOnly } = deriveSimplifiedAndMsp(
    document,
    lotRequirements,
    positions,
  );

  const sourceItems = document.items ?? [];
  const items: Item[] = positions.length
    ? positions.map((pos, index) => {
        const sourceItem =
          sourceItems[Math.max(0, (pos.number ?? index + 1) - 1)] ??
          sourceItems[index] ??
          null;
        const itemId =
          sourceItem?.id ?? `${docId}:position:${pos.number ?? index + 1}`;
        const rawQty = pos.metrics?.quantity?.value;
        const unitFromCardNumber = parsePositiveNumberString(sourceItem?.unit);
        const quantity =
          typeof rawQty === 'number' && Number.isFinite(rawQty) && rawQty > 0
            ? rawQty
            : (sourceItem?.quantity ?? unitFromCardNumber ?? null);

        const rawUnit = pos.metrics?.unit?.value;
        const cleanWorkflowUnit =
          typeof rawUnit === 'string' &&
          rawUnit.trim() &&
          !isBareNumberString(rawUnit)
            ? rawUnit.trim()
            : null;
        const cleanSourceUnit =
          typeof sourceItem?.unit === 'string' &&
          sourceItem.unit.trim() &&
          !isBareNumberString(sourceItem.unit)
            ? sourceItem.unit.trim()
            : null;
        const unit = cleanWorkflowUnit ?? cleanSourceUnit ?? null;

        const name =
          sourceItem?.name && sourceItem.name !== 'Неизвестно'
            ? sourceItem.name
            : (pos.identity?.matches?.[0]?.name ??
              (typeof pos.category === 'string' ? pos.category : null) ??
              `Позиция ${pos.number ?? index + 1}`);

        const posReqItems = [
          ...(pos.extras?.requirements ?? []),
          ...(pos.details?.requirements ?? []),
        ];
        const workflowReqs: Requirement[] = posReqItems.map((req, reqIndex) => ({
          id: `${itemId}:req:${reqIndex + 1}`,
          featureId: `workflow.${req.scope ?? 'product'}`,
          itemId,
          importance: 'unknown',
          operator: 'contains',
          value: String(req.text ?? ''),
          evidence: makeEvidence(req.quote, url, observedAt, documentId),
        }));

        const structuredReqs: Requirement[] = [];
        const combinedPosText = [
          name,
          ...posReqItems.map((r) => `${r.text ?? ''} ${r.quote ?? ''}`),
        ].join(' ');

        const rawLicenseMetric =
          pos.metrics?.['license-term'] ?? pos.metrics?.licenseTerm;
        const normalizedTerm = normalizeIsoDurationTerm(rawLicenseMetric?.value);
        if (normalizedTerm) {
          structuredReqs.push({
            id: `${itemId}:structured:license-term`,
            featureId: 'license.term',
            itemId,
            importance: 'mandatory',
            operator: 'eq',
            value: normalizedTerm,
            evidence: makeEvidence(rawLicenseMetric?.quote, url, observedAt, documentId),
          });
        } else if (/бессрочн/iu.test(combinedPosText)) {
          structuredReqs.push({
            id: `${itemId}:structured:license-term`,
            featureId: 'license.term',
            itemId,
            importance: 'mandatory',
            operator: 'eq',
            value: 'perpetual',
            evidence: [],
          });
        }

        const isMediaPackRequest =
          /(?:дистрибутив|медиа-?пак|media[\s-]?pack|на\s+(?:DVD|CD|оптическ))/iu.test(
            name,
          ) && !/(?:лицензи|право\s+использования)/iu.test(name);
        if (isMediaPackRequest) {
          structuredReqs.push({
            id: `${itemId}:structured:media-pack`,
            featureId: 'softline.mediaPack',
            itemId,
            importance: 'mandatory',
            operator: 'eq',
            value: true,
            evidence: [],
          });
        } else if (/продлен|renewal/iu.test(combinedPosText)) {
          structuredReqs.push({
            id: `${itemId}:structured:license-kind`,
            featureId: 'license.kind',
            itemId,
            importance: 'mandatory',
            operator: 'eq',
            value: 'renewal',
            evidence: [],
          });
        } else if (/переход|миграц|апгрейд|upgrade/iu.test(combinedPosText)) {
          structuredReqs.push({
            id: `${itemId}:structured:license-kind`,
            featureId: 'license.kind',
            itemId,
            importance: 'mandatory',
            operator: 'eq',
            value: 'upgrade',
            evidence: [],
          });
        }

        return {
          id: itemId,
          name,
          quantity,
          unit,
          requirements: [
            ...(sourceItem?.requirements ?? []),
            ...structuredReqs,
            ...workflowReqs,
          ],
        };
      })
    : (sourceItems.map((item, idx) => ({
        id: item.id ?? `${docId}:position:${idx + 1}`,
        name: item.name ?? `Позиция ${idx + 1}`,
        quantity: item.quantity ?? parsePositiveNumberString(item.unit) ?? null,
        unit: !isBareNumberString(item.unit) ? (item.unit ?? null) : null,
        requirements: item.requirements ?? [],
      })) as Item[]);

  return {
    id: docId,
    externalId: document.externalId ?? docId,
    sourceId: document.sourceId ?? 'unknown',
    url,
    title: document.title ?? 'Без названия',
    customer: extractCustomerFallback(document),
    observedAt,
    publishedAt: document.publishedAt ?? null,
    deadline: document.deadline ?? null,
    provenance: document.provenance ?? 'live',
    documentId,
    status: document.status ?? 'unknown',
    amountKopecks: document.amountKopecks ?? null,
    currency: document.currency ?? null,
    taxBasis: document.taxBasis ?? 'unknown',
    isSoftware: document.isSoftware ?? (hasMatchedSoftware ? true : null),
    simplified,
    mspOnly,
    hasSpecification: document.hasSpecification ?? (hasAttachments ? true : null),
    attachments: document.attachments ?? [],
    payment: document.payment ?? extractedLot.payment,
    contract: document.contract ?? null,
    delivery: document.delivery ?? extractedLot.delivery,
    quoteValidUntil: document.quoteValidUntil ?? extractedLot.quoteValidUntil,
    features,
    items,
  };
}

/**
 * Resolves per-item curated catalog SKU IDs plus family-level and vendor-level `'По запросу'`
 * placeholder IDs so every Softline-matched item or Softline-vendor item enters `matchOffer`.
 */
export function buildCandidateIdsByItem(
  procurementProjection: Pick<Procurement, 'items'>,
  workflowResult: WorkflowResultLike | null | undefined,
  curatedProducts: readonly Product[],
  familyProductIds: Readonly<Record<string, readonly string[]>> = {},
  familyPlaceholderIds: Readonly<Record<string, string>> = {},
  vendorPlaceholderIds: Readonly<Record<string, string>> = {},
  resolveVendorKey?: (text: string) => string | null,
): Record<string, string[]> {
  const candidateIdsByItem: Record<string, string[]> = {};
  const availableProductIds = new Set(curatedProducts.map((p) => p.id));
  const positions = workflowResult?.positions ?? [];

  for (let i = 0; i < positions.length; i++) {
    const pos = positions[i];
    const item = procurementProjection.items[i];
    if (!pos || !item) continue;
    const matches = pos.identity?.matches ?? [];
    if (!matches.length) {
      if (pos.route === 'named-product' && resolveVendorKey) {
        const extractedName =
          typeof pos.identity?.name?.value === 'string' ? pos.identity.name.value : '';
        const vendorKey =
          resolveVendorKey(extractedName) ?? resolveVendorKey(item.name);
        const vendorPhId =
          vendorKey &&
          (vendorPlaceholderIds[vendorKey] ?? `softline:vendor:${vendorKey}`);
        if (vendorPhId && availableProductIds.has(vendorPhId)) {
          candidateIdsByItem[item.id] = [vendorPhId];
        }
      }
      continue;
    }

    const ids = new Set<string>();
    for (const match of matches) {
      const rawKey = String(match.id);
      const normKey = rawKey.replace(/^softline:/u, '');
      const prefixedKey = `softline:${normKey}`;

      for (const key of [rawKey, normKey, prefixedKey]) {
        for (const pid of familyProductIds[key] ?? []) {
          if (availableProductIds.has(pid)) ids.add(pid);
        }
        const phId = familyPlaceholderIds[key];
        if (phId && availableProductIds.has(phId)) ids.add(phId);
      }

      const defaultPlaceholderId = `softline:family:${normKey}`;
      if (availableProductIds.has(defaultPlaceholderId)) {
        ids.add(defaultPlaceholderId);
      }

      for (const product of curatedProducts) {
        if (product.id === rawKey || product.id.startsWith(`${prefixedKey}:`)) {
          ids.add(product.id);
          continue;
        }
        const famFeature = product.features?.find(
          (f) => f.featureId === 'softline.familyId' || f.featureId === 'familyId',
        );
        if (
          famFeature?.status === 'known' &&
          (String(famFeature.value) === rawKey ||
            String(famFeature.value) === normKey ||
            `softline:${famFeature.value}` === prefixedKey)
        ) {
          ids.add(product.id);
        }
      }
    }

    if (ids.size > 0) {
      candidateIdsByItem[item.id] = [...ids];
    }
  }
  return candidateIdsByItem;
}
