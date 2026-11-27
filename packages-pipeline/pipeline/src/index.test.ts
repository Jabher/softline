import { test } from "node:test";
import { strict as assert } from "node:assert";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Engine, MemoryStore } from "@forge/reactive-core";
import { demoDataset } from "@forge/data";
import { registerPipeline, requestReport, reportArtifact } from "./index.js";

test("full release, restart, semantic opportunity dedup, immutable IDs and unmatched gate", async () => {
  const dir = await mkdtemp(join(tmpdir(), "forge-pipeline-"));
  try {
    const store = new MemoryStore();
    const configure = () => {
      const engine = new Engine(store);
      registerPipeline(engine, {
        artifactDir: join(dir, "artifacts"),
        outboxDir: join(dir, "mail"),
      });
      return engine;
    };
    const engine = configure();
    const now = new Date("2026-11-26T08:00:00Z");
    const request = {
      id: "release-1",
      createdAt: now.toISOString(),
      to: "manager@example.invalid",
      ...demoDataset(now),
    };
    await requestReport(engine, request);
    await engine.drain("first", 100);
    assert.ok(await reportArtifact(engine, request.id));
    const sent = await engine.outcome("opportunity-email", {
      requestId: request.id,
      procurementId: "mock-p1",
    });
    assert.equal(sent.status, "ready");
    const reviewSent = await engine.outcome("opportunity-email", {
      requestId: request.id,
      procurementId: "mock-p3",
    });
    assert.equal(reviewSent.status, "ready");
    assert.notDeepEqual(reviewSent.value, { status: "skipped" });
    const rejected = await engine.outcome("opportunity-email", {
      requestId: request.id,
      procurementId: "mock-p2",
    });
    assert.deepEqual(rejected, { status: "ready", value: { status: "skipped" } });
    assert.equal(
      (await readdir(join(dir, "mail"))).filter((x) => x.endsWith(".eml"))
        .length,
      3,
    );
    const restarted = configure();
    await requestReport(restarted, request);
    await restarted.drain("restart", 100);
    assert.equal(
      (await readdir(join(dir, "mail"))).filter((x) => x.endsWith(".eml"))
        .length,
      3,
    );
    await assert.rejects(
      requestReport(restarted, { ...request, to: "other@example.invalid" }),
      /Conflicting fact/,
    );
    const later = {
      ...request,
      id: "release-2",
      createdAt: "2026-11-26T09:00:00Z",
      procurements: request.procurements.map((p) => ({
        ...p,
        observedAt: "2026-11-26T09:00:00Z",
      })),
    };
    await requestReport(restarted, later);
    await restarted.drain("later", 100);
    assert.equal(
      (await readdir(join(dir, "mail"))).filter((x) => x.endsWith(".eml"))
        .length,
      4,
      "new report, no duplicate opportunity after observation-only change",
    );
    await requestReport(restarted, {
      ...request,
      id: "release-3",
      products: [],
    });
    await restarted.drain("empty", 100);
    const unmatched = await restarted.outcome("opportunity-email", {
      requestId: "release-3",
      procurementId: "mock-p1",
    });
    assert.deepEqual(unmatched, {
      status: "ready",
      value: { status: "skipped" },
    });
    assert.equal(
      (await readdir(join(dir, "mail"))).filter((x) => x.endsWith(".eml"))
        .length,
      5,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("scan is a demand-driven resource and reveals dynamic opportunities", async () => {
  const dir = await mkdtemp(join(tmpdir(), "forge-scan-"));
  try {
    const store = new MemoryStore();
    const engine = new Engine(store);
    let scans = 0;
    const now = new Date("2026-11-26T08:00:00Z");
    registerPipeline(engine, {
      artifactDir: join(dir, "artifacts"),
      outboxDir: join(dir, "mail"),
      scan: async (config, observedAt) => {
        scans++;
        assert.deepEqual(config, { mode: "static" });
        assert.equal(observedAt, now.toISOString());
        return demoDataset(now);
      },
    });
    await requestReport(engine, {
      id: "scan-1",
      createdAt: now.toISOString(),
      to: "manager@example.invalid",
      schema: [],
      procurements: [],
      products: [],
      coverage: [],
      scan: { mode: "static" },
    });
    assert.equal(scans, 0);
    await engine.drain("scan", 100);
    assert.equal(scans, 1);
    assert.ok(await reportArtifact(engine, "scan-1"));
    assert.equal(
      (await readdir(join(dir, "mail"))).filter((x) => x.endsWith(".eml"))
        .length,
      3,
    );
    await engine.drain("again", 100);
    assert.equal(scans, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
