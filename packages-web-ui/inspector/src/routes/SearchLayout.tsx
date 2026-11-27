import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Link,
  Outlet,
  useLocation,
  useNavigate,
  useParams,
  useSearch,
} from "@tanstack/react-router";
import { Inbox, PenLine, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  isActiveRun,
  retryRun,
  runQueryOptions,
  runsListQueryOptions,
  type SortMode,
  type TriageFilter,
} from "../api";
import { RiskTags, SoftwareBadge, VerdictPill } from "../components/Badges";
import { toast } from "../components/Toaster";
import {
  filterAndSortJobs,
  formatDeadline,
  humanizeCoverage,
  humanizeJobError,
  humanizeStage,
  money,
  plural,
  SOURCE_LABELS,
} from "../format";
import type { RootSearch } from "../search-params";

const BATCH_SIZE = 50;

export function SearchLayout() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const params = useParams({ strict: false }) as {
    runId: string;
    jobId?: string;
  };
  const runId = params.runId;
  const activeJobId = params.jobId ?? "";
  const search = useSearch({ strict: false }) as RootSearch;

  const q = search.q ?? "";
  const triage: TriageFilter = search.triage ?? "active";
  const sort: SortMode = search.sort ?? "priority";

  const { data: runs = [] } = useQuery(runsListQueryOptions());
  const { data: run, isPending, error } = useQuery(runQueryOptions(runId));

  const busy = runs.some((r) => isActiveRun(r));
  const searchInputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const [visibleCount, setVisibleCount] = useState(BATCH_SIZE);

  const retryMut = useMutation({
    mutationFn: () => retryRun(runId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["run", runId] });
      void queryClient.invalidateQueries({ queryKey: ["runs"] });
      toast("Продолжаем разбор с сохранёнными ответами.");
    },
    onError: (err: Error) => toast(err.message, "error"),
  });

  const rows = useMemo(
    () => filterAndSortJobs(run?.jobs ?? [], q, triage, sort),
    [run?.jobs, q, triage, sort],
  );

  // Сброс окна при смене выпуска, фильтра или сортировки
  useEffect(() => {
    setVisibleCount(BATCH_SIZE);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [runId, q, triage, sort]);

  // Если активная сделка (deep-link или клавиатура) оказалась ниже загруженного окна — расширяем его
  useEffect(() => {
    if (!activeJobId) return;
    const idx = rows.findIndex((r) => r.id === activeJobId);
    if (idx >= visibleCount) {
      setVisibleCount(idx + BATCH_SIZE);
    }
  }, [activeJobId, rows, visibleCount]);

  // Бесконечная прокрутка через IntersectionObserver
  useEffect(() => {
    const root = scrollRef.current;
    const sentinel = sentinelRef.current;
    if (!root || !sentinel || visibleCount >= rows.length) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisibleCount((prev) => Math.min(rows.length, prev + BATCH_SIZE));
        }
      },
      { root, rootMargin: "240px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [visibleCount, rows.length]);

  const slice = rows.slice(0, visibleCount);
  const remaining = Math.max(0, rows.length - slice.length);

  function dealTabTarget() {
    if (location.pathname.endsWith("/positions")) {
      return "/searches/$runId/deals/$jobId/positions" as const;
    }
    return "/searches/$runId/deals/$jobId/kp" as const;
  }

  function openDeal(nextJobId: string) {
    void navigate({
      to: dealTabTarget(),
      params: { runId, jobId: nextJobId },
      search: (prev) => {
        const p = { ...(prev as Record<string, unknown>) };
        delete p.quote;
        return p as RootSearch;
      },
    });
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = document.activeElement?.tagName;
      const editing =
        tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
      if (!editing && e.key === "/") {
        e.preventDefault();
        searchInputRef.current?.focus();
        return;
      }
      if (!editing && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
        if (!rows.length) return;
        e.preventDefault();
        const curIdx = rows.findIndex((r) => r.id === activeJobId);
        const nextIdx =
          curIdx < 0
            ? 0
            : e.key === "ArrowDown"
              ? Math.min(rows.length - 1, curIdx + 1)
              : Math.max(0, curIdx - 1);
        openDeal(rows[nextIdx].id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [rows, activeJobId, runId, location.pathname]);

  if (error) {
    return (
      <div className="empty-state">
        <p className="notice-inline notice-destructive" role="alert">
          {error.message}
        </p>
        <Link to="/" search={{}} className="btn btn-sm btn-secondary">
          К последнему выпуску
        </Link>
      </div>
    );
  }

  const bc = run?.businessCounts ?? {
    eligible: 0,
    needsReview: 0,
    rejected: 0,
    offerReady: 0,
    urgent: 0,
    inWork: 0,
    errors: 0,
    totalActiveAmountKopecks: 0,
  };
  const totalJobs = run?.jobs?.length ?? 0;
  const showRetry =
    !busy &&
    Boolean(
      run &&
        ["error", "interrupted", "cancelled", "completed-with-errors"].includes(
          run.status,
        ),
    );

  return (
    <>
      <section id="kpi-bar" className="kpi-bar" aria-label="Сводка очереди">
        <Link
          to="."
          search={(prev) => ({
            ...(prev as RootSearch),
            triage: triage === "work" ? undefined : "work",
          })}
          className="kpi-tile"
          data-kpi="work"
          aria-pressed={triage === "work"}
        >
          <span className="caps kpi-label">В работу</span>
          <span className="kpi-value" id="kpi-work-count">
            {bc.inWork}
          </span>
          <span className="kpi-sub" id="kpi-work-sub">
            {bc.offerReady
              ? `${plural(bc.offerReady, "сделка", "сделки", "сделок")} с комплектом КП`
              : "Подходящие и с комплектом"}
          </span>
        </Link>

        <Link
          to="."
          search={(prev) => ({
            ...(prev as RootSearch),
            triage: triage === "urgent" ? undefined : "urgent",
          })}
          className="kpi-tile"
          data-kpi="urgent"
          aria-pressed={triage === "urgent"}
        >
          <span className="caps kpi-label">Срочные ≤ 24 ч</span>
          <span className="kpi-value" id="kpi-urgent-count">
            {bc.urgent}
          </span>
          <span className="kpi-sub" id="kpi-urgent-sub">
            {bc.urgent ? "Подача в ближайшие 24 ч" : "Горящих сроков нет"}
          </span>
        </Link>

        <Link
          to="."
          search={(prev) => ({
            ...(prev as RootSearch),
            triage: triage === "review" ? undefined : "review",
          })}
          className="kpi-tile"
          data-kpi="review"
          aria-pressed={triage === "review"}
        >
          <span className="caps kpi-label">Уточнить</span>
          <span className="kpi-value" id="kpi-review-count">
            {bc.needsReview}
          </span>
          <span className="kpi-sub" id="kpi-review-sub">
            {bc.needsReview
              ? "Нужна проверка условий или ТЗ"
              : "Все условия определены"}
          </span>
        </Link>

        <div className="kpi-tile kpi-static">
          <div className="kpi-row-top">
            <Link
              to="."
              search={(prev) => ({
                ...(prev as RootSearch),
                triage: triage === "all" ? undefined : "all",
              })}
              className="kpi-inline-btn"
              data-kpi="all"
              aria-pressed={triage === "active" || triage === "all"}
            >
              <span className="caps kpi-label">Всего в прогоне</span>
              <span className="kpi-value" id="kpi-all-count">
                {totalJobs}
              </span>
            </Link>
            {showRetry ? (
              <button
                id="retry"
                type="button"
                className="btn btn-xs btn-secondary"
                disabled={retryMut.isPending}
                onClick={() => retryMut.mutate()}
              >
                Повторить ошибки
              </button>
            ) : null}
          </div>
          <span className="kpi-sub" id="kpi-all-sub">
            {totalJobs
              ? `Отсеяно ${bc.rejected} · ошибок ${bc.errors} · НМЦ ${money(bc.totalActiveAmountKopecks)}`
              : isPending
                ? "Загрузка…"
                : "Запустите сбор или выберите выпуск"}
          </span>
        </div>
      </section>

      <div className="workspace">
        <section className="queue-pane" aria-label="Очередь сделок">
          <div className="toolbar">
            <div className="search-wrap">
              <span className="search-icon" aria-hidden="true">
                <Search size={14} strokeWidth={1.75} />
              </span>
              <input
                ref={searchInputRef}
                id="search"
                type="search"
                placeholder="Название, номер лота, продукт или заказчик…"
                aria-label="Поиск по сделкам"
                value={q}
                onChange={(e) => {
                  const val = e.target.value;
                  void navigate({
                    to: ".",
                    search: (prev) => ({
                      ...(prev as RootSearch),
                      q: val || undefined,
                    }),
                    replace: true,
                  });
                }}
              />
            </div>
            <select
              id="triage"
              aria-label="Фильтр очереди"
              value={triage}
              onChange={(e) => {
                const val = e.target.value as TriageFilter;
                void navigate({
                  to: ".",
                  search: (prev) => ({
                    ...(prev as RootSearch),
                    triage: val === "active" ? undefined : val,
                  }),
                });
              }}
            >
              <option value="active">Активные</option>
              <option value="work">В работу</option>
              <option value="urgent">Срочные ≤ 24 ч</option>
              <option value="review">Нужно уточнить</option>
              <option value="matched">С комплектом КП</option>
              <option value="catalog-exact">ПО есть в каталоге</option>
              <option value="catalog-partial">ПО: семейство / частично</option>
              <option value="catalog-missing">ПО нет в каталоге</option>
              <option value="rejected">Отсеяны</option>
              <option value="error">Ошибки чтения</option>
              <option value="all">Все сделки</option>
            </select>
            <select
              id="sort"
              aria-label="Сортировка"
              value={sort}
              onChange={(e) => {
                const val = e.target.value as SortMode;
                void navigate({
                  to: ".",
                  search: (prev) => ({
                    ...(prev as RootSearch),
                    sort: val === "priority" ? undefined : val,
                  }),
                });
              }}
            >
              <option value="priority">По приоритету и сроку</option>
              <option value="deadline">Сначала срочные</option>
              <option value="amount">По НМЦ ↓</option>
              <option value="title">По названию</option>
              <option value="order">По порядку сбора</option>
            </select>
            <span id="count" className="count-label">
              {`${rows.length} из ${totalJobs}`}
            </span>
          </div>

          <div ref={scrollRef} className="queue-scroll">
            <table className="queue-table">
              <thead>
                <tr>
                  <th className="caps">Сделка</th>
                  <th className="caps col-software">ПО / Каталог</th>
                  <th className="caps col-verdict">Статус</th>
                  <th className="caps col-deadline num">Приём КП</th>
                  <th className="caps col-amount num">НМЦ / КП</th>
                </tr>
              </thead>
              <tbody id="rows">
                {slice.map((j) => {
                  const dl = formatDeadline(j.deadline);
                  const dlClass =
                    dl.state === "urgent" || dl.state === "expired"
                      ? "deadline-urgent"
                      : dl.state === "soon"
                        ? "deadline-soon"
                        : "muted";
                  const metaParts = [
                    (j.sourceId && SOURCE_LABELS[j.sourceId]) || j.sourceId || null,
                    j.customer || null,
                    j.sourceItems
                      ? plural(j.sourceItems, "позиция", "позиции", "позиций")
                      : null,
                    j.attachmentsCount > 0
                      ? `${j.attachmentsCompleteCount ?? 0}/${j.attachmentsCount} влож.`
                      : null,
                  ].filter(Boolean);
                  const hasRealOffer =
                    j.eligibilityKind !== "rejected" &&
                    (j.offerTotalKopecks != null ||
                      (j.catalogLinesCount ?? j.offerLinesCount ?? 0) > 0);
                  const offerText = !hasRealOffer
                    ? ""
                    : j.offerTotalKopecks != null
                      ? `КП: ${money(j.offerTotalKopecks)}`
                      : "КП: без цен";

                  return (
                    <tr
                      key={j.id}
                      className={`queue-row${j.id === activeJobId ? " row-selected" : ""}`}
                      data-job-row={j.id}
                      onClick={(e) => {
                        if ((e.target as HTMLElement).closest("a")) return;
                        openDeal(j.id);
                      }}
                    >
                      <td>
                        <Link
                          to={dealTabTarget()}
                          params={{ runId, jobId: j.id }}
                          search={(prev) => {
                            const p = { ...(prev as Record<string, unknown>) };
                            delete p.quote;
                            delete p.op;
                            return p as RootSearch;
                          }}
                          className="row-title-btn"
                        >
                          {j.title}
                          {j.managerEdited ? (
                            <span
                              className="edited-mark"
                              title="Отредактировано менеджером"
                            >
                              {" "}
                              <PenLine size={11} strokeWidth={1.75} aria-hidden="true" />
                            </span>
                          ) : null}
                        </Link>
                        <div className="row-meta">{metaParts.join(" · ")}</div>
                        <RiskTags flags={j.riskFlags} />
                      </td>
                      <td>
                        <SoftwareBadge summary={j.softwareSummary} compact />
                      </td>
                      <td>
                        <VerdictPill
                          status={j.status}
                          eligibilityKind={j.eligibilityKind}
                          offerLinesCount={j.offerLinesCount}
                          needsReview={j.needsReview}
                          statusSummary={j.statusSummary}
                          layout="stack"
                        />
                        {!j.statusSummary?.detail && j.status === "analyzing" && j.stage ? (
                          <div className="row-meta">{humanizeStage(j.stage)}</div>
                        ) : null}
                        {!j.statusSummary?.detail && j.error ? (
                          <div className="row-meta">{humanizeJobError(j.error)}</div>
                        ) : null}
                      </td>
                      <td className={`num deadline-cell ${dlClass}`} title={dl.full}>
                        {dl.text}
                      </td>
                      <td className="num">
                        <div className="amount-main">{money(j.amountKopecks)}</div>
                        {offerText ? (
                          <div
                            className={`amount-sub${j.offerTotalKopecks != null ? " has-offer" : ""}`}
                          >
                            {offerText}
                          </div>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {remaining > 0 ? (
              <>
                <div
                  ref={sentinelRef}
                  className="scroll-sentinel"
                  aria-hidden="true"
                />
                <div className="load-more-row">
                  <button
                    type="button"
                    className="btn btn-xs btn-ghost"
                    onClick={() =>
                      setVisibleCount((prev) =>
                        Math.min(rows.length, prev + BATCH_SIZE),
                      )
                    }
                  >
                    {`Показать ещё ${Math.min(BATCH_SIZE, remaining)}`}
                  </button>
                </div>
              </>
            ) : null}

            {rows.length === 0 ? (
              <div id="empty" className="empty-state">
                <span className="empty-mark" aria-hidden="true">
                  <Inbox size={18} strokeWidth={1.75} />
                </span>
                <h2>
                  {totalJobs
                    ? "По выбранным условиям сделок нет"
                    : run && ["collecting", "analyzing"].includes(run.status)
                      ? "Клей собирает карточки с площадки…"
                      : "Сделок пока нет"}
                </h2>
                <p className="muted prose-limit">
                  {totalJobs
                    ? "Сбросьте фильтр на «Все сделки» или измените поисковый запрос."
                    : run && ["collecting", "analyzing"].includes(run.status)
                      ? "Как только карточки загрузятся, они появятся в очереди."
                      : "Запустите новый сбор с B2B-Center или Bidzaar — подходящие закупки и черновики КП появятся здесь."}
                </p>
                {!totalJobs && !isActiveRun(run) ? (
                  <Link
                    to="."
                    search={(prev) => ({ ...(prev as RootSearch), collect: true })}
                    className="btn btn-sm btn-secondary"
                  >
                    Запустить сбор
                  </Link>
                ) : null}
              </div>
            ) : null}
          </div>

          <footer className="queue-footer">
            <span id="coverage" className="coverage-text">
              {humanizeCoverage(run)}
            </span>
            <span className="queue-footer-status tabular">
              {rows.length > 0
                ? remaining > 0
                  ? `Показано ${slice.length} из ${rows.length}`
                  : `Показано: ${rows.length}`
                : ""}
            </span>
          </footer>
        </section>

        <aside id="detail" className="detail-pane" aria-label="Досье сделки">
          <Outlet />
        </aside>
      </div>
    </>
  );
}
