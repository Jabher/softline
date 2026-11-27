const $ = (s) => document.querySelector(s),
  esc = (v) =>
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
const statuses = {
  collecting: "Сбор страниц",
  analyzing: "Разбор",
  queued: "В очереди",
  done: "Разобрана",
  error: "Ошибка",
  cancelled: "Остановлено",
  cancelling: "Остановка…",
  interrupted: "Прервано",
  completed: "Завершено",
  "completed-with-errors": "Завершено с ошибками",
  eligible: "Подходит",
  "needs-review": "Нужно уточнить",
  rejected: "Не подходит",
  ready: "Комплект подобран",
  unmatched: "Не подобран",
};
const ops = {
  yesno: "Решение Sage",
  tags: "Пакет tags",
  extraction: "Извлечение",
  discover: "Дополнительные требования",
  position: "Непокрытая позиция",
  product: "Каталог",
};
let runId = localStorage.getItem("forge-run") ?? "",
  run = null,
  jobId = "",
  detail = null,
  tab = "result",
  page = 0,
  operation = "",
  tracePage = 0,
  busy = false,
  refreshing = false;
const notice = (text) => ($("#notice").textContent = text);
async function api(path, body) {
  const response = await fetch(
    path,
    body === undefined
      ? {}
      : {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        },
  );
  const value = await response.json();
  if (!response.ok) throw Error(value.error ?? `HTTP ${response.status}`);
  return value;
}
const base = () => `/api/runs/${runId}`;
const badge = (status) =>
  `<span class="badge ${esc(status)}">${esc(statuses[status] ?? status)}</span>`;
const money = (n) =>
  n == null
    ? "—"
    : new Intl.NumberFormat("ru-RU", {
        style: "currency",
        currency: "RUB",
        maximumFractionDigits: 2,
      }).format(n / 100);
function filtered() {
  const search = $("#search").value.toLowerCase(),
    status = $("#status").value,
    route = $("#route").value;
  let rows = (run?.jobs ?? []).filter(
    (j) =>
      `${j.title} ${j.procurementId} ${(j.matches ?? []).join(" ")} ${j.error ?? ""}`
        .toLowerCase()
        .includes(search) &&
      (!status ||
        (status === "review"
          ? j.needsReview
          : status === "matched"
            ? j.matches?.length
            : j.status === status)) &&
      (!route || j.routes?.includes(route)),
  );
  const sort = $("#sort").value;
  if (sort === "title")
    rows.sort((a, b) => a.title.localeCompare(b.title, "ru"));
  if (sort === "amount")
    rows.sort((a, b) => (b.amountKopecks ?? -1) - (a.amountKopecks ?? -1));
  if (sort === "errors")
    rows.sort(
      (a, b) => Number(b.status === "error") - Number(a.status === "error"),
    );
  return rows;
}
function renderRows() {
  const rows = filtered();
  page = Math.min(page, Math.max(0, Math.ceil(rows.length / 50) - 1));
  $("#rows").innerHTML = rows
    .slice(page * 50, (page + 1) * 50)
    .map(
      (j) =>
        `<tr class="${j.id === jobId ? "selected" : ""}"><td><button class="row-button" data-job="${esc(j.id)}">${esc(j.title)}</button><div class="row-meta">${esc(j.procurementId)} · ${j.sourceItems} поз.</div>${j.matches?.length ? `<div class="row-meta">↳ ${esc(j.matches.join(", "))}</div>` : ""}</td><td>${badge(j.status)}<div class="row-meta">${esc(j.status === "analyzing" ? j.stage : (j.error ?? ""))}</div></td><td class="amount">${money(j.amountKopecks)}</td></tr>`,
    )
    .join("");
  $("#empty").hidden = rows.length > 0;
  $("#empty").textContent = run?.jobs.length
    ? "По текущим фильтрам заявок нет."
    : run
      ? "Заявки появятся после сбора страниц."
      : "Начните сбор — здесь появятся заявки и состояние их разбора.";
  $("#count").textContent = `${rows.length} из ${run?.jobs.length ?? 0}`;
  $("#page").textContent =
    `${page + 1} / ${Math.max(1, Math.ceil(rows.length / 50))}`;
  $("#prev").disabled = page === 0;
  $("#next").disabled = (page + 1) * 50 >= rows.length;
}
async function refresh() {
  if (refreshing) return;
  refreshing = true;
  try {
    const { runs } = await api("/api/runs");
    if (!runs.some((r) => r.id === runId)) runId = runs[0]?.id ?? "";
    $("#runs").innerHTML = runs.length
      ? runs
          .map(
            (r) =>
              `<option value="${esc(r.id)}">${new Date(r.createdAt).toLocaleString("ru-RU")} · ${esc(r.config.model)} · ${esc(statuses[r.status] ?? r.status)}</option>`,
          )
          .join("")
      : '<option value="">Пока нет запусков</option>';
    $("#runs").value = runId;
    busy = runs.some((r) =>
      ["collecting", "analyzing", "cancelling"].includes(r.status),
    );
    $("#launch").disabled = busy;
    $("#launch").textContent = busy
      ? "Идёт обработка…"
      : "Забрать и проанализировать";
    if (!runId) {
      renderRows();
      return;
    }
    localStorage.setItem("forge-run", runId);
    const next = await api(base());
    if (next.id !== runId) return;
    run = next;
    const c = run.counts;
    $("#run-state").innerHTML =
      `${badge(run.status)}<div class="row-meta">${c.done} разобрано · ${c.error} ошибок · ${c.analyzing} в работе · ${c.queued} в очереди</div>`;
    $("#coverage").textContent = [
      run.scanProgress &&
        `Сбор: ${run.scanProgress.completed} / ${run.scanProgress.discovered} обнаруженных карточек`,
      run.coverage?.detail,
      run.error,
      run.scope,
    ]
      .filter(Boolean)
      .join(" · ");
    $("#stop").hidden = !["collecting", "analyzing"].includes(run.status);
    $("#retry").hidden =
      busy ||
      !["error", "interrupted", "cancelled", "completed-with-errors"].includes(
        run.status,
      );
    for (const f of ["xlsx", "json"]) {
      $("#" + f).hidden = !run.jobs.length;
      $("#" + f).href = base() + `/export?format=${f}`;
    }
    renderRows();
    if (jobId) await loadDetail();
  } catch (e) {
    notice(e.message);
  } finally {
    refreshing = false;
  }
}
async function loadDetail() {
  const requested = jobId,
    selectedRun = runId;
  const d = await api(base() + `/jobs/${requested}`);
  if (requested !== jobId || selectedRun !== runId) return;
  if (detail && JSON.stringify(d) === JSON.stringify(detail)) return;
  detail = d;
  renderDetail();
}
function pretty(value) {
  return `<pre>${esc(JSON.stringify(value, null, 2))}</pre>`;
}
function safeUrl(url) {
  return /^https?:\/\//i.test(String(url ?? "")) ? String(url) : "#";
}
function renderDetail() {
  if (!detail) return;
  const d = detail;
  const open = [...$("#detail").querySelectorAll("details[open]")].map(
    (e) => e.dataset.trace,
  );
  const scroll = $("#detail").scrollTop;
  let content = "";
  const formatTri = (v, yes = "Да", no = "Нет") =>
    v === true ? yes : v === false ? no : "Неизвестно";
  const renderEligibility = (elig, proj) => {
    if (!elig) return "";
    const criteria = proj
      ? `<ul>
          <li><b>1. ПО:</b> ${esc(formatTri(proj.isSoftware))}</li>
          <li><b>2. Упрощённое КП:</b> ${esc(formatTri(proj.simplified))}</li>
          <li><b>3. Не только МСП:</b> ${esc(proj.mspOnly === false ? "Да" : proj.mspOnly === true ? "Нет (только МСП)" : "Неизвестно")}</li>
          <li><b>4. НМЦ ≤ 1 млн ₽:</b> ${proj.amountKopecks != null ? `${esc(money(proj.amountKopecks))} (${esc(proj.currency ?? "?")})` : "Неизвестно"}</li>
          <li><b>5. Приём открыт и срок не истёк:</b> ${esc(proj.status === "open" ? "Открыт" : proj.status === "closed" ? "Закрыт" : "Неизвестно")}${proj.deadline ? ` · до ${esc(new Date(proj.deadline).toLocaleString("ru-RU"))}` : ""}</li>
        </ul>`
      : "";
    const reasons = (elig.reasons ?? []).length
      ? `<ul>${elig.reasons.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>`
      : "";
    return `<section class="position"><h3>Квалификация Softline ${badge(elig.kind)}</h3>${criteria}${reasons}</section>`;
  };
  const renderOffer = (offer) => {
    if (!offer) return "";
    const kpBtn = offer.lines?.length
      ? `<div class="detail-actions"><a class="primary kp-download" href="/api/runs/${encodeURIComponent(runId)}/jobs/${encodeURIComponent(d.id)}/quotation.pdf" download>Скачать черновик КП (PDF)</a></div>`
      : "";
    const linesHtml = (offer.lines ?? []).length
      ? offer.lines
          .map(
            (l) =>
              `<div class="offer-line"><p><b>${esc(l.product?.sku ?? "")}</b> — ${esc(l.product?.name ?? "Товар")}</p><p class="row-meta">Упаковок: ${esc(l.packs)} · Кол-во: ${esc(l.quantity)} ${esc(l.product?.unit ?? "")} · Сумма: ${esc(money(l.totalKopecks))}</p>${(l.reasons ?? []).length ? `<p class="row-meta">Примечания: ${esc(l.reasons.join("; "))}</p>` : ""}</div>`,
          )
          .join("")
      : '<p class="muted">Подходящие SKU не подобраны.</p>';
    const reasonsHtml = (offer.reasons ?? []).length
      ? `<ul>${offer.reasons.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>`
      : "";
    return `<section class="position"><h3>Предложение и подбор SKU ${badge(offer.status)}</h3><p><b>Итоговая сумма:</b> ${esc(money(offer.totalKopecks))}</p>${kpBtn}${linesHtml}${reasonsHtml}</section>`;
  };
  if (tab === "result") {
    content = d.result
      ? `<p class="warning">Результат разбора, не готовое КП. Совпадения относятся к семействам ПО.</p>` +
        (d.result.attachmentContextTruncated
          ? `<p class="warning">Вложения превысили лимит контекста Sage — разбор выполнен по тексту карточки; требуется проверка вложений вручную.</p>`
          : "") +
        renderEligibility(d.result.eligibility, d.result.procurementProjection ?? d.document) +
        renderOffer(d.result.offer) +
        (d.result.positions ?? [])
          .map(
            (p) =>
              `<section class="position"><h3>Позиция ${esc(p.number)} · ${esc(p.route ?? p.category ?? "Вне каталога")}</h3>${p.identity ? `<p>${esc(p.identity.name?.value ?? "Название не определено")}</p><p><b>Совпадения:</b> ${esc(p.identity.matches?.map((m) => m.name).join("; ") || "Нет подтверждённых")}</p><p><b>Неразрешённых:</b> ${p.identity.unresolved?.length ?? 0}</p>` : ""}${pretty(p)}</section>`,
          )
          .join("")
      : '<p class="muted">Результат появится после завершения разбора. Текущие вызовы доступны в трассе.</p>';
  }
  if (tab === "result" && d.result?.reason) content += `<p class="warning">${esc(d.result.reason)}</p>`;
  if (tab === "result" && d.result) content += `<section class="position"><h3>Общие условия закупки</h3>${pretty(d.result.requirements ?? [])}</section>`;
  if (tab === "attachments") content = (d.document.attachmentTexts ?? []).map(file => `<section class="position"><h3>${esc(file.name)}</h3>${badge(file.status)}${pretty(file.issues ?? [])}${file.segments.map(segment => `<details><summary>${esc(segment.location)}</summary><pre>${esc(segment.text)}</pre></details>`).join('')}</section>`).join('') || '<p>Вложения не обнаружены в публичной карточке. Это не подтверждает отсутствие ТЗ.</p>';
  if (tab === "source") content = '<div id="source"></div>';
  if (tab === "raw")
    content = pretty({ document: d.document, result: d.result });
  if (tab === "calls") {
    const calls = d.traces.filter(
      (t) => !operation || t.operation === operation,
    );
    tracePage = Math.min(
      tracePage,
      Math.max(0, Math.ceil(calls.length / 30) - 1),
    );
    content =
      `<div class="trace-tools"><select id="operation" aria-label="Операция"><option value="">Все операции</option>${Object.entries(
        ops,
      )
        .map(
          ([k, v]) =>
            `<option value="${k}" ${k === operation ? "selected" : ""}>${v}</option>`,
        )
        .join(
          "",
        )}</select><span>${calls.length} вызовов</span><button data-trace-page="-1" ${tracePage === 0 ? "disabled" : ""}>←</button><button data-trace-page="1" ${(tracePage + 1) * 30 >= calls.length ? "disabled" : ""}>→</button></div>` +
      calls
        .slice(tracePage * 30, (tracePage + 1) * 30)
        .map(
          (t) =>
            `<details class="trace" data-trace="${esc(t.id)}" ${open.includes(t.id) ? "open" : ""}><summary class="${esc(t.status)}">${esc(ops[t.operation] ?? t.operation)} · поз. ${esc(t.position || "весь документ")} · ${esc(t.status)} ${t.cached ? "· кэш" : ""} · попытка ${esc(t.attempt ?? 1)}</summary>${t.error ? `<p class="warning">${esc(t.error)}</p>` : ""}<div class="detail-actions"><button data-evidence="${esc(t.id)}">Показать цитату</button></div>${pretty(t)}</details>`,
        )
        .join("");
  }
  $("#detail").innerHTML =
    `<h2>${esc(d.title)}</h2><a class="source-link" href="${esc(safeUrl(d.url))}" target="_blank" rel="noopener noreferrer">Открыть на площадке ↗</a><div>${badge(d.status)} · ${esc(d.stage ?? "")}</div>${d.error ? `<p class="warning">${esc(d.error)}</p>` : ""}${["error", "cancelled", "interrupted"].includes(d.status) && !busy ? '<button id="retry-job">Продолжить с кэшем</button>' : ""}${!busy ? '<button id="fresh-job">Разобрать заново</button>' : ""}<div class="tabs" role="tablist">${[
      ["result", "Результат"],
      ["source", "Исходник"],
      ["attachments", "Вложения"],
      ["calls", `Трасса (${d.traces.length})`],
      ["raw", "JSON"],
    ]
      .map(
        ([id, label]) =>
          `<button role="tab" data-tab="${id}" aria-selected="${tab === id}">${label}</button>`,
      )
      .join("")}</div>${content}`;
  if (tab === "source") $("#source").textContent = d.text;
  $("#detail").scrollTop = scroll;
}
$("#launch-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("#launch").disabled = true;
  notice("Создаём запуск…");
  try {
    const data = Object.fromEntries(new FormData(e.target));
    const r = await api("/api/runs", data);
    runId = r.id;
    jobId = "";
    detail = null;
    $("#detail").innerHTML =
      '<div class="empty">Выберите заявку после сбора.</div>';
    notice("Сбор запущен. Состояние обновляется автоматически.");
    await refresh();
  } catch (e) {
    notice(e.message);
    $("#launch").disabled = busy;
  }
});
$("#runs").addEventListener("change", async (e) => {
  runId = e.target.value;
  jobId = "";
  detail = null;
  page = 0;
  $("#detail").innerHTML = '<div class="empty">Выберите заявку.</div>';
  await refresh();
});
for (const id of ["search", "status", "route", "sort"])
  $("#" + id).addEventListener("input", () => {
    page = 0;
    renderRows();
  });
$("#prev").onclick = () => {
  page--;
  renderRows();
};
$("#next").onclick = () => {
  page++;
  renderRows();
};
$("#rows").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-job]");
  if (!b) return;
  jobId = b.dataset.job;
  tracePage = 0;
  renderRows();
  try {
    await loadDetail();
  } catch (e) {
    notice(e.message);
  }
});
$("#detail").addEventListener("click", async (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.tab) {
    tab = b.dataset.tab;
    renderDetail();
  }
  if (b.dataset.tracePage) {
    tracePage += Number(b.dataset.tracePage);
    renderDetail();
  }
  if (b.id === "retry-job") await action("retry", { jobId });
  if (b.id === "fresh-job") await action("retry", { jobId, fresh: true });
  if (b.dataset.evidence) {
    const trace = detail.traces.find((t) => t.id === b.dataset.evidence);
    const find = (v) => {
      if (!v || typeof v !== "object") return null;
      if (typeof v.quote === "string" && v.quote) return v.quote;
      for (const x of Object.values(v)) {
        const q = find(x);
        if (q) return q;
      }
      return null;
    };
    const quote = find(trace.value);
    if (!quote) {
      notice("В этом ответе нет цитаты. Откройте исходник для проверки.");
      return;
    }
    tab = "source";
    renderDetail();
    const start = detail.text.indexOf(quote);
    if (start < 0) {
      notice("Цитата не найдена дословно в исходнике.");
      return;
    }
    const el = $("#source");
    el.textContent = "";
    el.append(document.createTextNode(detail.text.slice(0, start)));
    const mark = document.createElement("mark");
    mark.textContent = quote;
    el.append(
      mark,
      document.createTextNode(detail.text.slice(start + quote.length)),
    );
    mark.scrollIntoView({ block: "center" });
  }
});
$("#detail").addEventListener("change", (e) => {
  if (e.target.id === "operation") {
    operation = e.target.value;
    tracePage = 0;
    renderDetail();
  }
});
async function action(name, body = {}) {
  try {
    await api(base() + "/" + name, body);
    notice(
      name === "cancel"
        ? "Останавливаем запросы…"
        : "Продолжаем с сохранёнными ответами.",
    );
    await refresh();
  } catch (e) {
    notice(e.message);
  }
}
$("#stop").onclick = () => action("cancel");
$("#retry").onclick = () => action("retry");
$("#theme").onclick = () => {
  document.documentElement.dataset.theme =
    document.documentElement.dataset.theme === "dark" ? "light" : "dark";
};
await refresh();
setInterval(refresh, 2500);

$("#source-picker").onchange = event => { document.querySelector("[name=listingUrl]").value = event.target.value; document.querySelector("[name=maxPages]").value = 1; };
