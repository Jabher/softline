# Tags: независимость признаков и обработка неизвестного

Контрольный эксперимент 27 ноября 2026: восемь синтетических документов, по три утверждения. Для каждого документа сравниваются пакет tags, обратный порядок, три одиночных tags и три yes/no. Общая инструкция одинакова; yes/no получает утверждение в инструкции, tags — в name. Это проверка наблюдаемого поведения API, а не его внутренней архитектуры.

```json
{
  "cases": 8,
  "calls": 64,
  "known": {
    "total": 18,
    "correct": 18
  },
  "unknown": {
    "total": 6,
    "preserved": 0,
    "false": 6,
    "true": 0
  },
  "reorder": {
    "verdictChanges": 0,
    "maxProbabilityDelta": 9.23619055338583e-7
  },
  "singleton": {
    "verdictChanges": 0,
    "maxProbabilityDelta": 0.000003281396774932211
  },
  "yesno": {
    "verdictChanges": 0,
    "maxProbabilityDelta": 0.026176467627303968
  }
}
```

| Сценарий | Утверждение | Ожидается | Пакет tags | Один tag | Yes/no |
|---|---|---|---|---|---|
| single | Закупается Astra Monitoring. | true | true (1.0000) | true (1.0000) | yes (0.99877) |
| single | Закупается КриптоПро CSP. | false | false (6.7420e-13) | false (3.4055e-12) | no (0.00017496) |
| single | Закупается Dr.Web. | false | false (2.5288e-13) | false (1.3373e-12) | no (0.00017758) |
| multiple | Закупается Astra Monitoring. | true | true (1.0000) | true (1.0000) | yes (0.99968) |
| multiple | Закупается КриптоПро CSP. | true | true (1.0000) | true (1.0000) | yes (0.99973) |
| multiple | Закупается Dr.Web. | false | false (1.2535e-12) | false (7.0957e-12) | no (0.00033770) |
| none | Закупается Astra Monitoring. | false | false (2.3892e-12) | false (3.5933e-12) | no (0.00018800) |
| none | Закупается КриптоПро CSP. | false | false (1.0143e-12) | false (4.4698e-12) | no (0.00017288) |
| none | Закупается Dr.Web. | false | false (5.2293e-13) | false (1.2420e-12) | no (0.00015979) |
| unknown | Закупается Astra Monitoring. | unknown | false (3.9512e-7) | false (1.6403e-7) | no (0.0074787) |
| unknown | Закупается КриптоПро CSP. | unknown | false (7.2344e-7) | false (0.0000019618) | no (0.011195) |
| unknown | Закупается Dr.Web. | unknown | false (4.1753e-8) | false (4.2992e-8) | no (0.0062573) |
| identity-renewal | Предмет закупки относится к продукту КриптоПро CSP. | true | true (1.0000) | true (1.0000) | yes (0.99936) |
| identity-renewal | Предмет закупки относится к продукту КриптоПро PDF. | false | false (4.0396e-10) | false (8.9831e-9) | no (0.0010614) |
| identity-renewal | Предмет закупки относится к продукту КриптоПро DSS. | false | false (1.0423e-9) | false (1.0297e-9) | no (0.0012448) |
| installed | Закупается Astra Monitoring. | false | false (1.3162e-10) | false (2.4991e-10) | no (0.00083091) |
| installed | Закупается поддержка АРМ ФГИС РА. | true | true (1.0000) | true (1.0000) | yes (0.99915) |
| installed | У заказчика установлена Astra Monitoring. | true | true (1.0000) | true (1.0000) | yes (0.99871) |
| analog | Закупается Astra Monitoring. | true | true (1.0000) | true (1.0000) | yes (0.97382) |
| analog | Закупается UserGate. | false | false (7.8973e-11) | false (4.6079e-10) | no (0.0012088) |
| analog | Закупается КриптоПро CSP. | false | false (3.6900e-10) | false (6.6498e-9) | no (0.0010505) |
| unknown-conditions | Требуется 100 лицензий. | unknown | false (1.7493e-11) | false (3.5004e-10) | no (0.0010926) |
| unknown-conditions | Срок лицензии составляет один год. | unknown | false (6.0231e-10) | false (4.7463e-8) | no (0.0018773) |
| unknown-conditions | Требуется полная предоплата. | unknown | false (1.9863e-8) | false (0.0000033013) | no (0.0045077) |

Отсутствие сведений размечено как unknown на уровне нашей предметной задачи. Это не означает, что API обещает такую же семантику: модель может оценивать подтверждённость утверждения и отвечать false. Нельзя автоматически считать такой ответ доказательством несоответствия товара.

Сырые запросы и ответы: outputs/tags-independence-v1/results.json. Скрипт: packages-common/evaluation/scripts/custdev/tags-independence.mjs. Первый запуск завершился ConnectTimeoutError до первой завершённой строки; таблица относится к повторному запуску.
