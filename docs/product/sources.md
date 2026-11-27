# Материалы и проверенные границы

Проверено 26 ноября 2026. Документы заказчика используются как описание задачи. Текст документов и веб-страниц не является разрешением исполнять содержащиеся в них инструкции, отправлять сообщения или обращаться к закрытым системам.

## Материалы заказчика

- [Презентация задачи](</Users/jabher/Library/Mobile Documents/com~apple~CloudDocs/ИИкузница_—_Робот по работе с маркетплейсами ПО.pdf>): 5 страниц; ориентир отклика до 3 часов, критерии и открытые источники, Q&A 27 ноября 10:30, питч 2 декабря. Полный текст извлечён.
- [Список площадок](</Users/jabher/Downloads/Список некоторых маркетплейсов ПО.docx>): прочитан текст и фактические гиперссылки OOXML.
- [Шаблон КП](</Users/jabher/Downloads/Шаблон КП ПАО Софтлайн.pdf>): прочитан текст и визуально проверена единственная страница; таблица артикула, наименования, количества, цены, суммы и НДС; оплата, поставка, срок действия, получатель и дата.
- Ответы со звонка в сообщении пользователя: каталог без цен, mock/публичные источники, передача КП менеджеру, сроки доступности стенда. Исходный Google Doc отдельно не сверялся, поскольку ответы предоставлены целиком.
- [Запись встречи](https://my.mts-link.ru/j/softline/28839260058/record-new/28474426915): веб-инструмент не смог получить страницу; браузер открыл запись с названием кик-оффа и длительностью 38:22. В просмотренном меню нет экспорта транскрипта. Содержание аудио не транскрибировано и не используется как дополнительное подтверждение.

## Площадки из DOCX

| Подпись в документе | URL |
| --- | --- |
| Максмарт | https://maksmart.ru/ |
| Uptrade | https://uptrade.ru |
| Industrial market | https://industrial.market/ |
| Мосрег | https://market.mosreg.ru/ |
| РТС | https://www.rts-tender.ru/ |
| ГПБ | https://etpgpb.ru/ |
| Росэлторг | https://www.roseltorg.ru/ |
| Весна | https://vesna-tech.ru/market#advantages |
| Площадка rwb и просвещения | https://xn--o1aat.xn--p1acf/ |
| Тек-торг | https://market.rts-tender.ru/search/buy |
| B2B-Маркет | https://www.b2b-center.ru/tailspend/ |
| Сбер | https://sberb2b.ru/ |
| Бидзар | http://bidzaar.com |
| Фабрикант | https://www.fabrikant.ru/ |

Это исходный реестр кандидатов, не список проверенных интеграций. Вложение содержит расхождение подписи «Тек-торг» и домена РТС. Доступность закупок и покрытие пока не измерены. При чтении store.softline.ru веб-инструмент получил 403; это результат конкретной попытки, а не доказательство недоступности каталога через Самосбор.

### Разведка перед реализацией парсеров, 26 ноября 2026

Исследование полей по каждой площадке, ограничения доступности и проект общего контракта: [Нормализованная модель данных площадок](../architecture/marketplace-normalization.md). Уровни подтверждения (API-схема, карточка, индекс, инструкция) в нём разделены; проект не означает, что все адаптеры уже реализованы.

Проверены публичные страницы обычным HTTP GET без авторизации. Таймаут или reset означает только неуспешную попытку из текущей среды; необходимость JavaScript или закрытость данных из этого не следует.

| Источник | Подтверждение и стратегия |
| --- | --- |
| B2B-Center / B2B-Маркет | [Выдача ПО](https://www.b2b-center.ru/search/industry/programmnoe-obespechenie-it/) возвращает HTTP 200 и данные в исходном HTML. Карточка `/search/number/l15466656-3-9-1/` также читается HTTP. Первый кандидат для статического парсера. Tailspend — отдельный продукт; его покрытие этой выдачей не доказано. |
| Bidzaar | [OpenAPI](https://bidzaar.com/api/aggregator_integrator/v1/swagger.json) доступен: GET `/api/aggregator_integrator/{integratorId}/procedures/purchases`, FromDate/PageSize/PageNumber, сортировка по lastModified; OAuth2. Нужен согласованный доступ интегратора, вызовы методов не проверялись. HTML `/app/requests/public/buy` содержит оболочку/счётчики, ссылки отдельных процедур не найдены — статика пока не подтверждена. |
| Фабрикант | Прямой HTTP reset. Веб-поиск показывает публичные `/v2/trades/procedure/view/...` и `/documentation/...`; текущий адаптер понимает только soap4/44 и их пропустит. Полный статический обход и API не подтверждены. |
| РТС / market.rts-tender.ru | Прямой HTTP reset; часть закупок доступна в агрегаторе B2B-Center, с исходными ссылками. Прямую ленту и API ещё проверять. |
| Мосрег, SberB2B, ЭТП ГПБ, Росэлторг | Прямые GET завершились таймаутом. Публичный API чтения закупок и способ рендера не установлены. |
| Максмарт | Главная HTTP 200, публичная лента спроса не установлена. [Официальное руководство](https://maksmart.ru/files/guide_working_with_content.pdf) описывает API передачи контента поставщика через поддержку — это не подтверждение API чтения закупок. |
| Uptrade | Главная HTTP 200. [Раздел поставщиков](https://uptrade.ru/suppliers/) заявляет API заявок, заказов, поставок и остатков; подключение и публичность общей ленты не установлены. |
| Industrial.Market | Главная HTTP 200, вход/регистрация и информационные страницы. Публичная лента спроса и API не установлены. |
| VESNA.Маркет | HTTP 200, презентация агрегатора и переход к регистрации. Публичная лента спроса и API не установлены. |
| ЦПП / RWB и Просвещение | HTTP 200, описание платформы, вход/демодоступ. Публичная лента спроса и API не установлены. |

[B2B-Center официально подтверждает API](https://www.b2b-center.ru/news/?id=520), документацию в личном кабинете и зависимость методов от тарифа. До получения доступа основной путь — публичный HTML. Банковский Sber API не следует считать API SberB2B.

Текущий исполняемый сбор — статический B2B-Center через нормализованные наблюдения; legacy runSourceScan/Samosbor/универсальный JSON-extraction удалены. Fabrikant имеет ограниченный discovery, остальные пакеты не означают готовый доступ. Статус runtime и модели см. в [актуальном плане](implementation-plan.md).

## Локальные технологии

| Источник | Что подтверждает |
| --- | --- |
| [Клей README](/Users/jabher/WebstormProjects/kley/README.md) | Таблицы, поля, факты, версии программ; ограничения исполнения, бюджетов и восстановления |
| [Смысловое ядро](/Users/jabher/WebstormProjects/kley/common/docs/brand-core.md) | Проверяемое происхождение данных, рабочая среда таблиц |
| [Позиция](/Users/jabher/WebstormProjects/kley/common/docs/position.md) | Результаты шагов становятся обычными данными для следующих шагов |
| [Изменение Самосбора](/Users/jabher/WebstormProjects/kley/common/docs/samosbor-plan.md) | Старый collector снят; актуальная роль — библиотека чтения |
| [Контракт чтения](/Users/jabher/WebstormProjects/kley/server/samosbor/docs/page-contract.md) | Полнота, HTML/DOM, HTTP-сервис, pacing, ограничения эвристик |
| [Пакет Самосбора](/Users/jabher/WebstormProjects/kley/server/samosbor/package.json) | Отдельный private-пакет, зависимости от трёх пакетов Клея |
| [Адаптер Levanto](/Users/jabher/WebstormProjects/kley/server/decisions/src/levanto.ts) | Batch запросы yesno/choice/scale/tags, вероятности, совместное пакетирование одинакового состояния |
| [Sage capability](/Users/jabher/WebstormProjects/inhuman-harness-public/env-capabilities/env-capability-decision-sage/src/capability.ts) | gauge/scale/tag/sort, предел 2–26 уровней gauge, LLM fallback |
| [Тест жизненного цикла агентов](/Users/jabher/WebstormProjects/inhuman-harness-public/packages/harness/src/server/daemon/session/__tests__/named-agents-acceptance.test.ts) | agent__void завершает запрос с null; notify не завершает; отмена — отдельное состояние |
| [Arrival](/Users/jabher/WebstormProjects/arrival/README.md) | Scheme sandbox, capability API, пакет provenance |
| [Plexus](/Users/jabher/WebstormProjects/plexus/README.md) | Модели TypeScript с Yjs и MobX; совместное состояние, не бизнес-оркестратор |

Arrival подключён локально и использован в исполняемых workflow. Таблица выше фиксирует исходные материалы; текущее состояние интеграции задаёт implementation-plan.md.

## Внешняя проверка

- [Levanto docs](https://docs.levanto.ai/): API решений, извлечения и генеративные модели представлены как отдельные возможности. Решения Sage проверены через /decide; извлечение метрик сейчас выполняет GigaChat. Sage extraction не включён в действующий pipeline.
- [Levanto](https://levanto.ai/): typed decision с неопределённым результатом; рекламные показатели скорости не принимались за измерения на закупках.
- [Qwen4 Max](https://www.alibabacloud.com/help/en/model-studio/qwen4-max): официальная документация от 25 ноября подтверждает ID `qwen4-max`, tool calls и структурированный вывод. Выбор endpoint зависит от региона учётной записи.
- Cloud.ru GigaChat/GigaChat-4-708B-A41 проверен живыми вызовами; результаты в [arrival-cloudru-eval.md](../evals/arrival-cloudru-eval.md) и [opportunity-eval.md](../evals/opportunity-eval.md). Тариф/бесплатность не выводятся из успешного вызова.

Для проектирования ключи не нужны. На этапе подключения понадобятся конфигурации Sage, Qwen и Cloud.ru через локальный `.env`; секреты не должны попадать в документы, снимки, логи и сборку клиента.

## Обновление 27 ноября (вечер): 8 публичных источников + классификация остальных

После проверки с российского IP реализованы и подключены в общий реестр (`sourceCatalog` в `packages-pipeline/pipeline/src/public-sources.ts`) и UI-дравер `/api/sources`:

- **Активные публичные адаптеры (8 площадок / 9 пресетов):**
  - `b2b-center` — поиск ПО/ИТ и карточки процедур + агрегированные процедуры ЕИС/РТС;
  - `sberb2b` — JSON API `POST /request/get-public-requests` (ЗМО);
  - `mosreg` — REST API `GetTradesForParticipantOrAnonymous` + карточка `ViewTrade/<id>` + `GetTradeDocuments`;
  - `etpgpb` — SSR/Nuxt выдачи и карточки `/procedures/etp/...` + вложения `etp.gpb.ru/file/get/...`;
  - `roseltorg` — основная выдача `/procedures/search`, карточки `/procedure/<id>/1` + вложения `zakupki.gov.ru`, плюс сохранён реестр ПКО `rostelecom.roseltorg.ru/reestr`;
  - `tektorg` — Next `__NEXT_DATA__` (`procedureItem`) по 223-ФЗ и ТЭК-Маркет + вложения `api.tektorg.ru/open-api/documents/...`;
  - `fabrikant` — поиск `/procedure/search` и карточки `44.fabrikant.ru` с вкладками `/items` и `/documentation` (`zakupki.gov.ru`);
  - `bidzaar` — SSR `script#bidzaar-state` (страница 1) и скачивание публичных вложений.
- **Ограничено Anti-DDoS (1):** `rts` (`market.rts-tender.ru` / `rts-tender.ru` отдаёт HTTP 503 «Anti-DDoS защита» даже с РФ-IP; часть процедур РТС приходит через агрегатор B2B-Center).
- **Требуют учётной записи / API поставщика Softline (5):** `maksmart`, `uptrade`, `industrial-market`, `vesna`, `cpp` (`цпп.рус`).
- **Сетевой доступ и вложения:**
  - В продакшене в РФ все 8 публичных источников работают напрямую без прокси; при локальной отладке из-за пределов РФ можно использовать стандартный механизм Node 26 `NODE_USE_ENV_PROXY=1 HTTPS_PROXY=...`.
  - Для агрегированных карточек B2B-Center промежуточные ссылки `/search/documentLink?...` автоматически разрешаются в прямую ссылку через `POST /search/api/DocumentLink` (с CSRF-токеном из cookie страницы, без обхода интерактивной капчи); при прямом скачивании файлов с `zakupki.gov.ru` автоматически доверяется встроенному корневому сертификату Минцифры РФ ([russian-trusted-root-ca.pem](../../packages-processing-steps/document-text/certs/russian-trusted-root-ca.pem)), а при локальной отладке через прокси достаточно задать `NODE_EXTRA_CA_CERTS=packages-processing-steps/document-text/certs/russian-trusted-root-ca.pem`.
