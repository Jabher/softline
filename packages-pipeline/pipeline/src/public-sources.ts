import { procurementSchema, type Procurement } from "@forge/domain";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, writeFile, rename } from "node:fs/promises";
import { join } from "node:path";
import {
  discover as bidzaarDiscover,
  normalizeHtml as bidzaarNormalize,
} from "@forge/source-bidzaar";
import {
  discover as roseltorgDiscover,
  normalizeHtml as roseltorgNormalize,
} from "@forge/source-roseltorg";
import {
  discover as sberb2bDiscover,
  normalizeJson as sberb2bNormalize,
} from "@forge/source-sberb2b";
import {
  discover as mosregDiscover,
  normalizeHtml as mosregNormalize,
} from "@forge/source-mosreg";
import {
  discover as etpgpbDiscover,
  normalizeHtml as etpgpbNormalize,
} from "@forge/source-etpgpb";
import {
  discover as tektorgDiscover,
  normalizeHtml as tektorgNormalize,
} from "@forge/source-tektorg";
import {
  discover as fabrikantDiscover,
  identifyCard as fabrikantIdentifyCard,
  normalizeHtml as fabrikantNormalize,
} from "@forge/source-fabrikant";
import { plugin as rtsPlugin } from "@forge/source-rts";
import { plugin as maksmartPlugin } from "@forge/source-maksmart";
import { plugin as uptradePlugin } from "@forge/source-uptrade";
import { plugin as industrialPlugin } from "@forge/source-industrial-market";
import { plugin as vesnaPlugin } from "@forge/source-vesna";
import { plugin as cppPlugin } from "@forge/source-cpp";
import { scanB2bStatic } from "./b2b-static.js";
import { fetchB2bHtml, fetchPublicJson } from "./static-http.js";
import { projectObservation } from "./normalized-projection.js";
import { acquireScanLock } from "./scan-lock.js";
import type { DiscoveredLink, Observation } from "@forge/source-contract";

const BROWSER_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36";

export type SourceCatalogEntry = {
  id: string;
  sourceId: string;
  label: string;
  hint: string;
  listingUrl: string;
  supportsPages: boolean;
  status: "active" | "antibot" | "requires-account";
  reason?: string;
};

export const publicSources = [
  {
    id: "b2b-center",
    label: "B2B-Center",
    listingUrl:
      "https://www.b2b-center.ru/search/industry/programmnoe-obespechenie-it/",
  },
  {
    id: "sberb2b",
    label: "СберБ2Б",
    listingUrl: "https://sberb2b.ru/request/public-requests",
  },
  {
    id: "mosreg",
    label: "Мосрег",
    listingUrl:
      "https://market.mosreg.ru/Trade?tradeName=%D0%BF%D1%80%D0%BE%D0%B3%D1%80%D0%B0%D0%BC%D0%BC%D0%BD%D0%BE%D0%B5+%D0%BE%D0%B1%D0%B5%D1%81%D0%BF%D0%B5%D1%87%D0%B5%D0%BD%D0%B8%D0%B5",
  },
  {
    id: "etpgpb",
    label: "ЭТП ГПБ",
    listingUrl:
      "https://etpgpb.ru/procedures/?search=%D0%BF%D1%80%D0%BE%D0%B3%D1%80%D0%B0%D0%BC%D0%BC%D0%BD%D0%BE%D0%B5",
  },
  {
    id: "roseltorg",
    label: "Росэлторг",
    listingUrl:
      "https://www.roseltorg.ru/procedures/search?query_field=%D0%BF%D1%80%D0%BE%D0%B3%D1%80%D0%B0%D0%BC%D0%BC%D0%BD%D0%BE%D0%B5+%D0%BE%D0%B1%D0%B5%D1%81%D0%BF%D0%B5%D1%87%D0%B5%D0%BD%D0%B8%D0%B5",
  },
  {
    id: "tektorg",
    label: "ТЭК-Торг",
    listingUrl:
      "https://www.tektorg.ru/procedures?name=%D0%BF%D1%80%D0%BE%D0%B3%D1%80%D0%B0%D0%BC%D0%BC%D0%BD%D0%BE%D0%B5",
  },
  {
    id: "fabrikant",
    label: "Фабрикант",
    listingUrl:
      "https://www.fabrikant.ru/procedure/search?query=%D0%BF%D1%80%D0%BE%D0%B3%D1%80%D0%B0%D0%BC%D0%BC%D0%BD%D0%BE%D0%B5",
  },
  {
    id: "bidzaar",
    label: "Bidzaar",
    listingUrl: "https://bidzaar.com/app/requests/public/buy",
  },
  {
    id: "roseltorg-pko",
    label: "Росэлторг — предквалификация Ростелекома",
    listingUrl: "https://rostelecom.roseltorg.ru/reestr",
  },
];

export const sourceCatalog: SourceCatalogEntry[] = [
  {
    id: "b2b-center",
    sourceId: "b2b-center",
    label: "B2B-Center",
    hint: "Поиск ИТ и ПО",
    listingUrl: publicSources[0].listingUrl,
    supportsPages: true,
    status: "active",
  },
  {
    id: "sberb2b",
    sourceId: "sberb2b",
    label: "СберБ2Б",
    hint: "ЗМО, публичные потребности",
    listingUrl: publicSources[1].listingUrl,
    supportsPages: true,
    status: "active",
  },
  {
    id: "mosreg",
    sourceId: "mosreg",
    label: "Мосрег",
    hint: "ЗМО Московской области",
    listingUrl: publicSources[2].listingUrl,
    supportsPages: true,
    status: "active",
  },
  {
    id: "etpgpb",
    sourceId: "etpgpb",
    label: "ЭТП ГПБ",
    hint: "Процедуры и вложения ПО",
    listingUrl: publicSources[3].listingUrl,
    supportsPages: true,
    status: "active",
  },
  {
    id: "roseltorg",
    sourceId: "roseltorg",
    label: "Росэлторг",
    hint: "44/223-ФЗ и корп. торги",
    listingUrl: publicSources[4].listingUrl,
    supportsPages: true,
    status: "active",
  },
  {
    id: "tektorg",
    sourceId: "tektorg",
    label: "ТЭК-Торг",
    hint: "223-ФЗ и ТЭК-Маркет",
    listingUrl: publicSources[5].listingUrl,
    supportsPages: true,
    status: "active",
  },
  {
    id: "fabrikant",
    sourceId: "fabrikant",
    label: "Фабрикант",
    hint: "Торги ПО и документация ЕИС",
    listingUrl: publicSources[6].listingUrl,
    supportsPages: true,
    status: "active",
  },
  {
    id: "bidzaar",
    sourceId: "bidzaar",
    label: "Bidzaar",
    hint: "Открытые закупки (стр. 1)",
    listingUrl: publicSources[7].listingUrl,
    supportsPages: false,
    status: "active",
  },
  {
    id: "roseltorg-pko",
    sourceId: "roseltorg",
    label: "Росэлторг · ПКО",
    hint: "Реестр предквалификации",
    listingUrl: publicSources[8].listingUrl,
    supportsPages: false,
    status: "active",
  },
  {
    id: rtsPlugin.id,
    sourceId: rtsPlugin.id,
    label: rtsPlugin.label,
    hint: "Anti-DDoS защита (HTTP 503)",
    listingUrl: "https://market.rts-tender.ru/search/buy",
    supportsPages: false,
    status: "antibot",
    reason:
      rtsPlugin.adapter.kind === "prepared"
        ? rtsPlugin.adapter.reason
        : "Anti-DDoS защита площадки",
  },
  ...[
    [maksmartPlugin, "Максмарт", "https://maksmart.ru/"],
    [uptradePlugin, "Uptrade", "https://uptrade.ru/"],
    [industrialPlugin, "Industrial Market", "https://industrial.market/"],
    [vesnaPlugin, "Весна", "https://vesna-tech.ru/market"],
    [cppPlugin, "ЦПП (RWB и Просвещение)", "https://xn--o1aat.xn--p1acf/"],
  ].map(([p, label, listingUrl]) => ({
    id: (p as { id: string }).id,
    sourceId: (p as { id: string }).id,
    label: label as string,
    hint: "Нужен API / ЛК поставщика",
    listingUrl: listingUrl as string,
    supportsPages: false,
    status: "requires-account" as const,
    reason:
      "Закрытая коммерческая B2B-площадка без публичной ленты спроса; подключение возможно после онбординга поставщика Softline",
  })),
];

export type PublicSourceId =
  | "b2b-center"
  | "bidzaar"
  | "roseltorg"
  | "sberb2b"
  | "mosreg"
  | "etpgpb"
  | "tektorg"
  | "fabrikant";

export function identifyPublicSource(raw: string): PublicSourceId {
  const url = new URL(raw);
  if (
    url.protocol !== "https:" ||
    url.port ||
    url.username ||
    url.password ||
    url.hash
  ) {
    throw Error("Expected public HTTPS source URL");
  }
  if (
    url.hostname === "www.b2b-center.ru" &&
    url.pathname.startsWith("/search/")
  ) {
    return "b2b-center";
  }
  if (
    url.hostname === "bidzaar.com" &&
    (url.pathname === "/app/requests/public/buy" ||
      /^\/app\/process\/light\/view\/[a-f0-9-]{36}$/.test(url.pathname))
  ) {
    return "bidzaar";
  }
  if (
    url.hostname === "sberb2b.ru" &&
    /^\/request\/(?:public-requests|get-public-requests)/.test(url.pathname)
  ) {
    return "sberb2b";
  }
  if (
    ["market.mosreg.ru", "api.market.mosreg.ru"].includes(url.hostname) &&
    (/^\/Trade(?:\/ViewTrade\/\d+)?\/?$/i.test(url.pathname) ||
      url.pathname === "/api/Trade/GetTradesForParticipantOrAnonymous")
  ) {
    return "mosreg";
  }
  if (url.hostname === "etpgpb.ru" && /^\/procedures/i.test(url.pathname)) {
    return "etpgpb";
  }
  if (
    url.href === "https://rostelecom.roseltorg.ru/reestr" ||
    (url.hostname === "www.roseltorg.ru" &&
      (/^\/procedures\/search/i.test(url.pathname) ||
        /^\/procedure\/[A-Z0-9-]+(?:\/\d+)?\/?$/i.test(url.pathname)))
  ) {
    return "roseltorg";
  }
  if (
    url.hostname === "www.tektorg.ru" &&
    /^\/(?:[a-z0-9-]+\/)?procedures(?:\/\d+)?\/?$/i.test(url.pathname)
  ) {
    return "tektorg";
  }
  if (
    (url.hostname === "www.fabrikant.ru" &&
      (/^\/procedure\/search/i.test(url.pathname) ||
        /^\/(?:v2\/)?(?:44|trades)\/procedure\//i.test(url.pathname))) ||
    (url.hostname === "44.fabrikant.ru" &&
      /^\/44\/procedure\//i.test(url.pathname))
  ) {
    return "fabrikant";
  }
  throw Error(
    "Поддерживаются публичные URL: B2B-Center, СберБ2Б, Мосрег, ЭТП ГПБ, Росэлторг, ТЭК-Торг, Фабрикант, Bidzaar",
  );
}

function withPage(rawUrl: string, page: number): string {
  if (page <= 1) return rawUrl;
  const u = new URL(rawUrl);
  u.searchParams.set("page", String(page));
  return u.href;
}

function allowedHostsForSource(sourceId: PublicSourceId, baseHost: string): string[] {
  switch (sourceId) {
    case "fabrikant":
      return ["www.fabrikant.ru", "fabrikant.ru", "44.fabrikant.ru"];
    case "mosreg":
      return ["market.mosreg.ru", "api.market.mosreg.ru"];
    case "roseltorg":
      return [baseHost, "www.roseltorg.ru"];
    default:
      return [baseHost];
  }
}

export async function scanPublicSources(
  config: Parameters<typeof scanB2bStatic>[0],
  observedAt: string,
  options: Parameters<typeof scanB2bStatic>[2] = {},
) {
  const sourceId = identifyPublicSource(config.listingUrl);
  if (sourceId === "b2b-center") {
    return scanB2bStatic(config, observedAt, options);
  }
  if (
    !Number.isSafeInteger(config.maxLinks) ||
    config.maxLinks < 1 ||
    config.maxLinks > 200 ||
    !Number.isSafeInteger(config.maxPages) ||
    config.maxPages < 1 ||
    config.maxPages > 20
  ) {
    throw Error("Invalid card or page limit");
  }
  const directory = config.stateDir;
  await mkdir(join(directory, "raw"), { recursive: true });
  const lock = await acquireScanLock(join(directory, "scan.lock"), observedAt);
  try {
    const baseUrl = new URL(config.listingUrl);
    const allowedHosts = allowedHostsForSource(sourceId, baseUrl.hostname);
    const errors: { url: string; stage: "listing" | "read"; detail: string }[] =
      [];
    const observations: Observation[] = [];

    async function readHtml(url: string) {
      const response = await fetchB2bHtml(url, null, {
        ...options,
        allowedHosts,
        userAgent: BROWSER_UA,
      });
      const digest = createHash("sha256").update(response.html).digest("hex");
      const artifactUri = join(directory, "raw", `${digest}.html`);
      await writeFile(artifactUri, response.html);
      return {
        url,
        html: response.html,
        artifactUri,
        observedAt,
        provenance: "live" as const,
      };
    }

    async function readJson(
      url: string,
      opts: { method?: "GET" | "POST"; body?: string; headers?: Record<string, string> },
    ) {
      const response = await fetchPublicJson(url, {
        ...options,
        ...opts,
        allowedHosts,
        userAgent: BROWSER_UA,
      });
      const digest = createHash("sha256").update(response.json).digest("hex");
      const artifactUri = join(directory, "raw", `${digest}.json`);
      await writeFile(artifactUri, response.json);
      return {
        url,
        json: response.json,
        artifactUri,
        observedAt,
        provenance: "live" as const,
      };
    }

    let pagesScanned = 0;
    let discoveredCount = 0;
    let attempted = 0;

    if (sourceId === "sberb2b") {
      const searchParam = baseUrl.searchParams.get("search") ?? undefined;
      for (let page = 1; page <= config.maxPages; page++) {
        pagesScanned++;
        const endpoint = "https://sberb2b.ru/request/get-public-requests";
        const payload = {
          page,
          limit: Math.min(20, config.maxLinks),
          ...(searchParam ? { search: searchParam } : {}),
        };
        const res = await readJson(endpoint, {
          method: "POST",
          body: JSON.stringify(payload),
          headers: {
            "content-type": "application/json",
            "x-requested-with": "XMLHttpRequest",
          },
        });
        const disc = sberb2bDiscover({
          url: config.listingUrl,
          html: res.json,
          observedAt,
          provenance: "live",
        });
        discoveredCount += disc.links.length;
        if (!disc.links.length) break;
        const obs = sberb2bNormalize({
          url: endpoint,
          json: res.json,
          observedAt,
          provenance: "live",
          artifactUri: res.artifactUri,
        });
        observations.push(obs);
        attempted += obs.records.length;
        await options.onProgress?.({
          completed: Math.min(attempted, config.maxLinks),
          discovered: discoveredCount,
          url: endpoint,
          errors: errors.length,
        });
        if (observations.reduce((n, o) => n + o.records.length, 0) >= config.maxLinks) {
          break;
        }
      }
    } else {
      const collectedLinks: DiscoveredLink[] = [];
      const seenLinks = new Set<string>();
      const listingCache = new Map<string, Awaited<ReturnType<typeof readHtml>>>();

      const singleCardCheck = (): string | null => {
        if (sourceId === "bidzaar" && baseUrl.pathname.includes("/view/")) {
          return config.listingUrl;
        }
        if (
          sourceId === "mosreg" &&
          /^\/Trade\/ViewTrade\/\d+/i.test(baseUrl.pathname)
        ) {
          return config.listingUrl;
        }
        if (
          sourceId === "etpgpb" &&
          /^\/procedures\/etp\/\d+/i.test(baseUrl.pathname)
        ) {
          return config.listingUrl;
        }
        if (
          sourceId === "roseltorg" &&
          (config.listingUrl === "https://rostelecom.roseltorg.ru/reestr" ||
            /^\/procedure\//i.test(baseUrl.pathname))
        ) {
          return config.listingUrl;
        }
        if (
          sourceId === "tektorg" &&
          /^\/(?:[a-z0-9-]+\/)?procedures\/\d+/i.test(baseUrl.pathname)
        ) {
          return config.listingUrl;
        }
        if (sourceId === "fabrikant" && fabrikantIdentifyCard(baseUrl)) {
          return config.listingUrl;
        }
        return null;
      };

      const directUrl = singleCardCheck();
      if (directUrl) {
        collectedLinks.push({
          sourceId,
          externalId: directUrl,
          url: directUrl,
        });
      } else if (sourceId === "mosreg") {
        const tradeName = baseUrl.searchParams.get("tradeName") ?? "";
        const tradeState = baseUrl.searchParams.get("tradeState") ?? "15";
        for (let page = 1; page <= config.maxPages; page++) {
          pagesScanned++;
          const apiUrl =
            "https://api.market.mosreg.ru/api/Trade/GetTradesForParticipantOrAnonymous";
          const payload = {
            page,
            itemsPerPage: Math.min(20, Math.max(config.maxLinks, 10)),
            Id: "",
            tradeName,
            tradeState,
            OnlyTradesWithMyApplications: false,
            sortingParams: [],
            filterPriceMin: "",
            filterPriceMax: "",
            filterDateFrom: "",
            filterDateTo: "",
            filterFillingApplicationEndDateFrom: "",
            FilterFillingApplicationEndDateTo: "",
            filterTradeEasuzNumber: "",
            showOnlyOwnRegion: false,
          };
          const res = await readJson(apiUrl, {
            method: "POST",
            body: JSON.stringify(payload),
            headers: {
              "content-type": "application/json",
              origin: "https://market.mosreg.ru",
              referer: "https://market.mosreg.ru/Trade",
            },
          });
          const disc = mosregDiscover({
            url: apiUrl,
            html: res.json,
            observedAt,
            provenance: "live",
          });
          let addedOnPage = 0;
          for (const link of disc.links) {
            if (seenLinks.has(link.url)) continue;
            seenLinks.add(link.url);
            collectedLinks.push(link);
            addedOnPage++;
          }
          if (!addedOnPage || collectedLinks.length >= config.maxLinks) break;
        }
      } else {
        const supportsPages = ["etpgpb", "roseltorg", "tektorg", "fabrikant"].includes(
          sourceId,
        );
        const pageCap = supportsPages ? config.maxPages : 1;
        for (let page = 1; page <= pageCap; page++) {
          pagesScanned++;
          const pageUrl = withPage(config.listingUrl, page);
          const listing = await readHtml(pageUrl);
          listingCache.set(pageUrl, listing);
          const disc =
            sourceId === "bidzaar"
              ? bidzaarDiscover(listing)
              : sourceId === "etpgpb"
                ? etpgpbDiscover(listing)
                : sourceId === "roseltorg"
                  ? roseltorgDiscover(listing)
                  : sourceId === "tektorg"
                    ? tektorgDiscover(listing)
                    : fabrikantDiscover(listing);
          let addedOnPage = 0;
          for (const link of disc.links) {
            if (seenLinks.has(link.url)) continue;
            seenLinks.add(link.url);
            collectedLinks.push(link);
            addedOnPage++;
          }
          if (!addedOnPage || collectedLinks.length >= config.maxLinks) break;
        }
      }

      discoveredCount = collectedLinks.length;
      for (const link of collectedLinks.slice(0, config.maxLinks)) {
        try {
          const input = listingCache.get(link.url) ?? (await readHtml(link.url));
          let observation: Observation;
          if (sourceId === "bidzaar") {
            observation = bidzaarNormalize(input);
          } else if (sourceId === "mosreg") {
            let docsJson: string | undefined;
            const idMatch = /\/ViewTrade\/(\d+)/i.exec(link.url);
            if (idMatch) {
              try {
                const docsRes = await readJson(
                  `https://api.market.mosreg.ru/api/Trade/${idMatch[1]}/GetTradeDocuments`,
                  {
                    headers: {
                      origin: "https://market.mosreg.ru",
                      referer: link.url,
                    },
                  },
                );
                docsJson = docsRes.json;
              } catch {
                // Document endpoint is optional when reading a trade card.
              }
            }
            observation = mosregNormalize({ ...input, docsJson });
          } else if (sourceId === "etpgpb") {
            observation = etpgpbNormalize(input);
          } else if (sourceId === "roseltorg") {
            observation = roseltorgNormalize(input);
          } else if (sourceId === "tektorg") {
            observation = tektorgNormalize(input);
          } else {
            let documentationHtml: string | undefined;
            let itemsHtml: string | undefined;
            if (new URL(link.url).hostname === "44.fabrikant.ru") {
              const baseCard = link.url.replace(/\/$/, "");
              try {
                documentationHtml = (await readHtml(`${baseCard}/documentation`))
                  .html;
              } catch {
                // Optional documentation tab.
              }
              try {
                itemsHtml = (await readHtml(`${baseCard}/items`)).html;
              } catch {
                // Optional items tab.
              }
            }
            observation = fabrikantNormalize({
              ...input,
              documentationHtml,
              itemsHtml,
            });
          }
          observations.push(observation);
          const path = join(directory, `${observation.observationId}.json`);
          const tmp = path + ".tmp";
          await writeFile(tmp, JSON.stringify(observation));
          await rename(tmp, path);
        } catch (error) {
          errors.push({
            url: link.url,
            stage: "read",
            detail: error instanceof Error ? error.message : String(error),
          });
        }
        attempted++;
        await options.onProgress?.({
          completed: attempted,
          discovered: discoveredCount,
          url: link.url,
          errors: errors.length,
        });
      }
    }

    const all = observations.flatMap((o) => projectObservation(o));
    const procurements: Procurement[] = all.slice(0, config.maxLinks);
    for (const error of errors) {
      procurements.push(
        procurementSchema.parse({
          id: `${sourceId}:unread:${createHash("sha256").update(error.url).digest("hex")}`,
          externalId: error.url,
          sourceId,
          url: error.url,
          title: "Не удалось прочитать карточку",
          customer: null,
          observedAt,
          publishedAt: null,
          deadline: null,
          provenance: "live",
          documentId: "unread",
          status: "unknown",
          amountKopecks: null,
          currency: null,
          isSoftware: null,
          simplified: null,
          mspOnly: null,
          hasSpecification: null,
          payment: null,
          contract: null,
          delivery: null,
          quoteValidUntil: null,
          items: [],
          features: [
            {
              featureId: "scan.read-error",
              status: "known",
              value: error.detail,
              evidence: [],
            },
          ],
        }),
      );
    }
    const coverage = {
      sourceId,
      url: config.listingUrl,
      checkedAt: observedAt,
      status: all.length ? ("partial" as const) : ("failed" as const),
      discovered:
        sourceId === "roseltorg" &&
        config.listingUrl === "https://rostelecom.roseltorg.ru/reestr"
          ? all.length
          : discoveredCount,
      read: Math.min(all.length, config.maxLinks),
      detail: `Public scan (${Math.max(1, pagesScanned)} page(s)): ${attempted} card reads, ${errors.length} errors. ${sourceId === "roseltorg" && config.listingUrl.includes("rostelecom.roseltorg.ru") ? "Prequalification registry only." : ""}`.trim(),
      provenance: "live" as const,
    };
    const snapshotPath = join(directory, `run-${randomUUID()}.json`);
    await writeFile(
      snapshotPath,
      JSON.stringify(
        {
          coverage,
          errors,
          observations: observations.map((o) => o.observationId),
        },
        null,
        2,
      ),
    );
    return { procurements, snapshotPath, errors, events: [], coverage };
  } finally {
    await lock.release();
  }
}
