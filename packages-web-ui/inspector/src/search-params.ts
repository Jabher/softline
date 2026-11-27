import type { SortMode, TriageFilter } from "./api";

export interface RootSearch {
  q?: string;
  triage?: TriageFilter;
  sort?: SortMode;
  collect?: boolean;
  mail?: "digest" | "job";
  run?: string;
  job?: string;
}

export interface DocsSearch extends RootSearch {
  quote?: string;
  fromPos?: number;
}

const VALID_TRIAGE: Set<TriageFilter> = new Set([
  "active",
  "work",
  "urgent",
  "review",
  "matched",
  "catalog-exact",
  "catalog-partial",
  "catalog-missing",
  "rejected",
  "error",
  "all",
]);

const VALID_SORT: Set<SortMode> = new Set([
  "priority",
  "deadline",
  "amount",
  "title",
  "order",
]);

export function parseRootSearch(raw: Record<string, unknown>): RootSearch {
  const q = typeof raw.q === "string" && raw.q.trim() ? raw.q : undefined;
  const triage =
    typeof raw.triage === "string" && VALID_TRIAGE.has(raw.triage as TriageFilter)
      ? (raw.triage as TriageFilter)
      : undefined;
  const sort =
    typeof raw.sort === "string" && VALID_SORT.has(raw.sort as SortMode)
      ? (raw.sort as SortMode)
      : undefined;
  const collect =
    raw.collect === true || raw.collect === "true" || raw.collect === "1"
      ? true
      : undefined;
  const mail =
    raw.mail === "digest" || raw.mail === "job" ? raw.mail : undefined;
  const run = typeof raw.run === "string" && raw.run ? raw.run : undefined;
  const job = typeof raw.job === "string" && raw.job ? raw.job : undefined;

  return {
    ...(q ? { q } : {}),
    ...(triage ? { triage } : {}),
    ...(sort ? { sort } : {}),
    ...(collect ? { collect } : {}),
    ...(mail ? { mail } : {}),
    ...(run ? { run } : {}),
    ...(job ? { job } : {}),
  };
}

export function parseDocsSearch(raw: Record<string, unknown>): DocsSearch {
  const quote =
    typeof raw.quote === "string" && raw.quote ? raw.quote : undefined;
  const posNum = Number(raw.fromPos);
  const fromPos =
    Number.isInteger(posNum) && posNum >= 0 ? posNum : undefined;
  return {
    ...parseRootSearch(raw),
    ...(quote ? { quote } : {}),
    ...(fromPos !== undefined ? { fromPos } : {}),
  };
}
