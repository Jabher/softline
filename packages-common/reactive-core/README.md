# Reactive runtime MVP

Register the same node definitions in each worker process. A node is identified by its name and JSON arguments. Keep arguments stable: for an effect they are the semantic delivery key.

```ts
import { Engine } from "@forge/reactive-core";
import { PgStore } from "@forge/reactive-pg";
import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const store = new PgStore(pool);
await store.migrate();
const engine = new Engine(store);

engine.resource("document", {
  version: 1,
  prepare: (ctx, id) => ({ id, url: ctx.get("document_urls", String(id)) ?? null }),
  perform: async input => fetchDocument(input),
});
engine.computed("view", (ctx, id) => ctx.read("document", id));

await engine.observe("view", "document-123");
await engine.drain("worker-1");
const outcome = await engine.outcome("view", "document-123");
```

`ctx.get` tracks a present or absent fact key. `ctx.select` returns all rows sorted by key and tracks the table, including an empty table. `ctx.read` blocks until a child is ready; `ctx.inspect` exposes its outcome and tracks its version. Computed functions and resource/effect `prepare` functions are synchronous and should be pure. `perform` receives only the prepared JSON input and runs outside PostgreSQL transactions.

`put`, `remove`, and `insertIfAbsent` commit facts atomically through a compare-and-swap. `insertIfAbsent` returns `false` for an identical existing value and throws for a conflicting value. Node output can be `null`; readiness is represented by the status, not truthiness. Bump a node's definition version when its prepared input semantics change.

A worker claims a short lease and renews it while `perform` is running, provided its token and tracked read proofs still match. It publishes only with that same token and proof. An expired resource lease can be retried. An expired effect lease, or an effect whose inputs changed while I/O was in flight, becomes `failed` with an unknown-outcome error. Effects freeze their first successfully prepared input and do not resend for changed facts under the same node key. The external transport must use the stable intent key for idempotency where supported; this runtime cannot guarantee exactly-once delivery after an uncertain network result.

`PgStore` currently stores the graph and facts in one JSONB row. This gives simple durable CAS and restart recovery, but serializes all writes and rewrites the row on each update. It is suited to the MVP workload and should be split into indexed fact/node/dependency tables before high-volume ingestion. The PostgreSQL integration test runs when `DATABASE_URL` is set; otherwise it skips.
