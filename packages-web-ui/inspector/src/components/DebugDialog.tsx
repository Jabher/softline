import { Link } from "@tanstack/react-router";
import {
  ArrowUpRight,
  CircleCheck,
  CircleDashed,
  Clock,
  Compass,
  Copy,
  Download,
  ExternalLink,
  HelpCircle,
  Layers,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Tag,
  TriangleAlert,
  Wrench,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { JobDetail } from "../api";
import { OPS_LABELS, plural, TRACE_STATUS_LABELS } from "../format";
import type { DocsSearch, RootSearch } from "../search-params";
import { toast } from "./Toaster";

const TRACE_BATCH = 30;
type TraceItem = JobDetail["traces"][number];

function findQuote(v: unknown): string | null {
  if (!v || typeof v !== "object") return null;
  if ("quote" in v && typeof (v as { quote?: unknown }).quote === "string") {
    const q = (v as { quote: string }).quote.trim();
    if (q) return q;
  }
  for (const child of Object.values(v)) {
    const found = findQuote(child);
    if (found) return found;
  }
  return null;
}

function summarizeTraceAnswer(t: TraceItem): string | null {
  if (t.status === "error") return null;
  const v = t.value as Record<string, unknown> | null | undefined;
  if (!v || typeof v !== "object") return null;

  if (typeof v.answer === "string") {
    const ans =
      v.answer === "yes" ? "да" : v.answer === "no" ? "нет" : "неизвестно";
    const prob =
      typeof v.probability === "number"
        ? ` (${Math.round(v.probability * 100)}%)`
        : "";
    return `→ ${ans}${prob}`;
  }
  if (Array.isArray(v.selected)) {
    return `→ ${plural(v.selected.length, "кандидат", "кандидата", "кандидатов")}`;
  }
  if (Array.isArray(v.positions)) {
    return `→ ${plural(v.positions.length, "позиция", "позиции", "позиций")}`;
  }
  if (Array.isArray(v.requirements)) {
    return `→ ${plural(v.requirements.length, "условие", "условия", "условий")}`;
  }
  if ("name" in v && v.name && typeof v.name === "object") {
    const n = (v.name as { value?: unknown }).value;
    if (typeof n === "string" && n.trim()) return `→ ${n.trim()}`;
  }
  return null;
}

function stepDurationSec(t: TraceItem): number | null {
  if (!t.startedAt || !t.finishedAt) return null;
  const ms = Date.parse(t.finishedAt) - Date.parse(t.startedAt);
  return Number.isFinite(ms) && ms >= 0 ? ms / 1000 : null;
}

function StepSign({ t }: { t: TraceItem }) {
  if (t.status === "error") {
    return (
      <span className="trace-sign is-danger" aria-hidden="true">
        <TriangleAlert size={14} strokeWidth={1.75} />
      </span>
    );
  }
  if (t.status === "running") {
    return (
      <span className="trace-sign is-info" aria-hidden="true">
        <Clock size={14} strokeWidth={1.75} />
      </span>
    );
  }
  const Icon =
    t.operation === "tuple"
      ? Layers
      : t.operation === "tags"
        ? Tag
        : t.operation === "yesno"
          ? HelpCircle
          : t.operation === "discover"
            ? Compass
            : t.operation === "extraction"
              ? SlidersHorizontal
              : t.operation === "product"
                ? CircleCheck
                : Wrench;

  return (
    <span className="trace-sign" aria-hidden="true">
      <Icon size={14} strokeWidth={1.75} />
    </span>
  );
}

export function DebugDialog({
  open,
  onClose,
  job,
  runId,
  busy,
  retrying,
  onRetry,
}: {
  open: boolean;
  onClose: () => void;
  job: JobDetail;
  runId: string;
  busy: boolean;
  retrying: boolean;
  onRetry: (fresh: boolean) => void;
}) {
  const [tab, setTab] = useState<"traces" | "json">("traces");
  const [op, setOp] = useState("");
  const [visibleCount, setVisibleCount] = useState(TRACE_BATCH);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setVisibleCount(TRACE_BATCH);
  }, [job.id, op, tab, open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const allTraces = job.traces ?? [];
  const calls = allTraces.filter((t) => !op || t.operation === op);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    const root = bodyRef.current;
    if (!open || tab !== "traces" || !sentinel || !root || visibleCount >= calls.length) {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisibleCount((prev) => Math.min(calls.length, prev + TRACE_BATCH));
        }
      },
      { root, rootMargin: "240px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [open, tab, visibleCount, calls.length]);

  if (!open) return null;

  const slice = calls.slice(0, visibleCount);
  const remaining = Math.max(0, calls.length - slice.length);
  const cachedCount = allTraces.filter((t) => t.cached).length;
  const errorCount = allTraces.filter((t) => t.status === "error").length;
  let totalInTokens = 0;
  let totalOutTokens = 0;
  let totalSec = 0;
  for (const t of allTraces) {
    const u = t.providerResponse?.usage;
    if (u?.prompt_tokens) totalInTokens += u.prompt_tokens;
    if (u?.completion_tokens) totalOutTokens += u.completion_tokens;
    const d = stepDurationSec(t);
    if (d != null && !t.cached) totalSec += d;
  }

  const formattedJson =
    tab === "json"
      ? JSON.stringify(
          {
            document: job.document,
            result: job.result,
            effective: job.effective,
            manager: job.manager ?? null,
          },
          null,
          2,
        )
      : "";

  return (
    <div id="debug-dialog" className="dialog-backdrop">
      <div className="drawer-scrim" onClick={onClose} />
      <section
        className="dialog-box dialog-box-wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="debug-title"
      >
        <header className="drawer-head">
          <div>
            <h2 id="debug-title">Отладка разбора</h2>
            <p className="hint-text tabular">{job.procurementId}</p>
          </div>
          <div className="debug-dialog-actions">
            {["error", "cancelled", "interrupted"].includes(job.status) && !busy ? (
              <button
                type="button"
                id="retry-job"
                className="btn btn-xs btn-secondary"
                disabled={retrying}
                onClick={() => onRetry(false)}
              >
                <RefreshCw size={12} strokeWidth={1.75} aria-hidden="true" />
                <span>Повторить</span>
              </button>
            ) : null}
            {!busy ? (
              <button
                type="button"
                id="fresh-job"
                className="btn btn-xs btn-secondary"
                disabled={retrying}
                onClick={() => onRetry(true)}
              >
                <span className="btn-icon spend-icon" aria-hidden="true">
                  <Sparkles size={12} strokeWidth={1.75} />
                </span>
                <span>Разобрать заново</span>
              </button>
            ) : null}
            <a
              id="json"
              className="btn btn-xs btn-secondary"
              href={`/api/runs/${encodeURIComponent(runId)}/export?format=json`}
            >
              <Download size={12} strokeWidth={1.75} aria-hidden="true" />
              <span>JSON выпуска</span>
            </a>
            <a
              className="btn btn-xs btn-ghost"
              href="/benchmarks"
              target="_blank"
              rel="noopener noreferrer"
            >
              <span>Бенчмарки</span>
              <ExternalLink size={12} strokeWidth={1.75} aria-hidden="true" />
            </a>
            <button
              type="button"
              className="btn btn-sm btn-ghost btn-icon-only"
              aria-label="Закрыть окно отладки"
              onClick={onClose}
            >
              <X size={16} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
        </header>

        <nav className="detail-tabs debug-dialog-tabs" aria-label="Разделы отладки">
          <button
            type="button"
            className={tab === "traces" ? "is-active" : undefined}
            aria-current={tab === "traces" ? "page" : undefined}
            onClick={() => setTab("traces")}
          >
            <span>Трасса</span>
            <span className="tab-count tabular">{allTraces.length}</span>
          </button>
          <button
            type="button"
            className={tab === "json" ? "is-active" : undefined}
            aria-current={tab === "json" ? "page" : undefined}
            onClick={() => setTab("json")}
          >
            <span>JSON карточки</span>
          </button>
        </nav>

        <div ref={bodyRef} className="dialog-body debug-dialog-body">
          {tab === "traces" ? (
            <>
              <div className="trace-summary-bar">
                <div className="trace-stats-row">
                  <span className="tabular">{`вызовов: ${allTraces.length}`}</span>
                  {cachedCount > 0 ? (
                    <span className="tabular">{`из кэша: ${cachedCount}`}</span>
                  ) : null}
                  {errorCount > 0 ? (
                    <span className="tabular trace-stat-err">{`отказов: ${errorCount}`}</span>
                  ) : null}
                  {totalInTokens > 0 || totalOutTokens > 0 ? (
                    <span className="tabular">
                      {`токены: ${new Intl.NumberFormat("ru-RU").format(totalInTokens)} → ${new Intl.NumberFormat("ru-RU").format(totalOutTokens)}`}
                    </span>
                  ) : null}
                  {totalSec > 0 ? (
                    <span className="tabular">{`время: ${totalSec.toFixed(1).replace(".", ",")} с`}</span>
                  ) : null}
                </div>

                <div className="trace-filter-group">
                  <select
                    id="operation"
                    aria-label="Фильтр по шагу трассы"
                    value={op}
                    onChange={(e) => setOp(e.target.value)}
                  >
                    <option value="">Все шаги</option>
                    {Object.entries(OPS_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                  {op ? (
                    <span className="hint-text tabular">{`показано: ${calls.length}`}</span>
                  ) : null}
                </div>
              </div>

              {allTraces.length === 0 ? (
                <div className="trace-quiet-empty">
                  <CircleDashed size={14} strokeWidth={1.75} aria-hidden="true" />
                  <span>
                    {job.result?.preFiltered
                      ? "Модели не вызывались: карточка отсеяна правилом предварительного отбора."
                      : "У этой карточки нет записанных шагов трассы."}
                  </span>
                </div>
              ) : calls.length === 0 ? (
                <p className="muted">Шагов выбранного типа в этой трассе нет.</p>
              ) : (
                <ol className="trace-rail" aria-label="Трасса исполнения">
                  {slice.map((t, idx) => {
                    const quote = findQuote(t.value);
                    const posNum =
                      typeof t.position === "number" && t.position > 0
                        ? t.position
                        : undefined;
                    const scopeLabel = posNum
                      ? `позиция ${posNum}`
                      : "весь документ";
                    const answerShort = summarizeTraceAnswer(t);
                    const dur = stepDurationSec(t);
                    const questionText =
                      typeof t.request?.question === "string"
                        ? t.request.question
                        : typeof t.request?.mode === "string"
                          ? `Режим: ${t.request.mode}`
                          : null;
                    const isLast = idx === slice.length - 1 && remaining === 0;

                    return (
                      <li key={t.id} className="trace-rail-item" data-trace={t.id}>
                        {!isLast ? (
                          <span className="trace-thread" aria-hidden="true" />
                        ) : null}
                        <StepSign t={t} />

                        <details className="trace-step">
                          <summary className="trace-step-summary">
                            <span className="trace-step-main">
                              <span className="trace-step-op">
                                {OPS_LABELS[t.operation] ?? t.operation}
                              </span>
                              <span className="muted">{`· ${scopeLabel}`}</span>
                              {answerShort ? (
                                <span className="trace-step-ans">{answerShort}</span>
                              ) : null}
                              {t.status === "error" ? (
                                <span className="trace-refused-word">отказ</span>
                              ) : t.status !== "ok" ? (
                                <span className="muted">
                                  {TRACE_STATUS_LABELS[t.status] ?? t.status}
                                </span>
                              ) : null}
                            </span>

                            <span className="trace-step-aside tabular">
                              {t.cached ? <span>кэш</span> : null}
                              {!t.cached && dur != null ? (
                                <span>{`${dur.toFixed(1).replace(".", ",")} с`}</span>
                              ) : null}
                              {(t.attempt ?? 1) > 1 ? (
                                <span>{`попытка ${t.attempt}`}</span>
                              ) : null}
                            </span>
                          </summary>

                          <div className="trace-step-body">
                            {t.error ? (
                              <div className="notice-inline notice-destructive">
                                <TriangleAlert
                                  size={14}
                                  strokeWidth={1.75}
                                  className="notice-icon"
                                  aria-hidden="true"
                                />
                                <span>{t.error}</span>
                              </div>
                            ) : null}

                            {questionText ? (
                              <div className="trace-detail-block">
                                <span className="caps">Запрос шага</span>
                                <p className="trace-detail-prose">{questionText}</p>
                              </div>
                            ) : null}

                            {t.value !== undefined ? (
                              <div className="trace-detail-block">
                                <span className="caps">Результат</span>
                                <pre className="code-box trace-compact-code">
                                  {JSON.stringify(t.value, null, 2)}
                                </pre>
                              </div>
                            ) : null}

                            {quote ? (
                              <div>
                                <Link
                                  to="/searches/$runId/deals/$jobId/docs"
                                  params={{ runId, jobId: job.id }}
                                  search={(prev) => ({
                                    ...(prev as RootSearch),
                                    quote,
                                    ...(posNum ? { fromPos: posNum } : {}),
                                  } as DocsSearch)}
                                  className="quote-jump-btn"
                                  onClick={onClose}
                                >
                                  <span>{`Показать цитату в тексте: «${quote.length > 80 ? `${quote.slice(0, 77)}…` : quote}»`}</span>
                                  <ArrowUpRight
                                    size={12}
                                    strokeWidth={1.75}
                                    className="quote-icon"
                                    aria-hidden="true"
                                  />
                                </Link>
                              </div>
                            ) : null}

                            <details className="trace-raw-details">
                              <summary>Полная запись вызова (JSON)</summary>
                              <pre className="code-box">
                                {JSON.stringify(t, null, 2)}
                              </pre>
                            </details>
                          </div>
                        </details>
                      </li>
                    );
                  })}
                </ol>
              )}

              {remaining > 0 ? (
                <>
                  <div ref={sentinelRef} className="scroll-sentinel" aria-hidden="true" />
                  <div className="load-more-row">
                    <button
                      type="button"
                      className="btn btn-xs btn-ghost"
                      onClick={() =>
                        setVisibleCount((prev) =>
                          Math.min(calls.length, prev + TRACE_BATCH),
                        )
                      }
                    >
                      {`Показать ещё ${Math.min(TRACE_BATCH, remaining)}`}
                    </button>
                  </div>
                </>
              ) : null}
            </>
          ) : (
            <div className="debug-json-wrap">
              <div className="section-head">
                <span className="caps">Снимок данных карточки (JSON)</span>
                <button
                  type="button"
                  className="btn btn-xs btn-secondary"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(formattedJson);
                      toast("JSON скопирован");
                    } catch {
                      toast("Не удалось скопировать JSON", "error");
                    }
                  }}
                >
                  <Copy size={12} strokeWidth={1.75} aria-hidden="true" />
                  <span>Скопировать</span>
                </button>
              </div>
              <pre className="code-box">{formattedJson}</pre>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
