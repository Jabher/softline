import { createHash } from "node:crypto";
import { z } from "zod";
import { Engine, type JsonValue } from "@forge/reactive-core";
import {
  procurementSchema,
  productSchema,
  featureSchema,
  coverageSchema,
  qualify,
  type Procurement,
  type Offer,
  type ReportInput,
  type Artifact,
} from "@forge/domain";
import { matchOffer } from "@forge/matching";
import { generateReport } from "@forge/reports";
import { generateQuotation } from "@forge/quotations";
import { LocalArtifactStore } from "@forge/artifacts";
import { FileMailTransport, type MailTransport } from "@forge/mail";

export const requestSchema = z.object({
  id: z.string().min(1),
  createdAt: z.iso.datetime(),
  to: z.email(),
  schema: z.array(featureSchema),
  procurements: z.array(procurementSchema),
  products: z.array(productSchema),
  coverage: z.array(coverageSchema),
  scan: z.json().optional(),
});
export type ReportRequest = z.infer<typeof requestSchema>;
const argsSchema = z.object({ requestId: z.string() });
const itemArgsSchema = z.object({
  requestId: z.string(),
  procurementId: z.string(),
});
const artifactSchema = z.object({
  id: z.string(),
  filename: z.string(),
  path: z.string(),
  sha256: z.string(),
  mediaType: z.string(),
});
const eligibilitySchema = z.object({
  kind: z.enum(["eligible", "rejected", "needs-review"]),
  reasons: z.array(z.string()),
});
const offerSchema = z.object({
  procurementId: z.string(),
  status: z.enum(["ready", "needs-review", "unmatched"]),
  lines: z.array(
    z.object({
      itemId: z.string(),
      product: productSchema,
      packs: z.number(),
      quantity: z.number(),
      totalKopecks: z.number().nullable(),
      reasons: z.array(z.string()),
    }),
  ),
  totalKopecks: z.number().nullable(),
  reasons: z.array(z.string()),
});
const json = (value: unknown): JsonValue => z.json().parse(value);
const digest = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
export interface PipelineOptions {
  artifactDir: string;
  outboxDir: string;
  mail?: MailTransport;
  scan?: (config: JsonValue, observedAt: string) => Promise<unknown>;
  extract?: (procurement: Procurement) => Promise<Procurement>;
}

/** The product graph: registrations contain dependency reads, not completion callbacks. */
export function registerPipeline(
  engine: Engine,
  options: PipelineOptions,
): void {
  const artifacts = new LocalArtifactStore(options.artifactDir);
  const mail = options.mail ?? new FileMailTransport(options.outboxDir);
  engine.computed(
    "request-snapshot",
    (ctx, args) => ctx.get("report_requests", z.string().parse(args)) ?? null,
  );
  engine.resource("source-scan", {
    prepare: (ctx, args) => {
      const request = requestSchema.parse(
        ctx.get("report_requests", z.string().parse(args)),
      );
      return json({ config: request.scan, observedAt: request.createdAt });
    },
    perform: async (input) => {
      const p = z
        .object({ config: z.json(), observedAt: z.string() })
        .parse(input);
      if (!options.scan)
        throw new Error(
          "Source scan executor is not configured in this process",
        );
      return json(await options.scan(p.config, p.observedAt));
    },
  });
  engine.computed("resolved-request", (ctx, args) => {
    const request = requestSchema.parse(
      ctx.get("report_requests", z.string().parse(args)),
    );
    if (request.scan === undefined) return json(request);
    const dataset = z
      .object({
        schema: z.array(featureSchema),
        procurements: z.array(procurementSchema),
        products: z.array(productSchema),
        coverage: z.array(coverageSchema),
      })
      .parse(ctx.read("source-scan", request.id));
    return json({ ...request, ...dataset });
  });
  engine.computed("opportunities", (ctx, args) => {
    const a = argsSchema.parse(args);
    const request = requestSchema.parse(
      ctx.read("resolved-request", a.requestId),
    );
    return json(
      request.procurements.map((p) => ({
        procurementId: p.id,
        outcome: ctx.inspect("opportunity-email", {
          requestId: a.requestId,
          procurementId: p.id,
        }),
      })),
    );
  });
  engine.resource("features", {
    prepare: (ctx, args) => {
      const a = itemArgsSchema.parse(args);
      const request = requestSchema.parse(
        ctx.read("resolved-request", a.requestId),
      );
      const p = request.procurements.find((p) => p.id === a.procurementId);
      if (!p) throw new Error("Закупка отсутствует в зафиксированном выпуске");
      return json(p);
    },
    perform: async (input) =>
      json(
        options.extract
          ? await options.extract(procurementSchema.parse(input))
          : procurementSchema.parse(input),
      ),
  });
  engine.computed("eligibility", (ctx, args) => {
    const a = itemArgsSchema.parse(args);
    const request = requestSchema.parse(
      ctx.read("resolved-request", a.requestId),
    );
    return json(
      qualify(
        procurementSchema.parse(ctx.read("features", args)),
        new Date(request.createdAt),
      ),
    );
  });
  engine.computed("offer", (ctx, args) => {
    const a = itemArgsSchema.parse(args);
    const e = eligibilitySchema.parse(ctx.read("eligibility", args));
    if (e.kind !== "eligible") return null;
    const request = requestSchema.parse(
      ctx.read("resolved-request", a.requestId),
    );
    return json(
      matchOffer(
        procurementSchema.parse(ctx.read("features", args)),
        request.products,
      ),
    );
  });
  engine.resource("report", {
    prepare: (ctx, args) => {
      const a = argsSchema.parse(args);
      const request = requestSchema.parse(
        ctx.read("resolved-request", a.requestId),
      );
      const rows = request.procurements.map((p) => {
        const key = json({ requestId: a.requestId, procurementId: p.id });
        return {
          procurement: procurementSchema.parse(ctx.read("features", key)),
          eligibility: eligibilitySchema.parse(ctx.read("eligibility", key)),
          offer: offerSchema.nullable().parse(ctx.read("offer", key)),
        };
      });
      return json({
        id: request.id,
        createdAt: request.createdAt,
        schema: request.schema,
        rows,
        coverage: request.coverage,
        changes: [],
      });
    },
    perform: async (input) => {
      const parsed = z
        .object({
          id: z.string(),
          createdAt: z.string(),
          schema: z.array(featureSchema),
          rows: z.array(
            z.object({
              procurement: procurementSchema,
              eligibility: eligibilitySchema,
              offer: offerSchema.nullable(),
            }),
          ),
          coverage: z.array(coverageSchema),
          changes: z.array(
            z.object({ procurementId: z.string(), description: z.string() }),
          ),
        })
        .parse(input);
      const report: ReportInput = parsed;
      return json(
        await artifacts.put({
          filename: `marketplace-${digest(report).slice(0, 16)}.xlsx`,
          bytes: await generateReport(report),
          mediaType:
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        }),
      );
    },
  });
  engine.resource("quotation", {
    prepare: (ctx, args) => {
      const offer = offerSchema.nullable().parse(ctx.read("offer", args));
      if (
        offer === null ||
        offer.status === "unmatched" ||
        offer.lines.length === 0
      )
        return null;
      return json({
        procurement: procurementSchema.parse(ctx.read("features", args)),
        offer,
      });
    },
    perform: async (input) => {
      if (input === null) return null;
      const p = z
        .object({ procurement: procurementSchema, offer: offerSchema })
        .parse(input);
      return json(
        await artifacts.put({
          filename: `quote-${digest(p).slice(0, 16)}.pdf`,
          bytes: await generateQuotation(p.procurement, p.offer, {
            issuedAt: p.procurement.observedAt,
          }),
          mediaType: "application/pdf",
        }),
      );
    },
  });
  engine.effect("report-email", {
    prepare: (ctx, args) => {
      const a = argsSchema.parse(args);
      const request = requestSchema.parse(
        ctx.read("resolved-request", a.requestId),
      );
      return json({
        request,
        artifact: artifactSchema.parse(ctx.read("report", args)),
      });
    },
    perform: async (input) => {
      const p = z
        .object({ request: requestSchema, artifact: artifactSchema })
        .parse(input);
      return json(
        await mail.send({
          intentId: `report:${p.request.id}`,
          to: p.request.to,
          subject: `Закупки ПО: обзор на ${p.request.createdAt.slice(0, 10)}`,
          text: `Во вложении ${p.request.procurements.length} закупок. Режимы данных: ${[...new Set(p.request.procurements.map((p) => p.provenance))].join(", ")}. Покрытие площадок и основания указаны в книге.`,
          attachments: [{ artifact: p.artifact }],
        }),
      );
    },
  });
  engine.effect("opportunity-email", {
    prepare: (ctx, args) => {
      const a = itemArgsSchema.parse(args);
      const request = requestSchema.parse(
        ctx.read("resolved-request", a.requestId),
      );
      const artifact = artifactSchema
        .nullable()
        .parse(ctx.read("quotation", args));
      if (!artifact) return null;
      return json({
        to: request.to,
        procurement: ctx.read("features", args),
        offer: ctx.read("offer", args),
        artifact,
      });
    },
    perform: async (input) => {
      if (input === null) return { status: "skipped" };
      const p = z
        .object({
          to: z.email(),
          procurement: procurementSchema,
          offer: offerSchema,
          artifact: artifactSchema,
        })
        .parse(input);
      const version = digest({
        id: p.procurement.id,
        title: p.procurement.title,
        url: p.procurement.url,
        provenance: p.procurement.provenance,
        deadline: p.procurement.deadline,
        amountKopecks: p.procurement.amountKopecks,
        features: p.procurement.features
          .map(({ featureId, status, value }) => ({ featureId, status, value }))
          .sort((a, b) => a.featureId.localeCompare(b.featureId)),
        offerStatus: p.offer.status,
        offer: p.offer.lines.map((l) => ({
          itemId: l.itemId,
          sku: l.product.sku,
          packs: l.packs,
          total: l.totalKopecks,
          vat: l.product.vatRate,
          license: l.product.licenseKind,
          provenance: l.product.provenance,
        })),
        payment: p.procurement.payment,
        contract: p.procurement.contract,
        delivery: p.procurement.delivery,
        quoteValidUntil: p.procurement.quoteValidUntil,
      });
      const intentId = `opportunity:${p.to}:${version}`;
      const previous = await mail.lookup(intentId);
      if (previous) return json(previous);
      return json(
        await mail.send({
          intentId,
          to: p.to,
          subject: `Возможность КП: ${p.procurement.title}`,
          text: `${opportunityText(p.procurement, p.offer)}\nФайл КП: ${p.artifact.filename}`,
          attachments: [{ artifact: p.artifact }],
        }),
      );
    },
  });
}

export function opportunityText(p: Procurement, offer: Offer): string {
  return [
    `${p.title} (${p.provenance})`,
    `ID: ${p.id}`,
    `Источник: ${p.url}`,
    `Почему: ${qualify(p, new Date(p.observedAt)).reasons.join("; ")}`,
    `Срок подачи: ${p.deadline ?? "неизвестен"}`,
    `Оплата: ${p.payment ?? "нужно уточнить"}`,
    `Комплект: ${offer.lines.map((l) => `${l.product.sku} × ${l.packs}`).join(", ") || "не подобран"}`,
    `Проверить: ${offer.reasons.join("; ") || "цену, условия и приложенный черновик перед подачей"}`,
  ].join("\n");
}

export async function requestReport(
  engine: Engine,
  raw: unknown,
): Promise<ReportRequest> {
  const request = requestSchema.parse(raw);
  // Request IDs name immutable releases; API callers must use a new ID for a new snapshot.
  await engine.insertIfAbsent("report_requests", request.id, json(request));
  await engine.observe("request-snapshot", request.id);
  await engine.observe("report-email", json({ requestId: request.id }));
  await engine.observe("opportunities", json({ requestId: request.id }));
  return request;
}

export async function reportArtifact(
  engine: Engine,
  requestId: string,
): Promise<Artifact | null> {
  const outcome = await engine.outcome("report", json({ requestId }));
  return outcome.status === "ready"
    ? artifactSchema.parse(outcome.value)
    : null;
}
