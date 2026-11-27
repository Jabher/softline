import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Link,
  useNavigate,
  useParams,
  useSearch,
} from "@tanstack/react-router";
import { Download, Mail, Plus } from "lucide-react";
import {
  cancelRun,
  isActiveRun,
  runQueryOptions,
  runsListQueryOptions,
} from "../api";
import { plural, SOURCE_LABELS } from "../format";
import type { RootSearch } from "../search-params";
import { toast } from "./Toaster";

export function Topbar() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const params = useParams({ strict: false }) as {
    runId?: string;
    jobId?: string;
  };
  useSearch({ strict: false });

  const { data: runs = [] } = useQuery(runsListQueryOptions());
  const activeRunId = params.runId ?? runs[0]?.id ?? "";
  const { data: activeRun } = useQuery({
    ...runQueryOptions(activeRunId),
    enabled: Boolean(activeRunId),
  });

  const cancelMut = useMutation({
    mutationFn: (id: string) => cancelRun(id),
    onSuccess: (updated) => {
      queryClient.setQueryData(["run", updated.id], updated);
      void queryClient.invalidateQueries({ queryKey: ["runs"] });
      toast("Сбор останавливается…");
    },
    onError: (err: Error) => toast(err.message, "error"),
  });

  const currentRun = activeRun ?? runs.find((r) => r.id === activeRunId);
  const isLive = isActiveRun(currentRun);
  const hasJobs = (currentRun?.jobs?.length ?? 0) > 0;
  const c = currentRun?.counts ?? {};
  const liveLabel =
    currentRun?.status === "collecting" && currentRun.scanProgress
      ? `Сбор: ${currentRun.scanProgress.completed}/${currentRun.scanProgress.discovered}`
      : currentRun?.status === "cancelling"
        ? "Остановка…"
        : `Разбор: ${c.done ?? 0} из ${currentRun?.jobs?.length ?? 0}`;

  return (
    <header className="topbar">
      <div className="topbar-left">
        <Link className="wordmark" to="/" search={{}}>
          Клей<span className="mark">/</span>
        </Link>
        <span className="v-sep" aria-hidden="true" />
        <span className="product-title">Softline · Закупки ПО</span>
        <label className="run-select-wrap">
          <span className="sr-only">Выпуск</span>
          <select
            id="runs"
            aria-label="Выпуск закупок"
            value={activeRunId}
            onChange={(e) => {
              const nextId = e.target.value;
              if (!nextId) return;
              void navigate({
                to: "/searches/$runId",
                params: { runId: nextId },
                search: (prev) => ({
                  ...(prev as RootSearch),
                }),
              });
            }}
          >
            {runs.length ? (
              runs.map((r) => {
                const dt = new Intl.DateTimeFormat("ru-RU", {
                  day: "2-digit",
                  month: "2-digit",
                  hour: "2-digit",
                  minute: "2-digit",
                }).format(new Date(r.createdAt));
                const src =
                  SOURCE_LABELS[r.config?.sourceId ?? ""] ??
                  r.config?.sourceId ??
                  "Выпуск";
                const cnt = plural(
                  r.jobs?.length ?? 0,
                  "сделка",
                  "сделки",
                  "сделок",
                );
                return (
                  <option key={r.id} value={r.id}>
                    {`${dt} · ${src} · ${cnt}`}
                  </option>
                );
              })
            ) : (
              <option value="">Выпусков пока нет</option>
            )}
          </select>
        </label>
        {isLive ? (
          <div id="live-status" className="live-pill">
            <span className="spinner" aria-hidden="true" />
            <span id="live-text">{liveLabel}</span>
            <button
              id="stop"
              type="button"
              className="btn btn-xs btn-ghost"
              disabled={cancelMut.isPending}
              onClick={() => activeRunId && cancelMut.mutate(activeRunId)}
            >
              Остановить
            </button>
          </div>
        ) : null}
      </div>

      <div className="topbar-right">
        <Link
          id="open-collect"
          to="."
          search={(prev) => ({ ...(prev as RootSearch), collect: true })}
          className="btn btn-sm btn-secondary"
        >
          <span className="btn-icon" aria-hidden="true">
            <Plus size={14} strokeWidth={1.75} />
          </span>
          <span>Новый сбор</span>
        </Link>
        {hasJobs && activeRunId ? (
          <>
            <Link
              id="open-digest-mail"
              to="."
              search={(prev) => ({ ...(prev as RootSearch), mail: "digest" })}
              className="btn btn-sm btn-secondary"
            >
              <span className="btn-icon" aria-hidden="true">
                <Mail size={14} strokeWidth={1.75} />
              </span>
              <span>Сводка на почту</span>
            </Link>
            <a
              id="xlsx"
              className="btn btn-sm btn-secondary"
              href={`/api/runs/${encodeURIComponent(activeRunId)}/export?format=xlsx`}
            >
              <span className="btn-icon" aria-hidden="true">
                <Download size={14} strokeWidth={1.75} />
              </span>
              <span>XLSX</span>
            </a>
          </>
        ) : null}
      </div>
    </header>
  );
}
