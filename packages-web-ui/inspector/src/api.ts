import { queryOptions } from "@tanstack/react-query";

export type TriageFilter =
  | "active"
  | "work"
  | "urgent"
  | "review"
  | "matched"
  | "catalog-exact"
  | "catalog-partial"
  | "catalog-missing"
  | "rejected"
  | "error"
  | "all";

export type SoftwareTone = "green" | "yellow" | "red" | "muted";
export type SoftwareSummaryKind = "product" | "category" | "multi" | "outside" | "unknown" | "none";

export interface SoftwarePositionSummary {
  number: number;
  kind: "product" | "category" | "outside" | "unknown";
  label: string;
  tone: "green" | "yellow" | "red";
  matchLabel: string;
  matchedName: string | null;
}

export interface SoftwareSummary {
  kind: SoftwareSummaryKind;
  tone: SoftwareTone;
  label: string;
  detail: string;
  count: number;
  counts: { green: number; yellow: number; red: number };
  items: SoftwarePositionSummary[];
}

export interface DealStatusSummary {
  code: string;
  tone: "success" | "warning" | "destructive" | "info" | "mark" | "muted" | "outline";
  icon: "circle-check" | "check-check" | "triangle-alert" | "scan-search" | "x-circle" | "clock" | "file-text";
  label: string;
  detail: string | null;
  fullText: string;
  reasons: string[];
}

export type SortMode = "priority" | "deadline" | "amount" | "title" | "order";
export type EligibilityKind = "eligible" | "needs-review" | "rejected";
export type TaxTreatment = "vat" | "vat-0" | "no-vat" | "unknown";
export type TaxBasis = "included" | "excluded" | "unknown";

export interface MarginSummary {
  discountPercent: number | null;
  revenueKopecks: number | null;
  costKopecks: number | null;
  profitKopecks: number | null;
  marginPercent: number | null;
  nmcDeltaKopecks: number | null;
  nmcRatioPercent: number | null;
  lineCosts?: Array<{
    itemId: string;
    costUnitKopecks: number | null;
    listPriceKopecks: number | null;
  }>;
}

export interface JobSummary {
  id: string;
  procurementId: string;
  title: string;
  url: string;
  amountKopecks: number | null;
  sourceItems: number;
  status: "queued" | "analyzing" | "done" | "error" | "cancelled" | "interrupted";
  stage?: string | null;
  error: string | null;
  routes?: string[];
  matches?: string[];
  needsReview?: boolean;
  attachmentsCount: number;
  attachmentsCompleteCount: number;
  sourceId: string | null;
  customer: string | null;
  deadline: string | null;
  payment: string | null;
  contract: string | null;
  delivery: string | null;
  quoteValidUntil: string | null;
  hasSpecification: boolean | null;
  eligibilityKind: EligibilityKind | null;
  eligibilityOriginalKind: EligibilityKind | null;
  eligibilityReasons: string[];
  offerStatus: "ready" | "needs-review" | "unmatched" | null;
  offerLinesCount: number;
  catalogLinesCount?: number;
  offerTotalKopecks: number | null;
  margin: MarginSummary | null;
  managerEdited: boolean;
  riskFlags: string[];
  softwareSummary?: SoftwareSummary;
  statusSummary?: DealStatusSummary;
}

export interface RunOverview {
  id: string;
  createdAt: string;
  updatedAt?: string;
  finishedAt?: string;
  status: string;
  error?: string | null;
  config: {
    sourceId?: string;
    listingUrl: string;
    maxLinks: number;
    maxPages: number;
    model: string;
  };
  scanProgress?: {
    completed: number;
    discovered: number;
    url?: string;
    errors?: number;
  } | null;
  coverage?:
    | {
        sourceId?: string;
        status?: string;
        discovered?: number;
        read?: number;
        detail?: string;
      }
    | Array<{
        sourceId?: string;
        status?: string;
        discovered?: number;
        read?: number;
        detail?: string;
      }>
    | null;
  jobs: JobSummary[];
  counts: Record<string, number>;
  businessCounts: {
    eligible: number;
    needsReview: number;
    rejected: number;
    offerReady: number;
    urgent: number;
    inWork: number;
    errors: number;
    totalActiveAmountKopecks: number;
  };
  mailConfig?: {
    mode: string;
    to: string | null;
  };
  catalogSize?: number;
  curatedCatalogSize?: number;
  scope?: string | null;
}

export interface OfferLine {
  itemId: string;
  product: {
    id: string;
    sku: string;
    name: string;
    url?: string;
    category?: string;
    licenseKind?: string;
    unit?: string;
    packSize: number;
    priceKopecks: number | null;
    vatRate: number | null;
    taxTreatment: TaxTreatment;
    taxBasis: TaxBasis;
  };
  packs: number;
  quantity: number;
  totalKopecks: number | null;
  reasons?: string[];
}

export interface ManagerLineInput {
  itemId: string;
  sku: string;
  name: string;
  unit: string;
  packSize: number;
  packs: number;
  quantity: number;
  listPriceKopecks: number | null;
  costKopecks: number | null;
  sellPriceKopecks: number | null;
  vatRate: number | null;
  taxTreatment: TaxTreatment;
  taxBasis: TaxBasis;
}

export interface ManagerData {
  customer?: string | null;
  payment?: string | null;
  contract?: string | null;
  delivery?: string | null;
  quoteValidUntil?: string | null;
  discountPercent?: number | null;
  lines?: ManagerLineInput[];
  updatedAt?: string;
}

export interface JobDetail {
  id: string;
  procurementId: string;
  title: string;
  url: string;
  amountKopecks: number | null;
  status: JobSummary["status"];
  stage?: string | null;
  error: string | null;
  text: string;
  document: {
    id?: string;
    externalId?: string;
    sourceId?: string;
    url?: string;
    title?: string;
    customer?: string | null;
    deadline?: string | null;
    payment?: string | null;
    contract?: string | null;
    delivery?: string | null;
    quoteValidUntil?: string | null;
    amountKopecks?: number | null;
    currency?: string | null;
    taxBasis?: TaxBasis;
    items?: Array<{
      id?: string;
      name?: string;
      quantity?: number | null;
      unit?: string | null;
      priceKopecks?: number | null;
      totalKopecks?: number | null;
      requirements?: RequirementItem[];
    }>;
    features?: Array<{
      featureId: string;
      status: string;
      value?: unknown;
    }>;
    attachments?: Array<{ id?: string; name?: string; url?: string | null }>;
    attachmentTexts?: Array<{
      attachmentId?: string;
      name?: string;
      url?: string | null;
      status?: string;
      issues?: Array<{ message?: string } | string>;
      segments?: Array<{ id?: string; location: string; text: string }>;
    }>;
  };
  result?: {
    disposition?: string;
    preFiltered?: boolean;
    reason?: string;
    needsReview?: boolean;
    attachmentContextTruncated?: boolean;
    procurementProjection?: Record<string, unknown>;
    eligibility?: { kind: EligibilityKind; reasons: string[] };
    evidenceSources?: Array<{
      quote: string;
      sources: Array<{
        attachmentId?: string;
        segmentId?: string;
        location?: string;
        url?: string | null;
      }>;
    }>;
    quoteOnRequestFamilies?: Array<{
      positionNumber: number;
      familyId: string;
      name: string;
    }>;
    offer?: {
      procurementId: string;
      status: "ready" | "needs-review" | "unmatched";
      lines: OfferLine[];
      totalKopecks: number | null;
      reasons?: string[];
    };
    positions?: Array<{
      number: number;
      route?: string;
      status?: string;
      category?: string;
      identity?: {
        route?: string;
        name?: { value?: string; quote?: string };
        matches?: Array<{ id: string; name: string }>;
        unresolved?: unknown[];
        "search-status"?: string;
        "search-calls"?: number;
      };
      metrics?: Record<string, { value?: unknown; quote?: string }>;
      fieldErrors?: string[];
      extras?: { status?: string; requirements?: RequirementItem[] };
      details?: { status?: string; requirements?: RequirementItem[] };
    }>;
    requirements?: RequirementItem[];
  } | null;
  traces: Array<{
    id: string;
    operation: string;
    position?: number | string;
    status: string;
    cached?: boolean;
    attempt?: number;
    error?: string;
    value?: unknown;
    startedAt?: string;
    finishedAt?: string;
    provider?: string;
    request?: Record<string, unknown>;
    providerRequest?: unknown;
    providerResponse?: {
      usage?: {
        prompt_tokens?: number;
        completion_tokens?: number;
        total_tokens?: number;
      };
      [key: string]: unknown;
    };
  }>;
  manager?: ManagerData;
  effective: {
    procurement: {
      id: string;
      externalId?: string;
      sourceId?: string;
      title: string;
      url: string;
      customer: string | null;
      observedAt?: string;
      publishedAt?: string | null;
      deadline: string | null;
      status: string;
      amountKopecks: number | null;
      currency: string | null;
      taxBasis?: TaxBasis;
      isSoftware: boolean | null;
      simplified: boolean | null;
      mspOnly: boolean | null;
      hasSpecification: boolean | null;
      payment: string | null;
      contract: string | null;
      delivery: string | null;
      quoteValidUntil: string | null;
      items?: Array<{
        id?: string;
        name?: string;
        quantity?: number | null;
        unit?: string | null;
      }>;
    };
    offer: {
      procurementId: string;
      status: "ready" | "needs-review" | "unmatched";
      lines: OfferLine[];
      totalKopecks: number | null;
      reasons?: string[];
    } | null;
    eligibility: {
      kind: EligibilityKind;
      reasons: string[];
      overridden: boolean;
      originalKind: EligibilityKind | null;
    } | null;
    margin: MarginSummary;
    riskFlags: string[];
    readiness: { status: "ready" | "draft"; reasons: string[] } | null;
    softwareSummary?: SoftwareSummary;
    statusSummary?: DealStatusSummary;
  };
}

export interface RequirementItem {
  scope?: string;
  text?: string;
  quote?: string;
}

export interface SourceCatalogEntry {
  id: string;
  label: string;
  listingUrl?: string;
  description?: string;
  available?: boolean;
  reason?: string;
  supportsMaxPages?: boolean;
}

export interface MailSendResult {
  receipt: {
    intentId: string;
    status: "filed" | "accepted";
    location: string;
    messageId: string | null;
  };
  mode: string;
  to: string;
  subject: string;
  text: string;
  filename: string;
}

export function isActiveRun(run: { status?: string } | undefined | null): boolean {
  return Boolean(
    run?.status && ["collecting", "analyzing", "cancelling"].includes(run.status),
  );
}

export async function apiFetch<T>(
  path: string,
  body?: unknown,
  method: "POST" | "PATCH" = "POST",
): Promise<T> {
  const response = await fetch(
    path,
    body === undefined
      ? {}
      : {
          method,
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        },
  );
  const value = (await response.json()) as T & { error?: string };
  if (!response.ok) {
    throw new Error(value.error ?? `Ошибка запроса (HTTP ${response.status})`);
  }
  return value;
}

export function runsListQueryOptions() {
  return queryOptions({
    queryKey: ["runs"] as const,
    queryFn: async () => {
      const data = await apiFetch<{ runs: RunOverview[] }>("/api/runs");
      return data.runs ?? [];
    },
    refetchInterval: (q) =>
      q.state.data?.some((r) => isActiveRun(r)) ? 2500 : false,
  });
}

export function runQueryOptions(runId: string) {
  return queryOptions({
    queryKey: ["run", runId] as const,
    queryFn: () => apiFetch<RunOverview>(`/api/runs/${encodeURIComponent(runId)}`),
    refetchInterval: (q) => (isActiveRun(q.state.data) ? 2500 : false),
  });
}

export function jobQueryOptions(runId: string, jobId: string) {
  return queryOptions({
    queryKey: ["job", runId, jobId] as const,
    queryFn: () =>
      apiFetch<JobDetail>(
        `/api/runs/${encodeURIComponent(runId)}/jobs/${encodeURIComponent(jobId)}`,
      ),
    refetchInterval: (q) =>
      q.state.data && ["queued", "analyzing"].includes(q.state.data.status)
        ? 2500
        : false,
  });
}

export function sourcesQueryOptions() {
  return queryOptions({
    queryKey: ["sources"] as const,
    queryFn: async () => {
      const data = await apiFetch<{ sources: SourceCatalogEntry[] }>("/api/sources");
      return data.sources ?? [];
    },
    staleTime: 60_000,
  });
}

export interface ManagerPatch {
  customer?: string | null;
  payment?: string | null;
  contract?: string | null;
  delivery?: string | null;
  quoteValidUntil?: string | null;
  discountPercent?: number | null;
  lines?: ManagerLineInput[] | null;
}

export function createRun(payload: {
  listingUrl: string;
  maxLinks: number;
  maxPages: number;
  model: string;
}) {
  return apiFetch<RunOverview>("/api/runs", payload, "POST");
}

export function cancelRun(runId: string) {
  return apiFetch<RunOverview>(
    `/api/runs/${encodeURIComponent(runId)}/cancel`,
    {},
    "POST",
  );
}

export function retryRun(runId: string, body: { jobId?: string; fresh?: boolean } = {}) {
  return apiFetch<RunOverview>(
    `/api/runs/${encodeURIComponent(runId)}/retry`,
    body,
    "POST",
  );
}

export function patchJobManager(runId: string, jobId: string, patch: ManagerPatch) {
  return apiFetch<{ job: JobDetail; overview: RunOverview }>(
    `/api/runs/${encodeURIComponent(runId)}/jobs/${encodeURIComponent(jobId)}/manager`,
    patch,
    "PATCH",
  );
}

export function sendDigestMail(runId: string, to: string) {
  return apiFetch<MailSendResult>(
    `/api/runs/${encodeURIComponent(runId)}/mail`,
    { to },
    "POST",
  );
}

export function sendJobMail(runId: string, jobId: string, to: string) {
  return apiFetch<MailSendResult>(
    `/api/runs/${encodeURIComponent(runId)}/jobs/${encodeURIComponent(jobId)}/mail`,
    { to },
    "POST",
  );
}
