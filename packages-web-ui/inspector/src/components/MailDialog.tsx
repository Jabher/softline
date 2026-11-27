import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { X } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import {
  jobQueryOptions,
  runQueryOptions,
  sendDigestMail,
  sendJobMail,
  type MailSendResult,
} from "../api";
import { plural } from "../format";
import type { RootSearch } from "../search-params";
import { toast } from "./Toaster";

export function MailDialog() {
  const navigate = useNavigate();
  const params = useParams({ strict: false }) as {
    runId?: string;
    jobId?: string;
  };
  const search = useSearch({ strict: false }) as RootSearch;
  const mailKind = search.mail;
  const open = Boolean(mailKind && params.runId);

  const { data: run } = useQuery({
    ...runQueryOptions(params.runId ?? ""),
    enabled: Boolean(open && params.runId),
  });

  const { data: job } = useQuery({
    ...jobQueryOptions(params.runId ?? "", params.jobId ?? ""),
    enabled: Boolean(open && mailKind === "job" && params.runId && params.jobId),
  });

  const mc = run?.mailConfig ?? { mode: "file", to: null };
  const [to, setTo] = useState(mc.to || "manager@softline.local");
  const [result, setResult] = useState<MailSendResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setTo(run?.mailConfig?.to || "manager@softline.local");
      setResult(null);
      setErrorMsg(null);
    }
  }, [open, mailKind, run?.mailConfig?.to]);

  function close() {
    setResult(null);
    setErrorMsg(null);
    void navigate({
      to: ".",
      search: (prev) => ({ ...(prev as RootSearch), mail: undefined }),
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

  const sendMut = useMutation({
    mutationFn: async () => {
      if (!params.runId) throw new Error("Выпуск не выбран");
      if (mailKind === "job" && params.jobId) {
        return sendJobMail(params.runId, params.jobId, to.trim());
      }
      return sendDigestMail(params.runId, to.trim());
    },
    onSuccess: (res) => {
      setResult(res);
      toast("Письмо подготовлено", "success");
    },
    onError: (err: Error) => setErrorMsg(err.message),
  });

  if (!open) return null;

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    sendMut.mutate();
  }

  return (
    <div id="mail-dialog" className="dialog-backdrop">
      <div className="drawer-scrim" onClick={close} />
      <section
        className="dialog-box"
        role="dialog"
        aria-modal="true"
        aria-labelledby="mail-title"
      >
        <header className="drawer-head">
          <h2 id="mail-title">
            {mailKind === "digest"
              ? "Сводка по выпуску на почту"
              : "Отправить черновик КП на почту"}
          </h2>
          <button
            type="button"
            className="btn btn-sm btn-ghost btn-icon-only"
            aria-label="Закрыть окно"
            onClick={close}
          >
            <X size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </header>
        <form id="mail-form" className="dialog-body" onSubmit={handleSubmit}>
          <p id="mail-mode-note" className="notice-inline">
            {mc.mode === "file"
              ? "Режим: локальный файл (.eml). Письмо сохранится в папке выпуска без внешней отправки."
              : `Режим доставки: ${mc.mode}.`}
          </p>
          <p id="mail-summary" className="prose-limit">
            {mailKind === "digest"
              ? `Вложение: таблица XLSX (${plural(run?.jobs.length ?? 0, "сделка", "сделки", "сделок")}) и прямая ссылка на этот выпуск.`
              : `Сделка «${job?.title ?? ""}». Вложение: бланк КП (PDF) с актуальным расчётом и ссылкой на карточку.`}
          </p>
          <label className="field-block">
            <span className="caps field-label">Получатель</span>
            <input
              id="mail-to"
              type="email"
              required
              autoFocus
              placeholder="manager@softline.ru"
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
          </label>
          {result ? (
            <div id="mail-result" className="mail-result">
              <p className="caps">Письмо оформлено</p>
              <p id="mail-result-meta" className="hint-text">
                {`${result.receipt.status === "filed" ? "Сохранено в файл" : "Принято сервером"}: ${result.receipt.location} · вложение ${result.filename}`}
              </p>
              <pre id="mail-result-preview" className="code-box">
                {`Тема: ${result.subject}\nКому: ${result.to}\n\n${result.text}`}
              </pre>
            </div>
          ) : null}
          {errorMsg ? (
            <p
              id="mail-error"
              className="notice-inline notice-destructive"
              role="alert"
            >
              {errorMsg}
            </p>
          ) : null}
          <footer className="drawer-foot">
            <button type="button" className="btn btn-secondary" onClick={close}>
              Закрыть
            </button>
            <button
              type="submit"
              id="mail-submit"
              className="btn btn-primary"
              disabled={sendMut.isPending}
            >
              {mc.mode === "file" ? "Сохранить письмо (.eml)" : "Отправить письмо"}
            </button>
          </footer>
        </form>
      </section>
    </div>
  );
}
