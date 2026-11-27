import { createHash } from "node:crypto";
import { join } from "node:path";
import { LocalArtifactStore } from "@forge/artifacts";
import {
  createMailTransportFromEnv,
  digestMessage,
  opportunityMessage,
} from "@forge/mail";
import { generateReport } from "@forge/reports";
import { generateQuotation, quotationReadiness } from "@forge/quotations";
import { qualify } from "@forge/step-qualification";
import { procurementSourceText } from "@forge/workflows";
import { computeEffectiveDeal } from "./runs.mjs";
import { effectiveProto, isAllowedOrigin } from "./http-security.mjs";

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

const SKIP_REPORT_FEATURES = new Set([
  "fixed.title",
  "fixed.deadline",
  "fixed.amountKopecks",
  "price.amount",
  "items.source-context",
  "items.source-quantities",
]);

const FEATURE_LABELS = {
  "extraction.complete": "Извлечение завершено",
  "procedure.method": "Способ закупки",
  "procedure.purpose": "Тип процедуры",
  "price.tax-basis": "Базис НДС",
  "party.organizer": "Организатор",
  "source.origin": "Происхождение площадки",
  "source.partial": "Частичное покрытие",
  "scan.read-error": "Ошибка чтения карточки",
};

function buildReportSchema(rows) {
  const definitions = new Map();
  for (const row of rows) {
    for (const feature of row.procurement.features) {
      if (SKIP_REPORT_FEATURES.has(feature.featureId)) continue;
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
        label: FEATURE_LABELS[feature.featureId] ?? feature.featureId,
        type,
        unit: null,
      });
    }
  }
  return [...definitions.values()];
}

function buildEffectiveReportRow(job, run, createdAt) {
  const eff = computeEffectiveDeal(job, run);
  const procurement = normalizeProcurementForReport(eff.procurement, run);
  const eligibility =
    eff.eligibility ??
    (job.result?.disposition === "excluded"
      ? {
          kind: "rejected",
          reasons: [job.result.reason ?? "Исключено"],
        }
      : qualify(procurement, new Date(createdAt)));
  const offer = eff.offer ?? null;
  return { procurement, eligibility, offer };
}

async function buildRunXlsxBytes(run) {
  const createdAt = run.createdAt ?? new Date().toISOString();
  const rows = run.jobs.map((j) => buildEffectiveReportRow(j, run, createdAt));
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
    discovered: Number.isInteger(c.discovered) ? c.discovered : run.jobs.length,
    read: Number.isInteger(c.read)
      ? c.read
      : run.jobs.filter((j) => j.status !== "error").length,
    detail: c.detail ?? "",
    provenance: ["live", "replay", "mock"].includes(c.provenance)
      ? c.provenance
      : "live",
  }));
  return generateReport({
    id: run.id,
    createdAt,
    schema: buildReportSchema(rows),
    rows,
    coverage,
    changes: [],
  });
}

function buildEffectiveDetail(job, run) {
  const eff = computeEffectiveDeal(job, run);
  const normalizedProcurement = normalizeProcurementForReport(eff.procurement, run);
  const effectiveOffer = eff.offer;
  const readiness =
    effectiveOffer && Array.isArray(effectiveOffer.lines) && effectiveOffer.lines.length > 0
      ? quotationReadiness(normalizedProcurement, effectiveOffer, {
          issuedAt: normalizedProcurement.observedAt,
        })
      : null;
  return {
    ...job,
    text: procurementSourceText(job.document),
    effective: {
      procurement: normalizedProcurement,
      offer: effectiveOffer,
      eligibility: eff.eligibility,
      margin: eff.margin,
      riskFlags: eff.riskFlags,
      readiness,
      softwareSummary: eff.softwareSummary,
      statusSummary: eff.statusSummary,
    },
  };
}

function buildQuotationPdfInputs(job, run) {
  const eff = computeEffectiveDeal(job, run);
  const offer = eff.offer;
  if (!offer || !Array.isArray(offer.lines) || offer.lines.length === 0) {
    return null;
  }
  const baseProcurement = normalizeProcurementForReport(eff.procurement, run);
  const procurement =
    offer.procurementId && baseProcurement.id !== offer.procurementId
      ? { ...baseProcurement, id: offer.procurementId }
      : baseProcurement;
  return { procurement, offer, margin: eff.margin };
}

function resolveMailConfig(store, runId) {
  const mode = store.mailTransport
    ? "custom"
    : (process.env.MAIL_MODE?.trim() || "file");
  const transport =
    store.mailTransport ??
    createMailTransportFromEnv(join(store.directory, runId, "mail-state"));
  const defaultTo = process.env.MAIL_TO?.trim() || "manager@softline.local";
  return { mode, transport, defaultTo };
}

function moneyText(kopecks) {
  return new Intl.NumberFormat("ru-RU", {
    style: "currency",
    currency: "RUB",
    maximumFractionDigits: 2,
  }).format(kopecks / 100);
}

export async function handleRuns(req, res, url, store, send) {
  if (!url.pathname.startsWith("/api/runs")) return false;
  const parts = url.pathname.split("/").filter(Boolean);
  try {
    if (req.method === "POST" || req.method === "PATCH") {
      if (!isAllowedOrigin(req, req.headers.host ?? "", { required: true })) {
        send(403, {
          error: "Для запуска используйте веб-интерфейс этого домена.",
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
        if (size > 64000) throw Error("Слишком большой запрос");
        chunks.push(b);
      }
      const body = Buffer.concat(chunks).toString("utf8");
      const data = JSON.parse(body || "{}");
      if (req.method === "POST" && parts.length === 2) {
        send(202, await store.create(data));
      } else if (req.method === "POST" && parts.length === 4 && parts[3] === "cancel") {
        send(200, await store.cancel(parts[2]));
      } else if (req.method === "POST" && parts.length === 4 && parts[3] === "retry") {
        send(202, await store.retry(parts[2], data.jobId, data.fresh === true));
      } else if (
        parts.length === 6 &&
        parts[3] === "jobs" &&
        parts[5] === "manager"
      ) {
        const { run, job } = await store.updateManager(parts[2], parts[4], data);
        send(200, {
          job: buildEffectiveDetail(job, run),
          overview: store.overview(run),
        });
      } else if (req.method === "POST" && parts.length === 4 && parts[3] === "mail") {
        const run = store.get(parts[2]);
        if (!run.jobs.length) {
          send(409, { error: "В запуске нет сделок для отправки сводки" });
          return true;
        }
        const bytes = await buildRunXlsxBytes(run);
        const artifacts = new LocalArtifactStore(
          join(store.directory, run.id, "mail-artifacts"),
        );
        const artifact = await artifacts.put({
          filename: `forge-${run.id}.xlsx`,
          bytes,
          mediaType:
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        });
        const { mode, transport, defaultTo } = resolveMailConfig(store, run.id);
        const to =
          typeof data.to === "string" && data.to.trim()
            ? data.to.trim()
            : defaultTo;
        const hash = createHash("sha256")
          .update(`${to}:${artifact.sha256}`)
          .digest("hex")
          .slice(0, 16);
        const intentId = `web-digest:${run.id}:${hash}`;
        const baseMsg = digestMessage(intentId, to, artifact, run.id);
        const deepLink = `${effectiveProto(req)}://${req.headers.host}/searches/${encodeURIComponent(run.id)}`;
        const message = {
          ...baseMsg,
          text: `${baseMsg.text}\nОткрыть в рабочем столе: ${deepLink}`,
        };
        const receipt = await transport.send(message);
        send(200, {
          receipt,
          mode,
          to,
          subject: message.subject,
          text: message.text,
          filename: artifact.filename,
        });
      } else if (
        req.method === "POST" &&
        parts.length === 6 &&
        parts[3] === "jobs" &&
        parts[5] === "mail"
      ) {
        const run = store.get(parts[2]);
        const job = run.jobs.find((j) => j.id === parts[4]);
        if (!job) {
          send(404, { error: "Заявка не найдена" });
          return true;
        }
        const inputs = buildQuotationPdfInputs(job, run);
        if (!inputs) {
          send(409, {
            error: "Нет подобранных позиций для формирования КП",
          });
          return true;
        }
        const pdfBytes = await generateQuotation(inputs.procurement, inputs.offer, {
          issuedAt: inputs.procurement.observedAt,
        });
        const safeJobId = job.id.replace(/[^a-zA-Z0-9._-]/g, "_");
        const artifacts = new LocalArtifactStore(
          join(store.directory, run.id, "mail-artifacts"),
        );
        const artifact = await artifacts.put({
          filename: `kp-${safeJobId}.pdf`,
          bytes: pdfBytes,
          mediaType: "application/pdf",
        });
        const { mode, transport, defaultTo } = resolveMailConfig(store, run.id);
        const to =
          typeof data.to === "string" && data.to.trim()
            ? data.to.trim()
            : defaultTo;
        const hash = createHash("sha256")
          .update(`${to}:${artifact.sha256}`)
          .digest("hex")
          .slice(0, 16);
        const intentId = `web-kp:${run.id}:${job.id}:${hash}`;
        const baseMsg = opportunityMessage(
          intentId,
          to,
          inputs.procurement,
          inputs.offer,
          artifact,
        );
        const deepLink = `${effectiveProto(req)}://${req.headers.host}/searches/${encodeURIComponent(run.id)}/deals/${encodeURIComponent(job.id)}/kp`;
        const marginLine =
          inputs.margin?.profitKopecks != null
            ? `\nРасчётная маржа: ${moneyText(inputs.margin.profitKopecks)} (${inputs.margin.marginPercent}%)`
            : "";
        const message = {
          ...baseMsg,
          text: `${baseMsg.text}${marginLine}\nОткрыть сделку и расчёт маржи: ${deepLink}`,
        };
        const receipt = await transport.send(message);
        send(200, {
          receipt,
          mode,
          to,
          subject: message.subject,
          text: message.text,
          filename: artifact.filename,
        });
      } else {
        send(404, { error: "Маршрут не найден" });
      }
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
        catalogSize: run.snapshot?.software?.length ?? 0,
        curatedCatalogSize: run.snapshot?.curatedProducts?.length ?? 0,
        catalogStats: run.snapshot?.catalogStats ?? null,
        scope: run.snapshot?.note ?? null,
        mailConfig: {
          mode: store.mailTransport
            ? "custom"
            : (process.env.MAIL_MODE?.trim() || "file"),
          to: process.env.MAIL_TO?.trim() || null,
        },
      });
      return true;
    }
    if (parts[3] === "jobs" && parts.length === 5) {
      const job = run.jobs.find((j) => j.id === parts[4]);
      if (!job) {
        send(404, { error: "Заявка не найдена" });
        return true;
      }
      send(200, buildEffectiveDetail(job, run));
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
      const inputs = buildQuotationPdfInputs(job, run);
      if (!inputs) {
        send(409, {
          error: !job.result?.offer
            ? "Коммерческое предложение ещё не сформировано для этой заявки"
            : "Нет подобранных позиций для формирования КП",
        });
        return true;
      }
      const pdfBytes = await generateQuotation(inputs.procurement, inputs.offer, {
        issuedAt: inputs.procurement.observedAt,
      });
      const safeJobId = job.id.replace(/[^a-zA-Z0-9._-]/g, "_");
      const disposition =
        url.searchParams.get("inline") === "1" ? "inline" : "attachment";
      res.writeHead(200, {
        "content-type": "application/pdf",
        "content-disposition": `${disposition}; filename="kp-${safeJobId}.pdf"`,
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
      const bytes = await buildRunXlsxBytes(run);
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
