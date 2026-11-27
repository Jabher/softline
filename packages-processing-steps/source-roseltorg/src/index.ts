import { load } from "cheerio";
import {
  publicHtmlSchema,
  publicNotices,
  discoverHtmlLinks,
  type NoticeFacts,
  type SourcePlugin,
  type ListingSnapshot,
} from "@forge/source-contract";
export const parserVersion = "0.3.0";

function parseRoseltorgDate(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[\s\u00a0\u202f]+/g, " ").trim();
  const m =
    /(\d{2})\.(\d{2})\.(\d{2,4})\s+(\d{2}):(\d{2})\s*\(?(МСК)\)?/iu.exec(
      cleaned,
    );
  if (!m) return null;
  const [, dd, mm, yy, hh, min] = m;
  const yyyy = yy.length === 2 ? `20${yy}` : yy;
  const iso = `${yyyy}-${mm}-${dd}T${hh}:${min}:00+03:00`;
  return Number.isFinite(Date.parse(iso)) ? iso : null;
}

function parseRoseltorgPrice(raw: string | null | undefined): string | null {
  if (!raw || /не\s+указан/iu.test(raw)) return null;
  const cleaned = raw
    .replace(/[\s\u00a0\u202f]/g, "")
    .replace(/,/g, ".")
    .replace(/[^\d.]/g, "");
  return /^(0|[1-9]\d*)(\.\d+)?$/.test(cleaned) ? cleaned : null;
}

function normalizeRostelecomRegistry(input: ReturnType<typeof publicHtmlSchema.parse>) {
  const $ = load(input.html);
  if ($(".pko-title").text().trim() !== "Реестр ПКО") {
    throw Error("Registry heading absent");
  }
  const rows = $(".pko-procedure")
    .toArray()
    .map((el) => {
      const node = $(el);
      const url = node.find(".pko-procedure__number a").attr("href");
      const id =
        url &&
        /^https:\/\/www\.roseltorg\.ru\/procedure\/([A-Z0-9]+)\/1$/.exec(
          url,
        )?.[1];
      const clean = (selector: string) => {
        const copy = node.find(selector).clone();
        copy.find(".pko-procedure__label").remove();
        return copy.text().replace(/\s+/g, " ").trim();
      };
      const title = clean(".pko-procedure__subject");
      if (!id || !url || !title) {
        throw Error("Unexpected Roseltorg registry row");
      }
      return {
        id,
        url,
        title,
        description: `${title}\nДата публикации: ${clean(".pko-procedure__date")}\nПриём заявок до: ${clean(".pko-procedure__deadline")}`,
        locator: `.pko-procedure:has(a[href="${url}"])`,
        purpose: "prequalification" as const,
        purposeEvidence: { quote: "Реестр ПКО", locator: ".pko-title" },
      };
    });
  if (!rows.length) throw Error("Roseltorg registry markup absent");
  return publicNotices(
    input,
    "roseltorg",
    parserVersion,
    "rostelecom-pko",
    rows,
  );
}

function normalizeProcedureCard(
  input: ReturnType<typeof publicHtmlSchema.parse>,
  id: string,
) {
  const $ = load(input.html);
  const title = $("h1")
    .first()
    .text()
    .replace(/[\u00a0\u202f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const buyer =
    $(".customer-item .customer-name a, .customer-name")
      .first()
      .text()
      .replace(/\s+/g, " ")
      .trim() || null;
  if (!title && !buyer) {
    throw Error("Roseltorg procedure card markup absent");
  }
  const resolvedTitle = title || `Процедура ${id}`;
  const method =
    $(".lot-header-title__platform").first().text().replace(/\s+/g, " ").trim() ||
    null;
  const metaPrice = $('meta[itemprop="price"]').attr("content");
  const domPrice = $(".lot-item__sum p").first().text().replace(/\s+/g, " ").trim();
  const rawPrice = metaPrice || domPrice;
  const amount = parseRoseltorgPrice(rawPrice);
  const currency = (
    $('meta[itemprop="priceCurrency"]').attr("content")?.trim() ||
    (amount ? "RUB" : "")
  ).toUpperCase() || null;

  const pageText = $("body").text().replace(/[\s\u00a0\u202f]+/g, " ");
  const pubMatch =
    /Публикация извещения\s*(\d{2}\.\d{2}\.\d{2,4}\s+\d{2}:\d{2}\s*\(?МСК\)?)/iu.exec(
      pageText,
    )?.[1];
  const endMatch =
    /При[её]м заявок до\s*:?\s*(\d{2}\.\d{2}\.\d{2,4}\s+\d{2}:\d{2}(?:\s*\(?МСК\)?)?)/iu.exec(
      pageText,
    )?.[1] ??
    /При[её]м заявок до:\s*(\d{2}\.\d{2}\.\d{2,4}\s+\d{2}:\d{2})/iu.exec(
      $('meta[name="description"]').attr("content") ?? "",
    )?.[1];
  const publishedAt = parseRoseltorgDate(pubMatch);
  const deadline = parseRoseltorgDate(
    endMatch && !/МСК/i.test(endMatch) ? `${endMatch} (МСК)` : endMatch,
  );
  const stage: NoticeFacts["stage"] = /Ид[её]т при[её]м заявок/iu.test(pageText)
    ? "accepting"
    : /Оценка|Подведение итогов|Работа комиссии/iu.test(pageText) &&
        deadline &&
        Date.parse(deadline) < Date.parse(input.observedAt)
      ? "evaluating"
      : "unknown";

  const items: NonNullable<NoticeFacts["items"]> = [];
  $(".lot-unit").each((idx, el) => {
    const unitNode = $(el);
    const rawName = unitNode
      .find(".lot-unit__name")
      .text()
      .replace(/\s+/g, " ")
      .trim();
    const okpdName = unitNode
      .find(".lot-unit__okpd-name")
      .text()
      .replace(/\s+/g, " ")
      .trim();
    const name =
      rawName && !/^Название не указано$/i.test(rawName)
        ? okpdName
          ? `${rawName} (${okpdName})`
          : rawName
        : okpdName;
    if (!name) return;
    const qtyRaw = unitNode
      .find(".lot-unit__quantity")
      .text()
      .replace(/[\s\u00a0\u202f]/g, "")
      .replace(/,/g, ".");
    const qty = qtyRaw ? Number(qtyRaw) : NaN;
    const okei =
      unitNode.find(".lot-unit__okei").text().replace(/\s+/g, " ").trim() ||
      null;
    items.push({
      id: String(idx + 1),
      name,
      quantity: Number.isFinite(qty) && qty > 0 ? qty : null,
      unit: okei,
    });
  });

  const attachments: NonNullable<NoticeFacts["attachments"]> = [];
  const seenUrls = new Set<string>();
  $("a.lot-docs__file[href]").each((idx, el) => {
    const rawHref = $(el).attr("href")?.trim();
    if (!rawHref || rawHref.startsWith("#")) return;
    let absUrl: string;
    try {
      absUrl = new URL(rawHref, input.url).href;
    } catch {
      return;
    }
    if (!absUrl.startsWith("https://") || seenUrls.has(absUrl)) return;
    seenUrls.add(absUrl);
    const name =
      $(el).attr("title")?.trim() ||
      $(el).text().replace(/\s+/g, " ").trim() ||
      `Документ ${idx + 1}`;
    attachments.push({
      id: `doc-${idx + 1}`,
      name,
      url: absUrl,
    });
  });

  const tags = $(".procedure-tags")
    .text()
    .replace(/\s+/g, " ")
    .trim();
  const descLines = [
    resolvedTitle,
    `Номер процедуры: ${id}`,
    method ? `Секция / способ: ${method}` : null,
    buyer ? `Заказчик: ${buyer}` : null,
    rawPrice ? `Начальная цена: ${rawPrice} ${currency ?? ""}`.trim() : null,
    endMatch ? `Приём заявок до: ${endMatch}` : null,
    tags ? `Теги: ${tags}` : null,
  ].filter(Boolean);

  return publicNotices(input, "roseltorg", parserVersion, "procedure", [
    {
      id,
      url: input.url,
      title: resolvedTitle,
      description: descLines.join("\n"),
      locator: "h1",
      buyer,
      method,
      stage,
      amount,
      currency,
      priceKind: "initial",
      priceQuote: rawPrice || undefined,
      publishedAt,
      deadline,
      items,
      attachments,
    },
  ]);
}

export function discover(listing: ListingSnapshot) {
  return discoverHtmlLinks("roseltorg", listing, (url) =>
    url.hostname === "www.roseltorg.ru"
      ? (/^\/procedure\/([A-Z0-9-]+)(?:\/\d+)?\/?$/i.exec(url.pathname)?.[1] ??
          null)
      : null,
  );
}

export function normalizeHtml(raw: unknown) {
  const input = publicHtmlSchema.parse(raw);
  if (input.url === "https://rostelecom.roseltorg.ru/reestr") {
    return normalizeRostelecomRegistry(input);
  }
  const url = new URL(input.url);
  const id =
    url.hostname === "www.roseltorg.ru"
      ? /^\/procedure\/([A-Z0-9-]+)(?:\/\d+)?\/?$/i.exec(url.pathname)?.[1]
      : null;
  if (!id) {
    throw Error("Unsupported Roseltorg URL");
  }
  return normalizeProcedureCard(input, id);
}

export const plugin: SourcePlugin = {
  id: "roseltorg",
  version: parserVersion,
  label: "Росэлторг",
  adapter: { kind: "full", discover, normalize: normalizeHtml },
};
