import type {
  EligibilityKind,
  JobDetail,
  JobSummary,
  ManagerLineInput,
  SortMode,
  TriageFilter,
} from "./api";

const ruPlural = new Intl.PluralRules("ru-RU");

export function plural(n: number, one: string, few: string, many: string): string {
  const rule = ruPlural.select(Math.abs(n));
  if (rule === "one") return `${n} ${one}`;
  if (rule === "few") return `${n} ${few}`;
  return `${n} ${many}`;
}

export function money(kopecks: number | null | undefined, emptyText = "не указана"): string {
  if (kopecks == null) return emptyText;
  return new Intl.NumberFormat("ru-RU", {
    style: "currency",
    currency: "RUB",
    maximumFractionDigits: 2,
  }).format(kopecks / 100);
}

export function kopecksToRubInput(kopecks: number | null | undefined): string {
  return kopecks == null ? "" : String(Math.round((kopecks / 100) * 100) / 100);
}

export function parseRubToKopecks(raw: string): number | null {
  const s = String(raw ?? "")
    .replace(/\s+/g, "")
    .replace(",", ".");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
}

export const SOURCE_LABELS: Record<string, string> = {
  "b2b-center": "B2B-Center",
  sberb2b: "Сбер B2B",
  mosreg: "Мосрег",
  etpgpb: "ЭТП ГПБ",
  roseltorg: "Росэлторг",
  tektorg: "ТЭК-Торг",
  fabrikant: "Фабрикант",
  bidzaar: "Bidzaar",
  rts: "РТС-тендер",
};

export const ELIGIBILITY_LABELS: Record<EligibilityKind, string> = {
  eligible: "подходит",
  "needs-review": "нужно уточнить",
  rejected: "не подходит",
};

export const ATTACHMENT_STATUS_LABELS: Record<string, string> = {
  complete: "Прочитано",
  partial: "Частично",
  "needs-ocr": "Скан без текста",
  failed: "Недоступно",
  "not-read": "Не загружалось",
};

export const OPS_LABELS: Record<string, string> = {
  tuple: "Состав лота и позиции",
  tags: "Отбор по тегам каталога",
  yesno: "Проверка условия",
  choice: "Выбор класса ПО",
  extraction: "Извлечение метрик",
  discover: "Поиск особых условий",
  position: "Разбор позиции",
  product: "Сопоставление с каталогом",
};

export const TRACE_STATUS_LABELS: Record<string, string> = {
  ok: "выполнено",
  running: "исполняется",
  error: "отказ",
  cancelled: "остановлено",
};

export const CATEGORY_LABELS: Record<string, string> = {
  "endpoint-security": "Защита конечных устройств",
  "operating-system": "Операционная система",
  database: "СУБД",
  backup: "Резервное копирование",
  "network-security": "Межсетевой экран",
  dlp: "Защита от утечек (DLP)",
  cryptography: "Криптографическое ПО",
  "document-recognition": "Распознавание документов",
};

export function humanizeCategory(cat: unknown): string | null {
  if (typeof cat !== "string" || !cat.trim()) return null;
  const key = cat.trim();
  return CATEGORY_LABELS[key] ?? key;
}

export function cleanQuote(q: unknown): string | undefined {
  if (typeof q === "string") {
    const t = q.trim();
    return t ? t : undefined;
  }
  if (Array.isArray(q)) {
    for (const item of q) {
      if (typeof item === "string" && item.trim()) return item.trim();
    }
  }
  return undefined;
}

export function formatProcurementIdentity(
  procurementId: string,
  sourceId?: string | null,
): {
  sourceLabel: string;
  lotNumber: string;
  isAggregate: boolean;
} {
  const raw = String(procurementId ?? "").trim();
  const parts = raw.split(":");
  const detectedSource = sourceId || (parts.length > 1 ? parts[0] : "") || "";
  const baseSource = SOURCE_LABELS[detectedSource] ?? (detectedSource || "Площадка");
  const isAggregate = parts.includes("aggregate");

  let tail = parts[parts.length - 1] ?? raw;
  // Очищаем технический префикс l и суффикс агрегированного лота B2B-Center (например, l0169200000426000071-1 -> 0169200000426000071)
  const eisMatch = /^l(\d{15,25})(?:-\d+)*$/i.exec(tail);
  const b2bLotMatch = /^l(\d{5,14})(?:-\d+)+$/i.exec(tail);
  if (eisMatch) {
    tail = eisMatch[1];
  } else if (b2bLotMatch) {
    tail = b2bLotMatch[1];
  } else if (/^l\d+$/i.test(tail)) {
    tail = tail.slice(1);
  }

  return {
    sourceLabel: isAggregate ? `${baseSource} · ЕИС` : baseSource,
    lotNumber: tail || raw,
    isAggregate,
  };
}

export function humanizeStage(stage: string | null | undefined): string {
  if (!stage) return "Клей разбирает карточку…";
  let out = stage;
  for (const [op, label] of Object.entries(OPS_LABELS)) {
    if (out.startsWith(`${op} ·`)) {
      out = `${label} ·${out.slice(op.length + 2)}`;
      break;
    }
  }
  return out;
}

export function humanizeOfferReason(reason: string): string {
  const s = String(reason ?? "").trim();
  if (!s) return "";
  if (/Извлечение требований не завершено/i.test(s)) {
    return "Часть условий не удалось подтвердить по тексту карточки — проверьте позиции вручную.";
  }
  const posMatch = /Для позиции\s+\S+:position:(\d+)\s+(.+)$/i.exec(s);
  if (posMatch) {
    const num = posMatch[1];
    const rest = posMatch[2]
      .replace(
        /нет товара с подходящей метрикой и обязательными требованиями/i,
        "в каталоге не найден точный артикул с подходящей метрикой",
      )
      .replace(/нет подходящих кандидатов/i, "в каталоге не найдено совпадений");
    return `Позиция ${num}: ${rest}`;
  }
  return s.replace(/\b[a-z0-9-]+:(?:aggregate|procedure|lot):[^\s:]+/gi, "лота");
}

export function formatDeadline(iso: string | null | undefined) {
  if (!iso) {
    return { text: "не указан", state: "none" as const, full: "не указан" };
  }
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) {
    return { text: "не указан", state: "none" as const, full: "не указан" };
  }
  const diff = t - Date.now();
  const full = new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(t));
  if (diff <= 0) {
    return { text: "Истёк", state: "expired" as const, full: `Истёк · ${full}` };
  }
  const mins = Math.floor(diff / 60000);
  const hours = Math.floor(mins / 60);
  if (hours < 24) {
    const remM = mins % 60;
    const label = hours > 0 ? `${hours} ч ${remM} м` : `${mins} мин`;
    return { text: label, state: "urgent" as const, full: `${label} (до ${full})` };
  }
  const days = Math.floor(hours / 24);
  if (days <= 3) {
    const label = `${days} дн. ${hours % 24} ч`;
    return { text: label, state: "soon" as const, full: `${label} (до ${full})` };
  }
  const shortDate = new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(t));
  return { text: shortDate, state: "normal" as const, full };
}

export function humanizeCoverage(run: {
  status?: string;
  error?: string | null;
  scanProgress?: { completed: number; discovered: number } | null;
  coverage?: unknown;
} | null | undefined): string {
  if (!run) return "";
  if (run.scanProgress && ["collecting", "cancelling"].includes(run.status ?? "")) {
    return `Клей собирает карточки: ${run.scanProgress.completed} из ${run.scanProgress.discovered}`;
  }
  const covs = Array.isArray(run.coverage)
    ? run.coverage
    : run.coverage
      ? [run.coverage]
      : [];
  const c = covs[0] as
    | { sourceId?: string; status?: string; read?: number; discovered?: number }
    | undefined;
  if (!c) return run.error ? `Не удалось завершить выпуск: ${run.error}` : "";
  const src = (c.sourceId && SOURCE_LABELS[c.sourceId]) || c.sourceId || "Площадка";
  const scope =
    c.status === "complete"
      ? "полный охват"
      : c.status === "failed"
        ? "не удалось прочитать"
        : "первая страница, частичный охват";
  return `${src}: прочитано ${c.read ?? 0} из ${c.discovered ?? 0} · ${scope}`;
}

export function humanizeIssue(msg: unknown): string {
  const s = String(msg ?? "").trim();
  const netMatch = s.match(
    /Network error fetching ([^:]+):.*?(UND_ERR_CONNECT_TIMEOUT|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|fetch failed)/i,
  );
  if (netMatch) {
    return `Нет ответа от ${netMatch[1]} (таймаут или сброс соединения — площадка может требовать российский IP)`;
  }
  const hostMatch = s.match(/Attachment host is not allowed(?::\s*(.+))?/i);
  if (hostMatch) {
    return `Хост вложения не в списке разрешённых${hostMatch[1] ? ` (${hostMatch[1]})` : ""}`;
  }
  if (/Source returned HTML instead of a file/i.test(s)) {
    return "Площадка вернула страницу входа вместо файла (закрыто авторизацией)";
  }
  if (/Attachment has no public URL/i.test(s)) {
    return "У вложения нет открытой ссылки для скачивания";
  }
  if (/exceeds 20 MiB|budget exceeded/i.test(s)) {
    return "Файл превышает допустимый объём чтения (20 МБ)";
  }
  return s;
}

export function humanizeJobError(raw: string | null | undefined): string | null {
  const s = typeof raw === "string" && raw.trim() ? raw.trim() : null;
  if (!s) return null;
  if (/429|rate.?limit|too many requests/i.test(s)) {
    return "Превышен лимит запросов к LLM (HTTP 429) — повторите разбор";
  }
  if (/exceeds\s+\d+\s+positions|large-card/i.test(s)) {
    return "Слишком много позиций (> 200) — требуется отдельный разбор";
  }
  if (/unrecognized card markup|access challenge|captcha|\b403\b|blocked/i.test(s)) {
    return "Площадка не отдала карточку (защита от ботов или нестандартная разметка)";
  }
  if (/quote absent from source|value needs evidence/i.test(s)) {
    return "Модель не подтвердила вывод цитатой — повторите разбор";
  }
  if (/^\s*[\[{].*"code"\s*:\s*"invalid_type"|zod|invalid_type|expected.*received/is.test(s)) {
    return "Некорректный формат ответа модели — повторите разбор";
  }
  if (/timeout|timed out|ETIMEDOUT|UND_ERR_CONNECT_TIMEOUT|aborted/i.test(s)) {
    return "Таймаут при загрузке карточки или ответе модели";
  }
  if (/ECONNRESET|ECONNREFUSED|ENOTFOUND|fetch failed/i.test(s)) {
    return "Сетевой сбой при обращении к площадке или модели";
  }
  if (/invalid api key|unauthorized|\b401\b|\b402\b|insufficient/i.test(s)) {
    return "Ошибка авторизации или баланса LLM-ключа";
  }
  if (/[А-Яа-яЁё]/.test(s) && s.length <= 180) {
    return s;
  }
  return "Ошибка разбора карточки (подробности в «Отладке»)";
}

export function safeUrl(url: unknown): string {
  return /^https?:\/\//i.test(String(url ?? "")) ? String(url) : "#";
}

function hasEffectiveOffer(j: JobSummary): boolean {
  const catalog = j.catalogLinesCount ?? j.offerLinesCount ?? 0;
  if (catalog > 0) return true;
  return (j.offerLinesCount ?? 0) > 0 && j.offerTotalKopecks != null;
}

function priorityBucket(j: JobSummary): number {
  if (j.status === "error") return 5;
  if (j.eligibilityKind === "rejected") return 6;
  if (j.status === "analyzing" || j.status === "queued") return 4;
  if (j.eligibilityKind === "eligible" && hasEffectiveOffer(j)) return 0;
  if (j.eligibilityKind === "eligible") return 1;
  if (hasEffectiveOffer(j)) return 2;
  return 3;
}

export function filterAndSortJobs(
  jobs: JobSummary[],
  q: string,
  triage: TriageFilter,
  sort: SortMode,
): JobSummary[] {
  const query = q.trim().toLowerCase();
  const rows = jobs.filter((j) => {
    const swHay = j.softwareSummary
      ? `${j.softwareSummary.label} ${j.softwareSummary.items.map((i) => i.label).join(" ")}`
      : "";
    const stHay = j.statusSummary
      ? `${j.statusSummary.label} ${j.statusSummary.detail ?? ""} ${j.statusSummary.fullText}`
      : "";
    const hay = `${j.title} ${j.procurementId} ${j.customer ?? ""} ${(j.matches ?? []).join(" ")} ${swHay} ${stHay} ${j.error ?? ""}`.toLowerCase();
    if (query && !hay.includes(query)) return false;
    if (triage === "active") {
      return j.eligibilityKind !== "rejected";
    }
    if (triage === "work") {
      return (
        j.eligibilityKind !== "rejected" &&
        (j.eligibilityKind === "eligible" || hasEffectiveOffer(j))
      );
    }
    if (triage === "urgent") {
      return (
        j.eligibilityKind !== "rejected" &&
        j.riskFlags?.includes("urgent")
      );
    }
    if (triage === "review") {
      return (
        j.eligibilityKind === "needs-review" ||
        (j.eligibilityKind == null && j.status === "done" && Boolean(j.needsReview))
      );
    }
    if (triage === "matched") {
      return (
        j.eligibilityKind !== "rejected" &&
        (hasEffectiveOffer(j) || (j.matches?.length ?? 0) > 0)
      );
    }
    if (triage === "catalog-exact") {
      return j.softwareSummary?.tone === "green";
    }
    if (triage === "catalog-partial") {
      return j.softwareSummary?.tone === "yellow";
    }
    if (triage === "catalog-missing") {
      return j.softwareSummary?.tone === "red";
    }
    if (triage === "rejected") return j.eligibilityKind === "rejected";
    if (triage === "error") return j.status === "error";
    return true;
  });

  rows.sort((a, b) => {
    if (sort === "priority") {
      const pa = priorityBucket(a);
      const pb = priorityBucket(b);
      if (pa !== pb) return pa - pb;
      const da = a.deadline ? Date.parse(a.deadline) : Number.MAX_SAFE_INTEGER;
      const db = b.deadline ? Date.parse(b.deadline) : Number.MAX_SAFE_INTEGER;
      const now = Date.now();
      const aActive = da > now ? da : Number.MAX_SAFE_INTEGER;
      const bActive = db > now ? db : Number.MAX_SAFE_INTEGER;
      if (aActive !== bActive) return aActive - bActive;
      return (b.amountKopecks ?? -1) - (a.amountKopecks ?? -1);
    }
    if (sort === "deadline") {
      const da = a.deadline ? Date.parse(a.deadline) : Number.MAX_SAFE_INTEGER;
      const db = b.deadline ? Date.parse(b.deadline) : Number.MAX_SAFE_INTEGER;
      return da - db;
    }
    if (sort === "amount") return (b.amountKopecks ?? -1) - (a.amountKopecks ?? -1);
    if (sort === "title") return a.title.localeCompare(b.title, "ru");
    return 0;
  });

  return rows;
}

export interface NormalizedAttachment {
  id: string | null;
  name: string;
  url: string | null;
  status: string;
  issues: Array<{ message?: string } | string>;
  segments: Array<{ id?: string; location: string; text: string }>;
}

export function collectAttachments(doc: JobDetail["document"] | undefined): NormalizedAttachment[] {
  const texts = Array.isArray(doc?.attachmentTexts) ? doc.attachmentTexts : [];
  const decls = Array.isArray(doc?.attachments) ? doc.attachments : [];
  const byKey = new Map<string, unknown>();
  const out: NormalizedAttachment[] = [];

  for (const t of texts) {
    const key = t.attachmentId ?? t.url ?? t.name;
    if (key) byKey.set(key, t);
    out.push({
      id: t.attachmentId ?? null,
      name: t.name ?? "Без названия",
      url: t.url ?? null,
      status: t.status ?? "unknown",
      issues: Array.isArray(t.issues) ? t.issues : [],
      segments: Array.isArray(t.segments) ? t.segments : [],
    });
  }
  for (const a of decls) {
    const key = a.id ?? a.url ?? a.name;
    if (key && byKey.has(key)) continue;
    if (out.some((x) => x.url && a.url && x.url === a.url)) continue;
    out.push({
      id: a.id ?? null,
      name: a.name ?? "Без названия",
      url: a.url ?? null,
      status: "not-read",
      issues: [],
      segments: [],
    });
  }
  return out;
}

export interface KpDraftLine extends ManagerLineInput {
  catalogUrl?: string;
  manualCost?: boolean;
}

export interface KpDraftState {
  jobId: string;
  customer: string;
  payment: string;
  contract: string;
  delivery: string;
  quoteValidUntil: string;
  discountPercent: number | null;
  lines: KpDraftLine[];
}

export function cleanEditableSku(raw: string | null | undefined): string {
  if (typeof raw !== "string") return "";
  const s = raw.trim();
  if (!s || /^по запросу$/i.test(s) || /^POS-\d+$/i.test(s)) return "";
  return s;
}

export function toManagerLineInputs(lines: KpDraftLine[]): ManagerLineInput[] {
  return lines.map((l) => ({
    itemId: l.itemId,
    sku: l.sku,
    name: l.name,
    unit: l.unit,
    packSize: l.packSize,
    packs: l.packs,
    quantity: l.quantity,
    listPriceKopecks: l.listPriceKopecks,
    costKopecks: l.costKopecks,
    sellPriceKopecks: l.sellPriceKopecks,
    vatRate: l.vatRate,
    taxTreatment: l.taxTreatment,
    taxBasis: l.taxBasis,
  }));
}

export function buildKpDraftFromJob(d: JobDetail): KpDraftState {
  const effProc = d.effective?.procurement;
  const effOffer = d.effective?.offer ?? d.result?.offer ?? null;
  const baseOffer = d.result?.offer ?? null;
  const effMargin = d.effective?.margin ?? null;
  const m = d.manager ?? {};

  const hasSavedLines = Array.isArray(m.lines);
  const hasOfferLines = (effOffer?.lines?.length ?? 0) > 0;
  const isEarlyRejected = Boolean(
    d.result?.preFiltered ||
      d.result?.disposition === "excluded" ||
      d.effective?.eligibility?.kind === "rejected",
  );

  const lines: KpDraftLine[] =
    hasSavedLines || hasOfferLines
      ? (effOffer?.lines ?? []).map((l, idx) => {
          const saved = Array.isArray(m.lines)
            ? (m.lines.find((s) => s.itemId && s.itemId === l.itemId) ?? m.lines[idx])
            : undefined;
          const baseLine =
            baseOffer?.lines?.find((b) => b.itemId === l.itemId) ??
            baseOffer?.lines?.[idx];
          const costMatch = effMargin?.lineCosts?.find((c) => c.itemId === l.itemId);
          const listPriceKopecks =
            saved?.listPriceKopecks ??
            costMatch?.listPriceKopecks ??
            baseLine?.product?.priceKopecks ??
            l.product?.priceKopecks ??
            null;
          const manualCost = saved?.costKopecks != null;
          const costKopecks = manualCost
            ? (saved?.costKopecks ?? null)
            : (costMatch?.costUnitKopecks ?? null);
          const sellPriceKopecks = l.product?.priceKopecks ?? null;
          const catalogUrl = l.product?.url || baseLine?.product?.url || undefined;

          return {
            itemId: l.itemId ?? `line-${idx + 1}`,
            sku: cleanEditableSku(l.product?.sku),
            name: l.product?.name ?? "Позиция ПО",
            unit: l.product?.unit ?? "шт.",
            packSize: l.product?.packSize ?? 1,
            packs: l.packs > 0 ? l.packs : 1,
            quantity: l.quantity > 0 ? l.quantity : 1,
            listPriceKopecks,
            costKopecks,
            sellPriceKopecks,
            vatRate: l.product?.vatRate ?? 20,
            taxTreatment: l.product?.taxTreatment ?? "vat",
            taxBasis: l.product?.taxBasis ?? "included",
            catalogUrl,
            manualCost,
          };
        })
      : isEarlyRejected
        ? []
        : buildLinesFromExtractedPositions(d);

  return {
    jobId: d.id,
    customer: effProc?.customer ?? "",
    payment: effProc?.payment ?? "",
    contract: effProc?.contract ?? "",
    delivery: effProc?.delivery ?? "",
    quoteValidUntil: effProc?.quoteValidUntil ?? "",
    discountPercent: m.discountPercent ?? null,
    lines,
  };
}

export function buildLinesFromExtractedPositions(job: JobDetail): KpDraftLine[] {
  const positions = job.result?.positions ?? [];
  const docItems = job.effective?.procurement?.items ?? job.document?.items ?? [];

  if (positions.length > 0) {
    return positions.map((p, idx) => {
      const docItem = docItems[p.number - 1] ?? docItems[idx];
      const matchedName =
        typeof p.identity?.matches?.[0]?.name === "string" &&
        p.identity.matches[0].name.trim()
          ? p.identity.matches[0].name.trim()
          : "";
      const extractedName =
        typeof p.identity?.name?.value === "string" && p.identity.name.value.trim()
          ? p.identity.name.value.trim()
          : "";
      const name =
        matchedName ||
        extractedName ||
        docItem?.name ||
        humanizeCategory(p.category) ||
        `Позиция ${p.number}`;
      const rawQty = Number(p.metrics?.quantity?.value ?? docItem?.quantity ?? 1);
      const packs = Number.isFinite(rawQty) && rawQty > 0 ? Math.max(1, Math.round(rawQty)) : 1;
      const rawUnit = p.metrics?.unit?.value ?? docItem?.unit;
      const unit = typeof rawUnit === "string" && rawUnit.trim() ? rawUnit.trim() : "шт.";

      return {
        itemId: docItem?.id ?? `pos-${p.number}`,
        sku: "",
        name: String(name).slice(0, 300),
        unit,
        packSize: 1,
        packs,
        quantity: packs,
        listPriceKopecks: null,
        costKopecks: null,
        sellPriceKopecks: null,
        vatRate: 20,
        taxTreatment: "vat",
        taxBasis: "included",
        manualCost: false,
      };
    });
  }

  return docItems.map((it, idx) => {
    const rawQty = Number(it.quantity ?? 1);
    const packs = Number.isFinite(rawQty) && rawQty > 0 ? Math.max(1, Math.round(rawQty)) : 1;
    return {
      itemId: it.id ?? `item-${idx + 1}`,
      sku: "",
      name: String(it.name ?? `Позиция ${idx + 1}`).slice(0, 300),
      unit: typeof it.unit === "string" && it.unit.trim() ? it.unit.trim() : "шт.",
      packSize: 1,
      packs,
      quantity: packs,
      listPriceKopecks: null,
      costKopecks: null,
      sellPriceKopecks: null,
      vatRate: 20,
      taxTreatment: "vat",
      taxBasis: "included",
      manualCost: false,
    };
  });
}

export function calcLineStats(line: KpDraftLine, discountPercent: number | null) {
  const packs = Number(line.packs) > 0 ? Math.round(Number(line.packs)) : 1;
  const sell = line.sellPriceKopecks;
  const list = line.listPriceKopecks ?? sell;
  const cost =
    line.costKopecks != null
      ? line.costKopecks
      : discountPercent != null && list != null
        ? Math.round(list * (1 - discountPercent / 100))
        : null;
  const revTotal = sell != null ? Math.round(packs * sell) : null;
  const costTotal = cost != null ? Math.round(packs * cost) : null;
  const profit = revTotal != null && costTotal != null ? revTotal - costTotal : null;
  const marginPct =
    revTotal != null && revTotal > 0 && profit != null
      ? Math.round((profit / revTotal) * 1000) / 10
      : null;
  return { packs, sell, cost, revTotal, costTotal, profit, marginPct };
}

export function calcDraftTotals(draft: KpDraftState, nmcKopecks: number | null) {
  let rev = 0;
  let revComplete = draft.lines.length > 0;
  let cost = 0;
  let costComplete = draft.lines.length > 0;
  for (const l of draft.lines) {
    const s = calcLineStats(l, draft.discountPercent);
    if (s.revTotal == null) revComplete = false;
    else rev += s.revTotal;
    if (s.costTotal == null) costComplete = false;
    else cost += s.costTotal;
  }
  const revenueKopecks = revComplete ? rev : null;
  const costKopecks = costComplete ? cost : null;
  const profitKopecks =
    revenueKopecks != null && costKopecks != null ? revenueKopecks - costKopecks : null;
  const marginPercent =
    revenueKopecks != null && revenueKopecks > 0 && profitKopecks != null
      ? Math.round((profitKopecks / revenueKopecks) * 1000) / 10
      : null;
  const nmcRatio =
    nmcKopecks != null && nmcKopecks > 0 && revenueKopecks != null
      ? Math.round((revenueKopecks / nmcKopecks) * 1000) / 10
      : null;
  const nmcDelta =
    nmcKopecks != null && nmcKopecks > 0 && revenueKopecks != null
      ? nmcKopecks - revenueKopecks
      : null;
  return { revenueKopecks, costKopecks, profitKopecks, marginPercent, nmcRatio, nmcDelta };
}
