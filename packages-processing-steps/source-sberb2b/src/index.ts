import { z } from "zod";
import {
  publicNotices,
  type ListingSnapshot,
  type NoticeFacts,
  type SourcePlugin,
} from "@forge/source-contract";

export const parserVersion = "0.2.0";

const sberRequestSchema = z.object({
  id: z.string().min(1),
  number: z.union([z.number(), z.string()]),
  name: z.string().min(1),
  customer: z
    .object({
      id: z.string().optional(),
      short_name: z.string().nullable().optional(),
    })
    .nullable()
    .optional(),
  need_condition: z
    .object({
      total_price: z.number().nullable().optional(),
    })
    .nullable()
    .optional(),
  is_auction: z.boolean().nullable().optional(),
  public_request_status: z.string().nullable().optional(),
  published_at: z.string().nullable().optional(),
  send_kp_until_at: z.string().nullable().optional(),
  without_start_price: z.boolean().nullable().optional(),
});

const sberEnvelopeSchema = z.object({
  success: z.literal(true),
  data: z.object({
    list: z.array(sberRequestSchema),
    total: z.number().optional(),
    infinite: z.boolean().optional(),
  }),
});

export const jsonSnapshotSchema = z.object({
  url: z.url(),
  json: z.string().min(1),
  observedAt: z.iso.datetime(),
  provenance: z.enum(["live", "replay", "mock"]),
  artifactUri: z.string(),
});

export function discover(listing: ListingSnapshot) {
  const url = new URL(listing.url);
  if (
    url.origin !== "https://sberb2b.ru" ||
    !/^\/request\/(?:get-public-requests|public-requests)/.test(url.pathname)
  ) {
    throw Error("Expected SberB2B public requests listing");
  }
  const parsed = sberEnvelopeSchema.parse(JSON.parse(listing.html));
  const links = parsed.data.list.map((item) => {
    const num = String(item.number);
    return {
      sourceId: "sberb2b",
      externalId: num,
      url: `https://sberb2b.ru/request/public-requests?number=${encodeURIComponent(num)}`,
    };
  });
  return {
    links,
    coverage: {
      sourceId: "sberb2b",
      url: listing.url,
      checkedAt: listing.observedAt,
      status: links.length ? ("partial" as const) : ("failed" as const),
      discovered: links.length,
      read: 0,
      detail: `SberB2B public requests API page (${links.length} rows, total reported: ${parsed.data.total ?? "unknown"})`,
      provenance: listing.provenance,
    },
  };
}

function mapStage(
  rawStatus: string | null | undefined,
): NoticeFacts["stage"] {
  switch (rawStatus) {
    case "receiving_kp":
      return "accepting";
    case "completed":
    case "closed":
      return "completed";
    case "cancelled":
    case "canceled":
      return "cancelled";
    default:
      return "unknown";
  }
}

export function normalizeJson(raw: unknown) {
  const input = jsonSnapshotSchema.parse(raw);
  const url = new URL(input.url);
  if (url.origin !== "https://sberb2b.ru") {
    throw Error("Unsupported SberB2B URL");
  }
  const parsed = sberEnvelopeSchema.parse(JSON.parse(input.json));
  const facts: NoticeFacts[] = parsed.data.list.map((item, idx) => {
    const num = String(item.number);
    const totalPrice = item.need_condition?.total_price;
    const hasPrice =
      !item.without_start_price &&
      typeof totalPrice === "number" &&
      Number.isFinite(totalPrice) &&
      totalPrice > 0;
    const amount = hasPrice ? totalPrice.toFixed(2) : null;
    const method = item.is_auction
      ? "Электронный аукцион"
      : "Запрос КП (ЗМО СберБ2Б)";
    const buyer = item.customer?.short_name?.trim() || null;
    const descLines = [
      item.name.trim(),
      `Номер потребности: ${num}`,
      `Способ закупки: ${method}`,
      buyer ? `Заказчик: ${buyer}` : null,
      amount ? `Начальная цена: ${amount} RUB` : "Цена: без начальной цены",
      item.send_kp_until_at
        ? `Приём КП до: ${item.send_kp_until_at}`
        : null,
    ].filter(Boolean);
    return {
      id: num,
      url: `https://sberb2b.ru/request/public-requests?number=${encodeURIComponent(num)}`,
      title: item.name.trim(),
      description: descLines.join("\n"),
      locator: `/data/list/${idx}`,
      buyer,
      method,
      stage: mapStage(item.public_request_status),
      rawStatus: item.public_request_status ?? null,
      amount,
      currency: amount ? "RUB" : null,
      priceKind: "initial",
      priceQuote: amount ? `${amount} RUB` : undefined,
      publishedAt: item.published_at ?? null,
      deadline: item.send_kp_until_at ?? null,
    };
  });
  return publicNotices(
    {
      url: input.url,
      html: input.json,
      observedAt: input.observedAt,
      provenance: input.provenance,
      artifactUri: input.artifactUri,
    },
    "sberb2b",
    parserVersion,
    "public-requests",
    facts,
    { transport: "api-json", mediaType: "application/json" },
  );
}

export const plugin: SourcePlugin = {
  id: "sberb2b",
  version: parserVersion,
  label: "СберБ2Б",
  adapter: { kind: "full", discover, normalize: normalizeJson },
};
