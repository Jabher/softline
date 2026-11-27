# Qwen вместо GigaChat: парное сравнение, 26 ноября 2026

## Метод

Фиксированы 274 уникальных non-yesno запроса из предыдущего живого прогона:
извлечение значений, требований позиции/остатка и подготовка каталога. Обе Qwen
получают те же тексты, промпты и строгие JSON Schema, что GigaChat. Ответы проверяются
на тип и наличие цитаты в источнике; для счётчика проверяется известность и бюджет.
Это проверка контракта, **не** оценка правильности всех извлечённых требований.
Отдельная проверка числа позиций использует 69 именованных фикстур: одна исходная
позиция, кроме multiple-lines/mixed-functional/mixed-hardware (две). Смешанная
позиция multiple-in-one остаётся одной исходной строкой. Продукт и его вариант
не превращаются в отдельные позиции автоматически.

Дополнительно обе модели без thinking проходят общий Arrival-сценарий на всех
69 новых сценариях и 21 сохранённой реальной закупке. Ответы Sage на совпадающие
вопросы/контекст берутся из предыдущего baseline. Для новых вопросов после другого
извлечения вызывается тот же Sage API. Правила сопоставления и пороги не менялись.
Gold не передаётся моделям. Это разные метрики: прохождение API-проверок, счётчик,
совпадение маршрута и успешное завершение общего сценария.

## Настройки и артефакты

`QWEN_ENDPOINT` принимает base URL или полный `/chat/completions`, `QWEN_TOKEN`
передаётся в Bearer header. Ключи и endpoint не печатаются в отчётах.
Общий транспорт `packages-common/workflow-runtime/src/structured-model.ts` использует те же
схемы, что прежний GigaChat adapter; последний сохранён как обёртка с фиксированным
Cloud.ru endpoint/model. Автоматической подмены модели и ослабления проверок нет.

У обеих моделей thinking включён по умолчанию и поддерживается `enable_thinking:false`:
[документация Alibaba Cloud](https://www.alibabacloud.com/help/en/model-studio/deep-thinking).
Практически параметр проверен на указанном пользователем endpoint. Основное парное
сравнение проводится без thinking; настройки и кэши разделены суффиксом `-nothink`.

Первоначальный прогон Flash с настройками по умолчанию остановлен после 27 запросов
из-за большой задержки; он не является полным замером и не сравнивается по точности
со всем корпусом. Первый smoke содержал один таймаут; он сохранён в отдельном файле.
Max с настройками по умолчанию также измерен отдельно. Один HTTP 504 в его общем
сценарии остаётся в отчёте как транспортный отказ, не ошибка извлечения.

- `outputs/qwen-comparison/requests.json`: фиксированные запросы и ответы baseline.
- `outputs/qwen-comparison/{model}[-nothink].json`: каждый результат, время и usage.
- `outputs/qwen-comparison/report.md`, `summary.json`: сводка сравнения.
- `outputs/arrival-evals-qwen3.8-flash-nothink-routing/`: общий сценарий Flash.
- `outputs/arrival-evals-qwen4-max-nothink-routing/`: общий сценарий Max.

Промпты и валидация не перенастраивались по результатам; одинаковы для моделей.
Thinking — явно выделенная экспериментальная настройка. Повторы используют кэш;
ошибочные по смыслу/цитате ответы не перегенерируются до удачного результата.
Времена p50/p95 относятся к первоначальным HTTP-вызовам, а не чтению кэша, и зависят
от нагрузки провайдера. Это один прогон, без статистической оценки разброса.

## Воспроизведение

```sh
pnpm --filter @forge/workflows build
QWEN_THINKING=false node --env-file=.env packages-pipeline/workflows/scripts/compare-structured-models.mjs qwen3.8-flash
QWEN_THINKING=false node --env-file=.env packages-pipeline/workflows/scripts/compare-structured-models.mjs qwen4-max
QWEN_THINKING=false EVAL_MODEL=qwen3.8-flash EVAL_CACHE_FILE=findings-transport-cache.json node --env-file=.env packages-pipeline/workflows/scripts/eval-live.mjs findings
QWEN_THINKING=false EVAL_MODEL=qwen3.8-flash EVAL_CACHE_FILE=named-transport-cache.json node --env-file=.env packages-pipeline/workflows/scripts/eval-live.mjs named
# Аналогично для EVAL_MODEL=qwen4-max.
node packages-pipeline/workflows/scripts/summarize-routing.mjs qwen3.8-flash-nothink
node packages-pipeline/workflows/scripts/summarize-routing.mjs qwen4-max-nothink
node packages-pipeline/workflows/scripts/summarize-qwen.mjs
```

Входные реальные данные также требуют внимания: некоторые позиции парсера имеют
название «Неизвестно» и неуказанное количество. Поэтому число объектов items нельзя
без проверки принимать за эталон числа реальных позиций. В отдельной 69-case метрике
используются только контролируемые синтетические тексты.

## Итоговые числа

| Модель | Проверки запросов | Счётчик позиций | Маршрут документа | Реальные находки: завершение |
|---|---:|---:|---:|---:|
| GigaChat | 223/274 | 64/69 | 35/69 | 11/21 |
| qwen3.8-flash-nothink | 253/274 | 55/69 | 44/69 | 17/21 |
| qwen4-max-nothink | 267/274 | 64/69 | 48/69 | 19/21 |

Max с thinking по умолчанию прошёл 268/274 проверок. Flash default измерен лишь частично и в эту таблицу не включён.

- qwen3.8-flash-nothink: p50 1.41 с, p95 4.67 с; input/output tokens 144289/23021.
- qwen4-max-nothink: p50 2.19 с, p95 7.07 с; input/output tokens 188937/27647.

Offline-симуляция: повтор в Max только 21/274 запросов Flash, не прошедших проверки, исправляет 15 из них; итог 268/274. Это расчёт по парным ответам, не реализованный и не измеренный end-to-end каскад. Он не обнаружит семантическую ошибку, прошедшую формальные проверки.

Рекомендация: Flash без thinking для основной массы извлечений; отдельно исправить задачу подсчёта позиций, не смешивая её с извлечением отсутствующего числа. До повторной проверки всех сценариев нужен явный путь обработки неизвестности/ошибки, при необходимости — Max. Полностью переводить всё на Flash и объявлять ветку надёжной по этому замеру нельзя.
