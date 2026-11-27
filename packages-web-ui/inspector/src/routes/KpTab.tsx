import { Link, useParams } from "@tanstack/react-router";
import {
  ArrowDownToLine,
  ExternalLink,
  PenLine,
  Plus,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Pill } from "../components/Badges";
import { toast } from "../components/Toaster";
import {
  buildLinesFromExtractedPositions,
  calcDraftTotals,
  calcLineStats,
  humanizeOfferReason,
  humanizeStage,
  kopecksToRubInput,
  money,
  parseRubToKopecks,
  plural,
  safeUrl,
} from "../format";
import type { RootSearch } from "../search-params";
import { useDealContext } from "./DealLayout";

export function KpTab() {
  const { job, draft, setDraft, markDirty } = useDealContext();
  const { runId, jobId } = useParams({ strict: false }) as {
    runId: string;
    jobId: string;
  };
  const [forceShowKp, setForceShowKp] = useState(false);

  useEffect(() => {
    setForceShowKp(false);
  }, [job.id]);

  const isRunning = job.status === "queued" || job.status === "analyzing";
  const effElig = job.effective.eligibility;
  const proj = job.effective.procurement;

  const nmc = proj.amountKopecks ?? job.amountKopecks ?? null;
  const totals = calcDraftTotals(draft, nmc);
  const readiness = job.effective.readiness;

  const positions = job.result?.positions ?? [];
  const docItems = job.document?.items ?? [];
  const offerReasons = (job.result?.offer?.reasons ?? [])
    .map(humanizeOfferReason)
    .filter(Boolean);
  const candidateLines = buildLinesFromExtractedPositions(job);

  const isRejected = effElig?.kind === "rejected";
  const showKpBuilder = !isRunning && (!isRejected || forceShowKp);

  const clampedRatio =
    totals.nmcRatio != null ? Math.max(0, Math.min(100, totals.nmcRatio)) : 0;
  const meterClass =
    totals.nmcRatio == null
      ? "nmc-fill-ok"
      : totals.nmcRatio > 100
        ? "nmc-fill-over"
        : totals.nmcRatio > 92
          ? "nmc-fill-warn"
          : "nmc-fill-ok";
  const meterLabel =
    totals.nmcRatio != null
      ? totals.nmcRatio > 100
        ? `КП превышает НМЦ (${totals.nmcRatio}% от ${money(nmc)}) — снизьте цену продажи перед подачей`
        : `В бюджете НМЦ: ${totals.nmcRatio}% от ${money(nmc)}`
      : nmc != null
        ? `Потолок НМЦ: ${money(nmc)} · укажите цены продажи для сверки бюджета`
        : "НМЦ в карточке не указана";

  function updateLine(
    idx: number,
    fn: (line: (typeof draft.lines)[number]) => (typeof draft.lines)[number],
  ) {
    setDraft((prev) => {
      if (!prev) return prev;
      const lines = prev.lines.map((l, i) => (i === idx ? fn(l) : l));
      return { ...prev, lines };
    });
    markDirty();
  }

  function handlePopulateFromPositions() {
    if (!candidateLines.length) return;
    setDraft((prev) => (prev ? { ...prev, lines: candidateLines } : prev));
    markDirty();
    toast(
      `В расчёт перенесено ${plural(candidateLines.length, "позиция", "позиции", "позиций")}`,
    );
  }

  return (
    <>
      {job.result?.attachmentContextTruncated ? (
        <div className="panel-alert-row">
          <div className="notice-inline notice-warning">
            <TriangleAlert
              size={14}
              strokeWidth={1.75}
              className="notice-icon"
              aria-hidden="true"
            />
            <span>
              Вложения превысили лимит чтения — разбор выполнен по тексту
              карточки. Проверьте файлы на вкладке{" "}
              <Link
                to="/searches/$runId/deals/$jobId/docs"
                params={{ runId, jobId }}
                search={(prev) => prev as RootSearch}
              >
                Документы
              </Link>
              .
            </span>
          </div>
        </div>
      ) : null}

      {isRunning ? (
        <section className="panel-section">
          <div className="pending-inline" role="status">
            <span className="spinner" aria-hidden="true" />
            <span>
              {job.status === "queued"
                ? "Карточка ждёт свободного потока разбора…"
                : humanizeStage(job.stage)}
            </span>
          </div>
        </section>
      ) : (effElig?.reasons?.length ?? 0) > 0 ||
        (!isRejected &&
          !draft.lines.length &&
          (positions.length > 0 || offerReasons.length > 0)) ||
        (isRejected && !showKpBuilder) ? (
        <section className="panel-section">
          {(effElig?.reasons ?? []).length > 0 ? (
            <div className="criteria-reasons-block">
              <span className="caps">
                {isRejected ? "Причины отсева" : "Что уточнить"}
              </span>
              <ul className="criteria-list">
                {effElig!.reasons.map((r, idx) => {
                  const methodFeat = (job.document?.features ?? []).find(
                    (f) => f.featureId === "procedure.method" && f.status === "known",
                  );
                  const rawMethod =
                    typeof methodFeat?.value === "string"
                      ? methodFeat.value.trim()
                      : "";
                  const procMethod =
                    rawMethod &&
                    /[A-ZА-ЯЁ]/.test(rawMethod) &&
                    !/[a-zа-яё]/.test(rawMethod)
                      ? rawMethod.toLowerCase().charAt(0).toUpperCase() +
                        rawMethod.toLowerCase().slice(1)
                      : rawMethod;
                  const text =
                    procMethod &&
                    /упрощённая подача кп:\s*критерий не выполнен/i.test(r)
                      ? `${r} — способ закупки: «${procMethod}»`
                      : r;
                  return <li key={idx}>{text}</li>;
                })}
              </ul>
            </div>
          ) : null}

          {!isRejected &&
          !draft.lines.length &&
          (positions.length > 0 || offerReasons.length > 0) ? (
            <div className="extracted-bridge">
              <div className="extracted-bridge-head">
                <div>
                  <strong>
                    {positions.length > 0
                      ? `В закупке ${plural(positions.length, "выделена", "выделены", "выделено")} ${plural(positions.length, "позиция", "позиции", "позиций")}, но готовый артикул с ценой не выбран`
                      : "Автоматический подбор SKU не завершился"}
                  </strong>
                  {offerReasons.length > 0 ? (
                    <ul className="bridge-reasons-list">
                      {offerReasons.slice(0, 4).map((r, i) => (
                        <li key={i}>{r}</li>
                      ))}
                    </ul>
                  ) : null}
                </div>
                {candidateLines.length > 0 ? (
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    onClick={handlePopulateFromPositions}
                  >
                    <ArrowDownToLine
                      size={14}
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span>
                      {`Перенести в расчёт КП (${candidateLines.length})`}
                    </span>
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}

          {isRejected && !showKpBuilder ? (
            <div className="rejected-fold">
              {docItems.length > 0 ? (
                <div className="rejected-items-preview">
                  <span className="caps">Состав лота с площадки</span>
                  <ul className="compact-lot-items">
                    {docItems.slice(0, 5).map((it, idx) => (
                      <li key={it.id ?? idx}>
                        <span>{it.name ?? `Позиция ${idx + 1}`}</span>
                        {it.quantity != null ? (
                          <span className="muted tabular">
                            {`${it.quantity}${it.unit ? ` ${it.unit}` : ""}`}
                          </span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <div className="rejected-fold-foot">
                <span className="hint-text">
                  Расчёт КП скрыт, так как сделка не прошла отбор по
                  критериям.
                </span>
                <button
                  type="button"
                  className="btn btn-xs btn-secondary"
                  onClick={() => setForceShowKp(true)}
                >
                  Открыть расчёт КП вручную
                </button>
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      {showKpBuilder ? (
        <>
          <section className="panel-section">
            <div className="section-head">
              <div className="section-title-group">
                <h3>Расчёт КП и маржинальности</h3>
                {!draft.lines.length ? (
                  <Pill tone="muted" icon="file-text" text="Пусто" />
                ) : readiness?.status === "ready" ? (
                  <Pill
                    tone="success"
                    icon="check-check"
                    text="Готово к подаче"
                  />
                ) : (
                  <Pill tone="warning" icon="triangle-alert" text="Черновик" />
                )}
              </div>
              <div className="dossier-cta-group">
                {!draft.lines.length && candidateLines.length > 0 ? (
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    onClick={handlePopulateFromPositions}
                  >
                    <ArrowDownToLine
                      size={14}
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span>{`Из позиций (${candidateLines.length})`}</span>
                  </button>
                ) : null}
                <button
                  type="button"
                  id="kp-add-line"
                  className="btn btn-sm btn-secondary"
                  onClick={() => {
                    setDraft((prev) =>
                      prev
                        ? {
                            ...prev,
                            lines: [
                              ...prev.lines,
                              {
                                itemId: `manual-${prev.lines.length + 1}`,
                                sku: "",
                                name: job.title.slice(0, 100) || "Лицензия ПО",
                                unit: "шт.",
                                packSize: 1,
                                packs: 1,
                                quantity: 1,
                                listPriceKopecks: null,
                                costKopecks: null,
                                sellPriceKopecks: null,
                                vatRate: 20,
                                taxTreatment: "vat",
                                taxBasis: "included",
                                manualCost: false,
                              },
                            ],
                          }
                        : prev,
                    );
                    markDirty();
                  }}
                >
                  <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
                  <span>Добавить позицию</span>
                </button>
              </div>
            </div>

            {draft.lines.length ? (
              <div className="kp-lines-frame">
                {draft.lines.map((l, idx) => {
                  const stats = calcLineStats(l, draft.discountPercent);
                  const vatVal =
                    l.taxTreatment === "no-vat"
                      ? "no-vat"
                      : l.taxTreatment === "vat-0"
                        ? "vat-0"
                        : String(l.vatRate ?? 20);
                  const catHref = safeUrl(l.catalogUrl);
                  const missingPrice = l.sellPriceKopecks == null;

                  return (
                    <div key={`${l.itemId}-${idx}`} className="kp-line-item">
                      <div className="kp-line-top">
                        <span className="kp-line-num tabular">{`${idx + 1}.`}</span>
                        <input
                          className="kp-input kp-input-name"
                          value={l.name}
                          placeholder="Наименование позиции в КП"
                          aria-label={`Позиция ${idx + 1}: наименование`}
                          onChange={(e) =>
                            updateLine(idx, (row) => ({
                              ...row,
                              name: e.target.value,
                            }))
                          }
                        />
                        <input
                          className="kp-input kp-input-sku"
                          value={l.sku}
                          placeholder="Артикул"
                          aria-label={`Позиция ${idx + 1}: артикул`}
                          onChange={(e) =>
                            updateLine(idx, (row) => ({
                              ...row,
                              sku: e.target.value,
                            }))
                          }
                        />
                        {catHref !== "#" ? (
                          <a
                            className="ext-link kp-cat-link"
                            href={catHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Открыть карточку в каталоге Softline"
                          >
                            <span>Каталог</span>
                            <ExternalLink
                              size={12}
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          </a>
                        ) : null}
                        <button
                          type="button"
                          className="btn btn-xs btn-ghost kp-del-btn"
                          aria-label={`Удалить позицию ${idx + 1}`}
                          title="Удалить позицию"
                          onClick={() => {
                            setDraft((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    lines: prev.lines.filter((_, i) => i !== idx),
                                  }
                                : prev,
                            );
                            markDirty();
                          }}
                        >
                          <Trash2 size={14} strokeWidth={1.75} aria-hidden="true" />
                        </button>
                      </div>

                      <div className="kp-line-metrics">
                        <label className="kp-cell-field">
                          <span className="caps">{`Кол-во, ${l.unit || "шт."}`}</span>
                          <input
                            className="kp-input kp-input-qty"
                            type="number"
                            min={1}
                            step={1}
                            value={l.packs}
                            onChange={(e) => {
                              const n = Math.max(
                                1,
                                Math.round(Number(e.target.value) || 1),
                              );
                              updateLine(idx, (row) => ({
                                ...row,
                                packs: n,
                                quantity: n * (row.packSize || 1),
                              }));
                            }}
                          />
                        </label>

                        <label className="kp-cell-field">
                          <span className="caps kp-cell-label-row">
                            <span>Закупка, ₽</span>
                            {l.manualCost ? (
                              <PenLine
                                size={11}
                                strokeWidth={1.75}
                                aria-hidden="true"
                              />
                            ) : null}
                          </span>
                          <input
                            className="kp-input kp-input-num"
                            type="text"
                            inputMode="decimal"
                            value={kopecksToRubInput(stats.cost)}
                            placeholder="укажите закупку"
                            onChange={(e) => {
                              const parsed = parseRubToKopecks(e.target.value);
                              updateLine(idx, (row) => ({
                                ...row,
                                costKopecks: parsed,
                                manualCost: parsed != null,
                              }));
                            }}
                          />
                        </label>

                        <label className="kp-cell-field">
                          <span className="caps">Продажа, ₽</span>
                          <input
                            className={`kp-input kp-input-num${missingPrice ? " is-needed" : ""}`}
                            type="text"
                            inputMode="decimal"
                            value={kopecksToRubInput(l.sellPriceKopecks)}
                            placeholder="укажите цену"
                            onChange={(e) =>
                              updateLine(idx, (row) => ({
                                ...row,
                                sellPriceKopecks: parseRubToKopecks(
                                  e.target.value,
                                ),
                              }))
                            }
                          />
                        </label>

                        <label className="kp-cell-field">
                          <span className="caps">НДС</span>
                          <select
                            className="kp-select-vat"
                            value={vatVal}
                            onChange={(e) => {
                              const v = e.target.value;
                              updateLine(idx, (row) =>
                                v === "no-vat"
                                  ? {
                                      ...row,
                                      taxTreatment: "no-vat",
                                      vatRate: null,
                                    }
                                  : v === "vat-0"
                                    ? {
                                        ...row,
                                        taxTreatment: "vat-0",
                                        vatRate: 0,
                                      }
                                    : {
                                        ...row,
                                        taxTreatment: "vat",
                                        vatRate: Number(v),
                                      },
                              );
                            }}
                          >
                            <option value="20">20%</option>
                            <option value="22">22%</option>
                            <option value="0">0%</option>
                            <option value="vat-0">Льгота 0%</option>
                            <option value="no-vat">Без НДС</option>
                          </select>
                        </label>

                        <div className="kp-cell-computed">
                          <span className="caps">Сумма КП</span>
                          <span
                            className={`kp-computed-val tabular ${stats.revTotal != null ? "" : "muted"}`}
                          >
                            {money(stats.revTotal, "по запросу")}
                          </span>
                        </div>

                        <div className="kp-cell-computed">
                          <span className="caps">Маржа</span>
                          <span
                            className={`kp-computed-val tabular ${
                              stats.profit == null
                                ? "muted"
                                : stats.profit >= 0
                                  ? "kp-margin-pos"
                                  : "kp-margin-neg"
                            }`}
                          >
                            {stats.profit != null
                              ? `${money(stats.profit)} (${stats.marginPct}%)`
                              : "нет закупки"}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="empty-note">
                <p>
                  В расчёте КП пока нет строк.{" "}
                  {candidateLines.length > 0
                    ? "Перенесите выделенные позиции закупки одной кнопкой или добавьте строку вручную."
                    : "Добавьте позицию вручную, чтобы посчитать маржу и подготовить PDF."}
                </p>
              </div>
            )}

            <div className="kp-summary-grid" id="kp-summary">
              <div className="kp-stat">
                <span className="caps">Итого КП</span>
                <span
                  className={`kp-stat-val ${totals.revenueKopecks != null ? "" : "is-placeholder"}`}
                  id="kp-rev-val"
                >
                  {money(
                    totals.revenueKopecks,
                    draft.lines.length ? "по запросу" : "пусто",
                  )}
                </span>
              </div>
              <div className="kp-stat">
                <span className="caps">Себестоимость</span>
                <span
                  className={`kp-stat-val ${totals.costKopecks != null ? "" : "is-placeholder"}`}
                  id="kp-cost-val"
                >
                  {money(
                    totals.costKopecks,
                    draft.lines.length ? "укажите закупку" : "пусто",
                  )}
                </span>
              </div>
              <div className="kp-stat">
                <span className="caps">Маржа</span>
                <span
                  className={`kp-stat-val ${
                    totals.profitKopecks == null
                      ? "is-placeholder"
                      : totals.profitKopecks >= 0
                        ? "kp-margin-pos"
                        : "kp-margin-neg"
                  }`}
                  id="kp-profit-val"
                >
                  {totals.profitKopecks != null
                    ? `${money(totals.profitKopecks)} (${totals.marginPercent}%)`
                    : "не посчитана"}
                </span>
              </div>
              <div className="kp-stat">
                <span className="caps">Запас до НМЦ</span>
                <span
                  className={`kp-stat-val ${
                    totals.nmcDelta == null
                      ? "is-placeholder"
                      : totals.nmcDelta >= 0
                        ? "kp-margin-pos"
                        : "kp-margin-neg"
                  }`}
                  id="kp-nmc-val"
                >
                  {totals.nmcDelta != null
                    ? totals.nmcDelta >= 0
                      ? `−${money(totals.nmcDelta)}`
                      : `+${money(Math.abs(totals.nmcDelta))}`
                    : money(nmc, "НМЦ не указана")}
                </span>
              </div>
            </div>

            <div
              className="nmc-bar-box"
              id="nmc-bar"
              role="meter"
              aria-labelledby="nmc-meter-label"
              aria-valuenow={Math.round(clampedRatio)}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div className="nmc-bar-head">
                <span id="nmc-meter-label">{meterLabel}</span>
              </div>
              <svg
                className="nmc-meter-svg"
                viewBox="0 0 100 6"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <rect className="nmc-track" x={0} y={0} width={100} height={6} />
                <rect
                  id="nmc-meter-fill"
                  className={meterClass}
                  x={0}
                  y={0}
                  width={clampedRatio}
                  height={6}
                />
              </svg>
            </div>
          </section>

          <section className="panel-section">
            <div className="section-head">
              <div className="section-title-group">
                <h3>Реквизиты бланка КП</h3>
              </div>
              <span className="hint-text">
                Нужны для выпуска чистового PDF без пометки «Черновик»
              </span>
            </div>

            <div className="kp-fields-grid">
              <label className="field-block">
                <span className="caps field-label">Получатель (заказчик)</span>
                <input
                  type="text"
                  className={!draft.customer.trim() ? "is-needed" : undefined}
                  placeholder="Полное наименование организации"
                  value={draft.customer}
                  onChange={(e) => {
                    setDraft((prev) =>
                      prev ? { ...prev, customer: e.target.value } : prev,
                    );
                    markDirty();
                  }}
                />
              </label>

              <label className="field-block">
                <span className="caps field-label">
                  Срок действия КП (ГГГГ-ММ-ДД)
                </span>
                <input
                  type="text"
                  className={
                    !draft.quoteValidUntil.trim() ? "is-needed" : undefined
                  }
                  placeholder="2026-12-31"
                  value={draft.quoteValidUntil}
                  onChange={(e) => {
                    setDraft((prev) =>
                      prev ? { ...prev, quoteValidUntil: e.target.value } : prev,
                    );
                    markDirty();
                  }}
                />
              </label>

              <label className="field-block">
                <span className="caps field-label">Условия оплаты</span>
                <input
                  type="text"
                  className={!draft.payment.trim() ? "is-needed" : undefined}
                  placeholder="Предоплата 100% в течение 5 рабочих дней"
                  value={draft.payment}
                  onChange={(e) => {
                    setDraft((prev) =>
                      prev ? { ...prev, payment: e.target.value } : prev,
                    );
                    markDirty();
                  }}
                />
              </label>

              <label className="field-block">
                <span className="caps field-label">Срок поставки</span>
                <input
                  type="text"
                  className={!draft.delivery.trim() ? "is-needed" : undefined}
                  placeholder="5 рабочих дней с даты оплаты"
                  value={draft.delivery}
                  onChange={(e) => {
                    setDraft((prev) =>
                      prev ? { ...prev, delivery: e.target.value } : prev,
                    );
                    markDirty();
                  }}
                />
              </label>

              <label className="field-block field-span-2">
                <span className="caps field-label">Формат договора</span>
                <input
                  type="text"
                  placeholder="Счёт-оферта / шаблон поставщика / шаблон заказчика"
                  value={draft.contract}
                  onChange={(e) => {
                    setDraft((prev) =>
                      prev ? { ...prev, contract: e.target.value } : prev,
                    );
                    markDirty();
                  }}
                />
              </label>
            </div>
          </section>
        </>
      ) : null}
    </>
  );
}
