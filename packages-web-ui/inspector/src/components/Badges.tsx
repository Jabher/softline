import {
  Boxes,
  CheckCheck,
  CircleCheck,
  Clock,
  FileText,
  PackageCheck,
  PackageSearch,
  PackageX,
  ScanSearch,
  TriangleAlert,
  XCircle,
} from "lucide-react";
import type {
  DealStatusSummary,
  EligibilityKind,
  JobSummary,
  SoftwareSummary,
} from "../api";

export type PillTone =
  | "success"
  | "warning"
  | "destructive"
  | "info"
  | "mark"
  | "muted"
  | "outline";

export type PillIcon =
  | "circle-check"
  | "check-check"
  | "triangle-alert"
  | "scan-search"
  | "x-circle"
  | "clock"
  | "file-text"
  | null;

function renderIcon(name: PillIcon, size = 12) {
  switch (name) {
    case "circle-check":
      return <CircleCheck size={size} strokeWidth={1.75} aria-hidden="true" />;
    case "check-check":
      return <CheckCheck size={size} strokeWidth={1.75} aria-hidden="true" />;
    case "triangle-alert":
      return <TriangleAlert size={size} strokeWidth={1.75} aria-hidden="true" />;
    case "scan-search":
      return <ScanSearch size={size} strokeWidth={1.75} aria-hidden="true" />;
    case "x-circle":
      return <XCircle size={size} strokeWidth={1.75} aria-hidden="true" />;
    case "clock":
      return <Clock size={size} strokeWidth={1.75} aria-hidden="true" />;
    case "file-text":
      return <FileText size={size} strokeWidth={1.75} aria-hidden="true" />;
    default:
      return null;
  }
}

export function Pill({
  tone,
  icon = null,
  text,
  wrap = false,
  title,
}: {
  tone: PillTone;
  icon?: PillIcon;
  text: string;
  wrap?: boolean;
  title?: string;
}) {
  return (
    <span
      className={`pill pill-${tone}${wrap ? " pill-wrap" : ""}`}
      title={title}
    >
      {icon ? <span className="pill-icon">{renderIcon(icon, 12)}</span> : null}
      <span>{text}</span>
    </span>
  );
}

export function SoftwareBadge({
  summary,
  compact = false,
}: {
  summary?: SoftwareSummary | null;
  compact?: boolean;
}) {
  if (!summary || summary.kind === "none") {
    const idleText =
      summary?.detail && summary.detail !== "Позиции ПО не выделены"
        ? summary.detail
        : "не выделено";
    return compact ? (
      <span className="muted status-detail">{idleText}</span>
    ) : null;
  }

  const toneClass = `sw-tone-${summary.tone}`;
  const Icon =
    summary.kind === "multi"
      ? Boxes
      : summary.tone === "green"
        ? PackageCheck
        : summary.tone === "yellow"
          ? PackageSearch
          : PackageX;

  return (
    <span
      className={`sw-badge ${toneClass}${compact ? " is-compact" : ""}`}
      title={`${summary.label}: ${summary.detail}`}
    >
      <span className="sw-main">
        <span className="sw-icon">
          <Icon size={12} strokeWidth={1.75} aria-hidden="true" />
        </span>
        <span className="sw-label">{summary.label}</span>
      </span>
      {summary.detail ? <span className="sw-kind">{summary.detail}</span> : null}
    </span>
  );
}

export function VerdictPill({
  status,
  managerStatus,
  eligibilityKind,
  offerLinesCount,
  needsReview,
  statusSummary,
  layout = "inline",
}: {
  status: JobSummary["status"];
  managerStatus?: string;
  eligibilityKind: EligibilityKind | null;
  offerLinesCount: number;
  needsReview?: boolean;
  statusSummary?: DealStatusSummary | null;
  layout?: "inline" | "stack";
}) {
  if (statusSummary) {
    const iconName: PillIcon =
      statusSummary.tone === "mark" && statusSummary.icon === "triangle-alert"
        ? "scan-search"
        : statusSummary.icon;

    if (layout === "stack") {
      return (
        <div className="status-cell" title={statusSummary.fullText}>
          <Pill tone={statusSummary.tone} icon={iconName} text={statusSummary.label} />
          {statusSummary.detail ? (
            <span className="status-detail">{statusSummary.detail}</span>
          ) : null}
        </div>
      );
    }

    const inlineText = statusSummary.detail
      ? `${statusSummary.label} · ${statusSummary.detail}`
      : statusSummary.label;
    return (
      <Pill
        tone={statusSummary.tone}
        icon={iconName}
        text={inlineText}
        title={statusSummary.fullText}
      />
    );
  }

  if (status === "error") {
    return <Pill tone="destructive" icon="x-circle" text="Сбой чтения" />;
  }
  if (status === "analyzing" || status === "queued") {
    return (
      <Pill
        tone="info"
        icon="clock"
        text={status === "queued" ? "В очереди" : "Разбирается"}
      />
    );
  }
  if (status === "cancelled" || status === "interrupted") {
    return (
      <Pill
        tone={status === "interrupted" ? "warning" : "muted"}
        icon="clock"
        text={status === "cancelled" ? "Остановлена" : "Прервана"}
      />
    );
  }
  if (managerStatus === "quoted") {
    return <Pill tone="success" icon="check-check" text="КП отправлено" />;
  }
  if (managerStatus === "dismissed") {
    return <Pill tone="muted" icon="x-circle" text="Не берём" />;
  }
  if (eligibilityKind === "rejected") {
    return <Pill tone="destructive" icon="x-circle" text="Не подходит" />;
  }
  if (offerLinesCount > 0 && eligibilityKind === "eligible") {
    return <Pill tone="success" icon="circle-check" text="Готова к КП" />;
  }
  if (eligibilityKind === "eligible") {
    return <Pill tone="success" icon="circle-check" text="Подходит" />;
  }
  if (eligibilityKind === "needs-review" || needsReview) {
    return <Pill tone="mark" icon="scan-search" text="Уточнить" />;
  }
  return <Pill tone="muted" icon="circle-check" text="Разобрана" />;
}

export function RiskTags({ flags }: { flags: string[] | undefined }) {
  if (!flags?.length) return null;
  const hasPostpay = flags.includes("postpay");
  const hasUnread = flags.includes("unread-attachments");
  const hasNoSpec = !hasUnread && flags.includes("no-spec");
  const hasOverNmc = flags.includes("over-nmc");
  if (!hasPostpay && !hasUnread && !hasNoSpec && !hasOverNmc) return null;

  return (
    <div className="risk-row">
      {hasPostpay ? (
        <span className="risk-tag">
          <TriangleAlert size={12} strokeWidth={1.75} aria-hidden="true" /> Постоплата
        </span>
      ) : null}
      {hasUnread ? (
        <span className="risk-tag is-danger">
          <TriangleAlert size={12} strokeWidth={1.75} aria-hidden="true" /> Вложение не прочитано
        </span>
      ) : null}
      {hasNoSpec ? (
        <span className="risk-tag">
          <FileText size={12} strokeWidth={1.75} aria-hidden="true" /> Нет ТЗ
        </span>
      ) : null}
      {hasOverNmc ? (
        <span className="risk-tag is-danger">
          <TriangleAlert size={12} strokeWidth={1.75} aria-hidden="true" /> Выше НМЦ
        </span>
      ) : null}
    </div>
  );
}

function CriterionPill({
  label,
  ok,
}: {
  label: string;
  ok: boolean | null | undefined;
}) {
  if (ok === true) return <Pill tone="success" icon="circle-check" text={label} />;
  if (ok === false) return <Pill tone="destructive" icon="x-circle" text={label} />;
  return <Pill tone="warning" icon="triangle-alert" text={`${label}: уточнить`} />;
}

export function CriteriaStrip({
  procurement,
}: {
  procurement: {
    isSoftware: boolean | null;
    simplified: boolean | null;
    mspOnly: boolean | null;
    amountKopecks: number | null;
    status: string;
  };
}) {
  return (
    <div className="criteria-strip">
      <CriterionPill label="ПО" ok={procurement.isSoftware} />
      <CriterionPill label="Упрощённое КП" ok={procurement.simplified} />
      <CriterionPill
        label="Не только МСП"
        ok={
          procurement.mspOnly === false
            ? true
            : procurement.mspOnly === true
              ? false
              : null
        }
      />
      <CriterionPill
        label="НМЦ ≤ 1 млн ₽"
        ok={
          procurement.amountKopecks != null
            ? procurement.amountKopecks <= 100_000_000
            : null
        }
      />
      <CriterionPill
        label="Приём открыт"
        ok={
          procurement.status === "open"
            ? true
            : procurement.status === "closed"
              ? false
              : null
        }
      />
    </div>
  );
}
