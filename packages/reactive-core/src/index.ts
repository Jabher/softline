import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";

export const jsonSchema = z.json();
export type JsonValue = z.infer<typeof jsonSchema>;

const outcomeSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("pending") }),
  z.object({ status: z.literal("ready"), value: jsonSchema }),
  z.object({ status: z.literal("blocked"), reason: z.string() }),
  z.object({ status: z.literal("failed"), error: z.string() }),
  z.object({ status: z.literal("stale"), previous: jsonSchema }),
]);
export type Outcome = z.infer<typeof outcomeSchema>;

const dependencySchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("get"), table: z.string(), key: z.string(), hash: z.string() }),
  z.object({ kind: z.literal("select"), table: z.string(), hash: z.string() }),
  z.object({ kind: z.literal("node"), key: z.string(), version: z.number().int().nonnegative() }),
]);
export type Dependency = z.infer<typeof dependencySchema>;

const nodeSchema = z.object({
  key: z.string(), name: z.string(), args: jsonSchema,
  outcome: outcomeSchema, version: z.number().int().nonnegative(),
  definitionVersion: z.number().int().positive(), deps: z.array(dependencySchema),
  input: jsonSchema.optional(), inputHash: z.string().optional(),
  lease: z.object({ token: z.string(), owner: z.string(), expiresAt: z.number() }).optional(),
});
export type NodeRecord = z.infer<typeof nodeSchema>;

export const stateSchema = z.object({
  revision: z.number().int().nonnegative(),
  facts: z.record(z.string(), z.record(z.string(), jsonSchema)),
  nodes: z.record(z.string(), nodeSchema),
  observations: z.array(z.string()),
});
export type State = z.infer<typeof stateSchema>;

export function emptyState(): State {
  return { revision: 0, facts: {}, nodes: {}, observations: [] };
}

export interface StateStore {
  read(): Promise<State>;
  compareAndSwap(expectedRevision: number, next: State): Promise<boolean>;
}

export class MemoryStore implements StateStore {
  private state: State = emptyState();

  async read(): Promise<State> { return structuredClone(this.state); }

  async compareAndSwap(expectedRevision: number, next: State): Promise<boolean> {
    if (this.state.revision !== expectedRevision) return false;
    if (next.revision !== expectedRevision + 1) throw new Error("Invalid revision");
    this.state = stateSchema.parse(structuredClone(next));
    return true;
  }
}

export interface ReadContext {
  get(table: string, key: string): JsonValue | undefined;
  select(table: string): { key: string; value: JsonValue }[];
  read(name: string, args: JsonValue): JsonValue;
  inspect(name: string, args: JsonValue): Outcome;
}

type Computed = { kind: "computed"; version: number; calculate: (ctx: ReadContext, args: JsonValue) => JsonValue };
type Task = { kind: "resource" | "effect"; version: number; prepare: (ctx: ReadContext, args: JsonValue) => JsonValue; perform: (input: JsonValue) => Promise<JsonValue> };
type Definition = Computed | Task;

class Blocked extends Error {}

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value !== null && typeof value === "object") {
    return `{${Object.entries(value)
      .filter(([, item]) => item !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => `${JSON.stringify(key)}:${stable(item)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "undefined";
}

function hash(value: JsonValue): string { return createHash("sha256").update(stable(value)).digest("hex"); }

export function nodeKey(name: string, args: JsonValue): string { return `${name}:${hash(args)}`; }

function same(a: unknown, b: unknown): boolean { return stable(a) === stable(b); }
function own<T>(record: Record<string, T>, key: string): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

export class Engine {
  private readonly definitions = new Map<string, Definition>();
  constructor(private readonly store: StateStore, private readonly leaseMs = 30_000) {}

  computed(name: string, calculate: Computed["calculate"], version = 1): void { this.register(name, { kind: "computed", calculate, version }); }
  resource(name: string, task: Omit<Task, "kind" | "version"> & { version?: number }): void { this.register(name, { kind: "resource", version: task.version ?? 1, ...task }); }
  effect(name: string, task: Omit<Task, "kind" | "version"> & { version?: number }): void { this.register(name, { kind: "effect", version: task.version ?? 1, ...task }); }

  private register(name: string, definition: Definition): void {
    if (this.definitions.has(name)) throw new Error(`Duplicate node definition: ${name}`);
    if (!Number.isSafeInteger(definition.version) || definition.version < 1) throw new Error("Definition version must be a positive integer");
    this.definitions.set(name, definition);
  }

  async put(table: string, key: string, value: JsonValue): Promise<void> {
    const parsed = jsonSchema.parse(value);
    await this.mutate(state => {
      const rows = own(state.facts, table) ?? {};
      const previous = own(rows, key);
      if (previous !== undefined && stable(previous) === stable(parsed)) return false;
      state.facts = { ...state.facts, [table]: { ...rows, [key]: parsed } };
      this.invalidateFact(state, table, key);
      return true;
    });
  }

  async remove(table: string, key: string): Promise<void> {
    await this.mutate(state => {
      const rows = own(state.facts, table);
      if (!rows || !Object.hasOwn(rows, key)) return false;
      const next = { ...rows };
      delete next[key];
      state.facts = { ...state.facts, [table]: next };
      this.invalidateFact(state, table, key);
      return true;
    });
  }

  async insertIfAbsent(table: string, key: string, value: JsonValue): Promise<boolean> {
    const parsed = jsonSchema.parse(value);
    for (;;) {
      const before = await this.store.read();
      const existing = own(own(before.facts, table) ?? {}, key);
      if (existing !== undefined) {
        if (stable(existing) !== stable(parsed)) throw new Error(`Conflicting fact ${table}/${key}`);
        return false;
      }
      const next = structuredClone(before);
      next.facts = { ...next.facts, [table]: { ...own(next.facts, table), [key]: parsed } };
      this.invalidateFact(next, table, key);
      next.revision++;
      if (await this.store.compareAndSwap(before.revision, next)) return true;
    }
  }

  private invalidateFact(state: State, table: string, key: string): void {
    this.invalidateNodes(state, node => node.deps.some(dep =>
      (dep.kind === "get" && dep.table === table && dep.key === key) ||
      (dep.kind === "select" && dep.table === table)));
  }

  private invalidateNodes(state: State, initial: (node: NodeRecord) => boolean): void {
    const affected = new Set(Object.values(state.nodes).filter(initial).map(node => node.key));
    for (const key of affected) {
      const node = state.nodes[key];
      if (!node) continue;
      if (node.outcome.status === "ready") node.outcome = { status: "stale", previous: node.outcome.value };
      node.version++;
      for (const dependent of Object.values(state.nodes)) {
        if (dependent.deps.some(dep => dep.kind === "node" && dep.key === key)) affected.add(dependent.key);
      }
    }
  }

  private proofValid(state: State, deps: Dependency[]): boolean {
    return deps.every(dep => {
      if (dep.kind === "get") return dep.hash === hash(this.factProof(state, dep.table, dep.key));
      if (dep.kind === "select") return dep.hash === hash(this.rows(state, dep.table));
      return state.nodes[dep.key]?.version === dep.version;
    });
  }

  private factProof(state: State, table: string, key: string): JsonValue {
    const rows = own(state.facts, table);
    return rows && Object.hasOwn(rows, key) ? ["present", rows[key]] : ["absent"];
  }

  private rows(state: State, table: string): { key: string; value: JsonValue }[] {
    return Object.entries(own(state.facts, table) ?? {}).sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => ({ key, value }));
  }

  async observe(name: string, args: JsonValue): Promise<string> {
    const key = nodeKey(name, jsonSchema.parse(args));
    await this.mutate(state => {
      this.ensureNode(state, name, args);
      if (state.observations.includes(key)) return false;
      state.observations.push(key);
      return true;
    });
    return key;
  }

  async outcome(name: string, args: JsonValue): Promise<Outcome> {
    const key = nodeKey(name, jsonSchema.parse(args));
    for (;;) {
      const before = await this.store.read();
      const next = structuredClone(before);
      this.evaluate(next, key, name, args, new Set(), new Set());
      const result = next.nodes[key]?.outcome ?? { status: "pending" };
      if (same(before, next)) return result;
      next.revision++;
      if (await this.store.compareAndSwap(before.revision, next)) return result;
    }
  }

  async runOnce(workerId: string): Promise<boolean> {
    let job: { key: string; token: string; input: JsonValue; deps: Dependency[]; kind: Task["kind"]; perform: Task["perform"] } | undefined;
    for (;;) {
      const before = await this.store.read();
      const next = structuredClone(before);
      const reachable = new Set<string>();
      for (const key of next.observations) {
        const node = next.nodes[key];
        if (node) this.evaluate(next, key, node.name, node.args, new Set(), reachable);
      }
      const now = Date.now();
      for (const node of Object.values(next.nodes)) {
        if (!reachable.has(node.key)) continue;
        const definition = this.definitions.get(node.name);
        if (!definition || definition.kind === "computed" || node.input === undefined) continue;
        if (node.lease && node.lease.expiresAt > now) continue;
        if (node.lease && definition.kind === "effect") {
          node.lease = undefined;
          node.outcome = { status: "failed", error: "Effect outcome unknown after lease expiry; reconcile manually" };
          node.version++;
          this.invalidateNodes(next, dependent => dependent.deps.some(dep => dep.kind === "node" && dep.key === node.key));
          continue;
        }
        if (node.outcome.status !== "pending" && node.outcome.status !== "stale") continue;
        const token = randomUUID();
        node.lease = { token, owner: workerId, expiresAt: now + this.leaseMs };
        job = { key: node.key, token, input: structuredClone(node.input), deps: structuredClone(node.deps), kind: definition.kind, perform: definition.perform };
        break;
      }
      if (same(before, next)) return false;
      next.revision++;
      if (await this.store.compareAndSwap(before.revision, next)) break;
      job = undefined;
    }
    if (!job) return false;
    const claimed = job;
    const heartbeatMs = Math.max(10, Math.min(10_000, Math.floor(this.leaseMs / 3)));
    let heartbeatStopped = false;
    let heartbeatTimer: NodeJS.Timeout | undefined;
    let heartbeatInFlight: Promise<void> | undefined;
    const scheduleHeartbeat = () => {
      if (heartbeatStopped) return;
      heartbeatTimer = setTimeout(() => {
        heartbeatInFlight = this.renewLease(claimed.key, claimed.token, claimed.deps)
          .then(renewed => { if (renewed) scheduleHeartbeat(); })
          .catch(() => { /* The original token still fences publication if renewal fails. */ });
      }, heartbeatMs);
      heartbeatTimer.unref();
    };
    scheduleHeartbeat();
    let result: Outcome;
    try { result = { status: "ready", value: jsonSchema.parse(await claimed.perform(claimed.input)) }; }
    catch (error) { result = { status: "failed", error: error instanceof Error ? error.message : String(error) }; }
    finally {
      heartbeatStopped = true;
      if (heartbeatTimer) clearTimeout(heartbeatTimer);
      await heartbeatInFlight;
    }
    for (;;) {
      const before = await this.store.read();
      const next = structuredClone(before);
      const node = next.nodes[job.key];
      if (!node || node.lease?.token !== job.token) return true;
      node.lease = undefined;
      if (this.proofValid(next, job.deps)) {
        if (job.kind === "effect") node.deps = [];
        if (!same(node.outcome, result)) {
          node.outcome = result;
          node.version++;
          this.invalidateNodes(next, dependent => dependent.deps.some(dep => dep.kind === "node" && dep.key === node.key));
        }
      } else if (job.kind === "effect") {
        node.deps = [];
        node.outcome = { status: "failed", error: "Effect outcome unknown after inputs changed during execution; reconcile manually" };
        node.version++;
      } else if (node.outcome.status === "pending") {
        node.outcome = { status: "blocked", reason: "Input changed during execution" };
      }
      next.revision++;
      if (await this.store.compareAndSwap(before.revision, next)) return true;
    }
  }

  private async renewLease(key: string, token: string, deps: Dependency[]): Promise<boolean> {
    for (;;) {
      const before = await this.store.read();
      const node = before.nodes[key];
      if (!node || node.lease?.token !== token || !this.proofValid(before, deps)) return false;
      const next = structuredClone(before);
      const claimed = next.nodes[key];
      if (!claimed?.lease) return false;
      claimed.lease.expiresAt = Date.now() + this.leaseMs;
      next.revision++;
      if (await this.store.compareAndSwap(before.revision, next)) return true;
    }
  }

  async drain(workerId: string, max = 100): Promise<number> {
    let count = 0;
    while (count < max && await this.runOnce(workerId)) count++;
    return count;
  }

  private ensureNode(state: State, name: string, args: JsonValue): NodeRecord {
    const definition = this.definitions.get(name);
    if (!definition) throw new Error(`Unknown node definition: ${name}`);
    const parsed = jsonSchema.parse(args);
    const key = nodeKey(name, parsed);
    const existing = state.nodes[key];
    if (existing) return existing;
    const node: NodeRecord = { key, name, args: parsed, outcome: { status: "pending" }, version: 0, definitionVersion: definition.version, deps: [] };
    state.nodes[key] = node;
    return node;
  }

  private evaluate(state: State, key: string, name: string, args: JsonValue, active: Set<string>, reachable: Set<string>): Outcome {
    const node = this.ensureNode(state, name, args);
    reachable.add(key);
    if (active.has(key)) {
      node.outcome = { status: "failed", error: `Cycle at ${name}` };
      return node.outcome;
    }
    active.add(key);
    const definition = this.definitions.get(name);
    if (!definition) throw new Error(`Unknown node definition: ${name}`);
    const deps: Dependency[] = [];
    const ctx: ReadContext = {
      get: (table, factKey) => {
        const value = own(own(state.facts, table) ?? {}, factKey);
        deps.push({ kind: "get", table, key: factKey, hash: hash(this.factProof(state, table, factKey)) });
        return value === undefined ? undefined : structuredClone(value);
      },
      select: table => {
        const rows = this.rows(state, table);
        deps.push({ kind: "select", table, hash: hash(rows) });
        return structuredClone(rows);
      },
      read: (childName, childArgs) => {
        const outcome = ctx.inspect(childName, childArgs);
        if (outcome.status !== "ready") throw new Blocked(`${childName} is ${outcome.status}`);
        return structuredClone(outcome.value);
      },
      inspect: (childName, childArgs) => {
        const childKey = nodeKey(childName, childArgs);
        const outcome = this.evaluate(state, childKey, childName, childArgs, active, reachable);
        const child = state.nodes[childKey];
        deps.push({ kind: "node", key: childKey, version: child?.version ?? 0 });
        return structuredClone(outcome);
      },
    };
    try {
      if (definition.kind === "computed") {
        const value = jsonSchema.parse(definition.calculate(ctx, structuredClone(args)));
        const next: Outcome = { status: "ready", value };
        const previousValue = node.outcome.status === "ready" ? node.outcome.value
          : node.outcome.status === "stale" ? node.outcome.previous : undefined;
        if (!same(node.outcome, next)) {
          node.outcome = next;
          if (previousValue === undefined || !same(previousValue, value)) {
            node.version++;
            this.invalidateNodes(state, dependent => dependent.deps.some(dep => dep.kind === "node" && dep.key === key));
          }
        }
        node.deps = deps;
        node.definitionVersion = definition.version;
      } else {
        // An effect intent is frozen on first successful preparation. Its args are
        // the semantic idempotency key; later fact changes cannot create a resend.
        if (definition.kind === "effect" && node.inputHash !== undefined) {
          if (node.outcome.status === "stale") node.outcome = { status: "ready", value: node.outcome.previous };
          return node.outcome;
        }
        const input = jsonSchema.parse(definition.prepare(ctx, structuredClone(args)));
        const inputHash = hash([name, definition.version, args, input, deps]);
        if (node.inputHash !== inputHash) {
          node.inputHash = inputHash;
          node.input = input;
          node.deps = deps;
          node.definitionVersion = definition.version;
          node.lease = undefined;
          node.outcome = node.outcome.status === "ready" ? { status: "stale", previous: node.outcome.value }
            : node.outcome.status === "stale" ? node.outcome : { status: "pending" };
          node.version++;
          this.invalidateNodes(state, dependent => dependent.deps.some(dep => dep.kind === "node" && dep.key === key));
        } else if (node.outcome.status === "stale") {
          node.outcome = { status: "ready", value: node.outcome.previous };
        } else if (node.outcome.status === "blocked") {
          node.outcome = { status: "pending" };
        }
        node.deps = deps;
      }
    } catch (error) {
      const next: Outcome = error instanceof Blocked
        ? { status: "blocked", reason: error.message }
        : { status: "failed", error: error instanceof Error ? error.message : String(error) };
      node.deps = deps;
      if (!same(node.outcome, next)) {
        node.outcome = next;
        node.version++;
        this.invalidateNodes(state, dependent => dependent.deps.some(dep => dep.kind === "node" && dep.key === key));
      }
    } finally { active.delete(key); }
    return node.outcome;
  }

  private async mutate(change: (state: State) => boolean): Promise<void> {
    for (;;) {
      const before = await this.store.read();
      const next = structuredClone(before);
      if (!change(next)) return;
      next.revision++;
      if (await this.store.compareAndSwap(before.revision, next)) return;
    }
  }
}
