import { Link, useParams } from "@tanstack/react-router";
import { ArrowUpRight, Quote, TriangleAlert } from "lucide-react";
import type { RequirementItem } from "../api";
import { Pill } from "../components/Badges";
import {
  cleanQuote,
  humanizeCategory,
  humanizeStage,
  money,
} from "../format";
import type { DocsSearch, RootSearch } from "../search-params";
import { useDealContext } from "./DealLayout";

const SCOPE_LABELS: Record<string, string> = {
  product: "Товар",
  supplier: "Поставщик",
  commercial: "Коммерческие",
};

const ROUTE_LABELS: Record<string, string> = {
  "named-product": "Конкретное ПО",
  "capability-based": "Подбор по параметрам",
  unknown: "Класс уточняется",
};

function cleanMetricValue(v: unknown): string | null {
  if (v == null) return null;
  if (Array.isArray(v)) {
    const parts = v.map(cleanMetricValue).filter(Boolean);
    return parts.length ? parts.join(", ") : null;
  }
  if (typeof v === "object") return null;
  const s = String(v).trim();
  return s ? s : null;
}

function QuoteLink({
  quote,
  runId,
  jobId,
  fromPos,
}: {
  quote: string;
  runId: string;
  jobId: string;
  fromPos?: number;
}) {
  const short =
    quote.length > 160 ? `${quote.slice(0, 157).trimEnd()}…` : quote;
  return (
    <Link
      to="/searches/$runId/deals/$jobId/docs"
      params={{ runId, jobId }}
      search={(prev) => ({
        ...(prev as RootSearch),
        quote,
        ...(fromPos !== undefined ? { fromPos } : {}),
      } as DocsSearch)}
      className="quote-jump-btn"
      title="Показать дословную цитату в документах закупки"
    >
      <Quote size={12} strokeWidth={1.75} className="quote-icon" aria-hidden="true" />
      <span>{`«${short}»`}</span>
      <ArrowUpRight
        size={12}
        strokeWidth={1.75}
        className="quote-icon"
        aria-hidden="true"
      />
    </Link>
  );
}

function RequirementsList({
  reqs,
  runId,
  jobId,
  fromPos,
}: {
  reqs: RequirementItem[];
  runId: string;
  jobId: string;
  fromPos?: number;
}) {
  if (!reqs.length) {
    return <p className="muted">Дополнительных условий в тексте нет.</p>;
  }
  return (
    <ul className="req-list">
      {reqs.map((r, idx) => {
        const rq = cleanQuote(r.quote);
        return (
          <li key={idx}>
            <div className="req-head">
              <Pill
                tone="outline"
                text={
                  (r.scope && SCOPE_LABELS[r.scope]) || r.scope || "Условие"
                }
              />
              <span>{r.text ?? ""}</span>
            </div>
            {rq ? (
              <QuoteLink
                quote={rq}
                runId={runId}
                jobId={jobId}
                fromPos={fromPos}
              />
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

export function PositionsTab() {
  const { job } = useDealContext();
  const { runId, jobId } = useParams({ strict: false }) as {
    runId: string;
    jobId: string;
  };

  if (job.status === "queued" || job.status === "analyzing") {
    return (
      <section className="panel-section">
        <div className="pending-inline" role="status">
          <span className="spinner" aria-hidden="true" />
          <span>
            {job.status === "queued"
              ? "Карточка в очереди на разбор позиций…"
              : humanizeStage(job.stage)}
          </span>
        </div>
      </section>
    );
  }

  const positions = job.result?.positions ?? [];
  const reqs = job.result?.requirements ?? [];
  const docItems = job.document?.items ?? [];
  const swItems = job.effective.softwareSummary?.items ?? [];
  const isPreFiltered = Boolean(
    job.result?.preFiltered || job.result?.disposition === "excluded",
  );
  const onRequestSet = new Set(
    (job.result?.quoteOnRequestFamilies ?? []).map((q) => q.positionNumber),
  );

  return (
    <>
      {positions.length ? (
        positions.map((p, idx) => {
          const swInfo =
            swItems.find((s) => s.number === p.number) ?? swItems[idx];
          const docItem = docItems[p.number - 1] ?? docItems[idx];

          const catLabel = humanizeCategory(p.category);
          const baseRouteLabel =
            (p.route && ROUTE_LABELS[p.route]) ??
            (p.status === "outside-catalog" ? "Вне каталога" : "Позиция");
          const routeLabel = catLabel ?? baseRouteLabel;

          const subjectName =
            cleanMetricValue(p.identity?.name?.value) ??
            p.identity?.matches?.[0]?.name ??
            docItem?.name ??
            catLabel ??
            humanizeCategory(swInfo?.label) ??
            baseRouteLabel;

          const nameQuote = cleanQuote(p.identity?.name?.quote);
          const matches = p.identity?.matches ?? [];
          const isOnRequest = onRequestSet.has(p.number);

          const m = p.metrics ?? {};
          const qtyVal = cleanMetricValue(m.quantity?.value) ?? cleanMetricValue(docItem?.quantity);
          const unitVal = cleanMetricValue(m.unit?.value) ?? cleanMetricValue(docItem?.unit);
          const qtySummary =
            qtyVal != null
              ? `${qtyVal}${unitVal ? ` ${unitVal}` : ""}`
              : null;

          const metricRows: Array<{ label: string; value: string; quote?: string }> = [];
          if (qtySummary) {
            metricRows.push({
              label: "Количество",
              value: qtySummary,
              quote: cleanQuote(m.quantity?.quote) ?? cleanQuote(m.unit?.quote),
            });
          }
          const tot = m.total?.value as
            | { amount?: number; currency?: string }
            | undefined;
          if (tot && typeof tot === "object" && !Array.isArray(tot) && typeof tot.amount === "number") {
            metricRows.push({
              label: "Сумма позиции",
              value: `${new Intl.NumberFormat("ru-RU").format(tot.amount)}${tot.currency ? ` ${tot.currency}` : " ₽"}`,
              quote: cleanQuote(m.total?.quote),
            });
          }
          const lic = m["license-term"] ?? m.licenseTerm;
          const licText = cleanMetricValue(lic?.value);
          if (licText) {
            metricRows.push({
              label: "Срок лицензии",
              value: licText,
              quote: cleanQuote(lic?.quote),
            });
          }
          const sup = m["support-term"] ?? m.supportTerm;
          const supText = cleanMetricValue(sup?.value);
          if (supText) {
            metricRows.push({
              label: "Техподдержка",
              value: supText,
              quote: cleanQuote(sup?.quote),
            });
          }

          const posReqs = [
            ...(p.extras?.requirements ?? []),
            ...(p.details?.requirements ?? []),
          ];

          const matchTone =
            swInfo?.tone === "green"
              ? "success"
              : swInfo?.tone === "yellow"
                ? "warning"
                : swInfo?.tone === "red"
                  ? "destructive"
                  : p.status === "matched" || matches.length > 0
                    ? "success"
                    : "muted";

          const matchText =
            swInfo?.matchLabel ??
            (matches.length > 0
              ? "Есть в каталоге"
              : "Точный SKU в каталоге не найден");

          return (
            <section key={p.number} className="panel-section">
              <div className="pos-head">
                <div className="pos-title-block">
                  <h3 className="pos-title">{`${p.number}. ${subjectName}`}</h3>
                  <div className="pos-badges-row">
                    <Pill tone="outline" text={routeLabel} />
                    {!isPreFiltered ? (
                      <Pill
                        tone={matchTone}
                        icon={
                          matchTone === "success"
                            ? "circle-check"
                            : matchTone === "warning" || matchTone === "destructive"
                              ? "triangle-alert"
                              : null
                        }
                        text={matchText}
                      />
                    ) : null}
                    {isOnRequest ? (
                      <Pill tone="muted" text="Цена по запросу" />
                    ) : null}
                  </div>
                </div>
                {qtySummary ? (
                  <span className="pos-qty-badge tabular">{qtySummary}</span>
                ) : null}
              </div>

              {nameQuote ? (
                <QuoteLink
                  quote={nameQuote}
                  runId={runId}
                  jobId={jobId}
                  fromPos={p.number}
                />
              ) : null}

              {matches.length > 0 ? (
                <div className="pos-catalog-match">
                  <span className="caps">Каталог Softline</span>
                  <span>{matches.map((item) => item.name).join(" · ")}</span>
                </div>
              ) : null}

              {metricRows.length > 0 ? (
                <div className="pos-metrics-grid">
                  {metricRows.map((mr, mIdx) => (
                    <div key={mIdx} className="pos-metric-card">
                      <span className="caps">{mr.label}</span>
                      <span className="pos-metric-val tabular">{mr.value}</span>
                      {mr.quote ? (
                        <QuoteLink
                          quote={mr.quote}
                          runId={runId}
                          jobId={jobId}
                          fromPos={p.number}
                        />
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : null}

              {(p.fieldErrors ?? []).length > 0 ? (
                <div className="notice-inline notice-warning">
                  <TriangleAlert
                    size={14}
                    strokeWidth={1.75}
                    className="notice-icon"
                    aria-hidden="true"
                  />
                  <span>{p.fieldErrors!.join("; ")}</span>
                </div>
              ) : null}

              {posReqs.length > 0 ? (
                <div className="pos-reqs-block">
                  <span className="caps">Требования к позиции</span>
                  <RequirementsList
                    reqs={posReqs}
                    runId={runId}
                    jobId={jobId}
                    fromPos={p.number}
                  />
                </div>
              ) : null}
            </section>
          );
        })
      ) : docItems.length > 0 ? (
        <section className="panel-section">
          <div className="section-head">
            <div className="section-title-group">
              <h3>Позиции из карточки площадки</h3>
              <Pill tone="muted" text={`${docItems.length}`} />
            </div>
          </div>
          <p className="hint-text">
            {job.result?.preFiltered
              ? "Подробный разбор позиций не запускался, так как карточка отклонена предварительным отбором."
              : "Показан исходный перечень позиций из структуры лота на площадке."}
          </p>
          <ul className="compact-lot-items lot-items-spaced">
            {docItems.map((it, idx) => (
              <li key={it.id ?? idx}>
                <span>{`${idx + 1}. ${it.name ?? "Позиция без названия"}`}</span>
                <span className="muted tabular">
                  {[
                    it.quantity != null
                      ? `${it.quantity}${it.unit ? ` ${it.unit}` : ""}`
                      : null,
                    it.totalKopecks != null ? money(it.totalKopecks) : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <section className="panel-section">
          <p className="muted">
            {!job.result
              ? "Разбор этой карточки ещё не завершён."
              : "Отдельные позиции в тексте карточки не обнаружены — проверьте документы закупки."}
          </p>
        </section>
      )}

      {job.result && (!job.result.preFiltered || reqs.length > 0) ? (
        <section className="panel-section">
          <div className="section-head">
            <div className="section-title-group">
              <h3>Общие условия закупки</h3>
            </div>
          </div>
          <RequirementsList reqs={reqs} runId={runId} jobId={jobId} />
        </section>
      ) : null}
    </>
  );
}
