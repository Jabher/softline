import ExcelJS from "exceljs";
import { procurementSourceText } from "../../packages/workflows/dist/source-text.js";
const jsonCell = (value) => JSON.stringify(value ?? null).slice(0, 32000);
export async function handleRuns(req, res, url, store, send) {
  if (!url.pathname.startsWith("/api/runs")) return false;
  const parts = url.pathname.split("/").filter(Boolean);
  try {
    if (req.method === "POST") {
      if (req.headers.origin !== `http://${req.headers.host}`) {
        send(403, {
          error: "Для запуска используйте локальный веб-интерфейс.",
        });
        return true;
      }
      if (!req.headers["content-type"]?.startsWith("application/json")) {
        send(415, { error: "Нужен JSON" });
        return true;
      }
      let body = "";
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 16000) throw Error("Слишком большой запрос");
      }
      const data = JSON.parse(body || "{}");
      if (parts.length === 2) send(202, await store.create(data));
      else if (parts.length === 4 && parts[3] === "cancel")
        send(200, await store.cancel(parts[2]));
      else if (parts.length === 4 && parts[3] === "retry")
        send(202, await store.retry(parts[2], data.jobId, data.fresh === true));
      else send(404, { error: "Маршрут не найден" });
      return true;
    }
    if (req.method !== "GET") {
      send(405, { error: "Метод не поддерживается" });
      return true;
    }
    if (parts.length === 2) {
      send(200, { runs: store.list() });
      return true;
    }
    const run = store.get(parts[2]);
    if (parts.length === 3) {
      send(200, {
        ...store.overview(run),
        catalogSize: run.snapshot.software.length,
        scope: run.snapshot.note,
      });
      return true;
    }
    if (parts[3] === "jobs" && parts.length === 5) {
      const job = run.jobs.find((j) => j.id === parts[4]);
      if (!job) {
        send(404, { error: "Заявка не найдена" });
        return true;
      }
      send(200, { ...job, text: procurementSourceText(job.document) });
      return true;
    }
    if (parts[3] === "export" && parts.length === 4) {
      const format = url.searchParams.get("format") ?? "json";
      if (!["json", "xlsx"].includes(format))
        throw Error("Формат: json или xlsx");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="forge-${run.id}.${format}"`,
      );
      if (format === "json") {
        send(200, run);
        return true;
      }
      const wb = new ExcelJS.Workbook();
      wb.creator = "Softline Forge";
      const sheet = wb.addWorksheet("Заявки");
      sheet.addTable({
        name: "Findings",
        ref: "A1",
        headerRow: true,
        style: { theme: "TableStyleMedium2", showRowStripes: true },
        columns: [
          "Название",
          "Источник",
          "Статус обработки",
          "Сумма, ₽",
          "Совпадения семейств",
          "Маршруты",
          "Ошибка",
          "Позиций разобрано",
          "Решение",
          "Объяснение",
        ].map((name) => ({ name, filterButton: true })),
        rows: run.jobs.map((j) => [
          j.title,
          j.url,
          j.status,
          j.amountKopecks === null ? null : j.amountKopecks / 100,
          (j.matches ?? []).join("; "),
          (j.routes ?? []).join("; "),
          j.error ?? "",
          j.result?.positions?.length ?? null,
          j.result?.disposition ?? "",
          j.result?.reason ?? "",
        ]),
      });
      sheet.views = [{ state: "frozen", ySplit: 1 }];
      sheet.columns.forEach((c) => (c.width = 28));
      sheet.getColumn(1).width = 60;
      sheet.getColumn(4).numFmt = "#,##0.00";
      const positions = wb.addWorksheet("Разбор позиций");
      positions.addRow([
        "Заявка",
        "Позиция",
        "Маршрут",
        "Категория",
        "Результат JSON",
      ]);
      for (const j of run.jobs)
        for (const p of j.result?.positions ?? [])
          positions.addRow([
            j.title,
            p.number,
            p.route ?? "capability-based",
            p.category ?? "",
            jsonCell(p),
          ]);
      positions.views = [{ state: "frozen", ySplit: 1 }];
      positions.columns.forEach((c) => (c.width = 30));
      positions.getColumn(5).width = 80;
      const terms = wb.addWorksheet("Условия и вложения");
      terms.addRow(["Заявка", "Тип", "Файл / область", "Условие / состояние", "Цитата / проблема"]);
      for (const j of run.jobs) {
        for (const r of j.result?.requirements ?? []) terms.addRow([j.title, "Условие", r.scope, r.text, r.quote]);
        for (const f of j.document.attachmentTexts ?? []) terms.addRow([j.title, "Вложение", f.name, f.status, jsonCell(f.issues)]);
      }
      terms.views = [{ state: "frozen", ySplit: 1 }];
      terms.autoFilter = { from: "A1", to: `E${Math.max(1, terms.rowCount)}` };
      terms.columns.forEach(c => c.width = 45);
      const info = wb.addWorksheet("О запуске");
      info.addRows([
        ["Создан", run.createdAt],
        ["Модель", run.config.model],
        ["Состояние", run.status],
        ["Покрытие", jsonCell(run.coverage)],
        ["Ограничения", run.snapshot.note],
        [
          "Важно",
          "Совпадение семейства не подтверждает SKU, цену и готовность КП. Полная трасса доступна в JSON. JSON позиции в Excel ограничен 32000 символами.",
        ],
      ]);
      info.getColumn(2).width = 110;
      res.writeHead(200, {
        "content-type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      res.end(Buffer.from(await wb.xlsx.writeBuffer()));
      return true;
    }
    send(404, { error: "Маршрут не найден" });
    return true;
  } catch (error) {
    send(400, { error: error.message });
    return true;
  }
}
