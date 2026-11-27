import { useQuery } from "@tanstack/react-query";
import { Navigate, useSearch } from "@tanstack/react-router";
import { runsListQueryOptions } from "../api";
import type { RootSearch } from "../search-params";
import { Welcome } from "./Welcome";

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

  return <Welcome />;
}
