# Arrival workflows

Исполняемые Scheme-программы уровня workflow. Пакет использует **локальный**
`link:../../../arrival/packages/arrival`, включая его локальное дерево зависимостей.
Нужен актуальный `dist` в checkout Arrival. Zod закреплён на 4.5.4 для совместимости
с текущим локальным Arrival; обновлять совместно с ним, без type assertions.

- `programs/procurement.scm`: число позиций → named-product router → категории для функциональных запросов → признаки выбранной
  категории → остаточные требования → метрики. Неподходящие позиции опционально
  разбираются LLM. Неподходящие известные требования пропускают остаток и метрики.
- `programs/catalog-product.scm`: независимый разбор одного документа товара.
- `src/capability.ts`: один singleton `EnvCapability.define`, без фабрики.
  Configuration: `workflowInput` и `executeModel(request): Promise<unknown>`.
  Transport, Restate и секреты остаются у host; Scheme видит только workflow.

## Запуск

```ts
import { MemoryRunCache } from '@here.build/arrival/host-internals';
import { withWorkflow, procurementCapability, inputSchema, loadProcurementProgram } from '@forge/workflows';

const programText = await loadProcurementProgram();
await withWorkflow(programText, {
  capabilities: [procurementCapability],
  config: { workflowInput: inputSchema.parse(input), executeModel },
  cache: new MemoryRunCache('replay', previousEntries),
}, async parseProcurement => {
  for (const item of dataset) {
    const result = await parseProcurement(inputSchema.parse(item));
    // assert / save / evaluate
  }
});
```

Программы возвращают callable: закупка принимает job, каталог — context документа.
Текущий локальный Arrival теряет configuration у callable, возвращённого напрямую
через `exec`, а экспорт через `procedure` ограничен временем жизни region.
`withWorkflow` держит region открытым на всё время JS consumer; фабрики capability
нет. Это явный адаптер текущего runtime, не исправление Arrival. Конкурентный вызов
одной лямбды не проверен; датасет обрабатывается последовательно.


`executeModel` получает discriminated union: `yesno`, `extraction`, `discover`,
`position`, `product`. Для каждого передаётся полный текст, revision, profile и
номер позиции (0 = документ целиком). Провайдер обязан включать этот scope в запрос,
рассматривать документ как данные и сохранять неизвестность. Все ответы проверяются
Zod до возвращения в Scheme; цитаты должны присутствовать в исходном документе.
`discover` возвращает одно требование или `{kind:'done', signal:'agent__void'}`.
Повтор требования и поддельные цитаты отклоняются; лимит discovery виден в результате.

`yesno.probability` означает **P(yes)**, а не уверенность в выбранном answer.
Не подставлять 0/1 вместо отсутствующей вероятности из старого yes/no SDK.
При неизвестном ответе категория не участвует в выборе. Равные максимумы
разрешаются по ID категории; это политика первой версии, не доказательство однозначности.
При неизвестном числе позиций обработка завершается ошибкой, а не пустым успехом.
`extraction` сохраняет значение и цитату; деньги пока без нормализации валюты/НДС.

Признак категории задаётся `{id, question, expected}`: вопрос по-русски и допустимый
ответ. `features/status` проверяет соответствие этому профилю. Это проверка известных
условий категории, **не** подтверждение существования конкретного подходящего SKU.
Для условий, допускающих оба ответа, не создавать отсекающий check: будущий словарь
должен различать наблюдаемые признаки и обязательные проверки профиля.

## Replay и дальнейшее подключение

Все модельные символы — `cacheClass: view`; вычисления над значениями — `pure`.
В `replay` сохранённые ответы переиспользуются, новые вызовы исполняются. `record`
означает принудительный живой проход, а не обычное чтение кэша.

`context.profile` — обязательная версия промптов, провайдера, модели и правил
интерпретации. Менять её при изменении `executeModel`. Configuration сама по себе
не входит в ключ кэша. Хост изолирует кэш по организации/правам доступа. Входной
`workflow/input` намеренно не кэшируется. Текст и revision явно входят в аргументы
модельных вызовов; вопросы и известные списки также участвуют в ключах.

Это проверенный in-memory partial replay, **не** готовое durable исполнение.
Restate-адаптер, устойчивое хранение записей, invalidation/subscriptions и защита
публикации устаревшего результата ещё не подключены. Фабрика capability для их
подключения не нужна: host предоставляет другую реализацию `executeModel`.

Тестовый живой HTTP-транспорт есть в scripts/eval-live.mjs. Пока нет унификации словаря каталога,
подбора комплектов и связи с XLSX. Workflow пока не подключён к рабочему выпуску.
Тесты используют настоящую локальную Arrival VM с детерминированным model port;
они проверяют программу и replay, а не качество моделей. Платных вызовов и писем нет.

```sh
pnpm --filter @forge/workflows build
pnpm --filter @forge/workflows test
```

## Живые eval-прогоны

```sh
node --env-file=.env packages/workflows/scripts/eval-live.mjs all
node --env-file=.env packages/workflows/scripts/eval-live.mjs positions
node packages/workflows/scripts/summarize-eval.mjs outputs/arrival-evals-cloudru-gigachat4/
```

Результаты: `outputs/arrival-evals-cloudru-gigachat4/{all,positions,summary}.json`. Кэш ответов —
`transport-cache.json` (содержит документы/ответы, но не ключи). Эталонную разметку
читает только offline scorer. Полный прогон: 30 синтетических закупок, 9 реальных
фрагментов позиций и 14 синтетических товаров. Отдельный диагностический проход:
33 синтетические позиции и 9 реальных фрагментов, с заданным номером позиции.
Не сравнивать его с end-to-end: подсчёт позиций здесь намеренно обойдён.

Полные feature profiles пока пусты: live-прогон проверяет маршрутизацию и остаток,
а `position-probe.scm` отдельно проверяет обязательность, запрет и желательность EDR.
Результат `pass` не означает готовое покрытие SKU. Модель матчинга ещё не подключена.
Нулевые значения на выходе Scheme сейчас выглядят как `[]` (nil); для типизированного
публичного результата нужен явный egress codec. Сырые ответы API сохранены отдельно.

Подробный исходный замер и обнаруженные ограничения: `docs/arrival-eval-findings.md`.

## Исторический этап: замена extraction на GigaChat

На этом этапе операция `model/extraction` в Scheme перешла на GigaChat с
`response_format: json_schema`, `strict: true` и локальной проверкой Zod.
Это относится к количеству позиций, количествам, деньгам, тексту и срокам.
Sage остаётся только на `sage/yesno`. Discovery и каталог также получают
структурированный ответ GigaChat. HTTP-адаптер: `src/gigachat.ts`.
Профиль того замера `gigachat-extract-v2` и каталог `outputs/arrival-evals-gigachat/`
изолируют результаты от прежнего Sage baseline. Для scorer передать этот каталог
в аргументе. Поддержка JSON Schema провайдером требует успешного живого smoke:
на момент изменения доступ Cloud.ru всё ещё блокировал запросы.

## Cloud.ru: единственный маршрут GigaChat

Используется тот же маршрут, что в `kley/server/ai-gateway/src/service-model.ts`:
`https://foundation-models.api.cloud.ru/v1/chat/completions`, OpenAI-compatible,
`Authorization: Bearer`, модель строго `GigaChat/GigaChat-4-708B-A41`.
Ключ: `CLOUD_RU_MODELS_KEY`; старое имя проекта `CLOUD_RU_MODELS_KEY_SECRET`
поддержано как fallback имени переменной, не как смена провайдера.
`GIGACHAT_AUTHORIZATION_KEY` не используется. Прямой Sber OAuth-адаптер удалён.
Подмена на GigaChat-2-Max и автоматический fallback модели запрещены.

Structured output: `response_format: json_schema`, strict=true, затем Zod validation.
Результаты: `outputs/arrival-evals-cloudru-gigachat4/`, профиль
`cloudru-gigachat4-structured-v5`. Native-результаты оставлены только как исторические
артефакты ошибочного маршрута; не сравнивать их как GigaChat 4.

```sh
node --env-file=.env packages/workflows/scripts/eval-live.mjs all
```


## Маршрутизация именованных продуктов

`loadProcurementProgram()` по умолчанию связывает `named-product-tags.scm` (gate → tags батчами до 120 → подтверждение положительных). Для baseline используйте `loadProcurementProgram("linear")`. Композиция связывает выбранный named-product сценарий с общим `procurement.scm`.
Передавайте в `inputSchema` каталог `software: [{id, name}]` из исходных данных,
а не эталонов eval. По умолчанию список пуст: запрос конкретного продукта останется
именованным, но без совпадений. Для каждой позиции отрицательное решение router
запускает прежний функциональный сценарий; именованный и неопределённый маршруты
сохраняют `number`, `route`, `status: needs-review` и `identity`.
Ни один из этих результатов не означает подтверждённую поставку или готовое КП.

Текущий `eval-live.mjs` использует эту сборку и разные каталоги для синтетических
и реальных документов. Новый профиль `cloudru-gigachat4-routing-v6` и каталог
`outputs/arrival-evals-cloudru-gigachat4-routing/` отделяют результаты от замеров v5,
описанных выше. Живой прогон после интеграции не выполнялся. Подключение workflows
к рабочему выпуску XLSX/почты остаётся отдельной задачей.
