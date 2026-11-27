import { Link } from "@tanstack/react-router";
import { ArrowRight, Check, TriangleAlert, X } from "lucide-react";
import type { RootSearch } from "../search-params";

// Source of truth: docs/evals/e2e-tuple-model-comparison.md (live run, qwen4-max + prefilter, dev split)
// and outputs/e2e-eval/qwen4-max-hybrid-v4-prefiltered/report.md for the funnel.
const TOTAL = 82;

const metrics = [
  { value: "< 1 ₽", label: "за разбор одной закупки вместе с LLM" },
  { value: "0", label: "ложных совпадений с каталогом: 8 из 8 найденных верны" },
  { value: "100%", label: "выводов подкреплены цитатой из ТЗ" },
  { value: "≈ 11 с", label: "на закупку от карточки до решения" },
];

const funnel = [
  { count: 82, label: "закупок собрано с площадок", note: "B2B-Center, Bidzaar" },
  { count: 46, label: "прошли правила без LLM", note: "36 отсеяно бесплатно: НМЦ > 1 млн, истёк срок" },
  { count: 19, label: "подходят по условиям участия", note: "МСП, способ подачи, сроки" },
  { count: 9, label: "с ПО из каталога Softline", note: "сверка с 1 620 SKU 12 вендоров" },
  { count: 7, label: "черновиков КП собрано", note: "менеджер проверяет и отправляет" },
];

const cases = [
  {
    tone: "ok",
    icon: Check,
    title: "Kaspersky и Dr.Web в ТЗ",
    text: "Позиции найдены в каталоге Softline, черновик КП собран.",
  },
  {
    tone: "no",
    icon: X,
    title: "Только для МСП",
    text: "Закупка исключена до разбора: Softline не участвует.",
  },
  {
    tone: "warn",
    icon: TriangleAlert,
    title: "Новая лицензия, а в каталоге продление",
    text: "Дешёвое продление не подставляется вместо новой лицензии.",
  },
] as const;

export function Welcome() {
  return (
    <div className="welcome">
      <header className="welcome-hero">
        <p className="caps">Softline · закупки ПО</p>
        <h1 className="welcome-title">
          Находим закупки, где Softline может выиграть, и готовим черновик КП
        </h1>
        <p className="welcome-lede">
          Агент читает площадки, разбирает ТЗ до позиций, сверяет их с каталогом
          Softline и собирает заготовку предложения. Каждый вывод можно
          проверить по цитате из документа.
        </p>
        <div className="welcome-actions">
          <Link
            to="."
            search={(prev) => ({ ...(prev as RootSearch), collect: true })}
            className="btn btn-primary"
          >
            Запустить сбор
            <ArrowRight size={16} strokeWidth={2} aria-hidden="true" />
          </Link>
          <span className="hint-text">5–10 карточек хватит, чтобы увидеть результат за минуту</span>
        </div>
      </header>

      <section className="welcome-metrics" aria-label="Результаты на реальных закупках">
        {metrics.map((m) => (
          <div key={m.value} className="welcome-metric">
            <span className="welcome-metric-value tabular">{m.value}</span>
            <span className="welcome-metric-label">{m.label}</span>
          </div>
        ))}
      </section>

      <div className="welcome-grid">
        <section className="welcome-section" aria-labelledby="welcome-funnel">
          <h2 id="welcome-funnel" className="caps">
            Поток на {TOTAL} реальных закупках
          </h2>
          <ol className="welcome-funnel">
            {funnel.map((step, i) => (
              <li key={step.label} className="welcome-funnel-row">
                <span className="welcome-funnel-count tabular">{step.count}</span>
                <div className="welcome-funnel-body">
                  <div className="welcome-funnel-track">
                    <span
                      className={
                        i === funnel.length - 1
                          ? "welcome-funnel-bar is-final"
                          : "welcome-funnel-bar"
                      }
                      style={{ width: `${(step.count / TOTAL) * 100}%` }}
                    />
                  </div>
                  <span className="welcome-funnel-label">{step.label}</span>
                  <span className="hint-text">{step.note}</span>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className="welcome-section" aria-labelledby="welcome-cases">
          <h2 id="welcome-cases" className="caps">
            Как агент рассуждает
          </h2>
          <ul className="welcome-cases">
            {cases.map((c) => (
              <li key={c.title} className={`welcome-case tone-${c.tone}`}>
                <span className="welcome-case-icon" aria-hidden="true">
                  <c.icon size={14} strokeWidth={2.25} />
                </span>
                <div>
                  <p className="welcome-case-title">{c.title}</p>
                  <p className="welcome-case-text muted">{c.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <p className="welcome-footnote hint-text">
        Прогон 27.11.2026 на 82 закупках с B2B-Center и Bidzaar, модель qwen4-max.
        Разметка предварительная, контрольная выборка из 21 закупки не открывалась.
      </p>
    </div>
  );
}
