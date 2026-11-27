import { load } from "cheerio";
import {
  publicNotices,
  discoverHtmlLinks,
  type ListingSnapshot,
  type NoticeFacts,
  type SourcePlugin,
} from "@forge/source-contract";

export const parserVersion = "0.2.0";

const SKIP_DOC_HOSTS = new Set(["cdn-open.etpgpb.ru"]);

function parseRubPrice(raw: string): string | null {
  if (/не\s+указан/iu.test(raw)) return null;
  const cleaned = raw
    .replace(/[\s\u00a0\u202f]/g, "")
    .replace(/,/g, ".")
    .replace(/[^\d.]/g, "");
  return /^(0|[1-9]\d*)(\.\d+)?$/.test(cleaned) ? cleaned : null;
}

function parseEtpGpbDate(raw: string | undefined): string | null {
  if (!raw) return null;
  const normalized = raw.replace(/[\s\u00a0\u202f]+/g, " ").trim();
  const m =
    /^(\d{2})\.(\d{2})\.(\d{4})\s+(\d{2}):(\d{2})\s*(Z|[+-]\d{2}:?\d{2}|МСК)$/iu.exec(
      normalized,
    );
  if (!m) return null;
  const [, dd, mm, yyyy, hh, min, rawTz] = m;
  let tz = rawTz.toUpperCase();
  if (tz === "МСК") tz = "+03:00";
  else if (/^[+-]\d{4}$/.test(tz)) tz = `${tz.slice(0, 3)}:${tz.slice(3)}`;
  const iso = `${yyyy}-${mm}-${dd}T${hh}:${min}:00${tz}`;
  return Number.isFinite(Date.parse(iso)) ? iso : null;
}

function mapStage(rawStatus: string | undefined): NoticeFacts["stage"] {
  if (!rawStatus) return "unknown";
  if (/при[её]м\s+заявок|подача|опубликован/iu.test(rawStatus)) {
    return "accepting";
  }
  if (/рассмотрен|оценк|подведен|итог/iu.test(rawStatus)) return "evaluating";
  if (/завершен|состоял/iu.test(rawStatus)) return "completed";
  if (/отмен/iu.test(rawStatus)) return "cancelled";
  if (/не\s+состоял/iu.test(rawStatus)) return "failed";
  if (/архив/iu.test(rawStatus)) return "archived";
  return "unknown";
}

export function discover(listing: ListingSnapshot) {
  return discoverHtmlLinks("etpgpb", listing, (url) =>
    url.hostname === "etpgpb.ru"
      ? (/^\/procedures\/etp\/(\d+)(?:-[^/]+)?\/?$/i.exec(url.pathname)?.[1] ??
          null)
      : null,
  );
}

export function normalizeHtml(raw: unknown) {
  const input = {
    ...(typeof raw === "object" && raw !== null ? raw : {}),
  } as {
    url: string;
    html: string;
    observedAt: string;
    provenance: "live" | "replay" | "mock";
    artifactUri: string;
  };
  const url = new URL(input.url);
  const slugId = /^\/procedures\/etp\/(\d+)(?:-[^/]+)?\/?$/i.exec(
    url.pathname,
  )?.[1];
  if (url.origin !== "https://etpgpb.ru" || !slugId) {
    throw Error("Unsupported ETP GPB procedure URL");
  }

  const $ = load(input.html);
  const title = (
    $("h1.procedureIdPage__title").first().text() || $("h1").first().text()
  )
    .replace(/[\u00a0\u202f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const fields = new Map<string, string>();
  $("dl.procedureCardDl").each((_i, dl) => {
    const children = $(dl).children("dt, dd").toArray();
    for (let i = 0; i < children.length - 1; i++) {
      if (children[i].tagName !== "dt" || children[i + 1].tagName !== "dd") {
        continue;
      }
      const key = $(children[i])
        .text()
        .replace(/[\u00a0\u202f]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      const val = $(children[i + 1])
        .text()
        .replace(/[\u00a0\u202f]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      if (key && val && !fields.has(key)) {
        fields.set(key, val);
      }
    }
  });

  if (!title && !fields.size) {
    throw Error("ETP GPB procedure markup absent");
  }

  const registryNumber = fields.get("Номер извещения") ?? slugId;
  const resolvedTitle =
    title || fields.get("Наименование закупки") || `Процедура ${registryNumber}`;
  const rawPrice = fields.get("Начальная цена") ?? "";
  const amount = parseRubPrice(rawPrice);
  const rawCurrency = (
    fields.get("Валюта процедуры") ??
    fields.get("Валюта") ??
    ""
  )
    .trim()
    .toUpperCase();
  const currency = /^[A-Z]{3}$/.test(rawCurrency) ? rawCurrency : amount ? "RUB" : null;
  const method = fields.get("Способ закупки") ?? null;
  const rawStatus = fields.get("Текущий статус") ?? null;
  const organizer = fields.get("Наименование организации") ?? null;
  const customerFromTable = $(
    ".procedureCardCustomers__item:not(.procedureCardCustomers__item--headItem) .procedureCardCustomers__itemTd--name",
  )
    .first()
    .text()
    .replace(/\s+/g, " ")
    .trim();
  const buyer = customerFromTable || organizer;
  const publishedAt = parseEtpGpbDate(fields.get("Дата публикации"));
  const deadline = parseEtpGpbDate(
    fields.get("Дата и время окончания срока приема заявок") ??
      fields.get("Дата окончания подачи заявок"),
  );

  const items: NonNullable<NoticeFacts["items"]> = [];
  $(
    ".procedureCardUnitList__item:not(.procedureCardUnitList__item--headItem)",
  ).each((idx, el) => {
    const row = $(el);
    const name = row
      .find(".procedureCardUnitList__itemTd--name")
      .text()
      .replace(/\s+/g, " ")
      .trim();
    if (!name) return;
    const qtyRaw = row
      .find(".procedureCardUnitList__itemTd--quantity")
      .text()
      .replace(/[\s\u00a0\u202f]/g, "")
      .replace(/,/g, ".")
      .trim();
    const qtyNum = qtyRaw ? Number(qtyRaw) : NaN;
    const unit =
      row
        .find(".procedureCardUnitList__itemTd--okei")
        .text()
        .replace(/\s+/g, " ")
        .trim() || null;
    items.push({
      id: String(idx + 1),
      name,
      quantity: Number.isFinite(qtyNum) && qtyNum > 0 ? qtyNum : null,
      unit,
    });
  });

  const attachments: NonNullable<NoticeFacts["attachments"]> = [];
  const seenDocs = new Set<string>();
  $('a[href^="https://etp.gpb.ru/file/get/"]').each((idx, el) => {
    const href = $(el).attr("href")?.trim();
    if (!href || seenDocs.has(href)) return;
    try {
      const parsedHref = new URL(href);
      if (SKIP_DOC_HOSTS.has(parsedHref.hostname)) return;
    } catch {
      return;
    }
    seenDocs.add(href);
    const name =
      $(el).text().replace(/\s+/g, " ").trim() || `Документ ${idx + 1}`;
    attachments.push({
      id: `doc-${idx + 1}`,
      name,
      url: href,
    });
  });

  const descLines = [
    resolvedTitle,
    `Номер извещения: ${registryNumber}`,
    fields.get("Секция ЭТП") ? `Секция: ${fields.get("Секция ЭТП")}` : null,
    method ? `Способ закупки: ${method}` : null,
    rawStatus ? `Статус: ${rawStatus}` : null,
    buyer ? `Заказчик: ${buyer}` : null,
    rawPrice ? `Начальная цена: ${rawPrice}` : null,
    fields.get("Дата и время окончания срока приема заявок")
      ? `Окончание приёма заявок: ${fields.get("Дата и время окончания срока приема заявок")}`
      : null,
  ].filter(Boolean);

  return publicNotices(input, "etpgpb", parserVersion, "etp", [
    {
      id: registryNumber,
      url: input.url,
      title: resolvedTitle,
      description: descLines.join("\n"),
      locator: "dl.procedureCardDl",
      buyer,
      organizer,
      method,
      stage: mapStage(rawStatus ?? undefined),
      rawStatus,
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

export const plugin: SourcePlugin = {
  id: "etpgpb",
  version: parserVersion,
  label: "ЭТП ГПБ",
  adapter: { kind: "full", discover, normalize: normalizeHtml },
};
