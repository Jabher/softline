# Расширенный набор категорий: v2

223 позиции / 201 уникальный документ / 136 групп. 183 dev, 40 holdout.
21 публичный фрагмент (9 позиций v1 + 12 новых заголовков), 202 синтетических.
Разметка авторская, предварительная; Dallas Lock ЕЦУ требует экспертного подтверждения.

Проверены детерминированная пересборка, валидность ID/классов/оснований,
разделение групп и одинаковых текстов, отсутствие gold-полей в модельных входах.
Runner и scorer поддерживают явные dataset/split/variants/output; scorer проверяет
SHA256 входов и совпадение выбранных input/gold. Старый v1 воспроизводит исходные метрики.

Прогон: только dev, только прежний scoped-вопрос, 1464 решения, из них 280 из кэша,
1184 новых. Ошибок транспорта нет. 40 holdout-примеров не отправлялись модели.

## Что обнаружено

Для max P>0.5: 155/174 корректных результатов в single-label части (89.1%),
94/95 выбранных классов верны (98.9%), положительных покрыто 94/112 (83.9%),
ложных принятий 1/62. Составные примеры исключены из этих знаменателей.

- Поддержка: 0/9; продления среди примеров с тегом renewal: 1/9. Отдельный реальный
  пример Kaspersky Standard также пропущен (в v1 он имел только тег real).
- Нумерованные позиции смешанных закупок: 27/27.
- Контрфактические пары «продукт закупается / только упомянут и исключён»: 16/16.
- Multi-label exact set: 3/9. На комплекте backup + firewall модель даже выбрала
  endpoint-security, которого в gold нет. Успех одного комплекта v1 не обобщился.
- Ложное принятие: юридическая экспертиза договора поставки антивируса без ПО
  и его обслуживания → endpoint-security, P=0.7406. Простое повышение порога до
  0.7 этот случай не устраняет.
- Публичные фрагменты: 20/21, но 12 новых примеров — отрицательные заголовки.
  Улучшения на реальных положительных документах этот результат не доказывает.

Следующий эксперимент: заранее зафиксировать вопрос о функциональном назначении
**продукта, приобретаемого, продлеваемого или обслуживаемого в позиции**, включая
продукты в составе комплекта. Отделить сопровождение ПО от юридических,
образовательных и иных услуг вокруг его упоминания. Проверить на dev, выбрать
политику и только после этого однократно оценить отложенный holdout.

Дальнейшее расширение реальной выборки: backup, DLP, OCR, СУБД, длинные документы
и ТЗ, независимая разметка. 64 lifecycle-примера — 8 связанных семейств; общий
процент не следует выдавать за независимую оценку промышленной точности.

Набор и команды: [packages-datasets/category-evals/v2/README.md](../../packages-datasets/category-evals/v2/README.md).
Raw scores и summary находятся локально в ignored `outputs/category-evals-v2-dev/`.

---

# Бенчмарк определения категорий Sage

Набор: 183 примеров, 8 категорий, варианты: scoped; split: dev. 1464 решений; ошибок транспорта: 0.

Gold — предварительная авторская разметка. Это диагностический набор, не независимый test set и не оценка всего каталога Softline. Позиции заданы заранее; подсчёт позиций, соответствие требованиям и SKU не оцениваются.

| Вопрос | Правило | Верно (включая abstain) | Точность принятого класса | Покрыто положительных | Ложные классы на отрицательных |
|---|---|---:|---:|---:|---:|
| scoped | current | 152/174 | 91/92 | 91/112 | 1/62 |
| scoped | probability | 155/174 | 94/95 | 94/112 | 1/62 |
| scoped | conservative | 152/174 | 91/92 | 91/112 | 1/62 |

Правила: current — исключить answer=null, max P>0.5; probability — max P>0.5 независимо от answer; conservative — P>0.7 и отрыв ≥0.15 от следующей категории. Пороговые значения заданы до прогона, не оптимизированы по gold.

brief — короткое название класса. scoped — определение, алиасы, разграничение предмета закупки и упоминаний. Это сравнение двух пакетов формулировок: оно не изолирует эффект каждого изменения.

## Разрезы (probability)
scoped: средняя accuracy по группам 93.5%.
- synthetic: 135/153
- public-excerpt: 8/9
- public-title: 12/12
- outside-taxonomy: 47/48
- insufficient-evidence: 14/14

## Ошибки и воздержания

### scoped
- renewal: ожидалось endpoint-security, получено none; лучшие: endpoint-security=0.22940672243446777, dlp=0.0033977633278806083
- support: ожидалось database, получено none; лучшие: database=0.03477640885967698, dlp=0.004264100161450246
- real-standard: ожидалось endpoint-security, получено none; лучшие: endpoint-security=0.4374747185199407, dlp=0.002264643153050549
- lifecycle-endpoint-security-renewal: ожидалось endpoint-security, получено none; лучшие: endpoint-security=0.21810954927370826, dlp=0.0031585476714410827
- lifecycle-endpoint-security-support: ожидалось endpoint-security, получено none; лучшие: endpoint-security=0.06797483598884226, dlp=0.007237764421260368
- lifecycle-operating-system-renewal: ожидалось operating-system, получено none; лучшие: operating-system=0.031898118682185776, database=0.00170528162642753
- lifecycle-operating-system-support: ожидалось operating-system, получено none; лучшие: operating-system=0.01952375226548482, database=0.01877118151004578
- lifecycle-database-renewal: ожидалось database, получено none; лучшие: database=0.15964939248258056, dlp=0.0015792052957847849
- lifecycle-database-support: ожидалось database, получено none; лучшие: database=0.0709743768055192, endpoint-security=0.0033024630374974434
- lifecycle-backup-renewal: ожидалось backup, получено none; лучшие: backup=0.10156690453626954, endpoint-security=0.00709959398463918
- lifecycle-backup-support: ожидалось backup, получено none; лучшие: backup=0.018108197614693722, endpoint-security=0.00955017570505142
- lifecycle-network-security-renewal: ожидалось network-security, получено none; лучшие: network-security=0.27306865093588106, endpoint-security=0.057468685244035464
- lifecycle-network-security-support: ожидалось network-security, получено none; лучшие: endpoint-security=0.12138579635950768, network-security=0.03844912346610849
- lifecycle-dlp-renewal: ожидалось dlp, получено none; лучшие: dlp=0.08489967206591141, endpoint-security=0.025060645879160123
- lifecycle-dlp-support: ожидалось dlp, получено none; лучшие: endpoint-security=0.07497085340732175, dlp=0.06933764476692962
- lifecycle-cryptography-renewal: ожидалось cryptography, получено none; лучшие: cryptography=0.42955835937226233, endpoint-security=0.007241246328301897
- lifecycle-cryptography-support: ожидалось cryptography, получено none; лучшие: cryptography=0.11948266735132113, endpoint-security=0.008430179385294199
- lifecycle-document-recognition-support: ожидалось document-recognition, получено none; лучшие: document-recognition=0.18581456597382084, database=0.004297310417684147
- negative-14: ожидалось none, получено endpoint-security; лучшие: endpoint-security=0.7405873649321263, dlp=0.01715225471751624

## Составные классы
- scoped/two-functions: ожидалось endpoint-security+dlp; P>0.5: endpoint-security+dlp. Точное множество: true.
- scoped/bundle-endpoint-security: ожидалось endpoint-security+operating-system; P>0.5: endpoint-security. Точное множество: false.
- scoped/bundle-operating-system: ожидалось operating-system+database; P>0.5: none. Точное множество: false.
- scoped/bundle-database: ожидалось database+backup; P>0.5: none. Точное множество: false.
- scoped/bundle-backup: ожидалось backup+network-security; P>0.5: endpoint-security. Точное множество: false.
- scoped/bundle-network-security: ожидалось network-security+dlp; P>0.5: none. Точное множество: false.
- scoped/bundle-dlp: ожидалось dlp+cryptography; P>0.5: cryptography+dlp. Точное множество: true.
- scoped/bundle-cryptography: ожидалось cryptography+document-recognition; P>0.5: cryptography. Точное множество: false.
- scoped/bundle-document-recognition: ожидалось document-recognition+endpoint-security; P>0.5: endpoint-security+document-recognition. Точное множество: true.

Multi-label пример исключён из top-1 статистики: выбор единственного класса принципиально теряет часть предмета закупки.

## Производительность
Время запуска: 420.0 с; новых запросов: 1184; p50/p95 нового запроса: 1970/21065 мс. Конкурентность 16; latency включает retries и запись кэша. Sage server p50/p95: 1296.7/17764.8 мс; billed input tokens новых ответов: 261660, всего набора включая кэш: 322001. Время относится к последнему запуску с кэшем, а не полному холодному прогону. Денежная стоимость не рассчитана. Все raw meta сохранены.
