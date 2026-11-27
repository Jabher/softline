import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Link,
  Outlet,
  useNavigate,
  useParams,
  useSearch,
} from "@tanstack/react-router";
import {
  Building2,
  Bug,
  Copy,
  Download,
  ExternalLink,
  Eye,
  Mail,
  Paperclip,
  RotateCcw,
  XCircle,
} from "lucide-react";
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import {
  isActiveRun,
  jobQueryOptions,
  patchJobManager,
  retryRun,
  runQueryOptions,
  type JobDetail,
  type ManagerPatch,
} from "../api";
import { CriteriaStrip, Pill, SoftwareBadge, VerdictPill } from "../components/Badges";
import { DebugDialog } from "../components/DebugDialog";
import { toast } from "../components/Toaster";
import {
  buildKpDraftFromJob,
  collectAttachments,
  formatDeadline,
  formatProcurementIdentity,
  humanizeJobError,
  money,
  plural,
  safeUrl,
  toManagerLineInputs,
  type KpDraftState,
} from "../format";
import type { RootSearch } from "../search-params";

interface KpDraftContextValue {
  job: JobDetail;
  draft: KpDraftState;
  dirty: boolean;
  saving: boolean;
  setDraft: Dispatch<SetStateAction<KpDraftState | null>>;
  markDirty: () => void;
  discardDraft: () => void;
  saveDraft: (opts?: { silent?: boolean; force?: boolean }) => Promise<void>;
  savePatch: (patch: ManagerPatch, opts?: { silent?: boolean }) => Promise<void>;
  resetDraft: () => Promise<void>;
}

const KpDraftContext = createContext<KpDraftContextValue | null>(null);

export function useDealContext() {
  const ctx = useContext(KpDraftContext);
  if (!ctx) throw new Error("useDealContext must be used inside DealLayout");
  return ctx;
}

export function DealLayout() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const params = useParams({ strict: false }) as {
    runId: string;
    jobId: string;
  };
  const { runId, jobId } = params;
  const search = useSearch({ strict: false }) as RootSearch;

  const { data: run } = useQuery(runQueryOptions(runId));
  const { data: job, isPending, error } = useQuery(
    jobQueryOptions(runId, jobId),
  );

  const [draft, setDraft] = useState<KpDraftState | null>(null);
  const [dirty, setDirty] = useState(false);
  const [debugOpen, setDebugOpen] = useState(false);
  const [titleExpanded, setTitleExpanded] = useState(false);
  const [titleOverflows, setTitleOverflows] = useState(false);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const syncedKeyRef = useRef<string>("");

  useEffect(() => {
    setTitleExpanded(false);
    setDebugOpen(false);
  }, [jobId]);

  useEffect(() => {
    const el = titleRef.current;
    if (!el || titleExpanded) return;
    const measure = () => {
      setTitleOverflows(el.scrollHeight > el.clientHeight + 2);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [job?.title, titleExpanded]);

  useEffect(() => {
    if (!job) return;
    const syncKey = `${job.id}:${job.manager?.updatedAt ?? ""}:${job.status}`;
    if (dirty && draft?.jobId === job.id) return;
    if (syncedKeyRef.current !== syncKey || draft?.jobId !== job.id) {
      syncedKeyRef.current = syncKey;
      setDraft(buildKpDraftFromJob(job));
      setDirty(false);
    }
  }, [job, dirty, draft?.jobId]);

  const patchMut = useMutation({
    mutationFn: (patch: ManagerPatch) => patchJobManager(runId, jobId, patch),
    onSuccess: (res) => {
      queryClient.setQueryData(["job", runId, jobId], res.job);
      queryClient.setQueryData(["run", runId], res.overview);
      void queryClient.invalidateQueries({ queryKey: ["runs"] });
      syncedKeyRef.current = `${res.job.id}:${res.job.manager?.updatedAt ?? ""}:${res.job.status}`;
      setDraft(buildKpDraftFromJob(res.job));
      setDirty(false);
    },
    onError: (err: Error) => toast(err.message, "error"),
  });

  const retryMut = useMutation({
    mutationFn: (fresh: boolean) => retryRun(runId, { jobId, fresh }),
    onSuccess: (_res, fresh) => {
      void queryClient.invalidateQueries({ queryKey: ["run", runId] });
      void queryClient.invalidateQueries({ queryKey: ["job", runId, jobId] });
      toast(
        fresh
          ? "Запущен повторный разбор карточки."
          : "Продолжаем разбор с сохранёнными ответами.",
      );
    },
    onError: (err: Error) => toast(err.message, "error"),
  });

  async function savePatch(patch: ManagerPatch, opts?: { silent?: boolean }) {
    await patchMut.mutateAsync(patch);
    if (!opts?.silent) toast("Изменения сохранены", "success");
  }

  async function saveDraft(opts?: { silent?: boolean; force?: boolean }) {
    if (!draft || (!dirty && !opts?.force)) return;
    await savePatch(
      {
        customer: draft.customer || null,
        payment: draft.payment || null,
        contract: draft.contract || null,
        delivery: draft.delivery || null,
        quoteValidUntil: draft.quoteValidUntil || null,
        discountPercent: draft.discountPercent,
        lines: toManagerLineInputs(draft.lines),
      },
      opts,
    );
  }

  function discardDraft() {
    if (!job) return;
    setDraft(buildKpDraftFromJob(job));
    setDirty(false);
    toast("Несохранённые правки отменены");
  }

  async function resetDraft() {
    await savePatch({
      lines: null,
      customer: null,
      payment: null,
      contract: null,
      delivery: null,
      quoteValidUntil: null,
      discountPercent: null,
    });
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s" && dirty) {
        e.preventDefault();
        void saveDraft();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (isPending && !job) {
    return (
      <div className="empty-state" role="status">
        <div className="pending-inline">
          <span className="spinner" aria-hidden="true" />
          <span className="muted">Загрузка…</span>
        </div>
      </div>
    );
  }
  if (error || !job || !draft) {
    return (
      <div className="empty-state">
        <div className="notice-inline notice-destructive" role="alert">
          <XCircle size={14} strokeWidth={1.75} className="notice-icon" aria-hidden="true" />
          <span>{error?.message ?? "Сделка не найдена"}</span>
        </div>
      </div>
    );
  }

  const busy = isActiveRun(run);
  const effProc = job.effective.procurement;
  const effOffer = job.effective.offer ?? job.result?.offer ?? null;
  const jobAttachments = collectAttachments(job.document);
  const dl = formatDeadline(effProc.deadline);
  const identity = formatProcurementIdentity(
    job.procurementId,
    effProc.sourceId ?? job.document?.sourceId ?? run?.config?.sourceId ?? null,
  );
  const isPostpay = /постоплат|отсрочк|после\s+поставк|после\s+подпис/i.test(
    effProc.payment ?? "",
  );
  const attOk = jobAttachments.filter((a) => a.status === "complete").length;
  const attFail = jobAttachments.filter((a) => a.status !== "complete").length;
  const specSummary = jobAttachments.length
    ? `${plural(jobAttachments.length, "файл", "файла", "файлов")} · прочитано ${attOk}`
    : effProc.hasSpecification === true
      ? "В тексте карточки"
      : "Файлов нет";

  const positionsCount =
    job.result?.positions?.length || job.document?.items?.length || 0;
  const hasLines = (draft.lines.length || effOffer?.lines.length || 0) > 0;
  const kpActionDisabled = !hasLines || patchMut.isPending;
  const kpDisabledReason = !hasLines
    ? "Добавьте хотя бы одну позицию в расчёт, чтобы выпустить КП"
    : patchMut.isPending
      ? "Сохранение изменений…"
      : undefined;

  const pdfBase = `/api/runs/${encodeURIComponent(runId)}/jobs/${encodeURIComponent(jobId)}/quotation.pdf`;
  const hasSavedManagerEdits = Boolean(
    job.manager &&
      (job.manager.lines != null ||
        job.manager.customer != null ||
        job.manager.payment != null ||
        job.manager.contract != null ||
        job.manager.delivery != null ||
        job.manager.quoteValidUntil != null ||
        job.manager.discountPercent != null),
  );

  async function handlePdfAction(inline: boolean) {
    if (kpActionDisabled) {
      if (kpDisabledReason) toast(kpDisabledReason);
      return;
    }
    try {
      const needsAutoPersist =
        (draft?.lines.length ?? 0) > 0 && !(effOffer?.lines?.length);
      if (dirty || needsAutoPersist) {
        await saveDraft({ silent: true, force: needsAutoPersist });
      }
      const url = inline ? `${pdfBase}?inline=1` : pdfBase;
      if (inline) {
        window.open(url, "_blank", "noopener,noreferrer");
      } else {
        const a = document.createElement("a");
        a.href = url;
        a.download = "";
        a.click();
      }
    } catch {
      /* toast shown by mutation */
    }
  }

  async function handleMailJob() {
    if (kpActionDisabled) {
      if (kpDisabledReason) toast(kpDisabledReason);
      return;
    }
    try {
      const needsAutoPersist =
        (draft?.lines.length ?? 0) > 0 && !(effOffer?.lines?.length);
      if (dirty || needsAutoPersist) {
        await saveDraft({ silent: true, force: needsAutoPersist });
      }
      void navigate({
        to: ".",
        search: (prev) => ({ ...(prev as RootSearch), mail: "job" }),
      });
    } catch {
      /* toast shown by mutation */
    }
  }

  const clearTabSearch = (prev: Record<string, unknown>) => {
    const p = { ...prev };
    delete p.quote;
    delete p.fromPos;
    delete p.op;
    return p as RootSearch;
  };

  const extHref = safeUrl(job.url);

  return (
    <KpDraftContext.Provider
      value={{
        job,
        draft,
        dirty,
        saving: patchMut.isPending,
        setDraft,
        markDirty: () => setDirty(true),
        discardDraft,
        saveDraft,
        savePatch,
        resetDraft,
      }}
    >
      <header className="dossier-head">
        <div className="dossier-title-row">
          <div className="dossier-title-wrap">
            <h2
              ref={titleRef}
              className={`dossier-title${titleExpanded ? "" : " is-clamped"}`}
            >
              {job.title}
            </h2>
            {titleOverflows || titleExpanded ? (
              <button
                type="button"
                className="text-toggle-btn"
                aria-expanded={titleExpanded}
                onClick={() => setTitleExpanded((v) => !v)}
              >
                {titleExpanded ? "Свернуть" : "Весь заголовок"}
              </button>
            ) : null}
          </div>
          <div className="dossier-badges">
            {job.effective.softwareSummary &&
            job.effective.softwareSummary.kind !== "none" ? (
              <SoftwareBadge summary={job.effective.softwareSummary} compact />
            ) : null}
            <VerdictPill
              status={job.status}
              eligibilityKind={job.effective.eligibility?.kind ?? null}
              offerLinesCount={effOffer?.lines?.length ?? 0}
              statusSummary={job.effective.statusSummary}
              layout="inline"
            />
          </div>
        </div>

        <div className="dossier-subline">
          <span className="source-label">{identity.sourceLabel}</span>
          <span className="meta-dot" aria-hidden="true">·</span>
          <button
            type="button"
            className="lot-id-btn"
            id="copy-lot-id"
            title={
              identity.lotNumber !== job.procurementId
                ? `Скопировать номер лота (${job.procurementId})`
                : "Скопировать номер лота"
            }
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(identity.lotNumber);
                toast(`Скопирован № ${identity.lotNumber}`);
              } catch {
                toast("Не удалось скопировать номер в буфер", "error");
              }
            }}
          >
            <span>{`№ ${identity.lotNumber}`}</span>
            <Copy size={12} strokeWidth={1.75} aria-hidden="true" />
          </button>

          {effProc.customer ? (
            <>
              <span className="meta-dot" aria-hidden="true">·</span>
              <span className="dossier-customer" title={effProc.customer}>
                <Building2 size={12} strokeWidth={1.75} aria-hidden="true" />
                <span>{effProc.customer}</span>
              </span>
            </>
          ) : null}

          {extHref !== "#" ? (
            <>
              <span className="meta-dot" aria-hidden="true">·</span>
              <a
                className="ext-link"
                href={extHref}
                target="_blank"
                rel="noopener noreferrer"
              >
                <span>На площадку</span>
                <ExternalLink size={12} strokeWidth={1.75} aria-hidden="true" />
              </a>
            </>
          ) : null}
        </div>

        {job.status !== "queued" && job.status !== "analyzing" ? (
          <div className="dossier-criteria">
            <CriteriaStrip procurement={effProc} />
          </div>
        ) : null}

        <div className="dossier-nav-row">
          <nav className="detail-tabs" aria-label="Разделы сделки">
            <Link
              to="/searches/$runId/deals/$jobId/kp"
              params={{ runId, jobId }}
              search={clearTabSearch}
              activeProps={{ "aria-current": "page", className: "is-active" }}
            >
              <span>Сводка и КП</span>
            </Link>
            <Link
              to="/searches/$runId/deals/$jobId/positions"
              params={{ runId, jobId }}
              search={clearTabSearch}
              activeProps={{ "aria-current": "page", className: "is-active" }}
            >
              <span>Позиции</span>
              <span className="tab-count tabular">{positionsCount}</span>
            </Link>
            <Link
              to="/searches/$runId/deals/$jobId/docs"
              params={{ runId, jobId }}
              search={clearTabSearch}
              activeProps={{ "aria-current": "page", className: "is-active" }}
            >
              <span>Документы</span>
              <span className="tab-count tabular">{jobAttachments.length}</span>
            </Link>
          </nav>

          <button
            type="button"
            id="open-debug-dialog"
            className="btn btn-xs btn-secondary dossier-debug-btn"
            onClick={() => setDebugOpen(true)}
            title="Трасса разбора, JSON карточки и повторный запуск"
          >
            <Bug size={12} strokeWidth={1.75} aria-hidden="true" />
            <span>Отладка</span>
          </button>
        </div>
      </header>

      <DebugDialog
        open={debugOpen}
        onClose={() => setDebugOpen(false)}
        job={job}
        runId={runId}
        busy={busy}
        retrying={retryMut.isPending}
        onRetry={(fresh) => retryMut.mutate(fresh)}
      />

      <div id="dossier-scroll" className="dossier-scroll">
        {job.error ? (
          <div className="dossier-banner-wrap">
            <div className="notice-inline notice-destructive" role="alert">
              <XCircle size={14} strokeWidth={1.75} className="notice-icon" aria-hidden="true" />
              <span>{humanizeJobError(job.error) ?? job.error}</span>
            </div>
          </div>
        ) : null}

        <section className="passport-strip" aria-label="Условия закупки">
          <div className="passport-cell">
            <span className="caps">НМЦ</span>
            <span
              className={`passport-val tabular ${effProc.amountKopecks != null ? "" : "is-gap"}`}
            >
              {money(effProc.amountKopecks, "не указана")}
            </span>
          </div>
          <div className="passport-cell">
            <span className="caps">Приём КП до</span>
            <span
              className={`passport-val tabular ${
                dl.state === "urgent" || dl.state === "expired"
                  ? "is-danger"
                  : dl.state === "soon"
                    ? "is-risk"
                    : dl.state === "none"
                      ? "is-gap"
                      : ""
              }`}
            >
              {dl.full}
            </span>
          </div>
          <div className="passport-cell">
            <span className="caps">Оплата и договор</span>
            <div className="passport-val-row">
              <span className={`passport-val ${effProc.payment ? "" : "is-gap"}`}>
                {effProc.payment ?? "оплата не указана"}
              </span>
              {isPostpay ? <Pill tone="warning" text="Постоплата" /> : null}
            </div>
            {effProc.contract ? (
              <span className="passport-sub">{effProc.contract}</span>
            ) : null}
          </div>
          <div className="passport-cell">
            <span className="caps">ТЗ и вложения</span>
            <div className="passport-val-row">
              <span className="passport-val">
                <Paperclip
                  size={12}
                  strokeWidth={1.75}
                  className="inline-faint-icon"
                  aria-hidden="true"
                />
                {specSummary}
              </span>
              {attFail > 0 ? (
                <Pill tone="warning" text={`не прочитано: ${attFail}`} />
              ) : null}
            </div>
          </div>
        </section>

        <div className="dossier-body">
          <Outlet />
        </div>
      </div>

      <footer className="dossier-foot">
        <div className="dossier-foot-status">
          {dirty ? (
            <>
              <span className="dirty-dot" aria-hidden="true" />
              <span className="foot-note-strong">Несохранённые правки</span>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                disabled={patchMut.isPending}
                onClick={discardDraft}
              >
                Отменить
              </button>
              <button
                type="button"
                id="kp-save-btn"
                className="btn btn-sm btn-primary"
                disabled={patchMut.isPending}
                onClick={() => void saveDraft()}
              >
                {patchMut.isPending ? "Сохранение…" : "Сохранить (⌘S)"}
              </button>
            </>
          ) : (
            <>
              {kpDisabledReason ? (
                <span id="kp-disabled-reason" className="hint-text">
                  {kpDisabledReason}
                </span>
              ) : (
                <span className="hint-text">
                  Расчёт сохранён · изменения сразу попадают в PDF и XLSX
                </span>
              )}
              {hasSavedManagerEdits ? (
                <button
                  type="button"
                  id="kp-reset-btn"
                  className="btn btn-xs btn-ghost"
                  disabled={patchMut.isPending}
                  onClick={() => void resetDraft()}
                >
                  <RotateCcw size={12} strokeWidth={1.75} aria-hidden="true" />
                  <span>Сбросить к автоподбору</span>
                </button>
              ) : null}
            </>
          )}
        </div>

        <div className="dossier-cta-group">
          <button
            type="button"
            id="preview-pdf-btn"
            className={`btn btn-sm btn-secondary${kpActionDisabled ? " is-unavailable" : ""}`}
            aria-disabled={kpActionDisabled}
            aria-describedby={kpActionDisabled ? "kp-disabled-reason" : undefined}
            title={kpDisabledReason}
            onClick={() => void handlePdfAction(true)}
          >
            <Eye size={14} strokeWidth={1.75} aria-hidden="true" />
            <span>Предпросмотр</span>
          </button>
          <button
            type="button"
            id="mail-job-btn"
            className={`btn btn-sm btn-secondary${kpActionDisabled ? " is-unavailable" : ""}`}
            aria-disabled={kpActionDisabled}
            aria-describedby={kpActionDisabled ? "kp-disabled-reason" : undefined}
            title={kpDisabledReason}
            onClick={() => void handleMailJob()}
          >
            <Mail size={14} strokeWidth={1.75} aria-hidden="true" />
            <span>На почту</span>
          </button>
          <button
            type="button"
            id="download-pdf-btn"
            className={`btn btn-sm ${dirty || kpActionDisabled ? "btn-secondary" : "btn-primary"}${kpActionDisabled ? " is-unavailable" : ""}`}
            aria-disabled={kpActionDisabled}
            aria-describedby={kpActionDisabled ? "kp-disabled-reason" : undefined}
            title={kpDisabledReason}
            onClick={() => void handlePdfAction(false)}
          >
            <Download size={14} strokeWidth={1.75} aria-hidden="true" />
            <span>Скачать КП (PDF)</span>
          </button>
        </div>
      </footer>
    </KpDraftContext.Provider>
  );
}
