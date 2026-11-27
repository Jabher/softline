import { enrichAttachments } from './run-attachments.mjs';
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile, rename, readdir } from "node:fs/promises";
import { join } from "node:path";
import { scanPublicSources, identifyPublicSource } from "@forge/pipeline/public-sources";
import { analyzeDocument, modelSnapshot } from "./run-model.mjs";
export const models = [
  "qwen4-max",
  "GigaChat/GigaChat-4-708B-A41",
  "qwen3.8-flash",
];
export const defaultListing =
  "https://www.b2b-center.ru/search/industry/programmnoe-obespechenie-it/";
const root = new URL("../../", import.meta.url);
const read = async (path) => JSON.parse(await readFile(path, "utf8"));

const nonEmpty = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);
const nonNegIntOrNull = (v) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
};
const positiveNum = (v, fallback = 1) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};
const positiveInt = (v, fallback = 1) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.max(1, Math.round(n)) : fallback;
};

export const MANAGER_STATUSES = ["new", "in-progress", "quoted", "dismissed"];
export const ELIGIBILITY_OVERRIDES = ["eligible", "needs-review", "rejected"];

export function computeEffectiveDeal(job, run, now = new Date()) {
  const baseProc = job.result?.procurementProjection ?? job.document ?? {};
  const createdAt = run?.createdAt ?? now.toISOString();
  const m = job.manager ?? null;

  const procurement = {
    ...baseProc,
    customer: nonEmpty(m?.customer) ?? nonEmpty(baseProc.customer) ?? null,
    payment: nonEmpty(m?.payment) ?? nonEmpty(baseProc.payment) ?? null,
    contract: nonEmpty(m?.contract) ?? nonEmpty(baseProc.contract) ?? null,
    delivery: nonEmpty(m?.delivery) ?? nonEmpty(baseProc.delivery) ?? null,
    quoteValidUntil: nonEmpty(m?.quoteValidUntil) ?? nonEmpty(baseProc.quoteValidUntil) ?? null,
  };

  const baseOffer = job.result?.offer ?? null;
  const procId = baseOffer?.procurementId ?? procurement.id ?? job.procurementId ?? "unknown";
  const discountPercent =
    typeof m?.discountPercent === "number" && Number.isFinite(m.discountPercent)
      ? Math.max(0, Math.min(90, m.discountPercent))
      : null;

  let offer = null;
  let lineBreakdowns = [];

  if (Array.isArray(m?.lines)) {
    const baseLines = baseOffer?.lines ?? [];
    const mapped = m.lines.map((ml, idx) => {
      const orig =
        baseLines.find((b) => ml.itemId && b.itemId === ml.itemId) ??
        baseLines.find((b) => ml.sku && b.product?.sku === ml.sku) ??
        null;
      const packSize = positiveNum(ml.packSize, orig?.product?.packSize ?? 1);
      const packs = positiveInt(ml.packs, 1);
      const quantity = positiveNum(ml.quantity, packs * packSize);
      const sellPriceKopecks = nonNegIntOrNull(ml.sellPriceKopecks);
      const listPriceKopecks =
        nonNegIntOrNull(ml.listPriceKopecks) ?? orig?.product?.priceKopecks ?? null;
      const costKopecks = nonNegIntOrNull(ml.costKopecks);
      const taxTreatment = ["vat", "vat-0", "no-vat", "unknown"].includes(ml.taxTreatment)
        ? ml.taxTreatment
        : (orig?.product?.taxTreatment ?? "vat");
      const vatRate =
        taxTreatment === "no-vat"
          ? null
          : taxTreatment === "vat-0"
            ? 0
            : typeof ml.vatRate === "number" && Number.isFinite(ml.vatRate) && ml.vatRate >= 0 && ml.vatRate <= 100
              ? ml.vatRate
              : (orig?.product?.vatRate ?? 20);
      const taxBasis = ["included", "excluded", "unknown"].includes(ml.taxBasis)
        ? ml.taxBasis
        : (orig?.product?.taxBasis ?? "included");
      const totalKopecks =
        sellPriceKopecks != null && packs > 0 ? Math.round(packs * sellPriceKopecks) : null;

      return {
        offerLine: {
          itemId: nonEmpty(ml.itemId) ?? orig?.itemId ?? `manual-${idx + 1}`,
          product: {
            id: orig?.product?.id ?? `manual:${nonEmpty(ml.sku) ?? idx + 1}`,
            sku: nonEmpty(ml.sku) ?? orig?.product?.sku ?? `POS-${idx + 1}`,
            name: nonEmpty(ml.name) ?? orig?.product?.name ?? "Позиция ПО",
            url: orig?.product?.url ?? "",
            category: orig?.product?.category ?? "software",
            licenseKind: orig?.product?.licenseKind ?? "manual",
            unit: nonEmpty(ml.unit) ?? orig?.product?.unit ?? "шт.",
            packSize,
            priceKopecks: sellPriceKopecks,
            vatRate,
            taxTreatment,
            taxBasis,
            observedAt: orig?.product?.observedAt ?? procurement.observedAt ?? createdAt,
            provenance: "live",
            features: orig?.product?.features ?? [],
          },
          packs,
          quantity,
          totalKopecks,
          reasons: orig?.reasons ?? [],
        },
        costUnitKopecks: costKopecks,
        listPriceKopecks,
      };
    });

    const lines = mapped.map((x) => x.offerLine);
    const allPriced =
      lines.length > 0 &&
      lines.every((l) => l.totalKopecks != null && l.packs > 0 && l.quantity > 0);
    const totalKopecks = allPriced
      ? lines.reduce((sum, l) => sum + l.totalKopecks, 0)
      : null;
    offer = {
      procurementId: procId,
      status: lines.length === 0 ? "unmatched" : allPriced ? "ready" : "needs-review",
      lines,
      totalKopecks,
      reasons: (baseOffer?.reasons ?? []).filter(
        (r) => !/нет подобранных|цена требует/i.test(r),
      ),
    };
    lineBreakdowns = mapped;
  } else if (baseOffer) {
    offer = baseOffer;
    lineBreakdowns = (baseOffer.lines ?? []).map((offerLine) => ({
      offerLine,
      costUnitKopecks: null,
      listPriceKopecks: offerLine.product?.priceKopecks ?? null,
    }));
  }

  let revenueKopecks = offer?.totalKopecks ?? null;
  let allCostsKnown = lineBreakdowns.length > 0;
  let totalCostKopecks = 0;
  for (const row of lineBreakdowns) {
    const unitCost =
      row.costUnitKopecks != null
        ? row.costUnitKopecks
        : discountPercent != null && row.listPriceKopecks != null
          ? Math.round(row.listPriceKopecks * (1 - discountPercent / 100))
          : null;
    if (unitCost == null || !(row.offerLine.packs > 0)) {
      allCostsKnown = false;
    } else {
      totalCostKopecks += Math.round(unitCost * row.offerLine.packs);
    }
  }
  const costKopecks = allCostsKnown ? totalCostKopecks : null;
  const profitKopecks =
    revenueKopecks != null && costKopecks != null ? revenueKopecks - costKopecks : null;
  const marginPercent =
    revenueKopecks != null && revenueKopecks > 0 && profitKopecks != null
      ? Math.round((profitKopecks / revenueKopecks) * 1000) / 10
      : null;
  const nmcKopecks = procurement.amountKopecks ?? null;
  const nmcDeltaKopecks =
    nmcKopecks != null && nmcKopecks > 0 && revenueKopecks != null
      ? nmcKopecks - revenueKopecks
      : null;
  const nmcRatioPercent =
    nmcKopecks != null && nmcKopecks > 0 && revenueKopecks != null
      ? Math.round((revenueKopecks / nmcKopecks) * 1000) / 10
      : null;

  const origElig =
    job.result?.eligibility ??
    (job.result?.disposition === "excluded"
      ? { kind: "rejected", reasons: [job.result.reason ?? "Исключено"] }
      : null);
  const eligibility = m?.eligibilityOverride
    ? {
        kind: m.eligibilityOverride,
        reasons: nonEmpty(m.eligibilityComment)
          ? [m.eligibilityComment.trim()]
          : (origElig?.reasons ?? []),
        overridden: true,
        originalKind: origElig?.kind ?? null,
      }
    : origElig
      ? { ...origElig, overridden: false, originalKind: origElig.kind }
      : null;

  const riskFlags = [];
  if (/постоплат|отсрочк|после\s+поставк|после\s+подпис/i.test(procurement.payment ?? "")) {
    riskFlags.push("postpay");
  }
  if (
    (job.document?.attachmentTexts ?? []).some((a) => a.status !== "complete") ||
    Boolean(job.result?.attachmentContextTruncated)
  ) {
    riskFlags.push("unread-attachments");
  }
  if (
    procurement.hasSpecification === false ||
    ((job.document?.attachments?.length ?? 0) === 0 && procurement.hasSpecification !== true)
  ) {
    riskFlags.push("no-spec");
  }
  if (
    nmcKopecks != null &&
    nmcKopecks > 0 &&
    revenueKopecks != null &&
    revenueKopecks > nmcKopecks
  ) {
    riskFlags.push("over-nmc");
  }
  if (procurement.deadline) {
    const ms = Date.parse(procurement.deadline) - now.getTime();
    if (Number.isFinite(ms)) {
      if (ms <= 0) riskFlags.push("expired");
      else if (ms <= 24 * 3600 * 1000) riskFlags.push("urgent");
    }
  }

  return {
    procurement,
    offer,
    eligibility,
    riskFlags,
    margin: {
      discountPercent,
      revenueKopecks,
      costKopecks,
      profitKopecks,
      marginPercent,
      nmcDeltaKopecks,
      nmcRatioPercent,
      lineCosts: lineBreakdowns.map((row) => ({
        itemId: row.offerLine.itemId,
        costUnitKopecks:
          row.costUnitKopecks != null
            ? row.costUnitKopecks
            : discountPercent != null && row.listPriceKopecks != null
              ? Math.round(row.listPriceKopecks * (1 - discountPercent / 100))
              : null,
        listPriceKopecks: row.listPriceKopecks,
      })),
    },
  };
}

export class RunStore {
  constructor(
    directory,
    {
      scan = scanPublicSources,
      analyze = analyzeDocument,
      snapshot = modelSnapshot,
      checkKeys = true,
      mailTransport = null,
    } = {},
  ) {
    this.directory = directory;
    this.scan = scan;
    this.analyze = analyze;
    this.snapshot = snapshot;
    this.checkKeys = checkKeys;
    this.mailTransport = mailTransport;
    this.runs = new Map();
    this.active = new Map();
    this.writes = Promise.resolve();
  }
  async init() {
    await mkdir(this.directory, { recursive: true });
    for (const name of await readdir(this.directory)) {
      if (!name.endsWith(".json")) continue;
      const run = await read(join(this.directory, name));
      if (["collecting", "analyzing", "cancelling"].includes(run.status)) {
        run.status = "interrupted";
        for (const j of run.jobs)
          if (["queued", "analyzing"].includes(j.status))
            j.status = "interrupted";
        run.error =
          "Сервер перезапущен. Возобновите запуск: завершённые ответы будут взяты из кэша.";
        await this.save(run);
      }
      this.runs.set(run.id, run);
    }
    return this;
  }
  save(run) {
    run.updatedAt = new Date().toISOString();
    const content = JSON.stringify(run);
    const path = join(this.directory, `${run.id}.json`);
    const task = this.writes.then(async () => {
      const tmp = `${path}.tmp`;
      await writeFile(tmp, content);
      await rename(tmp, path);
    });
    this.writes = task.catch(() => {});
    return task;
  }
  list() {
    return [...this.runs.values()]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((r) => this.overview(r));
  }
  get(id) {
    const r = this.runs.get(id);
    if (!r) throw Error("Запуск не найден");
    return r;
  }
  overview(r) {
    const now = new Date();
    const jobs = r.jobs.map((j) => {
      const eff = computeEffectiveDeal(j, r, now);
      const managerStatus = MANAGER_STATUSES.includes(j.manager?.status)
        ? j.manager.status
        : "new";
      const managerEdited = Boolean(
        j.manager &&
          (j.manager.lines != null ||
            j.manager.customer != null ||
            j.manager.payment != null ||
            j.manager.contract != null ||
            j.manager.delivery != null ||
            j.manager.quoteValidUntil != null ||
            j.manager.discountPercent != null ||
            j.manager.eligibilityOverride != null ||
            nonEmpty(j.manager.note) != null ||
            managerStatus !== "new"),
      );
      return {
        ...j,
        attachmentsCount: Math.max(
          j.document?.attachments?.length ?? 0,
          j.document?.attachmentTexts?.length ?? 0,
        ),
        attachmentsCompleteCount: (j.document?.attachmentTexts ?? []).filter(
          (a) => a.status === "complete",
        ).length,
        sourceId: eff.procurement.sourceId ?? r.config?.sourceId ?? null,
        customer: eff.procurement.customer,
        deadline: eff.procurement.deadline ?? null,
        payment: eff.procurement.payment,
        contract: eff.procurement.contract,
        delivery: eff.procurement.delivery,
        quoteValidUntil: eff.procurement.quoteValidUntil,
        hasSpecification: eff.procurement.hasSpecification ?? null,
        eligibilityKind: eff.eligibility?.kind ?? null,
        eligibilityOriginalKind: eff.eligibility?.originalKind ?? null,
        eligibilityReasons: eff.eligibility?.reasons ?? [],
        offerStatus: eff.offer?.status ?? null,
        offerLinesCount: eff.offer?.lines?.length ?? 0,
        offerTotalKopecks: eff.offer?.totalKopecks ?? null,
        margin: eff.margin,
        managerStatus,
        managerEdited,
        managerNote: j.manager?.note ?? "",
        riskFlags: eff.riskFlags,
        document: undefined,
        result: undefined,
        traces: undefined,
        previousResults: undefined,
        manager: undefined,
      };
    });

    const activeJobs = jobs.filter((j) => j.managerStatus !== "dismissed");
    const businessCounts = {
      eligible: activeJobs.filter((j) => j.eligibilityKind === "eligible").length,
      needsReview: activeJobs.filter((j) => j.eligibilityKind === "needs-review").length,
      rejected: jobs.filter((j) => j.eligibilityKind === "rejected").length,
      offerReady: activeJobs.filter(
        (j) => (j.offerLinesCount ?? 0) > 0 && j.eligibilityKind !== "rejected",
      ).length,
      urgent: activeJobs.filter(
        (j) =>
          j.eligibilityKind !== "rejected" &&
          j.riskFlags.includes("urgent"),
      ).length,
      inWork: activeJobs.filter(
        (j) =>
          j.eligibilityKind === "eligible" ||
          ((j.offerLinesCount ?? 0) > 0 && j.eligibilityKind !== "rejected"),
      ).length,
      errors: jobs.filter((j) => j.status === "error").length,
      totalActiveAmountKopecks: activeJobs
        .filter((j) => j.eligibilityKind !== "rejected" && typeof j.amountKopecks === "number")
        .reduce((sum, j) => sum + j.amountKopecks, 0),
    };

    return {
      ...r,
      snapshot: undefined,
      jobs,
      counts: Object.fromEntries(
        [
          "queued",
          "analyzing",
          "done",
          "error",
          "cancelled",
          "interrupted",
        ].map((s) => [s, r.jobs.filter((j) => j.status === s).length]),
      ),
      businessCounts,
    };
  }
  async updateManager(runId, jobId, patch) {
    const run = this.get(runId);
    const job = run.jobs.find((j) => j.id === jobId);
    if (!job) throw Error("Заявка не найдена");
    if (!patch || typeof patch !== "object") throw Error("Некорректные данные расчёта");

    const next = { ...(job.manager ?? {}) };

    if ("status" in patch) {
      if (!MANAGER_STATUSES.includes(patch.status))
        throw Error("Недопустимый статус сделки");
      next.status = patch.status;
    }
    if ("note" in patch) {
      if (patch.note != null && typeof patch.note !== "string")
        throw Error("Заметка должна быть строкой");
      next.note = (patch.note ?? "").slice(0, 2000);
    }
    if ("eligibilityOverride" in patch) {
      if (
        patch.eligibilityOverride !== null &&
        !ELIGIBILITY_OVERRIDES.includes(patch.eligibilityOverride)
      ) {
        throw Error("Недопустимый вердикт квалификации");
      }
      next.eligibilityOverride = patch.eligibilityOverride;
    }
    if ("eligibilityComment" in patch) {
      next.eligibilityComment = nonEmpty(patch.eligibilityComment)?.slice(0, 500) ?? null;
    }
    for (const key of ["customer", "payment", "contract", "delivery", "quoteValidUntil"]) {
      if (key in patch) {
        next[key] = nonEmpty(patch[key])?.slice(0, 500) ?? null;
      }
    }
    if ("discountPercent" in patch) {
      if (patch.discountPercent === null || patch.discountPercent === "") {
        next.discountPercent = null;
      } else {
        const d = Number(patch.discountPercent);
        if (!Number.isFinite(d) || d < 0 || d > 90)
          throw Error("Скидка должна быть от 0 до 90%");
        next.discountPercent = Math.round(d * 10) / 10;
      }
    }
    if ("lines" in patch) {
      if (patch.lines === null) {
        delete next.lines;
      } else {
        if (!Array.isArray(patch.lines) || patch.lines.length > 100)
          throw Error("Передайте до 100 позиций КП");
        next.lines = patch.lines.map((l, idx) => {
          if (!l || typeof l !== "object") throw Error("Некорректная строка КП");
          const taxTreatment = ["vat", "vat-0", "no-vat", "unknown"].includes(l.taxTreatment)
            ? l.taxTreatment
            : "vat";
          const taxBasis = ["included", "excluded", "unknown"].includes(l.taxBasis)
            ? l.taxBasis
            : "included";
          return {
            itemId: nonEmpty(l.itemId) ?? `manual-${idx + 1}`,
            sku: nonEmpty(l.sku)?.slice(0, 80) ?? `POS-${idx + 1}`,
            name: nonEmpty(l.name)?.slice(0, 300) ?? "Позиция ПО",
            unit: nonEmpty(l.unit)?.slice(0, 32) ?? "шт.",
            packSize: positiveNum(l.packSize, 1),
            packs: positiveInt(l.packs, 1),
            quantity: positiveNum(l.quantity, positiveInt(l.packs, 1)),
            listPriceKopecks: nonNegIntOrNull(l.listPriceKopecks),
            costKopecks: nonNegIntOrNull(l.costKopecks),
            sellPriceKopecks: nonNegIntOrNull(l.sellPriceKopecks),
            vatRate:
              taxTreatment === "no-vat"
                ? null
                : taxTreatment === "vat-0"
                  ? 0
                  : typeof l.vatRate === "number" && Number.isFinite(l.vatRate) && l.vatRate >= 0 && l.vatRate <= 100
                    ? l.vatRate
                    : 20,
            taxTreatment,
            taxBasis,
          };
        });
      }
    }

    next.updatedAt = new Date().toISOString();
    job.manager = next;
    await this.save(run);
    return { run, job };
  }
  async create(raw) {
    if (this.creating) throw Error("Запуск уже создаётся");
    this.creating = true;
    try {
      return await this.createRun(raw);
    } finally {
      this.creating = false;
    }
  }
  async createRun(raw) {
    if (this.active.size)
      throw Error("Дождитесь завершения текущего запуска или остановите его.");
    if (!raw || typeof raw !== "object" || !models.includes(raw.model))
      throw Error("Выберите поддерживаемую модель");
    const listingUrl = raw.listingUrl || defaultListing;
    const sourceId = identifyPublicSource(listingUrl);
    const maxLinks = Number(raw.maxLinks),
      maxPages = Number(raw.maxPages);
    if (
      !Number.isInteger(maxLinks) ||
      maxLinks < 1 ||
      maxLinks > 200 ||
      !Number.isInteger(maxPages) ||
      maxPages < 1 ||
      maxPages > 20
    )
      throw Error("Укажите 1–200 заявок и 1–20 страниц");
    if (sourceId !== "b2b-center" && maxPages !== 1) throw Error("Для этой площадки пока поддержана только первая страница: укажите 1.");
    if (this.checkKeys) {
      if (!process.env.LEVANTO_API_KEY)
        throw Error("Добавьте LEVANTO_API_KEY в корневой .env");
      if (
        raw.model.startsWith("qwen") &&
        (!process.env.QWEN_TOKEN || !process.env.QWEN_ENDPOINT)
      )
        throw Error("Добавьте QWEN_TOKEN и QWEN_ENDPOINT в корневой .env");
      if (
        !raw.model.startsWith("qwen") &&
        !(
          process.env.CLOUD_RU_MODELS_KEY ??
          process.env.CLOUD_RU_MODELS_KEY_SECRET
        )
      )
        throw Error("Добавьте CLOUD_RU_MODELS_KEY в .env");
    }
    let snapshot;
    try {
      snapshot = await this.snapshot(root, raw.model);
    } catch (error) {
      console.error("modelSnapshot failed:", error);
      const detail = error instanceof Error ? error.message : String(error);
      throw Error(
        `Не удалось загрузить каталог Softline или словарь. Выполните сбор каталога и сборку проекта. (${detail})`,
      );
    }
    const run = {
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      status: "collecting",
      config: { sourceId, listingUrl, maxLinks, maxPages, model: raw.model },
      snapshot,
      jobs: [],
      scanProgress: null,
    };
    this.runs.set(run.id, run);
    await this.save(run);
    this.launch(run);
    return this.overview(run);
  }
  launch(run) {
    const controller = new AbortController();
    this.active.set(run.id, controller);
    void this.process(run, controller.signal)
      .catch(async (e) => {
        run.status = controller.signal.aborted ? "cancelled" : "error";
        run.error = e.message;
        for (const j of run.jobs)
          if (["queued", "analyzing"].includes(j.status))
            j.status = controller.signal.aborted ? "cancelled" : "interrupted";
        await this.save(run);
      })
      .finally(() => this.active.delete(run.id));
  }
  async process(run, signal) {
    if (!run.collected) {
      run.status = "collecting";
      await this.save(run);
      const scan = await this.scan(
        { ...run.config, stateDir: join(this.directory, run.id, "scan") },
        new Date().toISOString(),
        {
          fetchImpl: (url, init = {}) =>
            fetch(url, {
              ...init,
              signal: AbortSignal.any([
                signal,
                init.signal ?? AbortSignal.timeout(45000),
              ]),
            }),
          onProgress: async (progress) => {
            run.scanProgress = progress;
            await this.save(run);
          },
        },
      );
      signal.throwIfAborted();
      run.coverage = scan.coverage;
      run.scanErrors = scan.errors;
      run.collected = true;
      run.jobs = scan.procurements.map((document) => ({
        id: randomUUID(),
        procurementId: document.id,
        title: document.title,
        url: document.url,
        amountKopecks: document.amountKopecks,
        sourceItems: document.items.length,
        status: document.features?.some(
          (f) => f.featureId === "scan.read-error",
        )
          ? "error"
          : "queued",
        error:
          document.features?.find((f) => f.featureId === "scan.read-error")
            ?.value ?? null,
        document,
        traces: [],
      }));
      await this.save(run);
    }
    run.status = "analyzing";
    await this.save(run);
    const queue = run.jobs.filter((j) => j.status === "queued");
    const worker = async () => {
      while (queue.length && !signal.aborted) {
        const job = queue.shift();
        job.status = "analyzing";
        job.startedAt = new Date().toISOString();
        job.error = null;
        await this.save(run);
        try {
          await enrichAttachments(job.document, { signal, artifactDir: join(this.directory, run.id, "attachments"), onProgress: async stage => { job.stage = stage; await this.save(run); } });
          signal.throwIfAborted();
          const result = await this.analyze(job.document, run.snapshot, {
            signal,
            cacheDir: join(
              this.directory,
              run.id,
              "cache",
              job.cacheVersion ?? "shared",
            ),
            onTrace: async (trace) => {
              const previous = job.traces.findIndex((t) => t.id === trace.id);
              if (previous < 0)
                job.traces.push({ ...trace, attempt: job.attempt ?? 1 });
              else
                job.traces[previous] = { ...trace, attempt: job.attempt ?? 1 };
              job.stage = `${trace.operation} · позиция ${trace.position || "весь документ"}`;
              await this.save(run);
            },
          });
          signal.throwIfAborted();
          job.result = result;
          job.status = "done";
          job.routes = [
            ...new Set(
              (result.positions ?? []).map(
                (p) => p.route ?? "capability-based",
              ),
            ),
          ];
          job.matches = (result.positions ?? [])
            .flatMap((p) => p.identity?.matches ?? [])
            .map((m) => m.name);
          job.needsReview =
            Boolean(result.needsReview || result.attachmentContextTruncated) ||
            job.document.features?.some(f => f.featureId === 'source.partial') ||
            (job.document.attachmentTexts ?? []).some(file => file.status !== 'complete') ||
            (result.positions ?? []).some(
            (p) =>
              p.status === "needs-review" ||
              p.status === "outside-catalog" ||
              p.extras?.status === "unknown" ||
              p.extras?.status === "budget-exhausted",
          );
        } catch (e) {
          job.status = signal.aborted ? "cancelled" : "error";
          job.error = e.message;
        }
        job.finishedAt = new Date().toISOString();
        await this.save(run);
      }
    };
    await Promise.all([worker(), worker()]);
    for (const j of queue) j.status = "cancelled";
    run.status = signal.aborted
      ? "cancelled"
      : run.jobs.some((j) => j.status === "error")
        ? "completed-with-errors"
        : "completed";
    run.finishedAt = new Date().toISOString();
    await this.save(run);
  }
  async cancel(id) {
    const run = this.get(id);
    const c = this.active.get(id);
    if (c) {
      run.status = "cancelling";
      c.abort(Error("Остановлено пользователем"));
      await this.save(run);
    }
    return this.overview(run);
  }
  async retry(id, jobId, fresh = false) {
    const run = this.get(id);
    if (this.active.size) throw Error("Дождитесь остановки текущего запуска.");
    if (jobId && !run.jobs.some((j) => j.id === jobId))
      throw Error("Заявка не найдена");
    let count = 0;
    for (const j of run.jobs)
      if (
        (!jobId || j.id === jobId) &&
        (fresh || ["error", "cancelled", "interrupted"].includes(j.status))
      ) {
        if (j.document.features?.some((f) => f.featureId === "scan.read-error"))
          throw Error(
            "Карточка не прочитана. Создайте новый сбор, чтобы повторить загрузку с площадки.",
          );
        if (fresh) {
          j.cacheVersion = randomUUID();
          j.previousResults = [
            ...(j.previousResults ?? []),
            { result: j.result, attachmentTexts: j.document.attachmentTexts, finishedAt: j.finishedAt },
          ];
          j.document.attachmentTexts = [];
          j.result = null;
          j.matches = [];
          j.routes = [];
          j.needsReview = false;
        }
        j.attempt = (j.attempt ?? 1) + 1;
        j.status = "queued";
        count++;
      }
    if (run.collected && !count)
      throw Error("Нет незавершённых заявок для повтора");
    run.error = null;
    await this.save(run);
    this.launch(run);
    return this.overview(run);
  }
}
