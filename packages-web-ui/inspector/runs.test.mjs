import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import ExcelJS from "exceljs";
import { RunStore, defaultListing } from "./runs.mjs";
import { createInspectorServer } from "./server.mjs";
const doc = (id) => ({
  id,
  title: `Заявка ${id}`,
  url: "https://www.b2b-center.ru/market/test/tender-123/",
  amountKopecks: 10000,
  items: [],
  features: [],
  documentId: id,
});
const snapshot = async () => ({
  model: "qwen3.8-flash",
  software: [],
  categories: [],
  note: "test",
});
const config = {
  model: "qwen3.8-flash",
  listingUrl: defaultListing,
  maxLinks: 2,
  maxPages: 1,
};
async function wait(store, id) {
  for (let n = 0; n < 1000; n++) {
    if (!store.active.has(id)) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw Error("Run did not settle");
}
async function setup(t, options) {
  const dir = await mkdtemp(join(tmpdir(), "forge-web-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return new RunStore(dir, { snapshot, checkKeys: false, ...options }).init();
}
test("web run isolates document failures, retains traces, retries only failures and survives restart", async (t) => {
  let attempts = 0;
  const store = await setup(t, {
    scan: async () => ({
      procurements: [doc("a"), doc("b")],
      coverage: { status: "partial" },
      errors: [],
    }),
    analyze: async (document, opts, { onTrace }) => {
      await onTrace({
        id: document.id,
        status: "ok",
        operation: "yesno",
        value: { answer: "yes" },
      });
      if (document.id === "b" && attempts++ === 0)
        throw Error("Provider HTTP 429");
      return { positions: [] };
    },
  });
  const created = await store.create(config);
  await wait(store, created.id);
  let run = store.get(created.id);
  assert.equal(run.status, "completed-with-errors");
  assert.deepEqual(
    run.jobs.map((j) => j.status),
    ["done", "error"],
  );
  assert.equal(run.jobs[1].traces.length, 1);
  await store.retry(created.id, run.jobs[1].id);
  await wait(store, created.id);
  assert.equal(run.status, "completed");
  assert.equal(attempts, 2);
  await store.retry(created.id, run.jobs[0].id, true);
  await wait(store, created.id);
  assert.ok(run.jobs[0].cacheVersion);
  assert.equal(run.jobs[0].previousResults.length, 1);
  const restarted = await new RunStore(store.directory, {
    snapshot,
    checkKeys: false,
  }).init();
  assert.equal(restarted.get(created.id).jobs[0].status, "done");
  run.status = "analyzing";
  run.jobs[0].status = "analyzing";
  await store.save(run);
  const interrupted = await new RunStore(store.directory, {
    snapshot,
    checkKeys: false,
  }).init();
  assert.equal(interrupted.get(created.id).status, "interrupted");
  assert.equal(interrupted.get(created.id).jobs[0].status, "interrupted");
});
test("cancellation aborts model work and stops queued jobs", async (t) => {
  const store = await setup(t, {
    scan: async () => ({
      procurements: [doc("a"), doc("b"), doc("c")],
      errors: [],
    }),
    analyze: async (d, s, { signal }) =>
      new Promise((resolve, reject) => {
        if (signal.aborted) return reject(signal.reason);
        signal.addEventListener("abort", () => reject(signal.reason), {
          once: true,
        });
      }),
  });
  const r = await store.create(config);
  while (store.get(r.id).status !== "analyzing")
    await new Promise((r) => setTimeout(r, 5));
  await store.cancel(r.id);
  await wait(store, r.id);
  assert.equal(store.get(r.id).status, "cancelled");
  assert.ok(store.get(r.id).jobs.every((j) => j.status === "cancelled"));
});
test("HTTP launch, detail, exports and local mutation boundary", async (t) => {
  const store = await setup(t, {
    scan: async () => ({ procurements: [doc("a")], errors: [] }),
    analyze: async () => ({
      positions: [
        {
          number: 1,
          route: "named-product",
          identity: { matches: [], unresolved: [] },
        },
      ],
    }),
  });
  const server = createInspectorServer({ runStore: store });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((r) => server.close(r)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (path, body, origin = base) =>
    fetch(base + path, {
      method: "POST",
      headers: { "content-type": "application/json", origin },
      body: JSON.stringify(body),
    });
  assert.equal(
    (await post("/api/runs", config, "https://evil.invalid")).status,
    403,
  );
  assert.equal(
    (
      await post("/api/runs", {
        ...config,
        listingUrl: "http://127.0.0.1/private",
      })
    ).status,
    400,
  );
  const response = await post("/api/runs", config);
  assert.equal(response.status, 202);
  const r = await response.json();
  await wait(store, r.id);
  const detail = await (
    await fetch(base + `/api/runs/${r.id}/jobs/${store.get(r.id).jobs[0].id}`)
  ).json();
  assert.equal(detail.result.positions.length, 1);
  const json = await (
    await fetch(base + `/api/runs/${r.id}/export?format=json`)
  ).json();
  assert.equal(json.jobs.length, 1);
  const xlsx = await fetch(base + `/api/runs/${r.id}/export?format=xlsx`);
  assert.equal(xlsx.status, 200);
  const xlsxBuf = Buffer.from(await xlsx.arrayBuffer());
  assert.equal(xlsxBuf.subarray(0, 2).toString(), "PK");
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(xlsxBuf);
  assert.ok(wb.getWorksheet("Закупки"));
  assert.ok(wb.getWorksheet("Позиции"));
  assert.ok(wb.getWorksheet("Основания"));

  const jobId = store.get(r.id).jobs[0].id;
  const missingOfferPdf = await fetch(
    base + `/api/runs/${r.id}/jobs/${jobId}/quotation.pdf`,
  );
  assert.equal(missingOfferPdf.status, 409);
  assert.equal(
    (await fetch(base + `/api/runs/${r.id}/jobs/nonexistent/quotation.pdf`))
      .status,
    404,
  );
  assert.equal((await fetch(base + "/api/runs/../../.env")).status, 404);
});

test("GET /api/runs/:id/jobs/:jobId/quotation.pdf streams PDF when offer has lines and 409 when empty", async (t) => {
  const procurementId = "a";
  const product = {
    id: "softline:287015:SKU-1",
    sku: "SKU-1",
    name: "ALD Pro",
    url: "https://store.softline.ru/astralinux/ald-pro/",
    category: "software",
    licenseKind: "new",
    unit: "шт",
    packSize: 1,
    priceKopecks: 12148000,
    vatRate: 20,
    observedAt: "2026-11-27T00:00:00.000Z",
    provenance: "live",
    features: [],
  };
  const store = await setup(t, {
    scan: async () => ({
      procurements: [
        {
          ...doc(procurementId),
          customer: "ООО Заказчик",
          observedAt: "2026-11-27T00:00:00.000Z",
          items: [{ id: "item-1", name: "ALD Pro", quantity: 2, unit: "шт", requirements: [] }],
        },
      ],
      errors: [],
    }),
    analyze: async () => ({
      positions: [
        {
          number: 1,
          route: "named-product",
          identity: { matches: [{ id: "softline:287015", name: "ALD Pro" }], unresolved: [] },
        },
      ],
      eligibility: { kind: "needs-review", reasons: ["Упрощённая подача КП: неизвестно"] },
      offer: {
        procurementId,
        status: "needs-review",
        lines: [
          {
            itemId: "item-1",
            product,
            packs: 2,
            quantity: 2,
            totalKopecks: 24296000,
            reasons: [],
          },
        ],
        totalKopecks: 24296000,
        reasons: ["Условия оплаты неизвестны"],
      },
    }),
  });
  const server = createInspectorServer({ runStore: store });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((r) => server.close(r)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const res = await fetch(base + "/api/runs", {
    method: "POST",
    headers: { "content-type": "application/json", origin: base },
    body: JSON.stringify(config),
  });
  const r = await res.json();
  await wait(store, r.id);
  const jobId = store.get(r.id).jobs[0].id;
  const pdfRes = await fetch(
    base + `/api/runs/${r.id}/jobs/${jobId}/quotation.pdf`,
  );
  assert.equal(pdfRes.status, 200);
  assert.equal(pdfRes.headers.get("content-type"), "application/pdf");
  assert.match(
    pdfRes.headers.get("content-disposition") ?? "",
    new RegExp(`attachment; filename="kp-${jobId}\\.pdf"`),
  );
  const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
  assert.equal(pdfBuf.subarray(0, 5).toString(), "%PDF-");
});
