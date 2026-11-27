import { Link, useParams, useSearch } from "@tanstack/react-router";
import {
  ArrowLeft,
  ExternalLink,
  Paperclip,
  TriangleAlert,
  X,
} from "lucide-react";
import { useEffect, useRef } from "react";
import { Pill } from "../components/Badges";
import {
  ATTACHMENT_STATUS_LABELS,
  collectAttachments,
  humanizeIssue,
  plural,
  safeUrl,
} from "../format";
import type { DocsSearch, RootSearch } from "../search-params";
import { useDealContext } from "./DealLayout";

function findQuoteRange(
  haystack: string,
  needle: string | undefined,
): { start: number; len: number } | null {
  if (!needle || !haystack) return null;
  const exact = haystack.indexOf(needle);
  if (exact >= 0) return { start: exact, len: needle.length };

  const trimmed = needle.trim();
  if (trimmed && trimmed !== needle) {
    const idx = haystack.indexOf(trimmed);
    if (idx >= 0) return { start: idx, len: trimmed.length };
  }

  for (const prefixLen of [64, 40, 24]) {
    const sub = trimmed.slice(0, prefixLen).trim();
    if (sub.length >= 12) {
      const idx = haystack.indexOf(sub);
      if (idx >= 0) return { start: idx, len: sub.length };
    }
  }
  return null;
}

export function DocsTab() {
  const { job } = useDealContext();
  const { runId, jobId } = useParams({ strict: false }) as {
    runId: string;
    jobId: string;
  };
  const search = useSearch({ strict: false }) as DocsSearch;
  const quote = search.quote;
  const fromPos = search.fromPos;
  const markRef = useRef<HTMLElement>(null);

  const jobAttachments = collectAttachments(job.document);
  const srcText = job.text ?? "";

  // Ищем цитату и в сегментах вложений, и в сводном тексте карточки
  let foundInSegmentKey: string | null = null;
  const segmentRanges = new Map<string, { start: number; len: number }>();

  if (quote) {
    jobAttachments.forEach((file, fIdx) => {
      file.segments.forEach((seg, sIdx) => {
        const range = findQuoteRange(seg.text ?? "", quote);
        if (range) {
          const key = `${fIdx}:${sIdx}`;
          segmentRanges.set(key, range);
          if (!foundInSegmentKey) foundInSegmentKey = key;
        }
      });
    });
  }

  const srcRange = quote ? findQuoteRange(srcText, quote) : null;
  const anyFound = Boolean(foundInSegmentKey || srcRange);

  useEffect(() => {
    if (quote && anyFound && markRef.current) {
      markRef.current.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }, [quote, anyFound, job.id]);

  let attachedFirstRef = false;
  function claimMarkRef() {
    if (attachedFirstRef) return undefined;
    attachedFirstRef = true;
    return markRef;
  }

  return (
    <>
      {quote ? (
        <div className="quote-context-bar">
          <div className="quote-context-left">
            {fromPos !== undefined ? (
              <Link
                to="/searches/$runId/deals/$jobId/positions"
                params={{ runId, jobId }}
                search={(prev) => {
                  const p = { ...(prev as Record<string, unknown>) };
                  delete p.quote;
                  delete p.fromPos;
                  return p as RootSearch;
                }}
                className="btn btn-xs btn-secondary"
              >
                <ArrowLeft size={12} strokeWidth={1.75} aria-hidden="true" />
                <span>
                  {fromPos > 0 ? `К позиции ${fromPos}` : "К позициям"}
                </span>
              </Link>
            ) : null}
            <span className="quote-context-text">
              {anyFound
                ? `Подсвечена цитата: «${quote.length > 90 ? `${quote.slice(0, 87)}…` : quote}»`
                : `Точное совпадение не найдено для: «${quote.length > 70 ? `${quote.slice(0, 67)}…` : quote}»`}
            </span>
          </div>
          <Link
            to="."
            search={(prev) => {
              const p = { ...(prev as Record<string, unknown>) };
              delete p.quote;
              delete p.fromPos;
              return p as DocsSearch;
            }}
            className="btn btn-xs btn-ghost"
            aria-label="Снять подсветку цитаты"
          >
            <X size={12} strokeWidth={1.75} aria-hidden="true" />
            <span>Снять подсветку</span>
          </Link>
        </div>
      ) : null}

      <section className="panel-section">
        <div className="section-head">
          <div className="section-title-group">
            <h3>Файлы документации</h3>
            <Pill tone="muted" text={`${jobAttachments.length}`} />
          </div>
        </div>

        {jobAttachments.length ? (
          <div className="attachments-list">
            {jobAttachments.map((file, fIdx) => {
              const href = safeUrl(file.url);
              const statusTone =
                file.status === "complete"
                  ? "success"
                  : file.status === "failed"
                    ? "destructive"
                    : "warning";

              return (
                <div
                  key={`${file.id ?? file.name}-${fIdx}`}
                  className="attachment-item"
                >
                  <div className="attachment-head">
                    <div className="attachment-name-group">
                      <Paperclip
                        size={14}
                        strokeWidth={1.75}
                        className="inline-faint-icon"
                        aria-hidden="true"
                      />
                      <span className="attachment-name">{file.name}</span>
                      <Pill
                        tone={statusTone}
                        icon={
                          file.status === "complete"
                            ? "circle-check"
                            : "triangle-alert"
                        }
                        text={
                          ATTACHMENT_STATUS_LABELS[file.status] ?? file.status
                        }
                      />
                      {file.segments.length > 0 ? (
                        <span className="hint-text tabular">
                          {plural(
                            file.segments.length,
                            "фрагмент",
                            "фрагмента",
                            "фрагментов",
                          )}
                        </span>
                      ) : null}
                    </div>
                    {href !== "#" ? (
                      <a
                        className="ext-link"
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <span>Открыть оригинал</span>
                        <ExternalLink
                          size={12}
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      </a>
                    ) : null}
                  </div>

                  {file.issues.length > 0 ? (
                    <div className="attachment-issues">
                      {file.issues.map((issue, j) => (
                        <div key={j} className="attachment-issue-line">
                          <TriangleAlert
                            size={12}
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                          <span>
                            {humanizeIssue(
                              typeof issue === "string"
                                ? issue
                                : issue?.message,
                            )}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  {file.segments.length > 0 ? (
                    <div className="attachment-segments">
                      {file.segments.map((s, sIdx) => {
                        const segKey = `${fIdx}:${sIdx}`;
                        const segMatch = segmentRanges.get(segKey);
                        const segText = s.text ?? "";
                        return (
                          <details
                            key={`${segKey}-${segMatch ? "hit" : "idle"}`}
                            className="trace-box"
                            open={Boolean(segMatch)}
                          >
                            <summary>
                              <span>{s.location}</span>
                              {segMatch ? (
                                <Pill tone="mark" text="найдена цитата" />
                              ) : null}
                            </summary>
                            <div>
                              <pre className="code-box">
                                {segMatch ? (
                                  <>
                                    {segText.slice(0, segMatch.start)}
                                    <mark ref={claimMarkRef()}>
                                      {segText.slice(
                                        segMatch.start,
                                        segMatch.start + segMatch.len,
                                      )}
                                    </mark>
                                    {segText.slice(segMatch.start + segMatch.len)}
                                  </>
                                ) : (
                                  segText
                                )}
                              </pre>
                            </div>
                          </details>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        ) : (
          <p className="hint-text prose-limit">
            Отдельные файлы в открытой карточке не обнаружены. Это не исключает
            закрытую документацию в личном кабинете площадки.
          </p>
        )}
      </section>

      <section className="panel-section">
        <div className="section-head">
          <div className="section-title-group">
            <h3>Сводный текст карточки и прочитанных документов</h3>
          </div>
        </div>
        <div id="source" className="source-box">
          {srcRange ? (
            <>
              {srcText.slice(0, srcRange.start)}
              <mark ref={claimMarkRef()}>
                {srcText.slice(srcRange.start, srcRange.start + srcRange.len)}
              </mark>
              {srcText.slice(srcRange.start + srcRange.len)}
            </>
          ) : (
            srcText || "Текст карточки пуст."
          )}
        </div>
      </section>
    </>
  );
}
