import { type Engine } from "@forge/reactive-core";
import { requestSchema, type ReportRequest } from "@forge/pipeline";

function committedRequest(outcome: Awaited<ReturnType<Engine["outcome"]>>): ReportRequest | null {
  return outcome.status === "ready" && outcome.value !== null ? requestSchema.parse(outcome.value) : null;
}

/** Freeze one daily request before activating its graph roots. Safe across workers and restarts. */
export async function ensureMorningRelease(
  engine: Engine,
  id: string,
  build: () => Promise<ReportRequest>,
  activate: (engine: Engine, request: ReportRequest) => Promise<unknown>,
): Promise<ReportRequest> {
  let request = committedRequest(await engine.outcome("request-snapshot", id));
  if (!request) {
    const candidate = requestSchema.parse(await build());
    if (candidate.id !== id) throw new Error("Morning request ID does not match its release key");
    try {
      await engine.insertIfAbsent("report_requests", id, candidate);
    } catch (error) {
      // Another worker may have frozen a different observed timestamp or dataset.
      if (!(error instanceof Error) || error.message !== `Conflicting fact report_requests/${id}`) throw error;
    }
    request = committedRequest(await engine.outcome("request-snapshot", id));
    if (!request) throw new Error(`Morning release ${id} was not committed`);
  }
  // This is idempotent and repairs a crash between the fact commit and root observations.
  await activate(engine, request);
  return request;
}
