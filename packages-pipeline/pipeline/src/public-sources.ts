import { procurementSchema } from "@forge/domain";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, writeFile, rename } from "node:fs/promises";
import { join } from "node:path";
import {
  discover as bidzaarDiscover,
  normalizeHtml as bidzaarNormalize,
} from "@forge/source-bidzaar";
import { normalizeHtml as roseltorgNormalize } from "@forge/source-roseltorg";
import { scanB2bStatic } from "./b2b-static.js";
import { fetchB2bHtml } from "./static-http.js";
import { projectObservation } from "./normalized-projection.js";
import { acquireScanLock } from "./scan-lock.js";
import type { Observation } from "@forge/source-contract";
export const publicSources = [
  {
    id: "b2b-center",
    label: "B2B-Center",
    listingUrl:
      "https://www.b2b-center.ru/search/industry/programmnoe-obespechenie-it/",
  },
  {
    id: "bidzaar",
    label: "Bidzaar",
    listingUrl: "https://bidzaar.com/app/requests/public/buy",
  },
  {
    id: "roseltorg",
    label: "Росэлторг — предквалификация Ростелекома",
    listingUrl: "https://rostelecom.roseltorg.ru/reestr",
  },
];
export function identifyPublicSource(raw: string) {
  const url = new URL(raw);
  if (
    url.protocol !== "https:" ||
    url.port ||
    url.username ||
    url.password ||
    url.hash
  )
    throw Error("Expected public HTTPS source URL");
  if (
    url.hostname === "www.b2b-center.ru" &&
    url.pathname.startsWith("/search/")
  )
    return "b2b-center";
  if (
    url.hostname === "bidzaar.com" &&
    (url.pathname === "/app/requests/public/buy" ||
      /^\/app\/process\/light\/view\/[a-f0-9-]{36}$/.test(url.pathname))
  )
    return "bidzaar";
  if (url.href === "https://rostelecom.roseltorg.ru/reestr") return "roseltorg";
  throw Error(
    "Supported sources: B2B-Center search, Bidzaar public purchases/card, Rostelecom prequalification registry",
  );
}
/** New sources deliberately report bounded first-page coverage; no guessed pagination. */
export async function scanPublicSources(
  config: Parameters<typeof scanB2bStatic>[0],
  observedAt: string,
  options: Parameters<typeof scanB2bStatic>[2] = {},
) {
  const sourceId = identifyPublicSource(config.listingUrl);
  if (sourceId === "b2b-center")
    return scanB2bStatic(config, observedAt, options);
  if (
    !Number.isSafeInteger(config.maxLinks) ||
    config.maxLinks < 1 ||
    config.maxLinks > 200
  )
    throw Error("Invalid card limit");
  const directory = config.stateDir;
  await mkdir(join(directory, "raw"), { recursive: true });
  const lock = await acquireScanLock(join(directory, "scan.lock"), observedAt);
  try {
    const host = new URL(config.listingUrl).hostname;
    const errors: { url: string; stage: "listing" | "read"; detail: string }[] =
      [];
    const observations: Observation[] = [];
    async function read(url: string) {
      const response = await fetchB2bHtml(url, null, {
        ...options,
        allowedHosts: [host],
        userAgent: sourceId === "bidzaar" ? "Mozilla/5.0" : undefined,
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
    const listing = await read(config.listingUrl);
    const links =
      sourceId === "bidzaar"
        ? new URL(config.listingUrl).pathname.includes("/view/")
          ? [{ url: config.listingUrl }]
          : bidzaarDiscover(listing).links
        : [{ url: config.listingUrl }];
    let attempted = 0;
    for (const link of links.slice(0, config.maxLinks)) {
      try {
        const input = link.url === listing.url ? listing : await read(link.url);
        const observation =
          sourceId === "bidzaar"
            ? bidzaarNormalize(input)
            : roseltorgNormalize(input);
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
        discovered: links.length,
        url: link.url,
        errors: errors.length,
      });
    }
    const all = observations.flatMap((o) => projectObservation(o));
    const procurements = all.slice(0, config.maxLinks);
    for (const error of errors)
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
    const coverage = {
      sourceId,
      url: config.listingUrl,
      checkedAt: observedAt,
      status: all.length ? ("partial" as const) : ("failed" as const),
      discovered: sourceId === "roseltorg" ? all.length : links.length,
      read: Math.min(all.length, config.maxLinks),
      detail: `Public first-page scan; ${attempted} requests, ${errors.length} card errors. No full-site coverage. ${sourceId === "roseltorg" ? "Prequalification registry only; no purchase/quote opportunity implied." : ""}`,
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
