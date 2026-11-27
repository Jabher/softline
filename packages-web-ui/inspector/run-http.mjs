import { generateReport } from "@forge/reports";
import { generateQuotation } from "@forge/quotations";
import { qualify } from "@forge/step-qualification";
import { procurementSourceText } from "@forge/workflows";

function normalizeProcurementForReport(doc, run) {
  const createdAt = run.createdAt ?? new Date().toISOString();
  const id = doc.id ?? doc.documentId ?? "unknown";
  const observedAt = doc.observedAt ?? createdAt;
  return {
    id,
    externalId: doc.externalId ?? id,
    sourceId: doc.sourceId ?? run.config?.sourceId ?? "unknown",
    url: doc.url ?? "",
    title: doc.title ?? "Без названия",
    customer: doc.customer ?? null,
    observedAt,
    publishedAt: doc.publishedAt ?? null,
    deadline: doc.deadline ?? null,
    provenance: ["live", "replay", "mock"].includes(doc.provenance)
      ? doc.provenance
      : "live",
    documentId: doc.documentId ?? id,
    status: ["open", "closed", "unknown"].includes(doc.status)
      ? doc.status
      : "unknown",
    amountKopecks: doc.amountKopecks ?? null,
    currency: doc.currency ?? null,
    isSoftware: doc.isSoftware ?? null,
    simplified: doc.simplified ?? null,
    mspOnly: doc.mspOnly ?? null,
    hasSpecification: doc.hasSpecification ?? null,
    attachments: Array.isArray(doc.attachments) ? doc.attachments : [],
    payment: doc.payment ?? null,
    contract: doc.contract ?? null,
    delivery: doc.delivery ?? null,
    quoteValidUntil: doc.quoteValidUntil ?? null,
    features: Array.isArray(doc.features) ? doc.features : [],
    items: Array.isArray(doc.items) ? doc.items : [],
  };
}

function buildReportSchema(rows) {
  const definitions = new Map();
  for (const row of rows) {
    for (const feature of row.procurement.features) {
      if (definitions.has(feature.featureId)) continue;
      const value = feature.status === "known" ? feature.value : null;
      const type =
        typeof value === "boolean"
          ? "boolean"
          : typeof value === "number"
            ? "number"
            : /deadline|publishedAt/i.test(feature.featureId) &&
                typeof value === "string" &&
                Number.isFinite(Date.parse(value))
              ? "date"
              : "text";
      definitions.set(feature.featureId, {
        id: feature.featureId,
        label: feature.featureId,
        type,
        unit: feature.featureId === "fixed.amountKopecks" ? "коп." : null,
      });
    }
  }
  return [...definitions.values()];
}

export async function handleRuns(req, res, url, store, send) {
  if (!url.pathname.startsWith("/api/runs")) return false;
  const parts = url.pathname.split("/").filter(Boolean);
  try {
    if (req.method === "POST") {
      if (req.headers.origin !== `http://${req.headers.host}`) {
        send(403, {
          error: "Для запуска используйте локальный веб-интерфейс.",
        });
        return true;
      }
      if (!req.headers["content-type"]?.startsWith("application/json")) {
        send(415, { error: "Нужен JSON" });
        return true;
      }
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        const b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        size += b.length;
        if (size > 16000) throw Error("Слишком большой запрос");
        chunks.push(b);
      }
      const body = Buffer.concat(chunks).toString("utf8");
      const data = JSON.parse(body || "{}");
      if (parts.length === 2) send(202, await store.create(data));
      else if (parts.length === 4 && parts[3] === "cancel")
        send(200, await store.cancel(parts[2]));
      else if (parts.length === 4 && parts[3] === "retry")
        send(202, await store.retry(parts[2], data.jobId, data.fresh === true));
      else send(404, { error: "Маршрут не найден" });
      return true;
    }
    if (req.method !== "GET") {
      send(405, { error: "Метод не поддерживается" });
      return true;
    }
    if (parts.length === 2) {
      send(200, { runs: store.list() });
      return true;
    }
    const run = store.get(parts[2]);
    if (parts.length === 3) {
      send(200, {
        ...store.overview(run),
        catalogSize: run.snapshot.software.length,
        curatedCatalogSize: run.snapshot.curatedProducts?.length ?? 0,
        catalogStats: run.snapshot.catalogStats ?? null,
        scope: run.snapshot.note,
      });
      return true;
    }
    if (parts[3] === "jobs" && parts.length === 5) {
      const job = run.jobs.find((j) => j.id === parts[4]);
      if (!job) {
        send(404, { error: "Заявка не найдена" });
        return true;
      }
      send(200, { ...job, text: procurementSourceText(job.document) });
      return true;
    }
    if (
      parts[3] === "jobs" &&
      parts.length === 6 &&
      parts[5] === "quotation.pdf"
    ) {
      const job = run.jobs.find((j) => j.id === parts[4]);
      if (!job) {
        send(404, { error: "Заявка не найдена" });
        return true;
      }
      const offer = job.result?.offer;
      if (!offer || !Array.isArray(offer.lines) || offer.lines.length === 0) {
        send(409, {
          error: !offer
            ? "Коммерческое предложение ещё не сформировано для этой заявки"
            : "Нет подобранных позиций для формирования КП",
        });
        return true;
      }
      const baseProcurement = job.result?.procurementProjection
        ? normalizeProcurementForReport(job.result.procurementProjection, run)
        : normalizeProcurementForReport(job.document, run);
      const procurement =
        offer.procurementId && baseProcurement.id !== offer.procurementId
          ? { ...baseProcurement, id: offer.procurementId }
          : baseProcurement;
      const pdfBytes = await generateQuotation(procurement, offer, {
        issuedAt: procurement.observedAt,
      });
      const safeJobId = job.id.replace(/[^a-zA-Z0-9._-]/g, "_");
      res.writeHead(200, {
        "content-type": "application/pdf",
        "content-disposition": `attachment; filename="kp-${safeJobId}.pdf"`,
      });
      res.end(Buffer.from(pdfBytes));
      return true;
    }
    if (parts[3] === "export" && parts.length === 4) {
      const format = url.searchParams.get("format") ?? "json";
      if (!["json", "xlsx"].includes(format))
        throw Error("Формат: json или xlsx");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="forge-${run.id}.${format}"`,
      );
      if (format === "json") {
        send(200, run);
        return true;
      }
      const createdAt = run.createdAt ?? new Date().toISOString();
      const rows = run.jobs.map((j) => {
        const procurement = j.result?.procurementProjection
          ? normalizeProcurementForReport(j.result.procurementProjection, run)
          : normalizeProcurementForReport(j.document, run);
        const eligibility =
          j.result?.eligibility ??
          (j.result?.disposition === "excluded"
            ? {
                kind: "rejected",
                reasons: [j.result.reason ?? "Исключено"],
              }
            : qualify(procurement, new Date(createdAt)));
        const offer = j.result?.offer ?? null;
        return { procurement, eligibility, offer };
      });
      const rawCoverages = Array.isArray(run.coverage)
        ? run.coverage
        : run.coverage
          ? [run.coverage]
          : [];
      const coverage = rawCoverages.map((c) => ({
        sourceId: c.sourceId ?? run.config?.sourceId ?? "unknown",
        url: c.url ?? run.config?.listingUrl ?? "",
        checkedAt: c.checkedAt ?? createdAt,
        status: ["complete", "partial", "failed"].includes(c.status)
          ? c.status
          : "partial",
        discovered: Number.isInteger(c.discovered)
          ? c.discovered
          : run.jobs.length,
        read: Number.isInteger(c.read)
          ? c.read
          : run.jobs.filter((j) => j.status !== "error").length,
        detail: c.detail ?? "",
        provenance: ["live", "replay", "mock"].includes(c.provenance)
          ? c.provenance
          : "live",
      }));
      const bytes = await generateReport({
        id: run.id,
        createdAt,
        schema: buildReportSchema(rows),
        rows,
        coverage,
        changes: [],
      });
      res.writeHead(200, {
        "content-type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      res.end(Buffer.from(bytes));
      return true;
    }
    send(404, { error: "Маршрут не найден" });
    return true;
  } catch (error) {
    send(400, { error: error.message });
    return true;
  }
}
