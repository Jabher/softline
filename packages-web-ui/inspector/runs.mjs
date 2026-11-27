import { enrichAttachments } from './run-attachments.mjs';
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile, rename, readdir } from "node:fs/promises";
import { join } from "node:path";
import { scanPublicSources, identifyPublicSource } from "@forge/pipeline/public-sources";
import { analyzeDocument, modelSnapshot } from "./run-model.mjs";
export const models = [
  "qwen4-max",
  "GigaChat/GigaChat-4-708B-A41",
  "qwen3.8-flash",
];
export const defaultListing =
  "https://www.b2b-center.ru/search/industry/programmnoe-obespechenie-it/";
const root = new URL("../../", import.meta.url);
const read = async (path) => JSON.parse(await readFile(path, "utf8"));
export class RunStore {
  constructor(
    directory,
    {
      scan = scanPublicSources,
      analyze = analyzeDocument,
      snapshot = modelSnapshot,
      checkKeys = true,
    } = {},
  ) {
    this.directory = directory;
    this.scan = scan;
    this.analyze = analyze;
    this.snapshot = snapshot;
    this.checkKeys = checkKeys;
    this.runs = new Map();
    this.active = new Map();
    this.writes = Promise.resolve();
  }
  async init() {
    await mkdir(this.directory, { recursive: true });
    for (const name of await readdir(this.directory)) {
      if (!name.endsWith(".json")) continue;
      const run = await read(join(this.directory, name));
      if (["collecting", "analyzing", "cancelling"].includes(run.status)) {
        run.status = "interrupted";
        for (const j of run.jobs)
          if (["queued", "analyzing"].includes(j.status))
            j.status = "interrupted";
        run.error =
          "Сервер перезапущен. Возобновите запуск: завершённые ответы будут взяты из кэша.";
        await this.save(run);
      }
      this.runs.set(run.id, run);
    }
    return this;
  }
  save(run) {
    run.updatedAt = new Date().toISOString();
    const content = JSON.stringify(run);
    const path = join(this.directory, `${run.id}.json`);
    const task = this.writes.then(async () => {
      const tmp = `${path}.tmp`;
      await writeFile(tmp, content);
      await rename(tmp, path);
    });
    this.writes = task.catch(() => {});
    return task;
  }
  list() {
    return [...this.runs.values()]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((r) => this.overview(r));
  }
  get(id) {
    const r = this.runs.get(id);
    if (!r) throw Error("Запуск не найден");
    return r;
  }
  overview(r) {
    return {
      ...r,
      snapshot: undefined,
      jobs: r.jobs.map((j) => ({
        ...j,
        document: undefined,
        result: undefined,
        traces: undefined,
        previousResults: undefined,
      })),
      counts: Object.fromEntries(
        [
          "queued",
          "analyzing",
          "done",
          "error",
          "cancelled",
          "interrupted",
        ].map((s) => [s, r.jobs.filter((j) => j.status === s).length]),
      ),
    };
  }
  async create(raw) {
    if (this.creating) throw Error("Запуск уже создаётся");
    this.creating = true;
    try {
      return await this.createRun(raw);
    } finally {
      this.creating = false;
    }
  }
  async createRun(raw) {
    if (this.active.size)
      throw Error("Дождитесь завершения текущего запуска или остановите его.");
    if (!raw || typeof raw !== "object" || !models.includes(raw.model))
      throw Error("Выберите поддерживаемую модель");
    const listingUrl = raw.listingUrl || defaultListing;
    const sourceId = identifyPublicSource(listingUrl);
    const maxLinks = Number(raw.maxLinks),
      maxPages = Number(raw.maxPages);
    if (
      !Number.isInteger(maxLinks) ||
      maxLinks < 1 ||
      maxLinks > 200 ||
      !Number.isInteger(maxPages) ||
      maxPages < 1 ||
      maxPages > 20
    )
      throw Error("Укажите 1–200 заявок и 1–20 страниц");
    if (sourceId !== "b2b-center" && maxPages !== 1) throw Error("Для этой площадки пока поддержана только первая страница: укажите 1.");
    if (this.checkKeys) {
      if (!process.env.LEVANTO_API_KEY)
        throw Error("Добавьте LEVANTO_API_KEY в корневой .env");
      if (
        raw.model.startsWith("qwen") &&
        (!process.env.QWEN_TOKEN || !process.env.QWEN_ENDPOINT)
      )
        throw Error("Добавьте QWEN_TOKEN и QWEN_ENDPOINT в корневой .env");
      if (
        !raw.model.startsWith("qwen") &&
        !(
          process.env.CLOUD_RU_MODELS_KEY ??
          process.env.CLOUD_RU_MODELS_KEY_SECRET
        )
      )
        throw Error("Добавьте CLOUD_RU_MODELS_KEY в .env");
    }
    let snapshot;
    try {
      snapshot = await this.snapshot(root, raw.model);
    } catch {
      throw Error(
        "Не удалось загрузить каталог Softline или словарь. Выполните сбор каталога и сборку проекта.",
      );
    }
    const run = {
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      status: "collecting",
      config: { sourceId, listingUrl, maxLinks, maxPages, model: raw.model },
      snapshot,
      jobs: [],
      scanProgress: null,
    };
    this.runs.set(run.id, run);
    await this.save(run);
    this.launch(run);
    return this.overview(run);
  }
  launch(run) {
    const controller = new AbortController();
    this.active.set(run.id, controller);
    void this.process(run, controller.signal)
      .catch(async (e) => {
        run.status = controller.signal.aborted ? "cancelled" : "error";
        run.error = e.message;
        for (const j of run.jobs)
          if (["queued", "analyzing"].includes(j.status))
            j.status = controller.signal.aborted ? "cancelled" : "interrupted";
        await this.save(run);
      })
      .finally(() => this.active.delete(run.id));
  }
  async process(run, signal) {
    if (!run.collected) {
      run.status = "collecting";
      await this.save(run);
      const scan = await this.scan(
        { ...run.config, stateDir: join(this.directory, run.id, "scan") },
        new Date().toISOString(),
        {
          fetchImpl: (url, init = {}) =>
            fetch(url, {
              ...init,
              signal: AbortSignal.any([
                signal,
                init.signal ?? AbortSignal.timeout(45000),
              ]),
            }),
          onProgress: async (progress) => {
            run.scanProgress = progress;
            await this.save(run);
          },
        },
      );
      signal.throwIfAborted();
      run.coverage = scan.coverage;
      run.scanErrors = scan.errors;
      run.collected = true;
      run.jobs = scan.procurements.map((document) => ({
        id: randomUUID(),
        procurementId: document.id,
        title: document.title,
        url: document.url,
        amountKopecks: document.amountKopecks,
        sourceItems: document.items.length,
        status: document.features?.some(
          (f) => f.featureId === "scan.read-error",
        )
          ? "error"
          : "queued",
        error:
          document.features?.find((f) => f.featureId === "scan.read-error")
            ?.value ?? null,
        document,
        traces: [],
      }));
      await this.save(run);
    }
    run.status = "analyzing";
    await this.save(run);
    const queue = run.jobs.filter((j) => j.status === "queued");
    const worker = async () => {
      while (queue.length && !signal.aborted) {
        const job = queue.shift();
        job.status = "analyzing";
        job.startedAt = new Date().toISOString();
        job.error = null;
        await this.save(run);
        try {
          await enrichAttachments(job.document, { signal, artifactDir: join(this.directory, run.id, "attachments"), onProgress: async stage => { job.stage = stage; await this.save(run); } });
          signal.throwIfAborted();
          const result = await this.analyze(job.document, run.snapshot, {
            signal,
            cacheDir: join(
              this.directory,
              run.id,
              "cache",
              job.cacheVersion ?? "shared",
            ),
            onTrace: async (trace) => {
              const previous = job.traces.findIndex((t) => t.id === trace.id);
              if (previous < 0)
                job.traces.push({ ...trace, attempt: job.attempt ?? 1 });
              else
                job.traces[previous] = { ...trace, attempt: job.attempt ?? 1 };
              job.stage = `${trace.operation} · позиция ${trace.position || "весь документ"}`;
              await this.save(run);
            },
          });
          signal.throwIfAborted();
          job.result = result;
          job.status = "done";
          job.routes = [
            ...new Set(
              (result.positions ?? []).map(
                (p) => p.route ?? "capability-based",
              ),
            ),
          ];
          job.matches = (result.positions ?? [])
            .flatMap((p) => p.identity?.matches ?? [])
            .map((m) => m.name);
          job.needsReview =
            Boolean(result.needsReview || result.attachmentContextTruncated) ||
            job.document.features?.some(f => f.featureId === 'source.partial') ||
            (job.document.attachmentTexts ?? []).some(file => file.status !== 'complete') ||
            (result.positions ?? []).some(
            (p) =>
              p.status === "needs-review" ||
              p.status === "outside-catalog" ||
              p.extras?.status === "unknown" ||
              p.extras?.status === "budget-exhausted",
          );
        } catch (e) {
          job.status = signal.aborted ? "cancelled" : "error";
          job.error = e.message;
        }
        job.finishedAt = new Date().toISOString();
        await this.save(run);
      }
    };
    await Promise.all([worker(), worker()]);
    for (const j of queue) j.status = "cancelled";
    run.status = signal.aborted
      ? "cancelled"
      : run.jobs.some((j) => j.status === "error")
        ? "completed-with-errors"
        : "completed";
    run.finishedAt = new Date().toISOString();
    await this.save(run);
  }
  async cancel(id) {
    const run = this.get(id);
    const c = this.active.get(id);
    if (c) {
      run.status = "cancelling";
      c.abort(Error("Остановлено пользователем"));
      await this.save(run);
    }
    return this.overview(run);
  }
  async retry(id, jobId, fresh = false) {
    const run = this.get(id);
    if (this.active.size) throw Error("Дождитесь остановки текущего запуска.");
    if (jobId && !run.jobs.some((j) => j.id === jobId))
      throw Error("Заявка не найдена");
    let count = 0;
    for (const j of run.jobs)
      if (
        (!jobId || j.id === jobId) &&
        (fresh || ["error", "cancelled", "interrupted"].includes(j.status))
      ) {
        if (j.document.features?.some((f) => f.featureId === "scan.read-error"))
          throw Error(
            "Карточка не прочитана. Создайте новый сбор, чтобы повторить загрузку с площадки.",
          );
        if (fresh) {
          j.cacheVersion = randomUUID();
          j.previousResults = [
            ...(j.previousResults ?? []),
            { result: j.result, attachmentTexts: j.document.attachmentTexts, finishedAt: j.finishedAt },
          ];
          j.document.attachmentTexts = [];
          j.result = null;
          j.matches = [];
          j.routes = [];
          j.needsReview = false;
        }
        j.attempt = (j.attempt ?? 1) + 1;
        j.status = "queued";
        count++;
      }
    if (run.collected && !count)
      throw Error("Нет незавершённых заявок для повтора");
    run.error = null;
    await this.save(run);
    this.launch(run);
    return this.overview(run);
  }
}
