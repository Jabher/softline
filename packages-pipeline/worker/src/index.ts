import { resolve } from "node:path";
import { Pool, type PoolClient } from "pg";
import { Engine } from "@forge/reactive-core";
import { PgStore } from "@forge/reactive-pg";
import { loadDataset } from "@forge/data";
import { FileMailTransport, createMailTransportFromEnv } from "@forge/mail";
import { registerPipeline, requestReport } from "@forge/pipeline";
import { performScan } from "@forge/pipeline/scan";
import { ensureMorningRelease } from "./morning.js";

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");
const root = resolve(import.meta.dirname, "../../..");
const mailMode = process.env.MAIL_MODE?.trim() || "file";
const outboxDir = resolve(root, process.env.MAIL_OUTBOX_DIR ?? "outputs/mail");
const mail = mailMode === "file"
  ? new FileMailTransport(outboxDir, process.env.MAIL_FROM)
  : createMailTransportFromEnv(resolve(root, process.env.MAIL_STATE_DIR ?? "outputs"), process.env);
const zone = process.env.REPORT_TIMEZONE ?? "Europe/Moscow";
const hour = Number(process.env.REPORT_HOUR ?? 8);
if (!Number.isInteger(hour) || hour < 0 || hour > 23) throw new Error("REPORT_HOUR must be an integer from 0 to 23");
const clock = new Intl.DateTimeFormat("en-CA", {
  timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23",
});
clock.format(new Date());
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const store = new PgStore(pool);
const engine = new Engine(store);
registerPipeline(engine, {
  artifactDir: resolve(root, process.env.ARTIFACT_DIR ?? "outputs/artifacts"),
  outboxDir,
  mail,
  scan: performScan,
});

let stopped = false;
let pendingWake = false;
let wakeWaiter: (() => void) | undefined;
const wake = () => { pendingWake = true; wakeWaiter?.(); };
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => { stopped = true; wake(); });

function waitForWake(ms: number): Promise<void> {
  if (pendingWake || stopped) { pendingWake = false; return Promise.resolve(); }
  return new Promise(resolve => {
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      wakeWaiter = undefined;
      pendingWake = false;
      resolve();
    }
    wakeWaiter = done;
  });
}

let listener: PoolClient | undefined;
async function connectListener(): Promise<void> {
  if (listener) return;
  try {
    const client = await pool.connect();
    try { await client.query("LISTEN forge_reactive_changed"); }
    catch (error) { client.release(true); throw error; }
    listener = client;
    client.on("notification", wake);
    client.on("error", error => {
      console.error("Reactive notification listener failed; periodic reconciliation continues", error);
      if (listener === client) {
        listener = undefined;
        client.release(true);
      }
      wake();
    });
  } catch (error) {
    console.error("Reactive notification listener unavailable; periodic reconciliation continues", error);
  }
}

function localDayAndHour(now: Date): { day: string; hour: number } {
  const parts = clock.formatToParts(now);
  const part = (type: string) => parts.find(item => item.type === type)?.value ?? "";
  return { day: `${part("year")}-${part("month")}-${part("day")}`, hour: Number(part("hour")) };
}

let submittedDay: string | null = null;
let lastListenAttempt = 0;
try {
  await store.migrate();
  console.log(`Forge worker started; delivery mode: ${mailMode}`);
  while (!stopped) {
    try {
      if (!listener && Date.now() - lastListenAttempt >= 30_000) {
        lastListenAttempt = Date.now();
        await connectListener();
      }
      const now = new Date();
      const local = localDayAndHour(now);
      if (process.env.REPORT_DATASET && process.env.MAIL_TO && local.hour >= hour && submittedDay !== local.day) {
        const id = `morning-${local.day}`;
        await ensureMorningRelease(engine, id, async () => ({
          id,
          createdAt: now.toISOString(),
          to: process.env.MAIL_TO ?? "",
          ...await loadDataset(resolve(root, process.env.REPORT_DATASET ?? "")),
        }), requestReport);
        submittedDay = local.day;
      }
      const worked = await engine.runOnce(`worker-${process.pid}`);
      if (!worked) await waitForWake(30_000);
    } catch (error) {
      console.error("Worker cycle failed; retrying", error);
      await waitForWake(5_000);
    }
  }
} finally {
  listener?.release(true);
  await pool.end();
}
