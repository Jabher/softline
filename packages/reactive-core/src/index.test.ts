import assert from "node:assert/strict";
import test from "node:test";
import { Engine, MemoryStore, type JsonValue } from "./index.js";

test("empty select tracks later inserts and deletes", async () => {
  const engine = new Engine(new MemoryStore());
  engine.computed("keys", ctx => ctx.select("items").map(row => row.key));
  await engine.observe("keys", null);
  assert.deepEqual(await engine.outcome("keys", null), { status: "ready", value: [] });
  await engine.put("items", "a", 1);
  assert.deepEqual(await engine.outcome("keys", null), { status: "ready", value: ["a"] });
  await engine.remove("items", "a");
  assert.deepEqual(await engine.outcome("keys", null), { status: "ready", value: [] });
});

test("resource blocks parent, publishes null, and survives restart", async () => {
  const store = new MemoryStore();
  let calls = 0;
  const register = (engine: Engine) => {
    engine.resource("fetch", {
      prepare: (ctx, args) => [args, ctx.get("request", "version") ?? null],
      perform: async () => { calls++; return null; },
    });
    engine.computed("view", ctx => ctx.read("fetch", "same"));
  };
  const first = new Engine(store);
  register(first);
  await first.observe("view", null);
  assert.equal((await first.outcome("view", null)).status, "blocked");
  assert.equal(await first.drain("one"), 1);
  assert.deepEqual(await first.outcome("view", null), { status: "ready", value: null });
  const restarted = new Engine(store);
  register(restarted);
  assert.equal(await restarted.drain("two"), 0);
  assert.deepEqual(await restarted.outcome("view", null), { status: "ready", value: null });
  assert.equal(calls, 1);
});

test("late resource completion cannot publish across fact mutation", async () => {
  const engine = new Engine(new MemoryStore());
  let resolveFirst: ((value: JsonValue) => void) | undefined;
  let started: (() => void) | undefined;
  const startedPromise = new Promise<void>(resolve => { started = resolve; });
  engine.resource("remote", {
    prepare: ctx => ctx.get("source", "id") ?? null,
    perform: input => {
      if (input !== "old") return Promise.resolve(input);
      started?.();
      return new Promise<JsonValue>(resolve => { resolveFirst = resolve; });
    },
  });
  await engine.put("source", "id", "old");
  await engine.observe("remote", null);
  const running = engine.runOnce("worker-a");
  await startedPromise;
  await engine.put("source", "id", "new");
  resolveFirst?.("old-response");
  await running;
  assert.notDeepEqual(await engine.outcome("remote", null), { status: "ready", value: "old-response" });
  assert.equal(await engine.drain("worker-b"), 1);
  assert.deepEqual(await engine.outcome("remote", null), { status: "ready", value: "new" });
});

test("effect intent is frozen and does not resend when facts change", async () => {
  const engine = new Engine(new MemoryStore());
  const sent: JsonValue[] = [];
  engine.effect("send", {
    prepare: ctx => ({ recipient: "file-outbox", payload: ctx.get("letter", "body") ?? null }),
    perform: async input => { sent.push(input); return { accepted: true }; },
  });
  await engine.put("letter", "body", "first");
  await engine.observe("send", "intent-1");
  assert.equal(await engine.drain("worker"), 1);
  await engine.put("letter", "body", "second");
  assert.equal(await engine.drain("worker"), 0);
  assert.deepEqual(sent, [{ recipient: "file-outbox", payload: "first" }]);
  assert.deepEqual(await engine.outcome("send", "intent-1"), { status: "ready", value: { accepted: true } });
});

test("independent workers publish despite unrelated changes", async () => {
  const engine = new Engine(new MemoryStore());
  let releaseA: ((value: JsonValue) => void) | undefined;
  let releaseB: ((value: JsonValue) => void) | undefined;
  let startedA: (() => void) | undefined;
  let startedB: (() => void) | undefined;
  const waitA = new Promise<void>(resolve => { startedA = resolve; });
  const waitB = new Promise<void>(resolve => { startedB = resolve; });
  engine.resource("a", {
    prepare: ctx => ctx.get("a_facts", "key") ?? null,
    perform: () => { startedA?.(); return new Promise<JsonValue>(resolve => { releaseA = resolve; }); },
  });
  engine.resource("b", {
    prepare: ctx => ctx.get("b_facts", "key") ?? null,
    perform: () => { startedB?.(); return new Promise<JsonValue>(resolve => { releaseB = resolve; }); },
  });
  await engine.put("a_facts", "key", "a1");
  await engine.put("b_facts", "key", "b1");
  await engine.observe("a", null);
  await engine.observe("b", null);
  const runningA = engine.runOnce("a-worker");
  await waitA;
  const runningB = engine.runOnce("b-worker");
  await waitB;
  await engine.put("unrelated", "key", 1);
  releaseA?.("a-result");
  releaseB?.("b-result");
  await Promise.all([runningA, runningB]);
  assert.deepEqual(await engine.outcome("a", null), { status: "ready", value: "a-result" });
  assert.deepEqual(await engine.outcome("b", null), { status: "ready", value: "b-result" });
});

test("insertIfAbsent freezes conflicting payload and version reruns resource", async () => {
  const store = new MemoryStore();
  const a = new Engine(store);
  const b = new Engine(store);
  assert.equal(await a.insertIfAbsent("requests", "one", { x: 1 }), true);
  assert.equal(await b.insertIfAbsent("requests", "one", { x: 1 }), false);
  await assert.rejects(b.insertIfAbsent("requests", "one", { x: 2 }), /Conflicting fact/);
  a.resource("versioned", { prepare: ctx => ctx.get("requests", "one") ?? null, perform: async () => 1 });
  await a.observe("versioned", null);
  assert.equal(await a.drain("a"), 1);
  b.resource("versioned", { version: 2, prepare: ctx => ctx.get("requests", "one") ?? null, perform: async () => 2 });
  assert.equal(await b.drain("b"), 1);
  assert.deepEqual(await b.outcome("versioned", null), { status: "ready", value: 2 });
});

test("expired lease fences late worker publication", async () => {
  const engine = new Engine(new MemoryStore(), 1);
  let releaseOld: ((value: JsonValue) => void) | undefined;
  let started: (() => void) | undefined;
  const waitStarted = new Promise<void>(resolve => { started = resolve; });
  let attempts = 0;
  engine.resource("leased", {
    prepare: () => "same-input",
    perform: () => {
      attempts++;
      if (attempts === 1) {
        started?.();
        return new Promise<JsonValue>(resolve => { releaseOld = resolve; });
      }
      return Promise.resolve("new-worker");
    },
  });
  await engine.observe("leased", null);
  const oldWorker = engine.runOnce("old");
  await waitStarted;
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(await engine.runOnce("new"), true);
  releaseOld?.("late-old-worker");
  await oldWorker;
  assert.deepEqual(await engine.outcome("leased", null), { status: "ready", value: "new-worker" });
});

test("heartbeat prevents stealing a long-running resource", async () => {
  const store = new MemoryStore();
  const first = new Engine(store, 90);
  const second = new Engine(store, 90);
  let release: ((value: JsonValue) => void) | undefined;
  let started: (() => void) | undefined;
  const waitStarted = new Promise<void>(resolve => { started = resolve; });
  first.resource("slow", {
    prepare: () => "fixed-input",
    perform: () => {
      started?.();
      return new Promise<JsonValue>(resolve => { release = resolve; });
    },
  });
  second.resource("slow", { prepare: () => "fixed-input", perform: async () => "stolen" });
  await first.observe("slow", null);
  const running = first.runOnce("first");
  await waitStarted;
  await new Promise(resolve => setTimeout(resolve, 260));
  assert.equal(await second.runOnce("second"), false);
  release?.("done");
  await running;
  assert.deepEqual(await second.outcome("slow", null), { status: "ready", value: "done" });
});
