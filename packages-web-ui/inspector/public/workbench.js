const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[c],
  );

// --- Знаки (1.5px Lucide-стилистика) ---
const ICON_PATHS = {
  "circle-check":
    '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
  "check-check":
    '<path d="M18 6 7 17l-5-5"/><path d="m22 10-7.5 7.5L13 16"/>',
  "triangle-alert":
    '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  "x-circle":
    '<circle cx="12" cy="12" r="10"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/>',
  clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  "file-text":
    '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>',
  download:
    '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>',
  mail: '<rect width="20" height="16" x="2" y="4" rx="0"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>',
  "external-link":
    '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  sparkles:
    '<path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/><path d="M20 3v4"/><path d="M22 5h-4"/>',
  "pen-line":
    '<path d="M12 20h9"/><path d="M16.376 3.622a1 1 0 0 1 3.002 3.002L7.368 18.635a2 2 0 0 1-.855.506l-2.872.838a.5.5 0 0 1-.62-.62l.838-2.872a2 2 0 0 1 .506-.854z"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  trash:
    '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>',
  copy: '<rect width="14" height="14" x="8" y="8"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  eye: '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>',
  refresh:
    '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  "sun-moon":
    '<path d="M12 8a2.83 2.83 0 0 0 4 4 4 4 0 1 1-4-4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.9 4.9 1.4 1.4"/><path d="m17.7 17.7 1.4 1.4"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.3 17.7-1.4 1.4"/><path d="m19.1 4.9-1.4 1.4"/>',
};

function icon(name, size = 14) {
  const path = ICON_PATHS[name];
  if (!path) return "";
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
}

// --- Склонения и форматтеры (русский язык по стандарту Клея) ---
const ruPlural = new Intl.PluralRules("ru-RU");
function plural(n, one, few, many) {
  const rule = ruPlural.select(Math.abs(n));
  if (rule === "one") return `${n} ${one}`;
  if (rule === "few") return `${n} ${few}`;
  return `${n} ${many}`;
}

const money = (kopecks) =>
  kopecks == null
    ? "—"
    : new Intl.NumberFormat("ru-RU", {
        style: "currency",
        currency: "RUB",
        maximumFractionDigits: 2,
      }).format(kopecks / 100);

const kopecksToRubInput = (kopecks) =>
  kopecks == null ? "" : String(Math.round((kopecks / 100) * 100) / 100);

const parseRubToKopecks = (raw) => {
  const s = String(raw ?? "")
    .replace(/\s+/g, "")
    .replace(",", ".");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
};

const SOURCE_LABELS = {
  "b2b-center": "B2B-Center",
  bidzaar: "Bidzaar",
  roseltorg: "Росэлторг · ПКО",
};

const MANAGER_STATUS_LABELS = {
  new: "Новая",
  "in-progress": "В работе",
  quoted: "КП отправлено",
  dismissed: "Не берём",
};

const ATTACHMENT_STATUS_LABELS = {
  complete: "Прочитано",
  partial: "Частично",
  "needs-ocr": "Нужен OCR",
  failed: "Недоступно",
  "not-read": "Не загружалось",
};

const OPS_LABELS = {
  yesno: "Проверка условия",
  tags: "Подбор по тегам",
  extraction: "Извлечение полей",
  discover: "Поиск требований",
  position: "Непокрытая позиция",
  product: "Каталог Softline",
};

function formatDeadline(iso) {
  if (!iso) return { text: "Не указан", state: "none", full: "Срок подачи не указан" };
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return { text: "Не указан", state: "none", full: "Срок подачи не указан" };
  const diff = t - Date.now();
  const full = new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(t));
  if (diff <= 0) return { text: "Истёк", state: "expired", full: `Истёк (${full})` };
  const mins = Math.floor(diff / 60000);
  const hours = Math.floor(mins / 60);
  if (hours < 24) {
    const remM = mins % 60;
    const label = hours > 0 ? `${hours} ч ${remM} м` : `${mins} мин`;
    return { text: label, state: "urgent", full };
  }
  const days = Math.floor(hours / 24);
  if (days <= 3) {
    return { text: `${days} дн. ${hours % 24} ч`, state: "soon", full };
  }
  const shortDate = new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(t));
  return { text: shortDate, state: "normal", full };
}

function humanizeCoverage(run) {
  if (!run) return "";
  if (run.scanProgress && ["collecting", "cancelling"].includes(run.status)) {
    return `Сбор карточек: ${run.scanProgress.completed} из ${run.scanProgress.discovered}`;
  }
  const covs = Array.isArray(run.coverage)
    ? run.coverage
    : run.coverage
      ? [run.coverage]
      : [];
  const c = covs[0];
  if (!c) return run.error ? `Ошибка: ${run.error}` : "";
  const src = SOURCE_LABELS[c.sourceId] ?? c.sourceId ?? "Площадка";
  const scope =
    c.status === "complete"
      ? "полный охват"
      : c.status === "failed"
        ? "не удалось прочитать"
        : "первая страница, частичный охват";
  return `${src}: прочитано ${c.read ?? 0} из ${c.discovered ?? 0} · ${scope}`;
}

function humanizeIssue(msg) {
  const s = String(msg ?? "").trim();
  if (/Source returned HTML instead of a file/i.test(s)) {
    return "Площадка вернула страницу вместо файла (закрыто авторизацией)";
  }
  if (/Attachment has no public URL/i.test(s)) {
    return "У вложения нет открытой ссылки для скачивания";
  }
  if (/exceeds 20 MiB|budget exceeded/i.test(s)) {
    return "Файл превышает допустимый объём чтения";
  }
  return s;
}

function safeUrl(url) {
  return /^https?:\/\//i.test(String(url ?? "")) ? String(url) : "#";
}

function pill(tone, iconName, text) {
  return `<span class="pill pill-${esc(tone)}">${iconName ? `<span class="pill-icon">${icon(iconName, 12)}</span>` : ""}<span>${esc(text)}</span></span>`;
}

// --- Состояние приложения ---
const urlParams = new URLSearchParams(location.search);
let runId = urlParams.get("run") ?? localStorage.getItem("forge-run") ?? "";
let jobId = urlParams.get("job") ?? "";
let inspectorMode = localStorage.getItem("forge-inspector-mode") === "true";

let runsList = [];
let run = null;
let detail = null;
let tab = "kp";
let page = 0;
let operation = "";
let tracePage = 0;
let busy = false;
let refreshing = false;
let pollTimer = null;

// Черновик калькулятора КП и маржи (не сбрасывается при фоновом обновлении)
let kpDraft = null;
let kpDirty = false;
let mailContext = null; // { kind: "digest" | "job", jobId?: string }

// --- Тостер (Клей) ---
function showToast(text, tone = "neutral") {
  const box = $("#toaster");
  const el = document.createElement("div");
  el.className = `toast ${tone === "success" ? "is-success" : tone === "error" ? "is-error" : ""}`;
  el.setAttribute("role", tone === "error" ? "alert" : "status");
  el.innerHTML = `<span>${esc(text)}</span><button type="button" class="toast-close" aria-label="Закрыть">✕</button>`;
  const close = () => el.remove();
  el.querySelector(".toast-close").onclick = close;
  box.appendChild(el);
  setTimeout(close, tone === "error" ? 10000 : 4500);
}

// --- Сеть ---
async function api(path, body, method = "POST") {
  const response = await fetch(
    path,
    body === undefined
      ? {}
      : {
          method,
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        },
  );
  const value = await response.json();
  if (!response.ok) throw Error(value.error ?? `Ошибка запроса (HTTP ${response.status})`);
  return value;
}

const base = () => `/api/runs/${encodeURIComponent(runId)}`;

function syncUrl() {
  const next = new URLSearchParams();
  if (runId) next.set("run", runId);
  if (jobId) next.set("job", jobId);
  const qs = next.toString();
  history.replaceState(null, "", qs ? `/?${qs}` : "/");
}

// --- Тема ---
function applySavedTheme() {
  const saved = localStorage.getItem("kley.theme");
  if (saved === "light" || saved === "dark") {
    document.documentElement.dataset.theme = saved;
  } else {
    delete document.documentElement.dataset.theme;
  }
}

$("#theme").innerHTML = icon("sun-moon", 16);
$("#theme").onclick = () => {
  const current = document.documentElement.dataset.theme;
  const sysDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches;
  const effectiveDark = current ? current === "dark" : sysDark;
  const next = effectiveDark ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  localStorage.setItem("kley.theme", next);
};
applySavedTheme();

// Статические иконки шапки
$("#icon-collect").innerHTML = icon("plus", 14);
$("#icon-mail-digest").innerHTML = icon("mail", 14);
$("#icon-xlsx").innerHTML = icon("download", 14);
$("#icon-search").innerHTML = icon("search", 14);
$("#icon-launch-sparkles").innerHTML = icon("sparkles", 14);

function renderInspectorToggle() {
  const btn = $("#toggle-inspector");
  btn.setAttribute("aria-pressed", String(inspectorMode));
}
renderInspectorToggle();

$("#toggle-inspector").onclick = () => {
  inspectorMode = !inspectorMode;
  localStorage.setItem("forge-inspector-mode", String(inspectorMode));
  renderInspectorToggle();
  if (!inspectorMode && (tab === "calls" || tab === "raw")) {
    tab = "kp";
  }
  renderRunSelector();
  renderDetail();
};

// --- Сортировка и фильтрация очереди ---
function verdictPill(j) {
  if (j.status === "error") return pill("destructive", "x-circle", "Сбой чтения");
  if (j.status === "analyzing" || j.status === "queued") {
    return pill("info", "clock", j.status === "queued" ? "В очереди" : "Разбирается");
  }
  if (j.status === "cancelled" || j.status === "interrupted") {
    return pill("muted", "clock", j.status === "cancelled" ? "Остановлена" : "Прервана");
  }
  if (j.managerStatus === "quoted") return pill("success", "check-check", "КП отправлено");
  if (j.managerStatus === "dismissed") return pill("muted", "x-circle", "Не берём");
  if (j.eligibilityKind === "rejected") return pill("destructive", "x-circle", "Не подходит");
  if ((j.offerLinesCount ?? 0) > 0 && j.eligibilityKind === "eligible") {
    return pill("success", "circle-check", "Готова к КП");
  }
  if (j.eligibilityKind === "eligible") return pill("success", "circle-check", "Подходит");
  if (j.eligibilityKind === "needs-review" || j.needsReview) {
    return pill("mark", "triangle-alert", "Уточнить");
  }
  return pill("muted", "circle-check", "Разобрана");
}

function priorityBucket(j) {
  if (j.managerStatus === "dismissed") return 7;
  if (j.status === "error") return 5;
  if (j.eligibilityKind === "rejected") return 6;
  if (j.status === "analyzing" || j.status === "queued") return 4;
  if (j.eligibilityKind === "eligible" && (j.offerLinesCount ?? 0) > 0) return 0;
  if (j.eligibilityKind === "eligible") return 1;
  if ((j.offerLinesCount ?? 0) > 0) return 2;
  return 3; // needs-review
}

function filteredJobs() {
  const q = $("#search").value.trim().toLowerCase();
  const triage = $("#triage").value;
  let rows = (run?.jobs ?? []).filter((j) => {
    const hay = `${j.title} ${j.procurementId} ${j.customer ?? ""} ${(j.matches ?? []).join(" ")} ${j.error ?? ""}`.toLowerCase();
    if (q && !hay.includes(q)) return false;
    if (triage === "active") return j.managerStatus !== "dismissed" && j.eligibilityKind !== "rejected";
    if (triage === "work") {
      return (
        j.managerStatus !== "dismissed" &&
        j.eligibilityKind !== "rejected" &&
        (j.eligibilityKind === "eligible" || (j.offerLinesCount ?? 0) > 0)
      );
    }
    if (triage === "urgent") {
      return (
        j.managerStatus !== "dismissed" &&
        j.eligibilityKind !== "rejected" &&
        j.riskFlags?.includes("urgent")
      );
    }
    if (triage === "review") {
      return (
        j.managerStatus !== "dismissed" &&
        (j.eligibilityKind === "needs-review" || j.needsReview)
      );
    }
    if (triage === "matched") return (j.offerLinesCount ?? 0) > 0 || (j.matches?.length ?? 0) > 0;
    if (triage === "rejected") return j.eligibilityKind === "rejected";
    if (triage === "error") return j.status === "error";
    if (triage === "dismissed") return j.managerStatus === "dismissed";
    return true;
  });

  const sort = $("#sort").value;
  rows.sort((a, b) => {
    if (sort === "priority") {
      const pa = priorityBucket(a);
      const pb = priorityBucket(b);
      if (pa !== pb) return pa - pb;
      const da = a.deadline ? Date.parse(a.deadline) : Number.MAX_SAFE_INTEGER;
      const db = b.deadline ? Date.parse(b.deadline) : Number.MAX_SAFE_INTEGER;
      const aActive = da > Date.now() ? da : Number.MAX_SAFE_INTEGER;
      const bActive = db > Date.now() ? db : Number.MAX_SAFE_INTEGER;
      if (aActive !== bActive) return aActive - bActive;
      return (b.amountKopecks ?? -1) - (a.amountKopecks ?? -1);
    }
    if (sort === "deadline") {
      const da = a.deadline ? Date.parse(a.deadline) : Number.MAX_SAFE_INTEGER;
      const db = b.deadline ? Date.parse(b.deadline) : Number.MAX_SAFE_INTEGER;
      return da - db;
    }
    if (sort === "amount") return (b.amountKopecks ?? -1) - (a.amountKopecks ?? -1);
    if (sort === "title") return a.title.localeCompare(b.title, "ru");
    return 0;
  });
  return rows;
}

function renderRiskTags(j) {
  const tags = [];
  if (j.riskFlags?.includes("postpay")) {
    tags.push(`<span class="risk-tag">${icon("triangle-alert", 11)} Постоплата</span>`);
  }
  if (j.riskFlags?.includes("unread-attachments")) {
    tags.push(`<span class="risk-tag is-danger">${icon("triangle-alert", 11)} Скан / вложение не прочитано</span>`);
  } else if (j.riskFlags?.includes("no-spec")) {
    tags.push(`<span class="risk-tag">${icon("file-text", 11)} Нет ТЗ</span>`);
  }
  if (j.riskFlags?.includes("over-nmc")) {
    tags.push(`<span class="risk-tag is-danger">${icon("triangle-alert", 11)} Выше НМЦ</span>`);
  }
  return tags.length ? `<div class="risk-row">${tags.join("")}</div>` : "";
}

function renderKpiBar() {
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
  const total = run?.jobs?.length ?? 0;
  $("#kpi-work-count").textContent = String(bc.inWork);
  $("#kpi-work-sub").textContent = bc.offerReady
    ? `${plural(bc.offerReady, "сделка", "сделки", "сделок")} с комплектом КП`
    : "Подходящие и с комплектом";

  $("#kpi-urgent-count").textContent = String(bc.urgent);
  $("#kpi-urgent-sub").textContent = bc.urgent
    ? "Подача в ближайшие 24 ч"
    : "Горящих сроков нет";

  $("#kpi-review-count").textContent = String(bc.needsReview);
  $("#kpi-review-sub").textContent = bc.needsReview
    ? "Нужна проверка условий или ТЗ"
    : "Все условия определены";

  $("#kpi-all-count").textContent = String(total);
  $("#kpi-all-sub").textContent = total
    ? `Отсеяно ${bc.rejected} · ошибок ${bc.errors} · НМЦ ${money(bc.totalActiveAmountKopecks)}`
    : "Запустите сбор или выберите выпуск";

  const curTriage = $("#triage").value;
  for (const tile of $$("[data-kpi]")) {
    const k = tile.dataset.kpi;
    const pressed =
      (k === "work" && curTriage === "work") ||
      (k === "urgent" && curTriage === "urgent") ||
      (k === "review" && curTriage === "review") ||
      (k === "all" && (curTriage === "active" || curTriage === "all"));
    tile.setAttribute("aria-pressed", String(pressed));
  }
}

function renderRows() {
  renderKpiBar();
  const rows = filteredJobs();
  page = Math.min(page, Math.max(0, Math.ceil(rows.length / 50) - 1));
  const slice = rows.slice(page * 50, (page + 1) * 50);

  $("#rows").innerHTML = slice
    .map((j) => {
      const dl = formatDeadline(j.deadline);
      const dlClass =
        dl.state === "urgent" || dl.state === "expired"
          ? "deadline-urgent"
          : dl.state === "soon"
            ? "deadline-soon"
            : "muted";
      const metaParts = [
        SOURCE_LABELS[j.sourceId] ?? j.sourceId ?? null,
        j.customer ? j.customer : null,
        j.sourceItems ? plural(j.sourceItems, "позиция", "позиции", "позиций") : null,
        j.attachmentsCount > 0
          ? `${j.attachmentsCompleteCount ?? 0}/${j.attachmentsCount} влож.`
          : null,
      ].filter(Boolean);
      const matchHtml = j.matches?.length
        ? `<div class="row-match">↳ ${esc(j.matches.slice(0, 3).join(", "))}${j.matches.length > 3 ? ` +${j.matches.length - 3}` : ""}</div>`
        : "";
      const editedHtml = j.managerEdited
        ? ` <span class="edited-mark" title="Отредактировано менеджером">${icon("pen-line", 11)}</span>`
        : "";
      const offerText =
        j.offerTotalKopecks != null
          ? `КП: ${money(j.offerTotalKopecks)}`
          : j.offerLinesCount > 0
            ? "КП: без цен"
            : "";

      return `<tr class="queue-row${j.id === jobId ? " row-selected" : ""}${j.managerStatus === "dismissed" ? " row-dismissed" : ""}" data-job-row="${esc(j.id)}">
        <td>
          <button type="button" class="row-title-btn" data-job="${esc(j.id)}">${esc(j.title)}${editedHtml}</button>
          <div class="row-meta">${esc(metaParts.join(" · "))}</div>
          ${matchHtml}
          ${renderRiskTags(j)}
        </td>
        <td>
          ${verdictPill(j)}
          ${j.status === "analyzing" && j.stage ? `<div class="row-meta">${esc(j.stage)}</div>` : ""}
          ${j.error ? `<div class="row-meta">${esc(j.error)}</div>` : ""}
        </td>
        <td class="num deadline-cell ${dlClass}" title="${esc(dl.full)}">${esc(dl.text)}</td>
        <td class="num">
          <div class="amount-main">${esc(money(j.amountKopecks))}</div>
          ${offerText ? `<div class="amount-sub${j.offerTotalKopecks != null ? " has-offer" : ""}">${esc(offerText)}</div>` : ""}
        </td>
      </tr>`;
    })
    .join("");

  const empty = $("#empty");
  empty.hidden = rows.length > 0;
  if (rows.length === 0) {
    if (run?.jobs?.length) {
      $("#empty-title").textContent = "По выбранным условиям сделок нет";
      $("#empty-desc").textContent =
        "Сбросьте фильтр на «Все сделки» или измените поисковый запрос.";
      $("#empty-collect").hidden = true;
    } else if (run && ["collecting", "analyzing"].includes(run.status)) {
      $("#empty-title").textContent = "Идёт сбор карточек с площадки…";
      $("#empty-desc").textContent =
        "Как только карточки загрузятся, они появятся в очереди.";
      $("#empty-collect").hidden = true;
    } else {
      $("#empty-title").textContent = "Сделок пока нет";
      $("#empty-desc").textContent =
        "Запустите новый сбор с B2B-Center или Bidzaar — подходящие закупки и черновики КП появятся здесь.";
      $("#empty-collect").hidden = false;
    }
  }

  $("#count").textContent = `${rows.length} из ${run?.jobs.length ?? 0}`;
  $("#page").textContent = `${page + 1} / ${Math.max(1, Math.ceil(rows.length / 50))}`;
  $("#prev").disabled = page === 0;
  $("#next").disabled = (page + 1) * 50 >= rows.length;
}

function renderRunSelector() {
  $("#runs").innerHTML = runsList.length
    ? runsList
        .map((r) => {
          const dt = new Intl.DateTimeFormat("ru-RU", {
            day: "2-digit",
            month: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
          }).format(new Date(r.createdAt));
          const src = SOURCE_LABELS[r.config?.sourceId] ?? r.config?.sourceId ?? "Выпуск";
          const cnt = plural(r.jobs?.length ?? 0, "сделка", "сделки", "сделок");
          const modelPart = inspectorMode ? ` · ${r.config.model}` : "";
          return `<option value="${esc(r.id)}">${esc(`${dt} · ${src} · ${cnt}${modelPart}`)}</option>`;
        })
        .join("")
    : '<option value="">Выпусков пока нет</option>';
  $("#runs").value = runId;
}

// --- Черновик КП и калькулятор маржи ---
function initKpDraft(d) {
  const effProc = d.effective?.procurement ?? d.result?.procurementProjection ?? d.document ?? {};
  const effOffer = d.effective?.offer ?? d.result?.offer ?? null;
  const effMargin = d.effective?.margin ?? null;
  const m = d.manager ?? {};

  const lines = (effOffer?.lines ?? []).map((l, idx) => {
    const saved = Array.isArray(m.lines) ? m.lines[idx] : null;
    const costMatch = effMargin?.lineCosts?.find((c) => c.itemId === l.itemId);
    const listPriceKopecks =
      saved?.listPriceKopecks ?? costMatch?.listPriceKopecks ?? l.product?.priceKopecks ?? null;
    const costKopecks =
      saved?.costKopecks ?? costMatch?.costUnitKopecks ?? null;
    const sellPriceKopecks = l.product?.priceKopecks ?? null;
    return {
      itemId: l.itemId ?? `line-${idx + 1}`,
      sku: l.product?.sku ?? `POS-${idx + 1}`,
      name: l.product?.name ?? "Позиция ПО",
      unit: l.product?.unit ?? "шт.",
      packSize: l.product?.packSize ?? 1,
      packs: l.packs > 0 ? l.packs : 1,
      quantity: l.quantity > 0 ? l.quantity : 1,
      listPriceKopecks,
      costKopecks,
      sellPriceKopecks,
      vatRate: l.product?.vatRate ?? 20,
      taxTreatment: l.product?.taxTreatment ?? "vat",
      taxBasis: l.product?.taxBasis ?? "included",
    };
  });

  kpDraft = {
    jobId: d.id,
    status: m.status ?? "new",
    note: m.note ?? "",
    customer: effProc.customer ?? "",
    payment: effProc.payment ?? "",
    contract: effProc.contract ?? "",
    delivery: effProc.delivery ?? "",
    quoteValidUntil: effProc.quoteValidUntil ?? "",
    discountPercent: m.discountPercent ?? null,
    lines,
  };
  kpDirty = false;
}

function calcLineStats(line, discountPercent) {
  const packs = Number(line.packs) > 0 ? Math.round(Number(line.packs)) : 1;
  const sell = line.sellPriceKopecks;
  const list = line.listPriceKopecks ?? sell;
  const cost =
    line.costKopecks != null
      ? line.costKopecks
      : discountPercent != null && list != null
        ? Math.round(list * (1 - discountPercent / 100))
        : null;
  const revTotal = sell != null ? Math.round(packs * sell) : null;
  const costTotal = cost != null ? Math.round(packs * cost) : null;
  const profit = revTotal != null && costTotal != null ? revTotal - costTotal : null;
  const marginPct =
    revTotal != null && revTotal > 0 && profit != null
      ? Math.round((profit / revTotal) * 1000) / 10
      : null;
  return { packs, sell, cost, revTotal, costTotal, profit, marginPct };
}

function calcDraftTotals(draft, nmcKopecks) {
  let rev = 0;
  let revComplete = draft.lines.length > 0;
  let cost = 0;
  let costComplete = draft.lines.length > 0;
  for (const l of draft.lines) {
    const s = calcLineStats(l, draft.discountPercent);
    if (s.revTotal == null) revComplete = false;
    else rev += s.revTotal;
    if (s.costTotal == null) costComplete = false;
    else cost += s.costTotal;
  }
  const revenueKopecks = revComplete ? rev : null;
  const costKopecks = costComplete ? cost : null;
  const profitKopecks =
    revenueKopecks != null && costKopecks != null ? revenueKopecks - costKopecks : null;
  const marginPercent =
    revenueKopecks != null && revenueKopecks > 0 && profitKopecks != null
      ? Math.round((profitKopecks / revenueKopecks) * 1000) / 10
      : null;
  const nmcRatio =
    nmcKopecks != null && nmcKopecks > 0 && revenueKopecks != null
      ? Math.round((revenueKopecks / nmcKopecks) * 1000) / 10
      : null;
  const nmcDelta =
    nmcKopecks != null && nmcKopecks > 0 && revenueKopecks != null
      ? nmcKopecks - revenueKopecks
      : null;
  return { revenueKopecks, costKopecks, profitKopecks, marginPercent, nmcRatio, nmcDelta };
}

function updateKpLiveDom() {
  if (!kpDraft || !detail) return;
  const nmc = detail.effective?.procurement?.amountKopecks ?? detail.amountKopecks ?? null;
  for (let i = 0; i < kpDraft.lines.length; i++) {
    const stats = calcLineStats(kpDraft.lines[i], kpDraft.discountPercent);
    const sumEl = $(`[data-kp-sum="${i}"]`);
    const margEl = $(`[data-kp-margin="${i}"]`);
    const costInput = $(`[data-kp-field="cost"][data-idx="${i}"]`);
    if (costInput && document.activeElement !== costInput && kpDraft.lines[i].costKopecks == null) {
      costInput.value = kopecksToRubInput(stats.cost);
    }
    if (sumEl) sumEl.textContent = stats.revTotal != null ? money(stats.revTotal) : "По запросу";
    if (margEl) {
      if (stats.profit != null) {
        margEl.textContent = `${money(stats.profit)} (${stats.marginPct}%)`;
        margEl.className = `kp-margin-cell ${stats.profit >= 0 ? "kp-margin-pos" : "kp-margin-neg"}`;
      } else {
        margEl.textContent = "—";
        margEl.className = "kp-margin-cell muted";
      }
    }
  }
  const t = calcDraftTotals(kpDraft, nmc);
  if ($("#kp-rev-val")) $("#kp-rev-val").textContent = t.revenueKopecks != null ? money(t.revenueKopecks) : "По запросу";
  if ($("#kp-cost-val")) $("#kp-cost-val").textContent = t.costKopecks != null ? money(t.costKopecks) : "Укажите закупку";
  if ($("#kp-profit-val")) {
    $("#kp-profit-val").textContent =
      t.profitKopecks != null ? `${money(t.profitKopecks)} (${t.marginPercent}%)` : "—";
    $("#kp-profit-val").className = `kp-stat-val ${
      t.profitKopecks == null ? "" : t.profitKopecks >= 0 ? "kp-margin-pos" : "kp-margin-neg"
    }`;
  }
  if ($("#kp-nmc-val")) {
    $("#kp-nmc-val").textContent =
      t.nmcDelta != null
        ? t.nmcDelta >= 0
          ? `−${money(t.nmcDelta)} от НМЦ`
          : `+${money(Math.abs(t.nmcDelta))} выше НМЦ`
        : nmc != null
          ? money(nmc)
          : "НМЦ неизвестна";
    $("#kp-nmc-val").className = `kp-stat-val ${
      t.nmcDelta == null ? "" : t.nmcDelta >= 0 ? "kp-margin-pos" : "kp-margin-neg"
    }`;
  }
  const rect = $("#nmc-meter-fill");
  const meterLabel = $("#nmc-meter-label");
  if (rect && meterLabel) {
    if (t.nmcRatio != null) {
      const clamped = Math.max(0, Math.min(100, t.nmcRatio));
      rect.setAttribute("width", String(clamped));
      rect.setAttribute(
        "class",
        t.nmcRatio > 100
          ? "nmc-fill-over"
          : t.nmcRatio > 92
            ? "nmc-fill-warn"
            : "nmc-fill-ok",
      );
      meterLabel.textContent =
        t.nmcRatio > 100
          ? `КП превышает НМЦ (${t.nmcRatio}% от ${money(nmc)}) — снизьте цену перед подачей`
          : `В бюджете НМЦ: ${t.nmcRatio}% от ${money(nmc)}`;
    } else {
      rect.setAttribute("width", "0");
      meterLabel.textContent =
        nmc != null
          ? `Лимит НМЦ: ${money(nmc)}. Укажите цены продажи для сравнения.`
          : "НМЦ не указана в карточке.";
    }
  }
  const saveBtn = $("#kp-save-btn");
  if (saveBtn) {
    saveBtn.textContent = kpDirty ? "Сохранить расчёт *" : "Расчёт сохранён";
    saveBtn.disabled = !kpDirty;
  }
}

async function saveManagerPatch(patch, { silent = false } = {}) {
  if (!runId || !jobId) return;
  const res = await api(`${base()}/jobs/${encodeURIComponent(jobId)}/manager`, patch, "PATCH");
  detail = res.job;
  run = res.overview;
  initKpDraft(detail);
  renderRows();
  renderDetail();
  if (!silent) showToast("Изменения сохранены", "success");
}

async function saveKpDraft({ silent = false } = {}) {
  if (!kpDraft || !kpDirty) return;
  await saveManagerPatch(
    {
      status: kpDraft.status,
      note: kpDraft.note,
      customer: kpDraft.customer || null,
      payment: kpDraft.payment || null,
      contract: kpDraft.contract || null,
      delivery: kpDraft.delivery || null,
      quoteValidUntil: kpDraft.quoteValidUntil || null,
      discountPercent: kpDraft.discountPercent,
      lines: kpDraft.lines,
    },
    { silent },
  );
}

// --- Загрузка данных ---
async function refresh() {
  if (refreshing) return;
  refreshing = true;
  try {
    const data = await api("/api/runs");
    runsList = data.runs ?? [];
    if (!runsList.some((r) => r.id === runId)) runId = runsList[0]?.id ?? "";
    renderRunSelector();

    busy = runsList.some((r) =>
      ["collecting", "analyzing", "cancelling"].includes(r.status),
    );
    $("#launch").disabled = busy;

    if (!runId) {
      run = null;
      detail = null;
      $("#live-status").hidden = true;
      $("#open-digest-mail").hidden = true;
      $("#xlsx").hidden = true;
      $("#json").hidden = true;
      $("#retry").hidden = true;
      $("#coverage").textContent = "";
      renderRows();
      schedulePolling();
      return;
    }

    localStorage.setItem("forge-run", runId);
    const next = await api(base());
    if (next.id !== runId) return;
    run = next;

    const live = ["collecting", "analyzing", "cancelling"].includes(run.status);
    $("#live-status").hidden = !live;
    if (live) {
      const c = run.counts ?? {};
      $("#live-text").textContent =
        run.status === "collecting" && run.scanProgress
          ? `Сбор: ${run.scanProgress.completed}/${run.scanProgress.discovered}`
          : run.status === "cancelling"
            ? "Остановка…"
            : `Разбор: ${c.done ?? 0} из ${run.jobs.length}`;
    }

    $("#coverage").textContent = humanizeCoverage(run);
    $("#retry").hidden =
      busy ||
      !["error", "interrupted", "cancelled", "completed-with-errors"].includes(
        run.status,
      );

    const hasJobs = (run.jobs?.length ?? 0) > 0;
    $("#open-digest-mail").hidden = !hasJobs;
    $("#xlsx").hidden = !hasJobs;
    $("#xlsx").href = `${base()}/export?format=xlsx`;
    $("#json").hidden = !hasJobs || !inspectorMode;
    $("#json").href = `${base()}/export?format=json`;

    renderRows();
    if (jobId && run.jobs.some((j) => j.id === jobId)) {
      await loadDetail();
    } else if (jobId && run.jobs.length) {
      jobId = "";
      detail = null;
      kpDraft = null;
      kpDirty = false;
      syncUrl();
    }
    schedulePolling();
  } catch (e) {
    showToast(e.message, "error");
  } finally {
    refreshing = false;
  }
}

function schedulePolling() {
  if (pollTimer) {
    clearTimeout(pollTimer);
    pollTimer = null;
  }
  if (busy) {
    pollTimer = setTimeout(refresh, 2500);
  }
}

async function loadDetail() {
  const requested = jobId;
  const selectedRun = runId;
  if (!requested || !selectedRun) return;
  const d = await api(`${base()}/jobs/${encodeURIComponent(requested)}`);
  if (requested !== jobId || selectedRun !== runId) return;
  if (kpDirty && kpDraft?.jobId === d.id) return; // не затираем правки менеджера во время ввода
  if (detail && JSON.stringify(d) === JSON.stringify(detail)) return;
  detail = d;
  initKpDraft(d);
  renderDetail();
}

// --- Рендер досье сделки ---
function renderQualificationBlock(d) {
  const effElig = d.effective?.eligibility;
  const proj = d.effective?.procurement ?? d.result?.procurementProjection ?? d.document;
  if (!effElig && !proj) return "";

  const chip = (label, ok) =>
    ok === true
      ? pill("success", "circle-check", label)
      : ok === false
        ? pill("destructive", "x-circle", label)
        : pill("warning", "triangle-alert", `${label}: уточнить`);

  const criteriaChips = proj
    ? `<div class="criteria-strip">
        ${chip("ПО", proj.isSoftware)}
        ${chip("Упрощённое КП", proj.simplified)}
        ${chip("Не только МСП", proj.mspOnly === false ? true : proj.mspOnly === true ? false : null)}
        ${chip("НМЦ ≤ 1 млн ₽", proj.amountKopecks != null ? proj.amountKopecks <= 100_000_000 : null)}
        ${chip("Приём открыт", proj.status === "open" ? true : proj.status === "closed" ? false : null)}
      </div>`
    : "";

  const reasons = (effElig?.reasons ?? []).length
    ? `<ul class="criteria-list">${effElig.reasons.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>`
    : "";

  const overrideNote = effElig?.overridden
    ? `<p class="hint-text">Решение изменено менеджером (вывод проверки: ${esc(effElig.originalKind ?? "нет")}).</p>`
    : "";

  const eligBadge =
    effElig?.kind === "eligible"
      ? pill("success", "circle-check", "Подходит")
      : effElig?.kind === "rejected"
        ? pill("destructive", "x-circle", "Не подходит")
        : pill("mark", "triangle-alert", "Нужно уточнить");

  const curOverride = d.manager?.eligibilityOverride ?? "";
  return `<section class="section-card">
    <div class="section-head">
      <div class="section-title-group">
        <h3>Квалификация Softline</h3>
        ${eligBadge}
      </div>
    </div>
    ${criteriaChips}
    ${reasons}
    ${overrideNote}
    <div class="elig-override-row">
      <span class="caps">Решение менеджера</span>
      <select id="elig-override" aria-label="Переопределить квалификацию">
        <option value="" ${curOverride === "" ? "selected" : ""}>По выводу проверки</option>
        <option value="eligible" ${curOverride === "eligible" ? "selected" : ""}>Подтвердить (подходит)</option>
        <option value="needs-review" ${curOverride === "needs-review" ? "selected" : ""}>Оставить на уточнении</option>
        <option value="rejected" ${curOverride === "rejected" ? "selected" : ""}>Отклонить (не подходит)</option>
      </select>
    </div>
  </section>`;
}

function renderKpCalculator(d) {
  if (!kpDraft) return "";
  const nmc = d.effective?.procurement?.amountKopecks ?? d.amountKopecks ?? null;
  const totals = calcDraftTotals(kpDraft, nmc);
  const readiness = d.effective?.readiness;

  const linesRows = kpDraft.lines.length
    ? kpDraft.lines
        .map((l, idx) => {
          const stats = calcLineStats(l, kpDraft.discountPercent);
          const vatVal =
            l.taxTreatment === "no-vat"
              ? "no-vat"
              : l.taxTreatment === "vat-0"
                ? "vat-0"
                : String(l.vatRate ?? 20);
          return `<tr>
            <td><input class="kp-input kp-input-sku" data-kp-field="sku" data-idx="${idx}" value="${esc(l.sku)}" aria-label="Артикул" /></td>
            <td><input class="kp-input" data-kp-field="name" data-idx="${idx}" value="${esc(l.name)}" aria-label="Наименование" /></td>
            <td class="num"><input class="kp-input kp-input-qty" type="number" min="1" step="1" data-kp-field="packs" data-idx="${idx}" value="${esc(l.packs)}" aria-label="Упаковок" /></td>
            <td class="num"><input class="kp-input kp-input-num" type="text" inputmode="decimal" data-kp-field="cost" data-idx="${idx}" value="${esc(kopecksToRubInput(stats.cost))}" placeholder="По скидке" aria-label="Закупка за уп., ₽" /></td>
            <td class="num"><input class="kp-input kp-input-num" type="text" inputmode="decimal" data-kp-field="sell" data-idx="${idx}" value="${esc(kopecksToRubInput(l.sellPriceKopecks))}" placeholder="Цена" aria-label="Продажа за уп., ₽" /></td>
            <td>
              <select class="kp-select-vat" data-kp-field="vat" data-idx="${idx}" aria-label="НДС">
                <option value="20" ${vatVal === "20" ? "selected" : ""}>20%</option>
                <option value="22" ${vatVal === "22" ? "selected" : ""}>22%</option>
                <option value="0" ${vatVal === "0" ? "selected" : ""}>0%</option>
                <option value="vat-0" ${vatVal === "vat-0" ? "selected" : ""}>Льгота 0%</option>
                <option value="no-vat" ${vatVal === "no-vat" ? "selected" : ""}>Без НДС</option>
              </select>
            </td>
            <td class="num kp-sum-cell" data-kp-sum="${idx}">${stats.revTotal != null ? esc(money(stats.revTotal)) : "По запросу"}</td>
            <td class="num kp-margin-cell ${stats.profit == null ? "muted" : stats.profit >= 0 ? "kp-margin-pos" : "kp-margin-neg"}" data-kp-margin="${idx}">${stats.profit != null ? esc(`${money(stats.profit)} (${stats.marginPct}%)`) : "—"}</td>
            <td class="num"><button type="button" class="btn btn-xs btn-ghost" data-kp-remove="${idx}" aria-label="Удалить строку">${icon("trash", 13)}</button></td>
          </tr>`;
        })
        .join("")
    : `<tr><td colspan="9" class="muted">Подходящих позиций в каталоге пока нет. Добавьте строку вручную для расчёта и подготовки КП.</td></tr>`;

  const clampedRatio = totals.nmcRatio != null ? Math.max(0, Math.min(100, totals.nmcRatio)) : 0;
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
        ? `КП превышает НМЦ (${totals.nmcRatio}% от ${money(nmc)}) — снизьте цену перед подачей`
        : `В бюджете НМЦ: ${totals.nmcRatio}% от ${money(nmc)}`
      : nmc != null
        ? `Лимит НМЦ: ${money(nmc)}. Укажите цены продажи для сравнения.`
        : "НМЦ не указана в карточке.";

  const readinessBanner = !kpDraft.lines.length
    ? `<p class="notice-inline">Добавьте хотя бы одну позицию, чтобы сформировать бланк КП (PDF).</p>`
    : readiness?.status === "ready"
      ? `<p class="notice-inline notice-success">Данные заполнены — PDF формируется без пометки «Черновик».</p>`
      : readiness
        ? `<div class="notice-inline notice-warning">
            <strong>PDF пока выйдет с пометкой «Черновик». Что осталось заполнить:</strong>
            <ul class="readiness-list">${readiness.reasons.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>
          </div>`
        : "";

  return `<section class="section-card">
    <div class="section-head">
      <div class="section-title-group">
        <h3>Расчёт КП и маржинальности</h3>
        ${
          !kpDraft.lines.length
            ? pill("muted", "file-text", "Нет позиций")
            : readiness?.status === "ready"
              ? pill("success", "check-check", "Готово к подаче")
              : pill("warning", "pen-line", "Черновик КП")
        }
      </div>
      <button type="button" id="kp-add-line" class="btn btn-sm btn-secondary">
        ${icon("plus", 13)} Добавить позицию
      </button>
    </div>

    <div class="kp-toolbar">
      <div class="discount-presets">
        <span class="caps">Партнёрская скидка от прайса</span>
        ${[15, 20, 25]
          .map(
            (pct) =>
              `<button type="button" class="btn btn-xs ${kpDraft.discountPercent === pct ? "btn-toggle" : "btn-secondary"}" aria-pressed="${kpDraft.discountPercent === pct}" data-discount-preset="${pct}">−${pct}%</button>`,
          )
          .join("")}
        <input id="kp-discount-custom" class="kp-discount-input" type="number" min="0" max="90" step="0.5" value="${kpDraft.discountPercent ?? ""}" placeholder="%" aria-label="Своя скидка, %" />
      </div>
      <span class="hint-text">Закупка считается от цены каталога или вводится вручную.</span>
    </div>

    <div class="kp-table-wrap">
      <table class="kp-table">
        <thead>
          <tr>
            <th class="caps">Артикул</th>
            <th class="caps">Наименование</th>
            <th class="caps num">Упак.</th>
            <th class="caps num">Закупка, ₽</th>
            <th class="caps num">Продажа, ₽</th>
            <th class="caps">НДС</th>
            <th class="caps num">Сумма</th>
            <th class="caps num">Маржа</th>
            <th></th>
          </tr>
        </thead>
        <tbody>${linesRows}</tbody>
      </table>
    </div>

    <div class="kp-summary-grid" id="kp-summary">
      <div class="kp-stat">
        <span class="caps">Итого КП</span>
        <span class="kp-stat-val" id="kp-rev-val">${totals.revenueKopecks != null ? esc(money(totals.revenueKopecks)) : "По запросу"}</span>
      </div>
      <div class="kp-stat">
        <span class="caps">Себестоимость</span>
        <span class="kp-stat-val" id="kp-cost-val">${totals.costKopecks != null ? esc(money(totals.costKopecks)) : "Укажите закупку"}</span>
      </div>
      <div class="kp-stat">
        <span class="caps">Маржа</span>
        <span class="kp-stat-val ${totals.profitKopecks == null ? "" : totals.profitKopecks >= 0 ? "kp-margin-pos" : "kp-margin-neg"}" id="kp-profit-val">${totals.profitKopecks != null ? esc(`${money(totals.profitKopecks)} (${totals.marginPercent}%)`) : "—"}</span>
      </div>
      <div class="kp-stat">
        <span class="caps">Запас до НМЦ</span>
        <span class="kp-stat-val ${totals.nmcDelta == null ? "" : totals.nmcDelta >= 0 ? "kp-margin-pos" : "kp-margin-neg"}" id="kp-nmc-val">${totals.nmcDelta != null ? esc(totals.nmcDelta >= 0 ? `−${money(totals.nmcDelta)}` : `+${money(Math.abs(totals.nmcDelta))}`) : nmc != null ? esc(money(nmc)) : "—"}</span>
      </div>
    </div>

    <div class="nmc-bar-box" id="nmc-bar">
      <div class="nmc-bar-head">
        <span id="nmc-meter-label">${esc(meterLabel)}</span>
      </div>
      <svg class="nmc-meter-svg" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true">
        <rect class="nmc-track" x="0" y="0" width="100" height="6" />
        <rect id="nmc-meter-fill" class="${meterClass}" x="0" y="0" width="${clampedRatio}" height="6" />
      </svg>
    </div>

    <div class="kp-fields-grid">
      <label class="field-block">
        <span class="caps field-label">Заказчик (в шапку КП)</span>
        <input type="text" data-kp-meta="customer" value="${esc(kpDraft.customer)}" placeholder="Полное наименование организации" />
      </label>
      <label class="field-block">
        <span class="caps field-label">Срок действия КП (ГГГГ-ММ-ДД)</span>
        <input type="text" data-kp-meta="quoteValidUntil" value="${esc(kpDraft.quoteValidUntil)}" placeholder="2026-12-31" />
      </label>
      <label class="field-block">
        <span class="caps field-label">Условия оплаты</span>
        <input type="text" data-kp-meta="payment" value="${esc(kpDraft.payment)}" placeholder="Например: предоплата 100% в течение 5 дней" />
      </label>
      <label class="field-block">
        <span class="caps field-label">Срок поставки</span>
        <input type="text" data-kp-meta="delivery" value="${esc(kpDraft.delivery)}" placeholder="Например: 5 рабочих дней" />
      </label>
      <label class="field-block">
        <span class="caps field-label">Формат договора</span>
        <input type="text" data-kp-meta="contract" value="${esc(kpDraft.contract)}" placeholder="Без договора / шаблон поставщика / заказчика" />
      </label>
      <label class="field-block field-span-2">
        <span class="caps field-label">Заметка менеджера</span>
        <textarea data-kp-meta="note" placeholder="Договорённости с пресейлом или заказчиком…">${esc(kpDraft.note)}</textarea>
      </label>
    </div>

    ${readinessBanner}

    <div class="kp-save-row">
      <span class="hint-text">Изменения сразу попадают в PDF-бланк и XLSX-выгрузку.</span>
      <div class="dossier-cta-group">
        ${d.manager ? `<button type="button" id="kp-reset-btn" class="btn btn-sm btn-ghost">Сбросить к автоподбору</button>` : ""}
        <button type="button" id="kp-save-btn" class="btn btn-sm btn-secondary" ${kpDirty ? "" : "disabled"}>${kpDirty ? "Сохранить расчёт *" : "Расчёт сохранён"}</button>
      </div>
    </div>
  </section>`;
}

function renderRequirementsList(reqs) {
  const scopeLabels = {
    product: "Товар",
    supplier: "Поставщик",
    commercial: "Коммерческие",
  };
  const list = Array.isArray(reqs) ? reqs : [];
  if (!list.length) return '<p class="muted">Особых требований не выделено.</p>';
  return `<ul class="req-list">${list
    .map(
      (r) => `<li>
        <div class="req-head">
          ${pill("muted", null, scopeLabels[r.scope] ?? r.scope ?? "Условие")}
          <span>${esc(r.text ?? "")}</span>
        </div>
        ${
          r.quote
            ? `<button type="button" class="quote-jump-btn" data-quote="${esc(r.quote)}" title="Показать цитату в тексте закупки">«${esc(r.quote)}» ↗</button>`
            : ""
        }
      </li>`,
    )
    .join("")}</ul>`;
}

function renderPositionsTab(d) {
  const positions = d.result?.positions ?? [];
  const reqs = d.result?.requirements ?? [];
  const routeLabels = {
    "named-product": "Конкретное ПО",
    "capability-based": "Подбор по параметрам",
    unknown: "Класс не определён",
  };
  const posHtml = positions.length
    ? positions
        .map((p) => {
          const routeLabel =
            routeLabels[p.route] ??
            (p.status === "outside-catalog"
              ? "Вне каталога"
              : typeof p.category === "string"
                ? p.category
                : "Позиция");
          const nameText =
            p.identity?.name?.value ??
            (typeof p.category === "string" ? p.category : null);
          const matchesText =
            p.identity?.matches?.map((m) => m.name).join("; ") ||
            "Совпадения в каталоге не подтверждены";
          const m = p.metrics ?? {};
          const chips = [];
          if (m.quantity?.value != null || m.unit?.value) {
            chips.push(
              `Кол-во: ${m.quantity?.value ?? "?"}${m.unit?.value ? ` ${m.unit.value}` : ""}`,
            );
          }
          if (m.total?.value?.amount != null) {
            chips.push(
              `Сумма: ${m.total.value.amount}${m.total.value.currency ? ` ${m.total.value.currency}` : ""}`,
            );
          }
          const lic = m["license-term"]?.value ?? m.licenseTerm?.value;
          if (lic) chips.push(`Срок лицензии: ${lic}`);
          const sup = m["support-term"]?.value ?? m.supportTerm?.value;
          if (sup) chips.push(`Техподдержка: ${sup}`);
          const posReqs = [
            ...(p.extras?.requirements ?? []),
            ...(p.details?.requirements ?? []),
          ];

          return `<section class="section-card">
            <div class="section-head">
              <div class="section-title-group">
                <h3>Позиция ${esc(p.number)} · ${esc(routeLabel)}</h3>
                ${p.status === "matched" || p.identity?.matches?.length ? pill("success", "circle-check", "Есть в каталоге") : p.status === "outside-catalog" ? pill("warning", "triangle-alert", "Вне каталога") : ""}
              </div>
            </div>
            ${nameText ? `<p class="prose-limit"><b>Продукт / класс:</b> ${esc(nameText)}</p>` : ""}
            ${p.identity ? `<p class="prose-limit"><b>Каталог Softline:</b> ${esc(matchesText)}</p>` : ""}
            ${chips.length ? `<div class="metric-chips">${chips.map((c) => `<span class="metric-chip">${esc(c)}</span>`).join("")}</div>` : ""}
            ${(p.fieldErrors ?? []).length ? `<p class="notice-inline notice-warning">${esc(p.fieldErrors.join("; "))}</p>` : ""}
            ${posReqs.length ? renderRequirementsList(posReqs) : ""}
          </section>`;
        })
        .join("")
    : `<p class="muted">Позиции в этой карточке не выделены.</p>`;

  const generalHtml = `<section class="section-card">
    <div class="section-head">
      <div class="section-title-group"><h3>Общие условия закупки</h3></div>
    </div>
    ${renderRequirementsList(reqs)}
  </section>`;

  return posHtml + generalHtml;
}

function collectAttachments(doc) {
  const texts = Array.isArray(doc?.attachmentTexts) ? doc.attachmentTexts : [];
  const decls = Array.isArray(doc?.attachments) ? doc.attachments : [];
  const byKey = new Map();
  const out = [];
  for (const t of texts) {
    const key = t.attachmentId ?? t.url ?? t.name;
    if (key) byKey.set(key, t);
    out.push({
      id: t.attachmentId ?? null,
      name: t.name ?? "Без названия",
      url: t.url ?? null,
      status: t.status ?? "unknown",
      issues: Array.isArray(t.issues) ? t.issues : [],
      segments: Array.isArray(t.segments) ? t.segments : [],
    });
  }
  for (const a of decls) {
    const key = a.id ?? a.url ?? a.name;
    if (key && byKey.has(key)) continue;
    if (out.some((x) => x.url && a.url && x.url === a.url)) continue;
    out.push({
      id: a.id ?? null,
      name: a.name ?? "Без названия",
      url: a.url ?? null,
      status: "not-read",
      issues: [],
      segments: [],
    });
  }
  return out;
}

function renderDocsTab(d, jobAttachments) {
  const attHtml = jobAttachments.length
    ? jobAttachments
        .map((file) => {
          const href = safeUrl(file.url);
          const statusTone =
            file.status === "complete"
              ? "success"
              : file.status === "failed"
                ? "destructive"
                : "warning";
          const issueHtml = (file.issues ?? []).length
            ? `<ul class="criteria-list">${file.issues
                .map((i) => `<li>${esc(humanizeIssue(i?.message ?? i))}</li>`)
                .join("")}</ul>`
            : "";
          const segHtml = file.segments
            .map(
              (s) =>
                `<details class="trace-box"><summary>${esc(s.location)}</summary><div><pre class="code-box">${esc(s.text)}</pre></div></details>`,
            )
            .join("");
          return `<section class="section-card">
            <div class="section-head">
              <div class="section-title-group">
                <h3>${esc(file.name)}</h3>
                ${pill(statusTone, file.status === "complete" ? "circle-check" : "triangle-alert", ATTACHMENT_STATUS_LABELS[file.status] ?? file.status)}
              </div>
              ${href !== "#" ? `<a class="ext-link" href="${esc(href)}" target="_blank" rel="noopener noreferrer">Открыть оригинал ${icon("external-link", 12)}</a>` : ""}
            </div>
            ${issueHtml}
            ${segHtml}
          </section>`;
        })
        .join("")
    : `<p class="notice-inline">Вложения в открытой карточке не найдены. Это не подтверждает отсутствие ТЗ — проверьте карточку на площадке.</p>`;

  return `${attHtml}
    <section class="section-card">
      <div class="section-head">
        <div class="section-title-group"><h3>Текст карточки и извлечённые документы</h3></div>
      </div>
      <div id="source" class="source-box"></div>
    </section>`;
}

function renderCallsTab(d, openTraces) {
  const calls = d.traces.filter((t) => !operation || t.operation === operation);
  tracePage = Math.min(tracePage, Math.max(0, Math.ceil(calls.length / 30) - 1));
  return `<div class="trace-tools">
      <select id="operation" aria-label="Операция">
        <option value="">Все операции</option>
        ${Object.entries(OPS_LABELS)
          .map(
            ([k, v]) =>
              `<option value="${k}" ${k === operation ? "selected" : ""}>${esc(v)}</option>`,
          )
          .join("")}
      </select>
      <span class="hint-text tabular">${calls.length} вызовов</span>
      <button type="button" class="btn btn-xs btn-secondary" data-trace-page="-1" ${tracePage === 0 ? "disabled" : ""}>←</button>
      <button type="button" class="btn btn-xs btn-secondary" data-trace-page="1" ${(tracePage + 1) * 30 >= calls.length ? "disabled" : ""}>→</button>
    </div>` +
    calls
      .slice(tracePage * 30, (tracePage + 1) * 30)
      .map(
        (t) =>
          `<details class="trace-box" data-trace="${esc(t.id)}" ${openTraces.includes(t.id) ? "open" : ""}>
            <summary class="${t.status === "error" ? "is-error" : ""}">${esc(OPS_LABELS[t.operation] ?? t.operation)} · поз. ${esc(t.position || "весь документ")} · ${esc(t.status)}${t.cached ? " · кэш" : ""} · попытка ${esc(t.attempt ?? 1)}</summary>
            <div>
              ${t.error ? `<p class="notice-inline notice-destructive">${esc(t.error)}</p>` : ""}
              <div class="dossier-cta-group">
                <button type="button" class="btn btn-xs btn-secondary" data-evidence="${esc(t.id)}">Показать цитату в тексте</button>
              </div>
              <pre class="code-box">${esc(JSON.stringify(t, null, 2))}</pre>
            </div>
          </details>`,
      )
      .join("");
}

function renderDetail() {
  if (!detail) {
    $("#detail").innerHTML = `<div class="empty-state">
      <span class="empty-mark" aria-hidden="true">↗</span>
      <h2>Выберите сделку из очереди</h2>
      <p class="muted prose-limit">Здесь откроются условия закупки, проверка критериев Softline, калькулятор маржи и заготовка КП. Переключать строки можно стрелками ↑ и ↓.</p>
    </div>`;
    return;
  }

  const d = detail;
  const openTraces = [...$("#detail").querySelectorAll("details[open]")].map(
    (e) => e.dataset.trace,
  );
  const scroll = $("#detail").scrollTop;
  const effProc = d.effective?.procurement ?? d.result?.procurementProjection ?? d.document ?? {};
  const effOffer = d.effective?.offer ?? d.result?.offer ?? null;
  const jobAttachments = collectAttachments(d.document);
  const dl = formatDeadline(effProc.deadline);
  const isPostpay = /постоплат|отсрочк|после\s+поставк|после\s+подпис/i.test(effProc.payment ?? "");
  const attOk = jobAttachments.filter((a) => a.status === "complete").length;
  const attFail = jobAttachments.filter((a) => a.status !== "complete").length;
  const specSummary = jobAttachments.length
    ? `${plural(jobAttachments.length, "файл", "файла", "файлов")} · прочитано ${attOk}${attFail ? ` · не прочитано ${attFail}` : ""}`
    : effProc.hasSpecification === true
      ? "Есть в описании"
      : "Вложения не найдены";

  const hasLines = (kpDraft?.lines?.length ?? effOffer?.lines?.length ?? 0) > 0;
  const curStatus = kpDraft?.status ?? d.manager?.status ?? "new";

  let bodyHtml = "";
  if (tab === "kp") {
    const warnings = [];
    if (d.result?.attachmentContextTruncated) {
      warnings.push(
        `<p class="notice-inline notice-warning">Вложения превысили лимит контекста — разбор выполнен по тексту карточки. Проверьте файлы на вкладке «Документы и ТЗ».</p>`,
      );
    }
    if (d.result?.reason && d.result?.disposition === "excluded") {
      warnings.push(`<p class="notice-inline notice-destructive">${esc(d.result.reason)}</p>`);
    }
    bodyHtml =
      warnings.join("") +
      renderQualificationBlock(d) +
      renderKpCalculator(d);
  } else if (tab === "positions") {
    bodyHtml = d.result
      ? renderPositionsTab(d)
      : `<p class="muted">Сделка ещё не разобрана.</p>`;
  } else if (tab === "docs") {
    bodyHtml = renderDocsTab(d, jobAttachments);
  } else if (tab === "calls" && inspectorMode) {
    bodyHtml = renderCallsTab(d, openTraces);
  } else if (tab === "raw" && inspectorMode) {
    bodyHtml = `<pre class="code-box">${esc(JSON.stringify({ document: d.document, result: d.result, manager: d.manager ?? null }, null, 2))}</pre>`;
  }

  const tabsList = [
    ["kp", "Сводка и КП"],
    ["positions", `Позиции (${d.result?.positions?.length ?? 0})`],
    ["docs", `Документы и ТЗ (${jobAttachments.length})`],
  ];
  const inspectorTabs = inspectorMode
    ? [
        ["calls", `Трасса (${d.traces?.length ?? 0})`],
        ["raw", "JSON"],
      ]
    : [];

  $("#detail").innerHTML = `
    <header class="dossier-head">
      <div class="dossier-title-row">
        <h2>${esc(d.title)}</h2>
        ${verdictPill({
          ...d,
          eligibilityKind: d.effective?.eligibility?.kind ?? null,
          offerLinesCount: effOffer?.lines?.length ?? 0,
          managerStatus: curStatus,
        })}
      </div>
      <div class="dossier-subline">
        <button type="button" class="lot-id-btn" id="copy-lot-id" title="Скопировать идентификатор">
          <span>${esc(d.procurementId)}</span>
          ${icon("copy", 11)}
        </button>
        <a class="ext-link" href="${esc(safeUrl(d.url))}" target="_blank" rel="noopener noreferrer">
          <span>Открыть на площадке</span>
          ${icon("external-link", 12)}
        </a>
        ${
          inspectorMode && !busy
            ? `<button type="button" id="fresh-job" class="btn btn-xs btn-ghost">
                <span class="btn-icon spend-icon">${icon("sparkles", 12)}</span>
                <span>Разобрать заново</span>
              </button>`
            : ""
        }
        ${
          inspectorMode && ["error", "cancelled", "interrupted"].includes(d.status) && !busy
            ? `<button type="button" id="retry-job" class="btn btn-xs btn-secondary">${icon("refresh", 12)} Повторить</button>`
            : ""
        }
      </div>

      <div class="passport-grid">
        <div class="passport-cell">
          <span class="caps">НМЦ</span>
          <span class="passport-val tabular">${esc(money(effProc.amountKopecks))}</span>
        </div>
        <div class="passport-cell">
          <span class="caps">Приём КП до</span>
          <span class="passport-val tabular ${dl.state === "urgent" || dl.state === "expired" ? "is-danger" : dl.state === "soon" ? "is-risk" : dl.state === "none" ? "is-gap" : ""}">${esc(dl.full)}</span>
        </div>
        <div class="passport-cell">
          <span class="caps">Срок действия КП</span>
          <span class="passport-val ${effProc.quoteValidUntil ? "tabular" : "is-gap"}">${esc(effProc.quoteValidUntil ?? "Не указан")}</span>
        </div>
        <div class="passport-cell">
          <span class="caps">Оплата</span>
          <span class="passport-val ${effProc.payment ? (isPostpay ? "is-risk" : "") : "is-gap"}">${esc(effProc.payment ?? "Не указана")}${isPostpay ? " (риск)" : ""}</span>
        </div>
        <div class="passport-cell">
          <span class="caps">Договор</span>
          <span class="passport-val ${effProc.contract ? "" : "is-gap"}">${esc(effProc.contract ?? "Не указан")}</span>
        </div>
        <div class="passport-cell">
          <span class="caps">ТЗ и вложения</span>
          <span class="passport-val ${attFail > 0 ? "is-risk" : ""}">${esc(specSummary)}</span>
        </div>
      </div>

      ${d.error ? `<p class="notice-inline notice-destructive">${esc(d.error)}</p>` : ""}

      <div class="dossier-actions-bar">
        <div class="segmented" role="group" aria-label="Статус работы по сделке">
          ${Object.entries(MANAGER_STATUS_LABELS)
            .map(
              ([k, label]) =>
                `<button type="button" data-manager-status="${k}" aria-pressed="${curStatus === k}">${esc(label)}</button>`,
            )
            .join("")}
        </div>
        <div class="dossier-cta-group">
          <button type="button" id="preview-pdf-btn" class="btn btn-sm btn-secondary" ${hasLines ? "" : "disabled"}>
            ${icon("eye", 14)}
            <span>Предпросмотр</span>
          </button>
          <button type="button" id="mail-job-btn" class="btn btn-sm btn-secondary" ${hasLines ? "" : "disabled"}>
            ${icon("mail", 14)}
            <span>Отправить КП</span>
          </button>
          <button type="button" id="download-pdf-btn" class="btn btn-sm btn-primary" ${hasLines ? "" : "disabled"}>
            ${icon("download", 14)}
            <span>Скачать КП (PDF)</span>
          </button>
        </div>
      </div>
    </header>

    <nav class="detail-tabs" role="tablist" aria-label="Разделы сделки">
      ${tabsList
        .map(
          ([id, label]) =>
            `<button type="button" role="tab" data-tab="${id}" aria-selected="${tab === id}">${esc(label)}</button>`,
        )
        .join("")}
      ${
        inspectorTabs.length
          ? `<span class="inspector-only">${inspectorTabs
              .map(
                ([id, label]) =>
                  `<button type="button" role="tab" data-tab="${id}" aria-selected="${tab === id}">${esc(label)}</button>`,
              )
              .join("")}</span>`
          : ""
      }
    </nav>

    <div class="dossier-body">${bodyHtml}</div>
  `;

  if (tab === "docs" && $("#source")) {
    $("#source").textContent = d.text ?? "";
  }
  $("#detail").scrollTop = scroll;
}

// --- Переход к цитате в тексте ---
function jumpToQuote(quote) {
  if (!detail || !quote) return;
  tab = "docs";
  renderDetail();
  const srcText = detail.text ?? "";
  let idx = srcText.indexOf(quote);
  if (idx < 0) {
    // Пробуем найти по первым 40 символам, если есть отличия пробелов
    const short = quote.slice(0, 40).trim();
    if (short) idx = srcText.indexOf(short);
  }
  if (idx < 0) {
    showToast("Дословная цитата не найдена в общем тексте — проверьте сегменты вложений выше.");
    return;
  }
  const el = $("#source");
  if (!el) return;
  const len = srcText.indexOf(quote) >= 0 ? quote.length : Math.min(quote.length, 40);
  el.textContent = "";
  el.append(document.createTextNode(srcText.slice(0, idx)));
  const mark = document.createElement("mark");
  mark.textContent = srcText.slice(idx, idx + len);
  el.append(mark, document.createTextNode(srcText.slice(idx + len)));
  mark.scrollIntoView({ block: "center" });
}

// --- Drawer: Новый сбор ---
function openCollectDrawer() {
  $("#collect-error").hidden = true;
  $("#collect-drawer").hidden = false;
  $("#listing-url").focus();
}

function closeCollectDrawer() {
  $("#collect-drawer").hidden = true;
}

$("#open-collect").onclick = openCollectDrawer;
$("#empty-collect").onclick = openCollectDrawer;

for (const card of $$("#source-cards .choice-card")) {
  card.onclick = () => {
    for (const c of $$("#source-cards .choice-card")) c.classList.remove("is-active");
    card.classList.add("is-active");
    $("#listing-url").value = card.dataset.url;
    const supportsPages = card.dataset.pages === "true";
    $("#max-pages").value = "1";
    $("#max-pages").disabled = !supportsPages;
  };
}

$("#launch-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("#collect-error").hidden = true;
  $("#launch").disabled = true;
  try {
    const fd = new FormData(e.target);
    if ($("#max-pages").disabled) fd.set("maxPages", "1");
    const data = Object.fromEntries(fd);
    const r = await api("/api/runs", data);
    runId = r.id;
    jobId = "";
    detail = null;
    kpDraft = null;
    kpDirty = false;
    syncUrl();
    closeCollectDrawer();
    showToast("Сбор карточек запущен. Очередь обновится автоматически.", "success");
    await refresh();
  } catch (err) {
    $("#collect-error").textContent = err.message;
    $("#collect-error").hidden = false;
    $("#launch").disabled = busy;
  }
});

// --- Dialog: Почта ---
function openMailDialog(context) {
  if (!run) return;
  mailContext = context;
  $("#mail-error").hidden = true;
  $("#mail-result").hidden = true;
  const mc = run.mailConfig ?? { mode: "file", to: null };
  $("#mail-to").value = mc.to || "manager@softline.local";
  if (mc.mode === "file") {
    $("#mail-mode-note").textContent =
      "Режим: локальный файл (.eml). Письмо сохранится в папке выпуска без внешней отправки.";
    $("#mail-submit").textContent = "Сохранить письмо (.eml)";
  } else {
    $("#mail-mode-note").textContent = `Режим доставки: ${mc.mode}.`;
    $("#mail-submit").textContent = "Отправить письмо";
  }

  if (context.kind === "digest") {
    $("#mail-title").textContent = "Сводка по выпуску на почту";
    $("#mail-summary").textContent =
      `Вложение: таблица XLSX (${plural(run.jobs.length, "сделка", "сделки", "сделок")}) и прямая ссылка на этот выпуск.`;
  } else {
    $("#mail-title").textContent = "Отправить черновик КП на почту";
    $("#mail-summary").textContent =
      `Сделка «${detail?.title ?? ""}». Вложение: бланк КП (PDF) с актуальным расчётом и ссылкой на карточку.`;
  }
  $("#mail-dialog").hidden = false;
  $("#mail-to").focus();
}

function closeMailDialog() {
  $("#mail-dialog").hidden = true;
}

$("#open-digest-mail").onclick = () => openMailDialog({ kind: "digest" });

$("#mail-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!mailContext || !runId) return;
  $("#mail-error").hidden = true;
  $("#mail-submit").disabled = true;
  try {
    if (mailContext.kind === "job" && kpDirty) {
      await saveKpDraft({ silent: true });
    }
    const endpoint =
      mailContext.kind === "digest"
        ? `${base()}/mail`
        : `${base()}/jobs/${encodeURIComponent(mailContext.jobId)}/mail`;
    const res = await api(endpoint, { to: $("#mail-to").value.trim() });
    $("#mail-result").hidden = false;
    $("#mail-result-meta").textContent =
      `${res.receipt.status === "filed" ? "Сохранено в файл" : "Принято сервером"}: ${res.receipt.location} · вложение ${res.filename}`;
    $("#mail-result-preview").textContent = `Тема: ${res.subject}\nКому: ${res.to}\n\n${res.text}`;
    showToast("Письмо подготовлено", "success");
  } catch (err) {
    $("#mail-error").textContent = err.message;
    $("#mail-error").hidden = false;
  } finally {
    $("#mail-submit").disabled = false;
  }
});

// Закрытие диалогов/drawer
document.addEventListener("click", (e) => {
  const closeBtn = e.target.closest("[data-close]");
  if (!closeBtn) return;
  if (closeBtn.dataset.close === "collect") closeCollectDrawer();
  if (closeBtn.dataset.close === "mail") closeMailDialog();
});

// --- Обработчики очереди и KPI ---
$("#runs").addEventListener("change", async (e) => {
  runId = e.target.value;
  jobId = "";
  detail = null;
  kpDraft = null;
  kpDirty = false;
  page = 0;
  syncUrl();
  renderDetail();
  await refresh();
});

for (const id of ["search", "triage", "sort"]) {
  $("#" + id).addEventListener("input", () => {
    page = 0;
    renderRows();
  });
}

for (const tile of $$("[data-kpi]")) {
  tile.addEventListener("click", () => {
    const k = tile.dataset.kpi;
    if (k === "work") $("#triage").value = $("#triage").value === "work" ? "active" : "work";
    else if (k === "urgent") $("#triage").value = $("#triage").value === "urgent" ? "active" : "urgent";
    else if (k === "review") $("#triage").value = $("#triage").value === "review" ? "active" : "review";
    else $("#triage").value = $("#triage").value === "all" ? "active" : "all";
    page = 0;
    renderRows();
  });
}

$("#prev").onclick = () => {
  page--;
  renderRows();
};
$("#next").onclick = () => {
  page++;
  renderRows();
};

async function selectJob(nextId) {
  if (!nextId || nextId === jobId) return;
  if (kpDirty) {
    try {
      await saveKpDraft({ silent: true });
    } catch {
      /* оставим ошибку при явном сохранении */
    }
  }
  jobId = nextId;
  kpDraft = null;
  kpDirty = false;
  tracePage = 0;
  syncUrl();
  renderRows();
  try {
    await loadDetail();
  } catch (err) {
    showToast(err.message, "error");
  }
}

$("#rows").addEventListener("click", (e) => {
  const tr = e.target.closest("[data-job-row]");
  if (!tr) return;
  void selectJob(tr.dataset.jobRow);
});

// --- Обработчики досье сделки ---
$("#detail").addEventListener("input", (e) => {
  if (!kpDraft) return;
  const t = e.target;
  if (t.dataset.kpField) {
    const idx = Number(t.dataset.idx);
    const line = kpDraft.lines[idx];
    if (!line) return;
    const f = t.dataset.kpField;
    if (f === "sku") line.sku = t.value;
    if (f === "name") line.name = t.value;
    if (f === "packs") {
      const n = Math.max(1, Math.round(Number(t.value) || 1));
      line.packs = n;
      line.quantity = n * (line.packSize || 1);
    }
    if (f === "cost") line.costKopecks = parseRubToKopecks(t.value);
    if (f === "sell") line.sellPriceKopecks = parseRubToKopecks(t.value);
    kpDirty = true;
    updateKpLiveDom();
    return;
  }
  if (t.dataset.kpMeta) {
    kpDraft[t.dataset.kpMeta] = t.value;
    kpDirty = true;
    updateKpLiveDom();
    return;
  }
  if (t.id === "kp-discount-custom") {
    const val = t.value === "" ? null : Math.max(0, Math.min(90, Number(t.value)));
    kpDraft.discountPercent = Number.isFinite(val) ? val : null;
    for (const l of kpDraft.lines) l.costKopecks = null; // пересчитываем от скидки
    kpDirty = true;
    updateKpLiveDom();
  }
});

$("#detail").addEventListener("change", async (e) => {
  const t = e.target;
  if (t.id === "operation") {
    operation = t.value;
    tracePage = 0;
    renderDetail();
    return;
  }
  if (t.id === "elig-override") {
    const val = t.value || null;
    try {
      await saveManagerPatch({ eligibilityOverride: val });
    } catch (err) {
      showToast(err.message, "error");
    }
    return;
  }
  if (t.dataset.kpField === "vat" && kpDraft) {
    const idx = Number(t.dataset.idx);
    const line = kpDraft.lines[idx];
    if (!line) return;
    if (t.value === "no-vat") {
      line.taxTreatment = "no-vat";
      line.vatRate = null;
    } else if (t.value === "vat-0") {
      line.taxTreatment = "vat-0";
      line.vatRate = 0;
    } else {
      line.taxTreatment = "vat";
      line.vatRate = Number(t.value);
    }
    kpDirty = true;
    updateKpLiveDom();
  }
});

$("#detail").addEventListener("click", async (e) => {
  const b = e.target.closest("button");
  if (!b) return;

  if (b.dataset.tab) {
    tab = b.dataset.tab;
    renderDetail();
    return;
  }
  if (b.dataset.tracePage) {
    tracePage += Number(b.dataset.tracePage);
    renderDetail();
    return;
  }
  if (b.id === "copy-lot-id" && detail) {
    try {
      await navigator.clipboard.writeText(detail.procurementId);
      showToast("Номер лота скопирован");
    } catch {
      showToast("Не удалось скопировать в буфер", "error");
    }
    return;
  }
  if (b.dataset.managerStatus) {
    const nextStatus = b.dataset.managerStatus;
    if (kpDraft) kpDraft.status = nextStatus;
    try {
      await saveManagerPatch({ status: nextStatus });
    } catch (err) {
      showToast(err.message, "error");
    }
    return;
  }
  if (b.dataset.discountPreset && kpDraft) {
    const pct = Number(b.dataset.discountPreset);
    kpDraft.discountPercent = kpDraft.discountPercent === pct ? null : pct;
    for (const l of kpDraft.lines) l.costKopecks = null;
    kpDirty = true;
    renderDetail();
    return;
  }
  if (b.id === "kp-add-line" && kpDraft) {
    kpDraft.lines.push({
      itemId: `manual-${kpDraft.lines.length + 1}`,
      sku: `POS-${kpDraft.lines.length + 1}`,
      name: detail?.title?.slice(0, 80) || "Лицензия ПО",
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
    });
    kpDirty = true;
    renderDetail();
    return;
  }
  if (b.dataset.kpRemove != null && kpDraft) {
    kpDraft.lines.splice(Number(b.dataset.kpRemove), 1);
    kpDirty = true;
    renderDetail();
    return;
  }
  if (b.id === "kp-save-btn") {
    try {
      await saveKpDraft();
    } catch (err) {
      showToast(err.message, "error");
    }
    return;
  }
  if (b.id === "kp-reset-btn") {
    try {
      await saveManagerPatch({
        lines: null,
        customer: null,
        payment: null,
        contract: null,
        delivery: null,
        quoteValidUntil: null,
        discountPercent: null,
      });
    } catch (err) {
      showToast(err.message, "error");
    }
    return;
  }
  if (b.id === "download-pdf-btn" || b.id === "preview-pdf-btn") {
    try {
      if (kpDirty) await saveKpDraft({ silent: true });
      const pdfUrl = `${base()}/jobs/${encodeURIComponent(jobId)}/quotation.pdf${b.id === "preview-pdf-btn" ? "?inline=1" : ""}`;
      if (b.id === "preview-pdf-btn") {
        window.open(pdfUrl, "_blank", "noopener,noreferrer");
      } else {
        const a = document.createElement("a");
        a.href = pdfUrl;
        a.download = "";
        a.click();
      }
    } catch (err) {
      showToast(err.message, "error");
    }
    return;
  }
  if (b.id === "mail-job-btn") {
    openMailDialog({ kind: "job", jobId });
    return;
  }
  if (b.dataset.quote) {
    jumpToQuote(b.dataset.quote);
    return;
  }
  if (b.id === "retry-job") await runAction("retry", { jobId });
  if (b.id === "fresh-job") await runAction("retry", { jobId, fresh: true });
  if (b.dataset.evidence && detail) {
    const trace = detail.traces.find((t) => t.id === b.dataset.evidence);
    const findQuote = (v) => {
      if (!v || typeof v !== "object") return null;
      if (typeof v.quote === "string" && v.quote) return v.quote;
      for (const x of Object.values(v)) {
        const q = findQuote(x);
        if (q) return q;
      }
      return null;
    };
    const quote = findQuote(trace?.value);
    if (!quote) {
      showToast("В этом ответе нет цитаты — проверьте текст на вкладке «Документы и ТЗ».");
      return;
    }
    jumpToQuote(quote);
  }
});

// --- Действия над выпуском ---
async function runAction(name, body = {}) {
  try {
    await api(`${base()}/${name}`, body);
    showToast(
      name === "cancel" ? "Сбор останавливается…" : "Продолжаем разбор с сохранёнными ответами.",
    );
    await refresh();
  } catch (err) {
    showToast(err.message, "error");
  }
}

$("#stop").onclick = () => runAction("cancel");
$("#retry").onclick = () => runAction("retry");

// --- Клавиатурная навигация ---
document.addEventListener("keydown", (e) => {
  const tag = document.activeElement?.tagName;
  const editing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";

  if (e.key === "Escape") {
    if (!$("#mail-dialog").hidden) {
      closeMailDialog();
      return;
    }
    if (!$("#collect-drawer").hidden) {
      closeCollectDrawer();
      return;
    }
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s" && kpDirty) {
    e.preventDefault();
    void saveKpDraft();
    return;
  }
  if (!editing && e.key === "/") {
    e.preventDefault();
    $("#search").focus();
    return;
  }
  if (!editing && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
    const rows = filteredJobs();
    if (!rows.length) return;
    e.preventDefault();
    const curIdx = rows.findIndex((r) => r.id === jobId);
    const nextIdx =
      curIdx < 0
        ? 0
        : e.key === "ArrowDown"
          ? Math.min(rows.length - 1, curIdx + 1)
          : Math.max(0, curIdx - 1);
    void selectJob(rows[nextIdx].id);
  }
});

// Старт
await refresh();
