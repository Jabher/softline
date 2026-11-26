import { createServer } from "node:http";
import { resolve } from "node:path";
import { Pool } from "pg";
import { createMailTransportFromEnv } from "@forge/mail";
import { Engine } from "@forge/reactive-core";
import { PgStore } from "@forge/reactive-pg";
import { registerPipeline, requestReport } from "@forge/pipeline";
import { performScan } from "@forge/pipeline/scan";

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const store = new PgStore(pool);
await store.migrate();
const engine = new Engine(store);
const root = resolve(import.meta.dirname, "../../..");
registerPipeline(engine, {
  artifactDir: resolve(root, process.env.ARTIFACT_DIR ?? "outputs/artifacts"),
  outboxDir: resolve(root, process.env.MAIL_OUTBOX_DIR ?? "outputs/mail"),
  mail: createMailTransportFromEnv(
    resolve(root, process.env.MAIL_STATE_DIR ?? "outputs"),
  ),
  scan: performScan,
});
const server = createServer(async (req, res) => {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  try {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (req.method === "GET" && url.pathname === "/health") {
      res.end(
        JSON.stringify({ ok: true, mailMode: process.env.MAIL_MODE ?? "file" }),
      );
      return;
    }
    if (req.method === "POST" && url.pathname === "/reports") {
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req) {
        const b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        size += b.length;
        if (size > 5_000_000) {
          res.statusCode = 413;
          res.end(JSON.stringify({ error: "Report request exceeds 5 MB" }));
          return;
        }
        chunks.push(b);
      }
      const accepted = await requestReport(
        engine,
        JSON.parse(Buffer.concat(chunks).toString("utf8")),
      );
      res.statusCode = 202;
      res.end(JSON.stringify({ id: accepted.id, status: "accepted" }));
      return;
    }
    if (req.method === "GET" && url.pathname.startsWith("/reports/")) {
      const id = decodeURIComponent(url.pathname.slice("/reports/".length));
      res.end(
        JSON.stringify(await engine.outcome("report-email", { requestId: id })),
      );
      return;
    }
    res.statusCode = 404;
    res.end(JSON.stringify({ error: "Not found" }));
  } catch (error) {
    res.statusCode = 400;
    res.end(
      JSON.stringify({
        error: error instanceof Error ? error.message : "Invalid request",
      }),
    );
  }
});
const port = Number(process.env.PORT ?? 3000);
server.listen(port, "127.0.0.1", () =>
  console.log(`Forge API http://127.0.0.1:${port}`),
);
for (const sig of ["SIGINT", "SIGTERM"] as const)
  process.on(sig, () => {
    server.close(() => {
      void pool.end();
    });
  });
