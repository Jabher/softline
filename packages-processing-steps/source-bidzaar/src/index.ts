import { load } from "cheerio";
import { z } from "zod";
import {
  publicHtmlSchema,
  publicNotices,
  type SourcePlugin,
  type ListingSnapshot,
} from "@forge/source-contract";
export const parserVersion = "0.2.0";
const uuid = z.string().uuid();
const envelope = z.object({ u: z.string(), b: z.unknown(), s: z.number() });
function state(html: string) {
  const $ = load(html);
  const text = $('script#bidzaar-state[type="application/json"]').text();
  if (!text)
    throw Error("Bidzaar SSR state absent; access page or changed markup");
  return Object.values(
    z.record(z.string(), z.unknown()).parse(JSON.parse(text)),
  ).flatMap((v) => {
    const p = envelope.safeParse(v);
    return p.success && p.data.s === 200 ? [p.data] : [];
  });
}
const row = z.object({
  id: uuid,
  name: z.string().min(1),
  number: z.string(),
  companyName: z.string(),
  publishDate: z.string(),
  acceptanceEndDate: z.string().nullable(),
  procedureType: z.number(),
});
export function discover(listing: ListingSnapshot) {
  if (
    new URL(listing.url).origin !== "https://bidzaar.com" ||
    new URL(listing.url).pathname !== "/app/requests/public/buy"
  )
    throw Error("Expected Bidzaar public purchases listing");
  const rows = state(listing.html).flatMap((e) => {
    const p = z.object({ items: z.array(row) }).safeParse(e.b);
    return p.success ? p.data.items : [];
  });
  const links = [
    ...new Map(
      rows.map((r) => [
        r.id,
        {
          sourceId: "bidzaar",
          externalId: r.id,
          url: `https://bidzaar.com/app/process/light/view/${r.id}`,
        },
      ]),
    ).values(),
  ];
  if (!links.length)
    throw Error("No verified Bidzaar purchase rows; empty/changing listing");
  return {
    links,
    coverage: {
      sourceId: "bidzaar",
      url: listing.url,
      checkedAt: listing.observedAt,
      status: "partial",
      discovered: links.length,
      read: 0,
      detail:
        "Public SSR listing only; includes promoted rows; pagination not verified",
      provenance: listing.provenance,
    },
  };
}
const file = z.object({
  id: uuid,
  fileId: uuid,
  name: z.string(),
  extension: z.string(),
  deletedDate: z.string().nullable().optional(),
});
const main = z.object({
  id: uuid,
  versionInformation: z.object({ id: uuid, requestId: uuid }),
  generalInformation: z.object({
    name: z.string(),
    number: z.string(),
    description: z.string().nullable(),
    companyId: uuid,
    publishDate: z.string(),
    files: z.array(file),
  }),
  parameters: z.object({ acceptanceEndDate: z.string().nullable() }),
});
const position = z.object({
  id: uuid,
  name: z.string(),
  description: z.string().nullable(),
  count: z.number().nullable(),
  unit: z.string().nullable(),
});
export function normalizeHtml(raw: unknown) {
  const input = publicHtmlSchema.parse(raw);
  const url = new URL(input.url);
  const id = /^\/app\/process\/light\/view\/([a-f0-9-]+)$/.exec(
    url.pathname,
  )?.[1];
  if (url.origin !== "https://bidzaar.com" || !id)
    throw Error("Unsupported Bidzaar card URL");
  const entries = state(input.html);
  const data = main.parse(
    entries.find(
      (e) =>
        e.u ===
        `https://bidzaar.com/api/process/light/procedures/read/${id}/main-view`,
    )?.b,
  );
  if (data.id !== id) throw Error("Bidzaar card identity mismatch");
  const plain = (html: string) => {
    const $ = load(html);
    $("script,style").remove();
    $("p,br,li,tr").after("\n");
    return $.root()
      .text()
      .replace(/[\u00a0\u202f]/g, " ")
      .trim();
  };
  const positions = entries
    .filter(
      (e) =>
        e.u ===
        `https://bidzaar.com/api/process/light/procedures/read/${id}/versions/${data.versionInformation.id}/positions`,
    )
    .flatMap((e) => z.array(position).parse(e.b));
  const companies = entries
    .filter((e) => e.u.endsWith("/companies/public/list/base"))
    .flatMap((e) =>
      z.array(z.object({ id: uuid, name: z.string() })).parse(e.b),
    );
  const questions = entries
    .filter(
      (e) =>
        e.u ===
        `https://bidzaar.com/api/questionnairenew/requests/${data.versionInformation.requestId}`,
    )
    .flatMap((e) =>
      z
        .object({
          groups: z.array(
            z.object({
              name: z.string(),
              items: z.array(
                z.object({ text: z.string(), comment: z.string().nullable() }),
              ),
            }),
          ),
        })
        .parse(e.b)
        .groups.flatMap((g) =>
          g.items.map((q) => `${g.name}: ${q.text}\n${q.comment ?? ""}`),
        ),
    );
  const info = data.generalInformation;
  return publicNotices(input, "bidzaar", parserVersion, "public", [
    {
      id,
      url: input.url,
      title: info.name,
      description: [plain(info.description ?? ""), ...questions].join("\n"),
      locator: "script#bidzaar-state",
      buyer: companies.find((c) => c.id === info.companyId)?.name,
      publishedAt: info.publishDate,
      deadline: data.parameters.acceptanceEndDate,
      ...(/\bRFI\b/i.test(info.name)
        ? { purpose: "price-research" as const }
        : {}),
      items: positions.map((p) => ({
        id: p.id,
        name: p.name,
        description: p.description,
        quantity: p.count,
        unit: p.unit,
      })),
      attachments: info.files
        .filter((f) => !f.deletedDate)
        .map((f) => ({
          id: f.id,
          name: `${f.name}.${f.extension}`,
          url: `https://bidzaar.com/api/filestorage/files/download/${f.fileId}`,
        })),
    },
  ]);
}
export const plugin: SourcePlugin = {
  id: "bidzaar",
  version: parserVersion,
  label: "Bidzaar",
  adapter: { kind: "full", discover, normalize: normalizeHtml },
};
