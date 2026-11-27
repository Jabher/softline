# Softline Forge

[Деплой в cloud.ru и шифрованные секреты SOPS + age](deploy/README.md).

Самостоятельный прототип команды Клея: обзор закупок в XLSX на почту и отдельные письма с черновиками КП. Клей не является runtime приложения.

[Карта документации и sole homes](docs/README.md) · [Единый план, модули и критерии приёмки](docs/product/implementation-plan.md) · [Контракт реактивного runtime](packages-common/reactive-core/README.md).

## Структура workspace

- `packages-common/` — общие контракты, домен, каталог, почта, `reactive-core`/`reactive-pg`, `evaluation`, `workflow-runtime`.
- `packages-processing-steps/` — изолированные шаги обработки (`document-text`, `position-extraction`, `step-*`, `matching`, `reports`, `quotations`, `source-*`).
- `packages-datasets/` — воспроизводимые наборы данных и eval-корпуса (`b2b-static`, `category-evals`, `named-product-evals`, `opportunity-evals`, `matching-validation`, `synthetic-evals`, `real-public`, `real-annotated-evals`, `data`).
- `packages-pipeline/` — оркестрация Arrival (`workflows`), `pipeline`, `cli`, `api`, `worker`.
- `packages-web-ui/` — локальный веб-инспектор (`inspector`).
- `docs/` — [product](docs/product/implementation-plan.md), `architecture/`, [evals](docs/evals/README.md), [research](docs/research/README.md) ([карта](docs/README.md)).

## Локальный запуск

Проверенная среда: Node.js 26.13.1 и pnpm 10.7.0.

```sh
pnpm install
pnpm build
pnpm test
pnpm demo
pnpm --filter @forge/cli start scan packages-datasets/b2b-static/scan.json
```

`demo` использует явно синтетические закупки и каталог, создаёт XLSX, PDF и `.eml` в `outputs/`. Демонстрация не отправляет внешние письма. В XLSX присутствуют подходящая закупка, исключённая закупка только для МСП и закупка с неизвестным способом подачи. При подборе проверяются тип лицензии, срок и количество упаковок; дешёвое продление не подменяет новую лицензию.

В корневом `.env` хранится конфигурация; имена переменных перечислены в `.env.example`. Секреты не добавляются в git. Основная LLM извлечения: **`qwen4-max`** (`QWEN_ENDPOINT`/`QWEN_TOKEN`, без thinking, кортежная модель `v4`). **`LongCat-2.5`** (`LONGCAT_ENDPOINT`/`LONGCAT_API_KEY`) прошла сквозной E2E-бенчмарк на тех же 82 закупках `dev` и показала почти сопоставимое качество при ~4.7× более дешёвой LLM-части (подробности и пошаговое сравнение — в [docs/evals/e2e-tuple-model-comparison.md](docs/evals/e2e-tuple-model-comparison.md)); `GigaChat/GigaChat-4-708B-A41` на Cloud.ru (`CLOUD_RU_MODELS_KEY` / `CLOUD_RU_MODELS_KEY_SECRET`) сохраняется как контрольный ориентир.

## Веб-режим по кнопке

```sh
pnpm inspector
```

Откройте http://127.0.0.1:4317: укажите страницу поиска B2B-Center, лимит карточек и модель, нажмите «Забрать и проанализировать». Есть история запусков, состояние каждой заявки, исходник и полная трасса, фильтры, отмена/повтор и JSON/XLSX. Письма и периодический сбор в этом режиме не используются. Нужны `.env` и собранный каталог Softline. [Подробности](packages-web-ui/inspector/README.md).

## PostgreSQL, API и worker

```sh
docker compose up -d
pnpm db:migrate
pnpm --filter @forge/worker start
# В другом терминале:
pnpm --filter @forge/api start
```

В `.env` нужен `DATABASE_URL=postgres://forge:forge@127.0.0.1:55432/forge`. API слушает только `127.0.0.1:3000`: `GET /health`, `POST /reports` с полным `ReportRequest`, `GET /reports/:id` для статуса. API регистрирует потребность; I/O выполняет worker. Один ID выпуска соответствует одному неизменяемому запросу. Повтор с другим содержимым отклоняется.

`pnpm --filter @forge/cli start report /absolute/path/dataset.json` создаёт выпуск по импортированным данным. Формат Dataset задаёт `packages-datasets/data/src/index.ts`: schema, procurements, products, coverage. Без DATABASE_URL CLI использует память.

Для утреннего выпуска задать `REPORT_DATASET`, `MAIL_TO`, `REPORT_TIMEZONE=Europe/Moscow`, `REPORT_HOUR=8`. Worker фиксирует один выпуск на дату, восстанавливает наблюдения после перезапуска и просыпается по PostgreSQL NOTIFY с периодической сверкой. Время запуска — не гарантия свежести входного файла: сканирование и обновление файла должны быть настроены отдельно.

## Доставка

По умолчанию `MAIL_MODE=file`. Для Postbox: `MAIL_MODE=postbox`, `POSTBOX_ACCESS_KEY_ID`, `POSTBOX_SECRET_ACCESS_KEY`, `POSTBOX_FROM`. Тестовый отправитель — `for-softline@kleyapp.ru`, получатель — `v@kleyapp.ru`.

Идемпотентность хранится в файловом журнале. Для нескольких процессов нужен общий каталог артефактов и журнала. Принятие письма провайдером не доказывает доставку в inbox. Неизвестный исход запроса не повторяется автоматически; требуется сверка журнала с провайдером.

## Проверки и границы прототипа

```sh
pnpm typecheck
pnpm test
DATABASE_URL=postgres://forge:forge@127.0.0.1:55432/forge pnpm --filter @forge/reactive-pg test
```

Автотесты проверяют бизнес-правила, discovery и цитаты, подбор, типы/фильтры XLSX, расчёты PDF, идемпотентность почты, отрицательные зависимости и поздние результаты, конкурентные изменения в PostgreSQL и восстановление выпусков.

Runtime хранит факты и граф в одной JSONB-строке с CAS: это реализация для небольшого стенда, с ограничением масштабирования. Статический B2B-сбор читает страницы и карточки с ограниченным бюджетом, сохраняет снимки и явно указывает partial coverage. Автоматическое чтение вложений ещё не подключено.

Извлечение реализуется в `@forge/workflows` на локальном Arrival: `qwen4-max` (с `LongCat-2.5` как проверенной экономичной альтернативой и GigaChat-4 как контролем) выполняет кортежное извлечение (`v4`), Sage проверяет известные условия и сопоставляет каталог. Устаревшие универсальный JSON-extraction, Sage-сборщик требований и Samosbor scan удалены. Статический сбор не вызывает модели и не объявляет извлечение завершённым. Подключение актуальных workflow к рабочему выпуску — следующий этап; существующий `report` работает с явно подготовленным Dataset.

Проверки условий, вопросы менеджеру и XLSX-импорт доступны отдельными функциями; production-выпуск на них автоматически не переключён. [Карта eval](docs/evals/README.md), [Eval условий и границы](docs/evals/opportunity-eval.md), [Arrival](packages-pipeline/workflows/README.md), [категории](docs/evals/category-eval-v2.md).

Диагностика извлечения и расширенный корпус: [адаптация Inhuman Customer Development](docs/research/inhuman-custdev-adaptation.md).

Анализ самоотчётов и экспериментальные коррекции: [bias рабочих моделей](docs/research/custdev-model-bias.md) ([индекс исследований](docs/research/README.md)).

Локальный просмотр обработки: `pnpm inspector` → [127.0.0.1:4317](http://127.0.0.1:4317).
[Inspector](packages-web-ui/inspector/README.md) читает артефакты прогонов, показывает исходники,
ответы моделей и ошибки; не меняет основной сценарий XLSX/КП по почте.
