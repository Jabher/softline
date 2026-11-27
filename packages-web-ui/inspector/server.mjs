import { RunStore } from "./runs.mjs";
import { handleRuns } from "./run-http.mjs";
import {
  effectiveProto,
  isAllowedHost,
  isAllowedOrigin,
  parseAllowedHosts,
} from "./http-security.mjs";
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { procurementSourceText } from "@forge/workflows";
import { sourceCatalog } from "@forge/pipeline/public-sources";

const root = new URL("../../", import.meta.url);
const modelIds = ["qwen4-max", "qwen3.8-flash"];
const memo = new Map();
async function jsonFile(path, fallback) {
  const url = new URL(path, root);
  try {
    const info = await stat(url),
      previous = memo.get(path);
    if (previous?.mtime === info.mtimeMs) return previous;
    const value = JSON.parse(await readFile(url, "utf8"));
    const entry = { value, mtime: info.mtimeMs, stale: false };
    memo.set(path, entry);
    return entry;
  } catch (error) {
    if (error.code === "ENOENT")
      return { value: fallback, mtime: null, stale: false };
    if (error instanceof SyntaxError)
      return {
        ...(memo.get(path) ?? { value: fallback, mtime: null }),
        stale: true,
      };
    throw error;
  }
}
const prefix = (model) =>
  `outputs/arrival-evals-${model}-nothink-source-v2-routing/`;
const staticFiles = new Map([
  ["/benchmarks", ["index.html", "text/html"]],
  ["/app.js", ["app.js", "text/javascript"]],
  ["/style.css", ["style.css", "text/css"]],
  ["/kley-tokens.css", ["kley-tokens.css", "text/css"]],
  [
    "/fonts/SourceSans3VF-Upright.ttf.woff2",
    ["fonts/SourceSans3VF-Upright.ttf.woff2", "font/woff2"],
  ],
]);
const assetMime = new Map([
  [".js", "text/javascript; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".woff2", "font/woff2"],
  [".svg", "image/svg+xml"],
  [".map", "application/json; charset=utf-8"],
]);
const isSpaRoute = (pathname) =>
  pathname === "/" ||
  pathname === "/searches" ||
  pathname.startsWith("/searches/");
export function createInspectorServer({ runStore, allowedHosts } = {}) {
  const hostsAllowlist = parseAllowedHosts(allowedHosts);
  const ready = runStore
    ? Promise.resolve(runStore)
    : new RunStore(fileURLToPath(new URL("outputs/web-runs/", root))).init();
  return createServer(async (req, res) => {
    const send = (status, data) => {
      res.writeHead(status, {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
      });
      res.end(JSON.stringify(data));
    };
    try {
      const host = req.headers.host ?? "";
      if (!isAllowedHost(host, hostsAllowlist))
        return send(403, { error: "Host not allowed" });
      if (!isAllowedOrigin(req, host, { required: false }))
        return send(403, { error: "Cross-origin access denied" });

      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'",
      );
      const proto = effectiveProto(req);
      const url = new URL(req.url, `${proto}://${host}`);
      if (req.method === "GET" && url.pathname === "/healthz") {
        return send(200, { ok: true });
      }
      if (req.method === "GET" && url.pathname === "/api/sources") {
        return send(200, { sources: sourceCatalog });
      }
      if (await handleRuns(req, res, url, await ready, send)) return;
      if (req.method !== "GET")
        return send(405, { error: "Read-only benchmark inspector" });
      if (isSpaRoute(url.pathname)) {
        try {
          const data = await readFile(
            new URL("dist/public/index.html", import.meta.url),
          );
          res.writeHead(200, {
            "content-type": "text/html; charset=utf-8",
            "cache-control": "no-cache",
          });
          return res.end(data);
        } catch (error) {
          if (error.code === "ENOENT")
            return send(503, {
              error:
                "Соберите веб-интерфейс: pnpm --filter @forge/inspector build",
            });
          throw error;
        }
      }
      if (url.pathname.startsWith("/assets/")) {
        const name = url.pathname.slice("/assets/".length);
        const dot = name.lastIndexOf(".");
        const mime = dot >= 0 ? assetMime.get(name.slice(dot)) : null;
        if (!/^[a-zA-Z0-9._-]+$/u.test(name) || !mime)
          return send(404, { error: "Not found" });
        try {
          const data = await readFile(
            new URL(`dist/public/assets/${name}`, import.meta.url),
          );
          res.writeHead(200, {
            "content-type": mime,
            "cache-control": "public, max-age=31536000, immutable",
          });
          return res.end(data);
        } catch (error) {
          if (error.code === "ENOENT") return send(404, { error: "Not found" });
          throw error;
        }
      }
      const asset = staticFiles.get(url.pathname);
      if (asset) {
        const data = await readFile(
          new URL(`public/${asset[0]}`, import.meta.url),
        );
        res.writeHead(200, {
          "content-type": asset[1],
          "cache-control": "no-cache",
        });
        return res.end(data);
      }
      if (!["/api/overview", "/api/document"].includes(url.pathname))
        return send(404, { error: "Not found" });
      const dataset = (
        await jsonFile("outputs/custdev-source-v2/dataset.json", {
          procurements: [],
        })
      ).value.procurements;
      const runs = await Promise.all(
        modelIds.map(async (id) => ({
          id,
          ...(await jsonFile(prefix(id) + "findings.json", [])),
        })),
      );
      if (url.pathname === "/api/overview")
        return send(200, {
          snapshot: "source-v2",
          total: dataset.length,
          refreshedAt: new Date().toISOString(),
          models: runs.map((r) => ({
            id: r.id,
            completed: r.value.length,
            ok: r.value.filter((x) => x.status === "ok").length,
            errors: r.value.filter((x) => x.status === "error").length,
            updatedAt: r.mtime,
            stale: r.stale,
          })),
          documents: dataset.map((d) => ({
            id: d.id,
            title: d.title,
            url: d.url,
            items: d.items.length,
            amountKopecks: d.amountKopecks,
            results: Object.fromEntries(
              runs.map((r) => {
                const row = r.value.find((x) => x.id === d.id);
                return [
                  r.id,
                  row
                    ? {
                        status: row.status,
                        error: row.error,
                        ms: row.ms,
                        positions: row.result?.positions?.length,
                        calls: row.calls?.length,
                      }
                    : { status: "pending" },
                ];
              }),
            ),
          })),
        });
      const model = url.searchParams.get("model"),
        id = url.searchParams.get("id");
      if (!modelIds.includes(model))
        return send(400, { error: "Unknown model" });
      const document = dataset.find((d) => d.id === id);
      if (!document) return send(404, { error: "Document not found" });
      const text = procurementSourceText(document);
      const cache = await jsonFile(
        prefix(model) + "findings-transport-cache.json",
        {},
      );
      const calls = Object.values(cache.value).filter(
        (e) => e.request?.context?.text === text,
      );
      const operation = url.searchParams.get("operation");
      const filtered = operation
        ? calls.filter((c) => c.request.operation === operation)
        : calls;
      const offset = Math.max(
        0,
        Math.min(100000, Number(url.searchParams.get("offset")) || 0),
      );
      return send(200, {
        document,
        text,
        model,
        result:
          runs.find((r) => r.id === model).value.find((r) => r.id === id) ??
          null,
        cacheStale: cache.stale,
        operations: Object.fromEntries(
          [
            "extraction",
            "yesno",
            "tags",
            "choice",
            "discover",
            "position",
            "product",
          ].map((op) => [
            op,
            calls.filter((c) => c.request.operation === op).length,
          ]),
        ),
        calls: filtered.slice(offset, offset + 40).map((c) => ({
          request: {
            ...c.request,
            context: { ...c.request.context, text: undefined },
          },
          value: c.value,
          usage: c.response?.usage ?? c.response?.meta?.usage ?? null,
        })),
        callCount: filtered.length,
        offset,
      });
    } catch (error) {
      console.error(error.message);
      send(500, {
        error: "Не удалось прочитать артефакты. Повторите обновление.",
      });
    }
  });
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.INSPECTOR_PORT ?? 4317);
  const listenHost = process.env.INSPECTOR_HOST ?? "127.0.0.1";
  createInspectorServer().listen(port, listenHost, () =>
    console.log(`Inspector http://${listenHost}:${port}`),
  );
}
