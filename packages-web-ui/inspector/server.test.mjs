import test from "node:test";
import assert from "node:assert/strict";
import { request } from "node:http";
import { once } from "node:events";
import { createInspectorServer } from "./server.mjs";
import { RunStore, computeEffectiveDeal } from "./runs.mjs";

test("inspector serves bounded read-only artifacts without arbitrary filesystem access", async (t) => {
  const server = createInspectorServer({runStore:{list:()=>[]}});
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const overview = await fetch(base + "/api/overview");
  assert.equal(overview.status, 200);
  const data = await overview.json();
  assert.equal(data.models.length, 2);
  assert.ok(Array.isArray(data.documents));
  for (const path of [
    "/.env",
    "/../../.env",
    "/server.mjs",
    "/assets/../../.env",
    "/assets/missing.js",
    "/api/document?model=../../.env",
  ]) {
    const response = await fetch(base + path);
    assert.ok([400, 404].includes(response.status));
  }
  assert.equal(
    (await fetch(base + "/api/overview", { method: "POST" })).status,
    405,
  );
  assert.equal(
    (
      await fetch(base + "/api/overview", {
        headers: { origin: "https://example.org" },
      })
    ).status,
    403,
  );
  const foreignHost = await new Promise((resolve, reject) => {
    const req = request(
      base + "/api/overview",
      { headers: { host: "example.org" } },
      (res) => {
        res.resume();
        resolve(res.statusCode);
      },
    );
    req.on("error", reject);
    req.end();
  });
  assert.equal(foreignHost, 403);
  if (data.documents.length) {
    const detail = await (
      await fetch(
        base +
          "/api/document?" +
          new URLSearchParams({
            model: data.models[0].id,
            id: data.documents[0].id,
          }),
      )
    ).json();
    assert.ok(detail.calls.length <= 40);
    assert.equal(detail.document.id, data.documents[0].id);
    assert.ok(
      detail.calls.every(
        (c) => c.request.context.text === undefined && c.response === undefined,
      ),
    );
  }
  const page = await fetch(base);
  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-type") ?? "", /text\/html/);
  assert.match(
    page.headers.get("content-security-policy"),
    /frame-ancestors 'none'/,
  );
  for (const spaPath of [
    "/searches/demo-run",
    "/searches/demo-run/deals/deal-1/kp",
  ]) {
    const res = await fetch(base + spaPath);
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type") ?? "", /text\/html/);
  }
});

test("reverse-proxy HTTPS domain allowlist supports X-Forwarded-Proto and https Origin while keeping foreign origins blocked", async (t) => {
  const store = {
    list: () => [],
    get: () => {
      throw Error("missing");
    },
    create: async () => ({ id: "r1", jobs: [] }),
    cancel: async () => ({ id: "r1", jobs: [] }),
    retry: async () => ({ id: "r1", jobs: [] }),
  };
  const server = createInspectorServer({
    runStore: store,
    allowedHosts: ["softline.example.ru"],
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const port = server.address().port;

  const health = await new Promise((resolve, reject) => {
    const req = request(
      `http://127.0.0.1:${port}/healthz`,
      { headers: { host: "softline.example.ru", "x-forwarded-proto": "https" } },
      (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (c) => (body += c));
        res.on("end", () => resolve({ status: res.statusCode, body: JSON.parse(body) }));
      },
    );
    req.on("error", reject);
    req.end();
  });
  assert.equal(health.status, 200);
  assert.equal(health.body.ok, true);

  const httpsPostOk = await new Promise((resolve, reject) => {
    const req = request(
      `http://127.0.0.1:${port}/api/runs`,
      {
        method: "POST",
        headers: {
          host: "softline.example.ru",
          origin: "https://softline.example.ru",
          "x-forwarded-proto": "https",
          "content-type": "application/json",
        },
      },
      (res) => {
        res.resume();
        resolve(res.statusCode);
      },
    );
    req.on("error", reject);
    req.end(JSON.stringify({}));
  });
  assert.equal(httpsPostOk, 202);

  const evilOriginDenied = await new Promise((resolve, reject) => {
    const req = request(
      `http://127.0.0.1:${port}/api/runs`,
      {
        method: "POST",
        headers: {
          host: "softline.example.ru",
          origin: "https://evil.invalid",
          "x-forwarded-proto": "https",
          "content-type": "application/json",
        },
      },
      (res) => {
        res.resume();
        resolve(res.statusCode);
      },
    );
    req.on("error", reject);
    req.end(JSON.stringify({}));
  });
  assert.equal(evilOriginDenied, 403);
});

test("computeEffectiveDeal & RunStore.overview handle expired deadlines and manual draft lines without inflating metrics", () => {
  const now = new Date("2026-11-27T12:00:00Z");

  // 1. Expired deadline turns previously active/needs-review deal into rejected "Срок истёк" & closed status
  const expiredNeedsReview = computeEffectiveDeal(
    {
      id: "j-exp",
      procurementId: "1",
      status: "done",
      document: { status: "open", deadline: "2026-11-26T10:00:00Z", items: [] },
      result: {
        procurementProjection: { status: "open", deadline: "2026-11-26T10:00:00Z" },
        eligibility: { kind: "needs-review", reasons: ["Только МСП: неизвестно"] },
        positions: [],
      },
    },
    { createdAt: "2026-11-25T10:00:00Z" },
    now,
  );
  assert.equal(expiredNeedsReview.procurement.status, "closed");
  assert.equal(expiredNeedsReview.eligibility.kind, "rejected");
  assert.equal(expiredNeedsReview.statusSummary.label, "Срок истёк");
  assert.ok(expiredNeedsReview.riskFlags.includes("expired"));

  // 2. Already-rejected auction keeps its primary rejection reason when deadline also expires
  const expiredAuction = computeEffectiveDeal(
    {
      id: "j-auc",
      procurementId: "2",
      status: "done",
      document: {
        status: "open",
        deadline: "2026-11-26T10:00:00Z",
        features: [{ featureId: "procedure.method", status: "known", value: "ЭЛЕКТРОННЫЙ АУКЦИОН" }],
      },
      result: {
        procurementProjection: { status: "open", deadline: "2026-11-26T10:00:00Z" },
        eligibility: { kind: "rejected", reasons: ["Упрощённая подача КП: критерий не выполнен"] },
        positions: [],
      },
    },
    { createdAt: "2026-11-25T10:00:00Z" },
    now,
  );
  assert.equal(expiredAuction.procurement.status, "closed");
  assert.equal(expiredAuction.statusSummary.label, "Не упрощённое КП");
  assert.equal(expiredAuction.statusSummary.detail, "Электронный аукцион");

  // 3. Unpriced manual draft lines on a needs-review deal without catalog matches do NOT inflate inWork / offerReady
  const store = new RunStore("/tmp/softline-forge-unused-dir");
  const run = {
    id: "r-metrics",
    createdAt: "2026-11-27T10:00:00Z",
    status: "completed",
    config: { sourceId: "b2b-center", listingUrl: "https://example.invalid", maxLinks: 5, maxPages: 1, model: "m" },
    jobs: [
      {
        id: "j-manual-unpriced",
        procurementId: "10",
        title: "КонсультантПлюс",
        status: "done",
        document: { status: "open", deadline: "2099-12-01T10:00:00Z", items: [] },
        result: {
          procurementProjection: { status: "open", deadline: "2099-12-01T10:00:00Z" },
          eligibility: { kind: "needs-review", reasons: ["Только МСП: неизвестно"] },
          positions: [{ number: 1, route: "named-product", status: "needs-review", identity: { name: { value: "КонсультантПлюс" }, matches: [] } }],
          offer: null,
        },
        manager: {
          lines: [{ itemId: "pos-1", name: "КонсультантПлюс", sku: "", packs: 1, packSize: 1, quantity: 1, sellPriceKopecks: null }],
        },
      },
      {
        id: "j-manual-priced",
        procurementId: "11",
        title: "Kaspersky Priced Manually",
        status: "done",
        document: { status: "open", deadline: "2099-12-01T10:00:00Z", items: [] },
        result: {
          procurementProjection: { status: "open", deadline: "2099-12-01T10:00:00Z" },
          eligibility: { kind: "needs-review", reasons: ["Только МСП: неизвестно"] },
          positions: [],
          offer: null,
        },
        manager: {
          lines: [{ itemId: "pos-1", name: "Kaspersky", sku: "KL-1", packs: 1, packSize: 1, quantity: 1, sellPriceKopecks: 150000 }],
        },
      },
    ],
  };

  const ov = store.overview(run);
  assert.equal(ov.jobs[0].offerLinesCount, 1);
  assert.equal(ov.jobs[0].catalogLinesCount, 0);
  assert.equal(ov.jobs[0].offerTotalKopecks, null);
  assert.equal(ov.jobs[1].offerTotalKopecks, 150000);
  assert.equal(ov.businessCounts.needsReview, 2);
  assert.equal(ov.businessCounts.offerReady, 1);
  assert.equal(ov.businessCounts.inWork, 1);
});
