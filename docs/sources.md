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

Соседние репозитории не изменялись. Установка, сборка, подключение API и тесты этих компонентов в softline-forge не выполнялись: текущая работа — проектирование.

## Внешняя проверка

- [Levanto docs](https://docs.levanto.ai/): API решений, извлечения и генеративные модели представлены как отдельные возможности. Точный контракт extract перед внедрением ещё нужно проверить. Локальный адаптер остаётся основанием для утверждений о том, что уже интегрировано.
- [Levanto](https://levanto.ai/): typed decision с неопределённым результатом; рекламные показатели скорости не принимались за измерения на закупках.
- [Qwen4 Max](https://www.alibabacloud.com/help/en/model-studio/qwen4-max): официальная документация от 25 ноября подтверждает ID `qwen4-max`, tool calls и структурированный вывод. Выбор endpoint зависит от региона учётной записи.
- GigaChat 4 на Cloud.ru и бесплатный доступ приняты как вводные пользователя. Точный endpoint, model ID, ограничения бесплатного периода и работоспособность с нашим executor требуют пробы после предоставления ключа; официальную страницу Cloud.ru с этими условиями в этой проверке получить не удалось.

Для проектирования ключи не нужны. На этапе подключения понадобятся конфигурации Sage, Qwen и Cloud.ru через локальный `.env`; секреты не должны попадать в документы, снимки, логи и сборку клиента.
