import { load } from "cheerio";
import { z } from "zod";
import {
  publicNotices,
  type ListingSnapshot,
  type NoticeFacts,
  type SourcePlugin,
} from "@forge/source-contract";

export const parserVersion = "0.2.0";

const mosregTradeRowSchema = z.object({
  Id: z.union([z.number().int().positive(), z.string().min(1)]),
  TradeName: z.string().min(1),
  TradeState: z.number().optional(),
  TradeStateName: z.string().nullable().optional(),
  CustomerFullName: z.string().nullable().optional(),
  InitialPrice: z.number().nullable().optional(),
  IsInitialPriceDefined: z.boolean().nullable().optional(),
  FillingApplicationEndDate: z.string().nullable().optional(),
  PublicationDate: z.string().nullable().optional(),
});

const mosregListingSchema = z.object({
  invdata: z.array(mosregTradeRowSchema),
  totalrecords: z.number().optional(),
  currpage: z.number().optional(),
  totalpages: z.number().optional(),
});

const mosregDocSchema = z.object({
  Id: z.string().min(1),
  FileName: z.string().nullable().optional(),
  UserFileNameFromOuterSystem: z.string().nullable().optional(),
  Url: z.url().nullable().optional(),
  Type: z.string().nullable().optional(),
});

export const mosregInputSchema = z.object({
  url: z.url(),
  html: z.string().min(1),
  docsJson: z.string().optional(),
  observedAt: z.iso.datetime(),
  provenance: z.enum(["live", "replay", "mock"]),
  artifactUri: z.string(),
});

function parseRubPrice(raw: string): string | null {
  const cleaned = raw
    .replace(/[\s\u00a0\u202f]/g, "")
    .replace(/,/g, ".")
    .replace(/[^\d.]/g, "");
  return /^(0|[1-9]\d*)(\.\d+)?$/.test(cleaned) ? cleaned : null;
}

function mapStage(rawStatus: string | null | undefined): NoticeFacts["stage"] {
  if (!rawStatus) return "unknown";
  if (/при[её]м\s+предложени|при[её]м\s+заявок|подача/iu.test(rawStatus)) {
    return "accepting";
  }
  if (/оценка|обработк|рассмотрен|согласован/iu.test(rawStatus)) {
    return "evaluating";
  }
  if (/договор|контракт|заключ/iu.test(rawStatus)) {
    return "contracting";
  }
  if (/завершен|состоял/iu.test(rawStatus)) return "completed";
  if (/отмен/iu.test(rawStatus)) return "cancelled";
  if (/не\s+состоял/iu.test(rawStatus)) return "failed";
  if (/архив/iu.test(rawStatus)) return "archived";
  return "unknown";
}

export function discover(listing: ListingSnapshot) {
  const url = new URL(listing.url);
  if (
    !["market.mosreg.ru", "api.market.mosreg.ru"].includes(url.hostname) ||
    !/^\/(?:Trade|api\/Trade\/GetTradesForParticipantOrAnonymous)/i.test(
      url.pathname,
    )
  ) {
    throw Error("Expected Mosreg trade listing response");
  }
  const parsed = mosregListingSchema.parse(JSON.parse(listing.html));
  const links = parsed.invdata.map((row) => {
    const id = String(row.Id);
    return {
      sourceId: "mosreg",
      externalId: id,
      url: `https://market.mosreg.ru/Trade/ViewTrade/${id}`,
    };
  });
  return {
    links,
    coverage: {
      sourceId: "mosreg",
      url: listing.url,
      checkedAt: listing.observedAt,
      status: links.length ? ("partial" as const) : ("failed" as const),
      discovered: links.length,
      read: 0,
      detail: `Mosreg trade listing API (${links.length} rows, total: ${parsed.totalrecords ?? "unknown"})`,
      provenance: listing.provenance,
    },
  };
}

export function normalizeHtml(raw: unknown) {
  const input = mosregInputSchema.parse(raw);
  const url = new URL(input.url);
  const id = /^\/Trade\/ViewTrade\/(\d+)\/?$/i.exec(url.pathname)?.[1];
  if (url.origin !== "https://market.mosreg.ru" || !id) {
    throw Error("Unsupported Mosreg card URL");
  }
  const $ = load(input.html);
  const fields = new Map<string, string>();
  $(".infoBlock").each((_i, el) => {
    const block = $(el);
    const label = block
      .find(".infoBlock__label")
      .first()
      .text()
      .replace(/[\s\u00a0\u202f]+/g, " ")
      .trim()
      .replace(/:$/, "")
      .trim();
    if (!label) return;
    const copy = block.clone();
    copy.find(".infoBlock__label").remove();
    const val = copy
      .text()
      .replace(/[\u00a0\u202f]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (val && !fields.has(label)) fields.set(label, val);
  });

  const title = fields.get("Наименование");
  if (!title) {
    throw Error("Mosreg trade card markup absent");
  }
  const buyer = fields.get("Полное наименование") ?? null;
  const rawStatus = $(".currentStatus")
    .first()
    .text()
    .replace(/[\u00a0\u202f]/g, " ")
    .replace(/^Статус:\s*/i, "")
    .replace(/\s+/g, " ")
    .trim() || null;
  const priceKey = [...fields.keys()].find((k) => /МЦК|НМЦ/i.test(k));
  const rawPrice = priceKey ? fields.get(priceKey) ?? null : null;
  const amount = rawPrice ? parseRubPrice(rawPrice) : null;
  const rawDeadline =
    fields.get("Дата окончания подачи предложений") ?? null;
  const deadline =
    rawDeadline &&
    /(?:Z|[+-]\d\d:\d\d)$/.test(rawDeadline) &&
    Number.isFinite(Date.parse(rawDeadline))
      ? rawDeadline
      : null;

  let attachments: NoticeFacts["attachments"] = [];
  if (input.docsJson) {
    const docs = z.array(mosregDocSchema).safeParse(JSON.parse(input.docsJson));
    if (docs.success) {
      attachments = docs.data
        .filter((d) => Boolean(d.Url))
        .map((d) => ({
          id: d.Id,
          name:
            (d.UserFileNameFromOuterSystem || d.FileName || "Документ закупки").trim(),
          url: d.Url ?? null,
        }));
    }
  }

  const descLines = [
    title,
    `Номер закупки на ЕАСУЗ / Мосрег: ${id}`,
    rawStatus ? `Статус: ${rawStatus}` : null,
    buyer ? `Заказчик: ${buyer}` : null,
    fields.get("ИНН") ? `ИНН заказчика: ${fields.get("ИНН")}` : null,
    fields.get("Адрес места нахождения")
      ? `Адрес: ${fields.get("Адрес места нахождения")}`
      : null,
    rawPrice ? `МЦК: ${rawPrice}` : null,
    rawDeadline ? `Дата окончания подачи предложений: ${rawDeadline}` : null,
    fields.get("Реестровый номер закупки")
      ? `Реестровый номер: ${fields.get("Реестровый номер закупки")}`
      : null,
    fields.get("Платформа источник")
      ? `Платформа источник: ${fields.get("Платформа источник")}`
      : null,
  ].filter(Boolean);

  return publicNotices(
    {
      url: input.url,
      html: input.html,
      observedAt: input.observedAt,
      provenance: input.provenance,
      artifactUri: input.artifactUri,
    },
    "mosreg",
    parserVersion,
    "trade",
    [
      {
        id,
        url: input.url,
        title,
        description: descLines.join("\n"),
        locator: ".informationAboutCustomer__informationPurchase-infoBlock",
        buyer,
        method: "Закупка малого объема (Электронный магазин МО)",
        stage: mapStage(rawStatus),
        rawStatus,
        amount,
        currency: amount ? "RUB" : null,
        priceKind: "ceiling",
        priceQuote: rawPrice ?? undefined,
        deadline,
        delivery: fields.get("Адрес места нахождения") ?? null,
        attachments,
      },
    ],
  );
}

export const plugin: SourcePlugin = {
  id: "mosreg",
  version: parserVersion,
  label: "Мосрег",
  adapter: { kind: "full", discover, normalize: normalizeHtml },
};
