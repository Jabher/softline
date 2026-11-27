import assert from "node:assert/strict";
import test from "node:test";
import { Engine, MemoryStore } from "@forge/reactive-core";
import { demoDataset } from "@forge/data";
import { type ReportRequest } from "@forge/pipeline";
import { ensureMorningRelease } from "./morning.js";

test("concurrent morning workers activate the same frozen request", async () => {
  const store = new MemoryStore();
  const a = new Engine(store);
  const b = new Engine(store);
  for (const engine of [a, b]) engine.computed("request-snapshot", (ctx, id) => ctx.get("report_requests", String(id)) ?? null);
  const id = "morning-2026-11-26";
  const dataset = demoDataset(new Date("2026-11-26T05:00:00.000Z"));
  const build = (createdAt: string): ReportRequest => ({ id, createdAt, to: "manager@example.invalid", ...dataset });
  const activated: ReportRequest[] = [];
  const activate = async (_: Engine, request: ReportRequest) => { activated.push(request); };
  const [left, right] = await Promise.all([
    ensureMorningRelease(a, id, async () => build("2026-11-26T05:00:01.000Z"), activate),
    ensureMorningRelease(b, id, async () => build("2026-11-26T05:00:02.000Z"), activate),
  ]);
  assert.deepEqual(left, right);
  assert.deepEqual(activated, [left, left]);
  const afterRestart = new Engine(store);
  afterRestart.computed("request-snapshot", (ctx, key) => ctx.get("report_requests", String(key)) ?? null);
  const resumed = await ensureMorningRelease(afterRestart, id, async () => { throw new Error("must use committed request"); }, activate);
  assert.deepEqual(resumed, left);
  assert.equal(activated.length, 3);
});

test("restart repairs a request committed before graph activation", async () => {
  const store = new MemoryStore();
  const first = new Engine(store);
  first.computed("request-snapshot", (ctx, id) => ctx.get("report_requests", String(id)) ?? null);
  const id = "morning-2026-11-27";
  const request: ReportRequest = {
    id,
    createdAt: "2026-11-27T05:00:00.000Z",
    to: "manager@example.invalid",
    ...demoDataset(new Date("2026-11-27T05:00:00.000Z")),
  };
  await assert.rejects(
    ensureMorningRelease(first, id, async () => request, async () => { throw new Error("crash during activation"); }),
    /crash during activation/,
  );
  const restarted = new Engine(store);
  restarted.computed("request-snapshot", (ctx, key) => ctx.get("report_requests", String(key)) ?? null);
  let activated = false;
  await ensureMorningRelease(restarted, id, async () => { throw new Error("must not rebuild"); }, async () => { activated = true; });
  assert.equal(activated, true);
});
