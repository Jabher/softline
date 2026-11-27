import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { Sparkles, X } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import {
  createRun,
  isActiveRun,
  runsListQueryOptions,
  sourcesQueryOptions,
  type SourceCatalogEntry,
} from "../api";
import type { RootSearch } from "../search-params";
import { toast } from "./Toaster";

const FALLBACK_SOURCES: SourceCatalogEntry[] = [
  {
    id: "b2b-center",
    label: "B2B-Center",
    description: "Поиск ИТ и ПО",
    listingUrl:
      "https://www.b2b-center.ru/search/industry/programmnoe-obespechenie-it/",
    available: true,
    supportsMaxPages: true,
  },
  {
    id: "bidzaar",
    label: "Bidzaar",
    description: "Открытые закупки",
    listingUrl: "https://bidzaar.com/app/requests/public/buy",
    available: true,
    supportsMaxPages: false,
  },
  {
    id: "roseltorg",
    label: "Росэлторг · ПКО",
    description: "Реестр предквалификации",
    listingUrl: "https://rostelecom.roseltorg.ru/reestr",
    available: true,
    supportsMaxPages: false,
  },
];

export function CollectDrawer() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as RootSearch;
  const open = Boolean(search.collect);

  const { data: runs = [] } = useQuery(runsListQueryOptions());
  const { data: sources } = useQuery({
    ...sourcesQueryOptions(),
    enabled: open,
  });

  const busy = runs.some((r) => isActiveRun(r));
  const availableSources =
    sources?.filter((s) => s.available !== false && s.listingUrl) ??
    FALLBACK_SOURCES;
  const unavailableSources =
    sources?.filter((s) => s.available === false) ?? [];

  const [listingUrl, setListingUrl] = useState(
    FALLBACK_SOURCES[0].listingUrl ?? "",
  );
  const [supportsPages, setSupportsPages] = useState(true);
  const [maxLinks, setMaxLinks] = useState("10");
  const [maxPages, setMaxPages] = useState("1");
  const model = "qwen4-max";
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  function close() {
    setErrorMsg(null);
    void navigate({
      to: ".",
      search: (prev) => ({ ...(prev as RootSearch), collect: undefined }),
    });
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const launchMut = useMutation({
    mutationFn: () =>
      createRun({
        listingUrl,
        maxLinks: Number(maxLinks),
        maxPages: supportsPages ? Number(maxPages) : 1,
        model,
      }),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ["runs"] });
      toast(
        "Сбор карточек запущен. Очередь обновится автоматически.",
        "success",
      );
      void navigate({
        to: "/searches/$runId",
        params: { runId: created.id },
        search: (prev) => ({
          ...(prev as RootSearch),
          collect: undefined,
        }),
      });
    },
    onError: (err: Error) => {
      setErrorMsg(err.message);
    },
  });

  if (!open) return null;

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    launchMut.mutate();
  }

  return (
    <div id="collect-drawer" className="drawer-backdrop">
      <div className="drawer-scrim" onClick={close} />
      <section
        className="drawer-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="collect-title"
      >
        <header className="drawer-head">
          <h2 id="collect-title">Новый выпуск сделок</h2>
          <button
            type="button"
            className="btn btn-sm btn-ghost btn-icon-only"
            aria-label="Закрыть панель"
            onClick={close}
          >
            <X size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </header>
        <form id="launch-form" className="drawer-body" onSubmit={handleSubmit}>
          <div className="field-block">
            <span className="caps field-label">Площадка</span>
            <div className="source-cards" id="source-cards">
              {availableSources.map((src) => {
                const isSelected = listingUrl === src.listingUrl;
                const canPages = src.supportsMaxPages ?? src.id === "b2b-center";
                return (
                  <button
                    key={src.id}
                    type="button"
                    className={`choice-card ${isSelected ? "is-active" : ""}`}
                    onClick={() => {
                      if (src.listingUrl) setListingUrl(src.listingUrl);
                      setSupportsPages(canPages);
                      if (!canPages) setMaxPages("1");
                    }}
                  >
                    <strong>{src.label}</strong>
                    <span>{src.description ?? src.id}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <label className="field-block">
            <span className="caps field-label">Адрес страницы или карточки</span>
            <input
              name="listingUrl"
              id="listing-url"
              type="url"
              required
              autoFocus
              value={listingUrl}
              onChange={(e) => setListingUrl(e.target.value)}
            />
          </label>

          <div className="field-grid-2">
            <label className="field-block">
              <span className="caps field-label">Заявок, максимум</span>
              <input
                name="maxLinks"
                type="number"
                min={1}
                max={200}
                required
                value={maxLinks}
                onChange={(e) => setMaxLinks(e.target.value)}
              />
            </label>
            <label className="field-block">
              <span className="caps field-label">Страниц поиска</span>
              <input
                name="maxPages"
                id="max-pages"
                type="number"
                min={1}
                max={20}
                required
                disabled={!supportsPages}
                value={maxPages}
                onChange={(e) => setMaxPages(e.target.value)}
              />
            </label>
          </div>
          <p id="source-limit-hint" className="hint-text">
            Читаются только открытые страницы и публичные вложения. Письма
            автоматически не уходят.
          </p>

          {unavailableSources.length > 0 ? (
            <details className="sub-details">
              <summary>
                Неподключённые площадки ({unavailableSources.length})
              </summary>
              <div className="sub-details-body">
                {unavailableSources.map((s) => (
                  <div key={s.id} className="unavailable-source-row">
                    <strong>{s.label}</strong>
                    {s.reason ? (
                      <div className="hint-text">{s.reason}</div>
                    ) : null}
                  </div>
                ))}
              </div>
            </details>
          ) : null}

          {errorMsg ? (
            <p
              id="collect-error"
              className="notice-inline notice-destructive"
              role="alert"
            >
              {errorMsg}
            </p>
          ) : null}

          <footer className="drawer-foot">
            <button type="button" className="btn btn-secondary" onClick={close}>
              Отмена
            </button>
            <button
              className="btn btn-primary"
              id="launch"
              type="submit"
              disabled={busy || launchMut.isPending}
            >
              <span className="btn-icon spend-icon" aria-hidden="true">
                <Sparkles size={14} strokeWidth={1.75} />
              </span>
              <span>
                {busy
                  ? "Идёт обработка…"
                  : launchMut.isPending
                    ? "Запуск…"
                    : "Запустить сбор и разбор"}
              </span>
            </button>
          </footer>
        </form>
      </section>
    </div>
  );
}
