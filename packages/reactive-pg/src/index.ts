import type { Pool } from "pg";
import { emptyState, stateSchema, type State, type StateStore } from "@forge/reactive-core";

/** The single JSONB row is the MVP serialization point. CAS prevents lost writes. */
export class PgStore implements StateStore {
  constructor(private readonly pool: Pool, private readonly table = "forge_reactive_state") {
    if (!/^[a-z][a-z0-9_]*$/.test(table)) throw new Error("Invalid reactive table name");
  }

  async migrate(): Promise<void> {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS ${this.table} (
        singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
        revision bigint NOT NULL,
        state jsonb NOT NULL
      )
    `);
    const initial = emptyState();
    await this.pool.query(
      `INSERT INTO ${this.table} (singleton, revision, state) VALUES (true, 0, $1::jsonb) ON CONFLICT (singleton) DO NOTHING`,
      [JSON.stringify(initial)],
    );
  }

  async read(): Promise<State> {
    const result = await this.pool.query<{ state: unknown }>(`SELECT state FROM ${this.table} WHERE singleton = true`);
    const row = result.rows[0];
    if (!row) throw new Error("Reactive state is missing; run PgStore.migrate() first");
    return stateSchema.parse(row.state);
  }

  async compareAndSwap(expectedRevision: number, next: State): Promise<boolean> {
    if (next.revision !== expectedRevision + 1) throw new Error("Invalid revision");
    const result = await this.pool.query(
      `WITH updated AS (
         UPDATE ${this.table} SET revision = $2, state = $3::jsonb
         WHERE singleton = true AND revision = $1 RETURNING revision
       ) SELECT pg_notify('forge_reactive_changed', revision::text) FROM updated`,
      [expectedRevision, next.revision, JSON.stringify(stateSchema.parse(next))],
    );
    return result.rowCount === 1;
  }
}
