# Softline Forge

Самостоятельный прототип команды Клея: обзор закупок в XLSX на почту и отдельные письма с черновиками КП. Клей не является runtime приложения.

[Единый план, модули и критерии приёмки](docs/implementation-plan.md) — основной документ проекта. [Контракт реактивного runtime](packages/reactive-core/README.md).

## Локальный запуск

Проверенная среда: Node.js 26.13.1 и pnpm 10.7.0.

```sh
pnpm install
pnpm build
pnpm test
pnpm demo
pnpm --filter @forge/cli start scan examples/b2b-static/scan.json
```

`demo` использует явно синтетические закупки и каталог, создаёт XLSX, PDF и `.eml` в `outputs/`. Демонстрация не отправляет внешние письма. В XLSX присутствуют подходящая закупка, исключённая закупка только для МСП и закупка с неизвестным способом подачи. При подборе проверяются тип лицензии, срок и количество упаковок; дешёвое продление не подменяет новую лицензию.

В корневом `.env` хранится конфигурация; имена переменных перечислены в `.env.example`. Секреты не добавляются в git. Подключение модели: cloud.ru `GigaChat/GigaChat-4-708B-A41`, ключ `CLOUD_RU_MODELS_KEY` (или существующий `CLOUD_RU_MODELS_KEY_SECRET`). Qwen qwen3.8-flash и qwen4-max доступны через QWEN_ENDPOINT/QWEN_TOKEN в eval-контуре; сравнение моделей продолжается.

## PostgreSQL, API и worker

```sh
docker compose up -d
pnpm db:migrate
pnpm --filter @forge/worker start
# В другом терминале:
pnpm --filter @forge/api start
```

В `.env` нужен `DATABASE_URL=postgres://forge:forge@127.0.0.1:55432/forge`. API слушает только `127.0.0.1:3000`: `GET /health`, `POST /reports` с полным `ReportRequest`, `GET /reports/:id` для статуса. API регистрирует потребность; I/O выполняет worker. Один ID выпуска соответствует одному неизменяемому запросу. Повтор с другим содержимым отклоняется.

`pnpm --filter @forge/cli start report /absolute/path/dataset.json` создаёт выпуск по импортированным данным. Формат Dataset задаёт `packages/data/src/index.ts`: schema, procurements, products, coverage. Без DATABASE_URL CLI использует память.

Для утреннего выпуска задать `REPORT_DATASET`, `MAIL_TO`, `REPORT_TIMEZONE=Europe/Moscow`, `REPORT_HOUR=8`. Worker фиксирует один выпуск на дату, восстанавливает наблюдения после перезапуска и просыпается по PostgreSQL NOTIFY с периодической сверкой. Время запуска — не гарантия свежести входного файла: сканирование и обновление файла должны быть настроены отдельно.

## Доставка

По умолчанию `MAIL_MODE=file`. Для Postbox: `MAIL_MODE=postbox`, `POSTBOX_ACCESS_KEY_ID`, `POSTBOX_SECRET_ACCESS_KEY`, `POSTBOX_FROM`. Тестовый отправитель — `for-softline@kleyapp.ru`, получатель — `v@kleyapp.ru`. `MAIL_TOKEN` Клея относится к входящей почте и для отправки не подходит.

Идемпотентность хранится в файловом журнале. Для нескольких процессов нужен общий каталог артефактов и журнала. Принятие письма провайдером не доказывает доставку в inbox. Неизвестный исход запроса не повторяется автоматически; требуется сверка журнала с провайдером.

## Проверки и границы прототипа

```sh
pnpm typecheck
pnpm test
DATABASE_URL=postgres://forge:forge@127.0.0.1:55432/forge pnpm --filter @forge/reactive-pg test
```

Автотесты проверяют бизнес-правила, discovery и цитаты, подбор, типы/фильтры XLSX, расчёты PDF, идемпотентность почты, отрицательные зависимости и поздние результаты, конкурентные изменения в PostgreSQL и восстановление выпусков.

Runtime хранит факты и граф в одной JSONB-строке с CAS: это реализация для небольшого стенда, с ограничением масштабирования. Статический B2B-сбор читает страницы и карточки с ограниченным бюджетом, сохраняет снимки и явно указывает partial coverage. Автоматическое чтение вложений ещё не подключено.

Извлечение реализуется в `@forge/workflows` на локальном Arrival: GigaChat обнаруживает требования и извлекает структурированные значения, Sage проверяет известные условия. Устаревшие универсальный JSON-extraction, Sage-сборщик требований и Samosbor scan удалены. Статический сбор не вызывает модели и не объявляет извлечение завершённым. Подключение актуальных workflow к рабочему выпуску — следующий этап; существующий `report` работает с явно подготовленным Dataset.

Проверки условий, вопросы менеджеру и XLSX-импорт доступны отдельными функциями; production-выпуск на них автоматически не переключён. [Eval и границы](docs/opportunity-eval.md), [Arrival](packages/workflows/README.md), [категории](docs/category-eval-v2.md).

Диагностика извлечения и расширенный корпус: [адаптация Inhuman Customer Development](docs/inhuman-custdev-adaptation.md).

Анализ самоотчётов и экспериментальные коррекции: [bias рабочих моделей](docs/custdev-model-bias.md).

Локальный просмотр обработки: `pnpm inspector` → [127.0.0.1:4317](http://127.0.0.1:4317).
[Inspector](apps/inspector/README.md) читает артефакты прогонов, показывает исходники,
ответы моделей и ошибки; не меняет основной сценарий XLSX/КП по почте.
