import { load } from "cheerio";
import { z } from "zod";
import {
  publicNotices,
  discoverHtmlLinks,
  type ListingSnapshot,
  type NoticeFacts,
  type SourcePlugin,
} from "@forge/source-contract";

export const parserVersion = "0.2.0";

export const fabrikantInputSchema = z.object({
  url: z.url(),
  html: z.string().min(1),
  documentationHtml: z.string().optional(),
  itemsHtml: z.string().optional(),
  observedAt: z.iso.datetime(),
  provenance: z.enum(["live", "replay", "mock"]),
  artifactUri: z.string(),
});

function parseRubPrice(raw: string | undefined): string | null {
  if (!raw || /не\s+указан/iu.test(raw)) return null;
  const cleaned = raw
    .replace(/[\s\u00a0\u202f]/g, "")
    .replace(/,/g, ".")
    .replace(/[^\d.]/g, "");
  return /^(0|[1-9]\d*)(\.\d+)?$/.test(cleaned) ? cleaned : null;
}

function parseFabrikantDate(raw: string | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[\s\u00a0\u202f•]+/g, " ").trim();
  const m =
    /(\d{2})\.(\d{2})\.(\d{4})\s+(\d{2}):(\d{2})(?:\s*\(?(МСК(?:[+-]\d{2}:\d{2})?)\)?)?/iu.exec(
      cleaned,
    );
  if (!m) return null;
  const [, dd, mm, yyyy, hh, min, tz] = m;
  if (!tz) return null;
  const offsetMatch = /([+-]\d{2}:\d{2})/.exec(tz);
  let isoOffset = "+03:00";
  if (offsetMatch) {
    const hDelta = Number(offsetMatch[1].slice(0, 3));
    const total = 3 + hDelta;
    const sign = total >= 0 ? "+" : "-";
    isoOffset = `${sign}${String(Math.abs(total)).padStart(2, "0")}:00`;
  }
  const iso = `${yyyy}-${mm}-${dd}T${hh}:${min}:00${isoOffset}`;
  return Number.isFinite(Date.parse(iso)) ? iso : null;
}

export function identifyCard(url: URL): string | null {
  if (url.hostname === "44.fabrikant.ru") {
    return (
      /^\/44\/procedure\/[a-z0-9-]+\/([a-z0-9-]+)\/?$/iu.exec(
        url.pathname,
      )?.[1] ?? null
    );
  }
  if (
    ["www.fabrikant.ru", "fabrikant.ru", "soap4.fabrikant.ru"].includes(
      url.hostname,
    )
  ) {
    return (
      /^\/(?:v2\/)?(?:44|trades)\/procedure\/(?:view\/)?(?:[a-z0-9-]+\/)?([a-z0-9-]+)\/?$/iu.exec(
        url.pathname,
      )?.[1] ?? null
    );
  }
  return null;
}

export function discover(listing: ListingSnapshot) {
  return discoverHtmlLinks("fabrikant", listing, identifyCard);
}

export function normalizeHtml(raw: unknown) {
  const input = fabrikantInputSchema.parse(raw);
  const url = new URL(input.url);
  const id = identifyCard(url);
  if (!id) {
    throw Error("Unsupported Fabrikant procedure URL");
  }

  const $ = load(input.html);
  const fields = new Map<string, string>();
  $('[data-slot="field-root"]').each((_i, el) => {
    const root = $(el);
    const label = root
      .find('[data-slot="field-label"]')
      .first()
      .text()
      .replace(/\s+/g, " ")
      .trim();
    if (!label) return;
    const copy = root.clone();
    copy.find('[data-slot="field-label"]').remove();
    const val = copy
      .text()
      .replace(/[\u00a0\u202f]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (val && !fields.has(label)) {
      fields.set(label, val);
    }
  });

  const title =
    fields.get("Наименование закупки") ??
    $("h1").first().text().replace(/\s+/g, " ").trim();
  if (!title && !fields.size) {
    throw Error("Fabrikant procedure markup absent");
  }
  const noticeId = fields.get("Номер извещения") ?? id;
  const resolvedTitle = title || `Процедура ${noticeId}`;
  const method = fields.get("Способ определения поставщика") ?? null;
  const rawPrice = fields.get("Начальная (максимальная) цена");
  const amount = parseRubPrice(rawPrice);
  const rawCurrency = fields.get("Валюта") ?? "";
  const currency = /рубл|RUB/iu.test(rawCurrency)
    ? "RUB"
    : amount
      ? "RUB"
      : null;
  const organizer = fields.get("Наименование организации") ?? null;
  const publishedAt = parseFabrikantDate(
    fields.get("Дата и время публикации извещения"),
  );
  const deadline = parseFabrikantDate(
    fields.get("Дата и время окончания срока подачи заявок"),
  );
  const pageText = $("body").text().replace(/\s+/g, " ");
  const stage: NoticeFacts["stage"] = /Прием заявок/iu.test(pageText)
    ? "accepting"
    : /Подведение итогов|Рассмотрение/iu.test(pageText)
      ? "evaluating"
      : "unknown";

  const items: NonNullable<NoticeFacts["items"]> = [];
  if (input.itemsHtml) {
    const $items = load(input.itemsHtml);
    $items("table tbody tr").each((idx, tr) => {
      const cells = $items(tr)
        .find("td")
        .toArray()
        .map((td) => $items(td).text().replace(/\s+/g, " ").trim());
      if (cells.length >= 5) {
        const name = cells[3] || cells[1] || "";
        if (!name || /^Итого/iu.test(cells[0] ?? "")) return;
        const qty = Number((cells[4] ?? "").replace(/\s+/g, "").replace(",", "."));
        items.push({
          id: String(idx + 1),
          name,
          quantity: Number.isFinite(qty) && qty > 0 ? qty : null,
          unit: cells[2] || null,
        });
      }
    });
  }

  const attachments: NonNullable<NoticeFacts["attachments"]> = [];
  const seenUrls = new Set<string>();
  const docRoot = input.documentationHtml ? load(input.documentationHtml) : $;
  docRoot('a[href^="https://zakupki.gov.ru/"], a[href*="/filestore/"]').each(
    (idx, el) => {
      const href = docRoot(el).attr("href")?.trim();
      if (!href || seenUrls.has(href)) return;
      if (href.includes("extendedsearch/results.html")) return;
      seenUrls.add(href);
      const name =
        docRoot(el).text().replace(/\s+/g, " ").trim() ||
        `Документ ${idx + 1}`;
      attachments.push({
        id: `doc-${idx + 1}`,
        name,
        url: href,
      });
    },
  );

  const descLines = [
    resolvedTitle,
    `Номер извещения: ${noticeId}`,
    method ? `Способ закупки: ${method}` : null,
    organizer ? `Организатор: ${organizer}` : null,
    rawPrice ? `НМЦ: ${rawPrice} ${currency ?? ""}`.trim() : null,
    fields.get("Дата и время окончания срока подачи заявок")
      ? `Окончание подачи заявок: ${fields.get("Дата и время окончания срока подачи заявок")}`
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
    "fabrikant",
    parserVersion,
    url.hostname === "44.fabrikant.ru" ? "44fz" : "trades",
    [
      {
        id: noticeId,
        url: input.url,
        title: resolvedTitle,
        description: descLines.join("\n"),
        locator: '[data-slot="field-root"]',
        organizer,
        buyer: organizer,
        method,
        stage,
        amount,
        currency,
        priceKind: "ceiling",
        priceQuote: rawPrice,
        publishedAt,
        deadline,
        items,
        attachments,
      },
    ],
  );
}

export const plugin: SourcePlugin = {
  id: "fabrikant",
  version: parserVersion,
  label: "Фабрикант",
  adapter: { kind: "full", discover, normalize: normalizeHtml },
};
