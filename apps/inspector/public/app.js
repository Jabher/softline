const $ = (selector) => document.querySelector(selector);
const models = ["qwen3.8-flash", "qwen4-max"];
const names = {
  extraction: "Извлечение",
  yesno: "Решение Sage",
  tags: "Пакет признаков Sage",
  choice: "Выбор Sage",
  discover: "Доп. требования",
  position: "Разбор позиции",
  product: "Каталог",
};
let overview,
  selected = new URLSearchParams(location.hash.slice(1)).get("id"),
  model = models[0],
  tab = "result",
  detail,
  operation = "",
  offset = 0,
  detailSequence = 0,
  highlightedQuote = null;
const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const json = (value) => `<pre>${esc(JSON.stringify(value, null, 2))}</pre>`;
const status = (value) =>
  `<span class="status ${["ok", "error"].includes(value) ? value : "pending"}">${value === "ok" ? "Разобрано" : value === "error" ? "Ошибка" : "Ожидает"}</span>`;
const rubles = (kopecks) =>
  kopecks == null
    ? "Сумма не указана"
    : new Intl.NumberFormat("ru-RU", {
        style: "currency",
        currency: "RUB",
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
      }).format(kopecks / 100);
async function api(path) {
  const response = await fetch(path);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? "Ошибка чтения");
  return data;
}
function drawRows() {
  if (!overview) return;
  const search = $("#search").value.toLocaleLowerCase("ru"),
    filter = $("#filter").value;
  const rows = overview.documents.filter((d) => {
    const states = models.map((m) => d.results[m].status);
    return (
      `${d.title} ${d.id}`.toLocaleLowerCase("ru").includes(search) &&
      (filter === "all" ||
        (filter === "different" && states[0] !== states[1]) ||
        (filter === "error" && states.includes("error")) ||
        (filter === "pending" && states.includes("pending")) ||
        (filter === "ok" && states.every((s) => s === "ok")))
    );
  });
  $("#count").textContent = `${rows.length} / ${overview.total}`;
  $("#rows").innerHTML = rows
    .map(
      (d) =>
        `<tr class="${d.id === selected ? "selected" : ""}"><td><button class="row-title" data-document="${esc(d.id)}" aria-pressed="${d.id === selected}">${esc(d.title)}</button><div class="row-id">${esc(d.id.replace("b2b-center:aggregate:", ""))} · ${esc(rubles(d.amountKopecks))}</div></td><td class="num">${d.items}</td>${models.map((m) => `<td title="${esc(d.results[m].error ?? "")}">${status(d.results[m].status)}</td>`).join("")}</tr>`,
    )
    .join("");
  $("#empty").hidden = rows.length > 0;
}
function drawMetrics() {
  $("#metrics").innerHTML = overview.models
    .map(
      (m) =>
        `<article class="metric"><div class="metric-top"><span class="model-name">${esc(m.id)}</span><span class="metric-number">${m.completed}<small> / ${overview.total}</small></span></div><div class="bar"><progress value="${m.completed}" max="${overview.total || 100}" aria-label="Завершено ${esc(m.id)}"></progress></div><div class="metric-bottom"><span><strong>${m.ok}</strong> разобрано</span><span><strong>${m.errors}</strong> с ошибкой</span><span><strong>${overview.total - m.completed}</strong> без результата</span>${m.stale ? "<span>Запись обновляется</span>" : ""}</div></article>`,
    )
    .join("");
}
async function refresh() {
  try {
    const previous = overview?.documents.find((d) => d.id === selected)
      ?.results[model]?.status;
    overview = await api("/api/overview");
    drawMetrics();
    drawRows();
    $("#updated").textContent =
      `Снимок ${new Date().toLocaleTimeString("ru-RU")}`;
    const current = overview.documents.find((d) => d.id === selected)?.results[
      model
    ]?.status;
    if (selected && (!detail || previous !== current)) await loadDetail();
  } catch (error) {
    $("#updated").textContent = error.message;
  }
}
async function loadDetail() {
  if (!selected) return;
  const sequence = ++detailSequence;
  $("#inspector").setAttribute("aria-busy", "true");
  try {
    const data = await api(
      `/api/document?${new URLSearchParams({ id: selected, model, operation, offset: String(offset) })}`,
    );
    if (sequence !== detailSequence) return;
    detail = data;
    drawDetail();
  } catch (error) {
    if (sequence === detailSequence)
      $("#inspector").innerHTML =
        `<div class="detail-body"><p role="alert">${esc(error.message)}</p><button data-retry>Повторить</button></div>`;
  } finally {
    if (sequence === detailSequence)
      $("#inspector").removeAttribute("aria-busy");
  }
}
function drawDetail() {
  if (!detail) return;
  const d = detail.document,
    result = detail.result;
  const url = /^https?:\/\//.test(d.url) ? d.url : "#";
  $("#inspector").innerHTML =
    `<div class="detail-head"><div class="detail-meta">${status(result?.status)}<span>${result ? `${(result.ms / 1000).toFixed(1)} с` : "Финального результата пока нет"}</span><a href="${esc(url)}" target="_blank" rel="noopener noreferrer">Открыть источник ↗</a></div><h2>${esc(d.title)}</h2><div class="caption">${d.items.length} поз. по карточке · ${esc(rubles(d.amountKopecks))}</div><div class="model-switch">${models.map((m) => `<button data-model="${m}" aria-pressed="${model === m}">${m}</button>`).join("")}</div></div><nav class="tabs" aria-label="Материалы разбора">${[
      ["result", "Результат"],
      ["source", "Исходник"],
      ["calls", "Вызовы"],
    ]
      .map(
        ([id, label]) =>
          `<button data-tab="${id}" aria-pressed="${tab === id}">${label}</button>`,
      )
      .join("")}</nav><div class="detail-body">${body()}</div>`;
}
function evidence(call) {
  return (
    call.value?.quote ??
    call.value?.requirement?.quote ??
    (Array.isArray(call.value) ? call.value.find((r) => r.quote)?.quote : null)
  );
}
function body() {
  if (tab === "source")
    return `<p class="hint">Полный нормализованный контекст, переданный моделям. Подписи позиций добавлены парсером; это не сырой HTML.</p><div class="source">${highlightedQuote && detail.text.includes(highlightedQuote) ? esc(detail.text.slice(0, detail.text.indexOf(highlightedQuote))) + '<mark tabindex="-1">' + esc(highlightedQuote) + "</mark>" + esc(detail.text.slice(detail.text.indexOf(highlightedQuote) + highlightedQuote.length)) : esc(detail.text)}</div>`;
  if (tab === "calls")
    return `<div class="call-tools"><label>Операция <select id="operation"><option value="">Все</option>${Object.entries(
      names,
    )
      .map(
        ([id, name]) =>
          `<option value="${id}" ${id === operation ? "selected" : ""}>${name} · ${detail.operations[id]}</option>`,
      )
      .join(
        "",
      )}</select></label><button data-retry>Обновить вызовы</button></div><p class="hint">Завершённые ответы из кэша. Порядок сохранения не является порядком исполнения. Сетевые ошибки — в журнале результата.</p>${detail.cacheStale ? '<p class="hint">Кэш записывается; показана последняя прочитанная версия.</p>' : ""}${detail.calls.length ? detail.calls.map((call, i) => `<details><summary>${offset + i + 1}. ${esc(names[call.request.operation] ?? call.request.operation)} · ${call.request.context.position ? `позиция ${call.request.context.position}` : "весь документ"}</summary><div><p class="call-question">${esc(call.request.question ?? names[call.request.operation])}</p><p class="call-label">Ответ</p>${json(call.value)}${evidence(call) ? (detail.text.includes(evidence(call)) ? `<button data-quote="${i}">Первая цитата в исходнике ↗</button>` : '<p class="error-box">Первая цитата не найдена дословно в исходнике</p>') : ""}<p class="call-label">Запрос без повторения исходника</p>${json(call.request)}${call.usage ? `<p class="call-label">Использование</p>${json(call.usage)}` : ""}</div></details>`).join("") : "<p>Сохранённых вызовов пока нет.</p>"}<div class="pagination"><button data-page="-1" ${offset === 0 ? "disabled" : ""}>← Назад</button><span class="caption">${detail.callCount ? offset + 1 : 0}–${Math.min(offset + 40, detail.callCount)} / ${detail.callCount}</span><button data-page="1" ${offset + 40 >= detail.callCount ? "disabled" : ""}>Далее →</button></div>`;
  const r = detail.result;
  if (!r)
    return '<p>Финальный результат ещё не записан.</p><p class="hint">Откройте «Вызовы», чтобы увидеть уже сохранённые ответы. Отсутствие результата не означает, что процесс сейчас работает.</p>';
  const positions = r.result?.positions ?? [];
  return `${r.error ? `<div class="error-box"><strong>Разбор прерван</strong><br>${esc(r.error)}</div>` : ""}<p class="hint">${positions.length} позиций в результате / ${detail.document.items.length} в карточке · ${r.calls?.length ?? 0} вызовов в журнале · ${r.calls?.filter((c) => c.cached).length ?? 0} из кэша. Успешное исполнение не подтверждает готовность КП.</p>${positions.map((p) => `<section class="position"><h3>Позиция ${esc(p.number)} · ${esc(p.route ?? p.category ?? "Без категории")}</h3><p>${esc(p.status)}</p>${json(p)}</section>`).join("")}<details><summary>Полный результат и журнал ошибок</summary><div>${json(r)}</div></details>`;
}
$("#search").addEventListener("input", drawRows);
$("#filter").addEventListener("change", drawRows);
$("#refresh").addEventListener("click", async () => {
  await refresh();
  if (selected) await loadDetail();
});
$("#rows").addEventListener("click", (event) => {
  const target = event.target.closest("[data-document]");
  if (!target) return;
  selected = target.dataset.document;
  highlightedQuote = null;
  offset = 0;
  detail = null;
  history.replaceState(null, "", `#${new URLSearchParams({ id: selected })}`);
  drawRows();
  loadDetail();
});
$("#inspector").addEventListener("click", (event) => {
  const target = event.target.closest("button");
  if (!target) return;
  if (target.hasAttribute("data-quote")) {
    highlightedQuote = evidence(detail.calls[Number(target.dataset.quote)]);
    tab = "source";
    drawDetail();
    $("#inspector mark")?.focus();
    $("#inspector mark")?.scrollIntoView({ block: "center" });
  } else if (target.dataset.model) {
    model = target.dataset.model;
    offset = 0;
    loadDetail();
  } else if (target.dataset.tab) {
    tab = target.dataset.tab;
    drawDetail();
  } else if (target.dataset.page) {
    offset += Number(target.dataset.page) * 40;
    loadDetail();
  } else if (target.hasAttribute("data-retry")) loadDetail();
});
$("#inspector").addEventListener("change", (event) => {
  if (event.target.id === "operation") {
    operation = event.target.value;
    offset = 0;
    loadDetail();
  }
});
$("#theme").addEventListener("click", () => {
  const dark = document.documentElement.dataset.theme
    ? document.documentElement.dataset.theme === "dark"
    : matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.dataset.theme = dark ? "light" : "dark";
});
await refresh();
setInterval(() => {
  if ($("#auto").checked && !document.hidden) refresh();
}, 10000);
