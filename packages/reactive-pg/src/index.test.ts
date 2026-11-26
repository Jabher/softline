import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import pg from "pg";
import { Engine } from "@forge/reactive-core";
import { PgStore } from "./index.js";

test("PostgreSQL CAS, restart and invalidation", { skip: !process.env.DATABASE_URL }, async () => {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const table = `forge_reactive_test_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
  const store = new PgStore(pool, table);
  try {
    await store.migrate();
    const a = new Engine(store);
    a.resource("list", {
      prepare: ctx => ctx.select("rows").map(row => row.value),
      perform: async input => input,
    });
    await a.observe("list", null);
    assert.equal(await a.drain("worker-a"), 1);
    assert.deepEqual(await a.outcome("list", null), { status: "ready", value: [] });

    const b = new Engine(new PgStore(pool, table));
    b.resource("list", {
      prepare: ctx => ctx.select("rows").map(row => row.value),
      perform: async input => input,
    });
    await Promise.all([a.put("rows", "one", 1), b.put("rows", "two", 2)]);
    assert.equal(await b.drain("worker-b"), 1);
    assert.deepEqual(await a.outcome("list", null), { status: "ready", value: [1, 2] });

    const snapshot = await store.read();
    assert.equal(await store.compareAndSwap(snapshot.revision - 1, { ...snapshot, revision: snapshot.revision }), false);
  } finally {
    await pool.query(`DROP TABLE IF EXISTS ${table}`);
    await pool.end();
  }
});

test("JSONB key order does not invalidate computed object and resource chain", { skip: !process.env.DATABASE_URL }, async () => {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const table = `forge_reactive_test_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
  try {
    const store = new PgStore(pool, table);
    await store.migrate();
    const register = (engine: Engine) => {
      engine.computed("object", () => ({ z: "last", a: "first", nested: { y: 2, x: 1 } }));
      engine.resource("derived", {
        prepare: ctx => ctx.read("object", null),
        perform: async input => input,
      });
      engine.computed("root", ctx => ctx.read("derived", null));
    };
    const first = new Engine(store);
    register(first);
    await first.observe("root", null);
    assert.equal(await first.drain("first", 5), 1);
    assert.equal((await first.outcome("root", null)).status, "ready");
    const restarted = new Engine(new PgStore(pool, table));
    register(restarted);
    assert.equal(await restarted.drain("restarted", 5), 0);
    assert.equal((await restarted.outcome("root", null)).status, "ready");
  } finally {
    await pool.query(`DROP TABLE IF EXISTS ${table}`);
    await pool.end();
  }
});

test("PostgreSQL heartbeat holds a lease past its initial expiry", { skip: !process.env.DATABASE_URL }, async () => {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const table = `forge_reactive_test_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
  try {
    const store = new PgStore(pool, table);
    await store.migrate();
    const first = new Engine(store, 90);
    const second = new Engine(new PgStore(pool, table), 90);
    let release: ((value: string) => void) | undefined;
    let started: (() => void) | undefined;
    const waitStarted = new Promise<void>(resolve => { started = resolve; });
    first.resource("slow", {
      prepare: () => "fixed-input",
      perform: () => { started?.(); return new Promise<string>(resolve => { release = resolve; }); },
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
  } finally {
    await pool.query(`DROP TABLE IF EXISTS ${table}`);
    await pool.end();
  }
});
