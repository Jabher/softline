import { load } from "cheerio";
import {
  publicHtmlSchema,
  publicNotices,
  discoverHtmlLinks,
  type SourcePlugin,
  type ListingSnapshot,
} from "@forge/source-contract";
export const parserVersion = "0.2.0";
export function discover(listing: ListingSnapshot) {
  return discoverHtmlLinks("roseltorg", listing, (url) =>
    url.hostname === "www.roseltorg.ru"
      ? (/^\/procedure\/([A-Z0-9]+)\/1$/.exec(url.pathname)?.[1] ?? null)
      : null,
  );
}
export function normalizeHtml(raw: unknown) {
  const input = publicHtmlSchema.parse(raw);
  if (input.url !== "https://rostelecom.roseltorg.ru/reestr")
    throw Error(
      "Only observed Rostelecom prequalification registry is supported",
    );
  const $ = load(input.html);
  if ($(".pko-title").text().trim() !== "Реестр ПКО")
    throw Error("Registry heading absent");
  const rows = $(".pko-procedure")
    .toArray()
    .map((el, index) => {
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
      if (!id || !url || !title)
        throw Error("Unexpected Roseltorg registry row");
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
export const plugin: SourcePlugin = {
  id: "roseltorg",
  version: parserVersion,
  label: "Росэлторг — реестр ПКО Ростелекома",
  adapter: { kind: "normalizer", normalize: normalizeHtml },
};
