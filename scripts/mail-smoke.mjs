// Explicit live delivery smoke test; requires Postbox credentials in the root .env.
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { Engine, MemoryStore } from "../packages-common/reactive-core/dist/index.js";
import { demoDataset } from "../packages-datasets/data/dist/index.js";
import {
  registerPipeline,
  requestReport,
  reportArtifact,
} from "../packages-pipeline/pipeline/dist/index.js";
import { createMailTransportFromEnv } from "../packages-common/mail/dist/index.js";
const root = resolve(import.meta.dirname, "..");
// A new attempt is explicit: retain earlier ambiguous delivery journals.
const attempt = process.argv[2] ?? "v1";
if (!/^v[1-9]\d*$/.test(attempt)) throw new Error("Expected attempt v1, v2, ...");
const transport = createMailTransportFromEnv(
  resolve(root, "outputs/live-smoke", ...(attempt === "v1" ? [] : [attempt])),
  {
    ...process.env,
    MAIL_MODE: "postbox",
    MAIL_TO: "v@kleyapp.ru",
    POSTBOX_FROM: "for-softline@kleyapp.ru",
  },
);
const mail = {
  lookup: (id) => transport.lookup(id),
  send: (message) =>
    transport.send({
      ...message,
      subject: `[ТЕСТ Softline Forge] ${message.subject}`,
      text: `Это проверка прототипа команды Клея на синтетических данных. Не подавать заказчику.\n\n${message.text}`,
    }),
};
const engine = new Engine(new MemoryStore());
registerPipeline(engine, {
  artifactDir: resolve(root, "outputs/artifacts"),
  outboxDir: resolve(root, "outputs/mail"),
  mail,
});
const now = new Date("2026-11-26T12:00:00Z");
const id = `authorized-mail-smoke-2026-11-26-${attempt}`;
await requestReport(engine, {
  id,
  createdAt: now.toISOString(),
  to: "v@kleyapp.ru",
  ...demoDataset(now),
});
await engine.drain("mail-smoke", 100);
const report = await engine.outcome("report-email", { requestId: id });
const opportunity = await engine.outcome("opportunity-email", {
  requestId: id,
  procurementId: "mock-p1",
});
const result = {
  requestId: id,
  artifact: await reportArtifact(engine, id),
  report,
  opportunity,
};
await mkdir(resolve(root, "outputs/verification"), { recursive: true });
await writeFile(
  resolve(root, `outputs/verification/mail-smoke-${attempt}.json`),
  JSON.stringify(result, null, 2),
);
console.log(JSON.stringify(result, null, 2));
if (report.status !== "ready" || opportunity.status !== "ready")
  process.exitCode = 1;
