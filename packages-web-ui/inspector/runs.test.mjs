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
    scan: async () => ({
      procurements: [
        {
          ...doc("a"),
          features: [
            { featureId: "fixed.title", status: "known", value: "T", evidence: [] },
            { featureId: "items.source-context", status: "known", value: "ctx", evidence: [] },
            { featureId: "procedure.method", status: "known", value: "Запрос цен", evidence: [] },
          ],
        },
      ],
      errors: [],
    }),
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
  const sourcesResp = await fetch(base + "/api/sources");
  assert.equal(sourcesResp.status, 200);
  const sourcesPayload = await sourcesResp.json();
  assert.ok(Array.isArray(sourcesPayload.sources));
  assert.ok(sourcesPayload.sources.filter((s) => s.status === "active").length >= 8);
  assert.ok(sourcesPayload.sources.some((s) => s.id === "rts" && s.status === "antibot"));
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
  assert.ok(detail.effective.statusSummary?.label);
  assert.ok(detail.effective.softwareSummary?.tone);
  const overviewResp = await (await fetch(base + `/api/runs/${r.id}`)).json();
  assert.ok(overviewResp.jobs[0].statusSummary?.label);
  assert.ok(overviewResp.jobs[0].softwareSummary?.tone);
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
  const mainWs = wb.getWorksheet("Закупки");
  assert.ok(mainWs);
  assert.ok(wb.getWorksheet("Позиции"));
  assert.ok(wb.getWorksheet("Основания"));
  const headers = mainWs.getRow(5).values.filter(Boolean).map(String);
  assert.ok(headers.includes("Способ закупки"));
  assert.ok(!headers.some((h) => /fixed\.title|items\.source-context/i.test(h)));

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
  const sourcesResp = await fetch(base + "/api/sources");
  assert.equal(sourcesResp.status, 200);
  const sourcesPayload = await sourcesResp.json();
  assert.ok(Array.isArray(sourcesPayload.sources));
  assert.ok(sourcesPayload.sources.filter((s) => s.status === "active").length >= 8);
  assert.ok(sourcesPayload.sources.some((s) => s.id === "rts" && s.status === "antibot"));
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

  const inlineRes = await fetch(
    base + `/api/runs/${r.id}/jobs/${jobId}/quotation.pdf?inline=1`,
  );
  assert.equal(inlineRes.status, 200);
  assert.match(inlineRes.headers.get("content-disposition") ?? "", /^inline;/);
});

test("manager overrides, margin calculation, overview business fields, PDF update and mail delivery", async (t) => {
  const prevMailMode = process.env.MAIL_MODE;
  process.env.MAIL_MODE = "file";
  t.after(() => {
    if (prevMailMode === undefined) delete process.env.MAIL_MODE;
    else process.env.MAIL_MODE = prevMailMode;
  });

  const store = await setup(t, {
    scan: async () => ({
      procurements: [
        {
          ...doc("deal-1"),
          customer: "ООО Ромашка",
          amountKopecks: 50_000_000,
          currency: "RUB",
          deadline: new Date(Date.now() + 3600_000).toISOString(),
          payment: "Предоплата 100%",
          delivery: "3 рабочих дня",
          quoteValidUntil: "2026-12-31",
          items: [{ id: "item-1", name: "Astra Linux", quantity: 10, unit: "шт", requirements: [] }],
        },
      ],
      errors: [],
    }),
    analyze: async () => ({
      positions: [
        {
          number: 1,
          route: "named-product",
          identity: { matches: [], unresolved: [] },
        },
      ],
      eligibility: { kind: "eligible", reasons: [] },
      offer: {
        procurementId: "deal-1",
        status: "unmatched",
        lines: [],
        totalKopecks: null,
        reasons: ["Подходящие позиции не подобраны"],
      },
    }),
  });

  const server = createInspectorServer({ runStore: store });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((r) => server.close(r)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const sourcesResp = await fetch(base + "/api/sources");
  assert.equal(sourcesResp.status, 200);
  const sourcesPayload = await sourcesResp.json();
  assert.ok(Array.isArray(sourcesPayload.sources));
  assert.ok(sourcesPayload.sources.filter((s) => s.status === "active").length >= 8);
  assert.ok(sourcesPayload.sources.some((s) => s.id === "rts" && s.status === "antibot"));

  const created = await (
    await fetch(base + "/api/runs", {
      method: "POST",
      headers: { "content-type": "application/json", origin: base },
      body: JSON.stringify(config),
    })
  ).json();
  await wait(store, created.id);

  const overviewBefore = await (await fetch(base + `/api/runs/${created.id}`)).json();
  const jobSummary = overviewBefore.jobs[0];
  assert.equal(jobSummary.eligibilityKind, "eligible");
  assert.ok(jobSummary.riskFlags.includes("urgent"));
  assert.equal(overviewBefore.businessCounts.urgent, 1);

  const jobId = jobSummary.id;
  // Unmatched initially -> PDF 409
  assert.equal(
    (await fetch(base + `/api/runs/${created.id}/jobs/${jobId}/quotation.pdf`)).status,
    409,
  );
  // Foreign origin rejected on manager PATCH
  assert.equal(
    (
      await fetch(base + `/api/runs/${created.id}/jobs/${jobId}/manager`, {
        method: "PATCH",
        headers: { "content-type": "application/json", origin: "https://evil.invalid" },
        body: JSON.stringify({ discountPercent: 10 }),
      })
    ).status,
    403,
  );

  // Manager fills manual KP line (empty SKU stays empty, no POS fallback) + conditions -> ready PDF
  const patchRes = await fetch(base + `/api/runs/${created.id}/jobs/${jobId}/manager`, {
    method: "PATCH",
    headers: { "content-type": "application/json", origin: base },
    body: JSON.stringify({
      customer: "ООО Ромашка ИТ",
      payment: "Предоплата 100%",
      delivery: "3 рабочих дня",
      quoteValidUntil: "2026-12-31",
      discountPercent: 20,
      lines: [
        {
          itemId: "item-1",
          sku: "",
          name: "Astra Linux Special Edition",
          unit: "шт",
          packSize: 1,
          packs: 10,
          quantity: 10,
          listPriceKopecks: 4_000_000,
          sellPriceKopecks: 4_000_000,
          vatRate: 0,
          taxTreatment: "vat-0",
          taxBasis: "included",
        },
      ],
    }),
  });
  assert.equal(patchRes.status, 200);
  const patched = await patchRes.json();
  assert.equal(patched.job.effective.offer.lines[0].product.sku, "");
  assert.equal(patched.job.effective.procurement.customer, "ООО Ромашка ИТ");
  assert.equal(patched.job.effective.offer.totalKopecks, 40_000_000);
  assert.equal(patched.job.effective.margin.costKopecks, 32_000_000);
  assert.equal(patched.job.effective.margin.profitKopecks, 8_000_000);
  assert.equal(patched.job.effective.margin.marginPercent, 20);
  assert.equal(patched.job.effective.readiness.status, "ready");
  assert.equal(patched.overview.jobs[0].managerEdited, true);
  assert.equal(patched.overview.jobs[0].eligibilityKind, "eligible");

  // Reload from disk to confirm persistence
  const reloaded = await new RunStore(store.directory, {
    snapshot,
    checkKeys: false,
  }).init();
  assert.equal(reloaded.get(created.id).jobs[0].manager.customer, "ООО Ромашка ИТ");
  assert.equal(reloaded.get(created.id).jobs[0].manager.discountPercent, 20);

  // Now PDF succeeds with manager's manual line
  const pdfRes = await fetch(
    base + `/api/runs/${created.id}/jobs/${jobId}/quotation.pdf`,
  );
  assert.equal(pdfRes.status, 200);
  const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
  assert.equal(pdfBuf.subarray(0, 5).toString(), "%PDF-");

  // Mail digest and single job KP in file mode
  const digestMailRes = await fetch(base + `/api/runs/${created.id}/mail`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: base },
    body: JSON.stringify({ to: "sales@softline.local" }),
  });
  assert.equal(digestMailRes.status, 200);
  const digestMail = await digestMailRes.json();
  assert.equal(digestMail.receipt.status, "filed");
  assert.match(digestMail.text, new RegExp(`/searches/${created.id}`));
  const digestEml = await readFile(digestMail.receipt.location, "utf8");
  assert.match(digestEml, /sales@softline\.local/);

  const jobMailRes = await fetch(
    base + `/api/runs/${created.id}/jobs/${jobId}/mail`,
    {
      method: "POST",
      headers: { "content-type": "application/json", origin: base },
      body: JSON.stringify({ to: "sales@softline.local" }),
    },
  );
  assert.equal(jobMailRes.status, 200);
  const jobMail = await jobMailRes.json();
  assert.equal(jobMail.receipt.status, "filed");
  assert.match(
    jobMail.text,
    new RegExp(`/searches/${created.id}/deals/${jobId}/kp`),
  );
  assert.match(jobMail.text, /Расчётная маржа:/);
});
