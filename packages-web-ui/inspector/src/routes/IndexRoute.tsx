import { useQuery } from "@tanstack/react-query";
import { Link, Navigate, useSearch } from "@tanstack/react-router";
import { runsListQueryOptions } from "../api";
import type { RootSearch } from "../search-params";

export function IndexRoute() {
  const search = useSearch({ strict: false }) as RootSearch;
  const { data: runs, isPending, error } = useQuery(runsListQueryOptions());

  if (search.run && search.job) {
    return (
      <Navigate
        to="/searches/$runId/deals/$jobId/kp"
        params={{ runId: search.run, jobId: search.job }}
        search={{}}
        replace
      />
    );
  }
  if (search.run) {
    return (
      <Navigate
        to="/searches/$runId"
        params={{ runId: search.run }}
        search={{}}
        replace
      />
    );
  }
  if (isPending) {
    return (
      <div className="empty-state">
        <p className="muted">Загрузка…</p>
      </div>
    );
  }
  if (error) {
    return (
      <div className="empty-state">
        <p className="notice-inline notice-destructive" role="alert">
          {error.message}
        </p>
      </div>
    );
  }
  if (runs && runs.length > 0) {
    return (
      <Navigate
        to="/searches/$runId"
        params={{ runId: runs[0].id }}
        search={(prev) => ({
          ...(prev as RootSearch),
          run: undefined,
          job: undefined,
        })}
        replace
      />
    );
  }

  return (
    <div className="empty-state">
      <span className="empty-mark" aria-hidden="true">
        ↗
      </span>
      <h2>Выпусков пока нет</h2>
      <p className="muted prose-limit">
        Запустите первый сбор с B2B-Center или Bidzaar — подходящие закупки и
        черновики КП появятся здесь.
      </p>
      <Link
        to="."
        search={(prev) => ({ ...(prev as RootSearch), collect: true })}
        className="btn btn-sm btn-secondary"
      >
        Запустить сбор
      </Link>
    </div>
  );
}
