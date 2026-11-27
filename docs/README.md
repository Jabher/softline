# Документация Softline Forge

Карта документации и единственных источников истины проекта.

## Разделы `docs/`

| Раздел | Назначение | Вход |
|---|---|---|
| `product/` | Продуктовые правила, план реализации, маршрутизация и реестр материалов | [implementation-plan.md](product/implementation-plan.md) |
| `architecture/` | Архитектура подсистем, контракты данных, парсеры, веб-интерфейс и известные баги (`bugs/`) | [matching-strategy.md](architecture/matching-strategy.md) |
| `evals/` | Зафиксированные прогоны, baseline, сравнение моделей и карта покрытия шагов | [evals/README.md](evals/README.md) |
| `research/` | Исследовательские и диагностические заметки (гипотезы, абляции, постмортемы; **не** production-контракт) | [research/README.md](research/README.md) |

## Единственные источники истины (Sole Homes)

| Тема / правило | Единственный документ | Связанный пакет |
|---|---|---|
| План проекта, критерии отбора, границы MVP и приоритеты | [product/implementation-plan.md](product/implementation-plan.md) | — |
| Маршрутизация: конкретное ПО vs функциональный запрос vs support-only | [product/procurement-routing.md](product/procurement-routing.md) | `@forge/step-named-product-routing` |
| Материалы заказчика и исходный реестр площадок | [product/sources.md](product/sources.md) | `@forge/source-contract` |
| Нормализованный контракт площадок (`Observation`, `Field<T>`, `Price`, `SourceTime`) | [architecture/marketplace-normalization.md](architecture/marketplace-normalization.md) | [source-contract](../packages-common/source-contract/README.md) |
| Слои сопоставления, каскад и границы Sage/LLM | [architecture/matching-strategy.md](architecture/matching-strategy.md) | `@forge/matching`, `@forge/domain` |
| Публичный сбор каталога Softline (195 карточек, 1620 SKU) | [architecture/softline-catalog-collection.md](architecture/softline-catalog-collection.md) | [source-softline](../packages-processing-steps/source-softline/README.md) |
| Новые публичные источники (Bidzaar SSR, реестр ПКО Росэлторг) | [architecture/new-public-sources.md](architecture/new-public-sources.md) | `@forge/source-bidzaar`, `@forge/source-roseltorg` |
| Извлечение текста вложений и ограничения OCR | [architecture/attachment-extraction.md](architecture/attachment-extraction.md) | [document-text](../packages-processing-steps/document-text/README.md) |
| Строгий structured output и план для больших документов | [architecture/structured-output-and-long-documents.md](architecture/structured-output-and-long-documents.md) | [workflow-runtime](../packages-common/workflow-runtime/README.md) |
| Сопоставление с каталогом через Sage `tags` (режим по умолчанию) | [architecture/catalog-tags.md](architecture/catalog-tags.md) | [step-catalog-matching-tags](../packages-processing-steps/step-catalog-matching-tags/README.md) |
| Сопоставление с каталогом через Sage `choice` (изолированный режим) | [architecture/catalog-choice.md](architecture/catalog-choice.md) | [step-catalog-matching-choice](../packages-processing-steps/step-catalog-matching-choice/README.md) |
| Веб-инспектор и полный прогон `source-v2` | [architecture/full-run-inspector.md](architecture/full-run-inspector.md) | [inspector](../packages-web-ui/inspector/README.md) |
| Сквозной E2E-бенчмарк кортежной модели `v4` и выбор LLM (`qwen4-max` vs `LongCat-2.5`) | [evals/e2e-tuple-model-comparison.md](evals/e2e-tuple-model-comparison.md) | `@forge/evaluation`, `@forge/workflows` |
| Баг: потеря `configuration` у экспортированной `exec`-лямбды Arrival | [architecture/bugs/arrival-export-lambda-loses-configuration.md](architecture/bugs/arrival-export-lambda-loses-configuration.md) | [workflows](../packages-pipeline/workflows/README.md) |
| Изолированное выделение описаний позиций (Schematron) | [evals/position-extraction/eval-baseline.md](evals/position-extraction/eval-baseline.md) | [position-extraction](../packages-processing-steps/position-extraction/README.md) |
| Контракт реактивного runtime и ограничения хранения в PostgreSQL | [packages-common/reactive-core/README.md](../packages-common/reactive-core/README.md) | `@forge/reactive-core`, `@forge/reactive-pg` |

## Структура workspace

| Каталог | Роль | Примеры пакетов |
|---|---|---|
| `packages-common/` | Базовые контракты, домен, каталог, почта, reactive runtime, evaluation и общий Arrival runtime | `domain`, `catalog`, `evaluation`, `reactive-core`, `source-contract`, `workflow-runtime` |
| `packages-processing-steps/` | Изолированные шаги обработки и адаптеры источников | `document-text`, `position-extraction`, `step-*`, `matching`, `reports`, `quotations`, `source-*` |
| `packages-datasets/` | Воспроизводимые датасеты, dev/holdout наборы и контракты eval | `b2b-static`, `category-evals`, `named-product-evals`, `opportunity-evals`, `matching-validation`, `synthetic-evals`, `real-public`, `real-annotated-evals`, `data` |
| `packages-pipeline/` | Оркестрация Arrival, пайплайн отчётов, CLI, API и worker | `workflows`, `pipeline`, `cli`, `api`, `worker` |
| `packages-web-ui/` | Локальный веб-инспектор и workbench | `inspector` |
