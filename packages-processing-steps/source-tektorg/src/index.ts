import { load } from "cheerio";
import { z } from "zod";
import {
  publicHtmlSchema,
  publicNotices,
  discoverHtmlLinks,
  type ListingSnapshot,
  type NoticeFacts,
  type SourcePlugin,
} from "@forge/source-contract";

export const parserVersion = "0.2.0";

const tektorgDocSchema = z.object({
  id: z.union([z.number(), z.string()]),
  filename: z.string().nullable().optional(),
  httpLink: z.url().nullable().optional(),
});

const tektorgLotSchema = z.object({
  id: z.union([z.number(), z.string()]).optional(),
  subject: z.string().nullable().optional(),
  startPrice: z.string().nullable().optional(),
  smallBizOnly: z.boolean().nullable().optional(),
  statusName: z.string().nullable().optional(),
  customers: z
    .array(z.object({ fullName: z.string().nullable().optional() }))
    .optional(),
  documents: z.array(tektorgDocSchema).optional(),
});

const tektorgProcSchema = z.object({
  id: z.union([z.number(), z.string()]),
  registryNumber: z.string().nullable().optional(),
  title: z.string().min(1),
  organizerName: z.string().nullable().optional(),
  statusName: z.string().nullable().optional(),
  typeName: z.string().nullable().optional(),
  sumPrice: z.string().nullable().optional(),
  dates: z
    .object({
      datePublished: z.string().nullable().optional(),
      dateEndRegistration: z.string().nullable().optional(),
    })
    .nullable()
    .optional(),
  lots: z.array(tektorgLotSchema).optional(),
  documents: z.array(tektorgDocSchema).optional(),
  sectionAlias: z.string().nullable().optional(),
});

function parsePrice(raw: string | null | undefined): string | null {
  if (!raw || /не\s+установлен|не\s+указан/iu.test(raw)) return null;
  const cleaned = raw
    .replace(/[\s\u00a0\u202f]/g, "")
    .replace(/,/g, ".")
    .replace(/[^\d.]/g, "");
  return /^(0|[1-9]\d*)(\.\d+)?$/.test(cleaned) ? cleaned : null;
}

function mapStage(rawStatus: string | null | undefined): NoticeFacts["stage"] {
  if (!rawStatus) return "unknown";
  if (/при[её]м\s+заявок|подача|опубликован/iu.test(rawStatus)) {
    return "accepting";
  }
  if (/рассмотрен|оценк|подведен/iu.test(rawStatus)) return "evaluating";
  if (/архив/iu.test(rawStatus)) return "archived";
  if (/завершен|состоял/iu.test(rawStatus)) return "completed";
  if (/отмен/iu.test(rawStatus)) return "cancelled";
  return "unknown";
}

export function discover(listing: ListingSnapshot) {
  return discoverHtmlLinks("tektorg", listing, (url) =>
    url.hostname === "www.tektorg.ru"
      ? (/^\/(?:[a-z0-9-]+\/)?procedures\/(\d+)\/?$/i.exec(url.pathname)?.[1] ??
          null)
      : null,
  );
}

export function normalizeHtml(raw: unknown) {
  const input = publicHtmlSchema.parse(raw);
  const url = new URL(input.url);
  const urlId = /^\/(?:[a-z0-9-]+\/)?procedures\/(\d+)\/?$/i.exec(
    url.pathname,
  )?.[1];
  if (url.hostname !== "www.tektorg.ru" || !urlId) {
    throw Error("Unsupported Tektorg procedure URL");
  }
  const $ = load(input.html);
  const nextRaw = $('script#__NEXT_DATA__[type="application/json"]').text();
  if (!nextRaw) {
    throw Error("Tektorg __NEXT_DATA__ absent");
  }
  const parsed = z
    .object({
      props: z.object({
        pageProps: z.object({
          procedureItem: tektorgProcSchema,
        }),
      }),
    })
    .parse(JSON.parse(nextRaw));
  const proc = parsed.props.pageProps.procedureItem;
  const lots = proc.lots ?? [];
  const firstLot = lots[0];
  const rawPrice = proc.sumPrice ?? firstLot?.startPrice ?? null;
  const amount = parsePrice(rawPrice);
  const smallBizOnly = lots.some((l) => l.smallBizOnly === true);
  const buyer =
    firstLot?.customers?.find((c) => c.fullName)?.fullName?.trim() ||
    proc.organizerName?.trim() ||
    null;
  const organizer = proc.organizerName?.trim() || null;

  const docs = [...(proc.documents ?? []), ...lots.flatMap((l) => l.documents ?? [])];
  const seenDocs = new Set<string>();
  const attachments: NonNullable<NoticeFacts["attachments"]> = [];
  for (const d of docs) {
    if (!d.httpLink || seenDocs.has(d.httpLink)) continue;
    seenDocs.add(d.httpLink);
    attachments.push({
      id: String(d.id),
      name: d.filename?.trim() || `Документ ${d.id}`,
      url: d.httpLink,
    });
  }

  const descLines = [
    proc.title.trim(),
    proc.registryNumber ? `Номер процедуры: ${proc.registryNumber}` : null,
    proc.typeName ? `Способ закупки: ${proc.typeName}` : null,
    proc.statusName ? `Статус: ${proc.statusName}` : null,
    buyer ? `Заказчик: ${buyer}` : null,
    rawPrice ? `Начальная цена: ${rawPrice}` : null,
    proc.dates?.dateEndRegistration
      ? `Окончание приёма заявок: ${proc.dates.dateEndRegistration}`
      : null,
    smallBizOnly ? "Участники: только МСП (субъекты малого и среднего предпринимательства)" : null,
  ].filter(Boolean);

  return publicNotices(input, "tektorg", parserVersion, proc.sectionAlias || "procedures", [
    {
      id: proc.registryNumber?.trim() || String(proc.id),
      url: input.url,
      title: proc.title.trim(),
      description: descLines.join("\n"),
      locator: "script#__NEXT_DATA__",
      buyer,
      organizer,
      method: proc.typeName ?? null,
      stage: mapStage(proc.statusName),
      rawStatus: proc.statusName ?? null,
      amount,
      currency: amount ? "RUB" : null,
      priceKind: "initial",
      priceQuote: rawPrice ?? undefined,
      publishedAt: proc.dates?.datePublished ?? null,
      deadline: proc.dates?.dateEndRegistration ?? null,
      items: lots
        .filter((l) => l.subject)
        .map((l, idx) => ({
          id: String(l.id ?? idx + 1),
          name: l.subject!.trim(),
        })),
      attachments,
    },
  ]);
}

export const plugin: SourcePlugin = {
  id: "tektorg",
  version: parserVersion,
  label: "ТЭК-Торг",
  adapter: { kind: "full", discover, normalize: normalizeHtml },
};
