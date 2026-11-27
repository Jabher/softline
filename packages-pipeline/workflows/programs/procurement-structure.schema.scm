; Experimental Schematron extraction contract, authored with Arrival's existing s/* vocabulary.
; Attribution is extracted as evidence-backed links, not assumed from array order.
(let* ((evidence
         (s/object
           (s/field "sourceId" (s/string)
             "ID исходного документа из входа. Не придумывай ID.")
           (s/field "blockId" (s/string)
             "ID исходного блока из входа. Блок должен содержать цитату.")
           (s/field "quote" (s/string)
             "Дословный непрерывный фрагмент исходного блока, подтверждающий факт. Минимум два символа, не пробелы. Не пересказывай.")))
       (position
         (s/object
           (s/field "id" (s/string)
             "Уникальный ID позиции в этом ответе: p1, p2 и далее. Повторные упоминания той же позиции в карточке и ТЗ связывай с одним ID.")
           (s/field "name" (s/string)
             "Название запрашиваемого товара или услуги из документа. Сохраняй оборудование и услуги, даже если это не ПО. Не подбирай аналог из каталога.")
           (s/field "sourceLabels" (s/array (s/string))
             "Явные номера лота и строки с контекстом, например Лот 1 / строка 2. Если их нет, пустой массив. Одинаковые номера из разных лотов не объединяй.")
           (s/field "evidence" (s/array evidence)
             "Непустой список доказательств существования и названия позиции. Совпадение названий не достаточно для объединения разных редакций, сроков и типов лицензии.")))
       (condition
         (s/object
           (s/field "text" (s/string)
             "Одно атомарное требование или явно заданное значение. Сохрани отрицания, единицы, диапазоны и оговорки; не вычисляй отсутствующие значения.")
           (s/field "kind"
             (s/enum "quantity" "price" "license.term" "support.term" "support.schedule"
                     "product.requirement" "supplier.requirement" "payment" "delivery"
                     "submission.deadline" "offer.validity" "contract" "other")
             "Срок лицензии и срок поддержки — разные виды. Если вид неизвестен, other.")
           (s/field "scope" (s/enum "position" "lot" "procurement" "unresolved")
             "Область действия по документу. position может охватывать несколько позиций. Отсутствие явной привязки не означает procurement: используй unresolved.")
           (s/field "positionIds" (s/array (s/string))
             "Только ID позиций из positions, к которым применимость подтверждена. Для procurement и unresolved оставь пустым. Для lot укажи известные позиции лота; неполный состав отрази в unresolved.")
           (s/field "scopeLabel" (s/optional (s/string))
             "Явное обозначение лота или группы из документа, если оно есть. Не создавай отсутствующие обозначения.")
           (s/field "exceptionPositionIds" (s/array (s/string))
             "ID позиций, явно исключённых из действия этого условия. Если исключений нет, пустой массив.")
           (s/field "evidence" (s/array evidence)
             "Непустой список доказательств самого условия.")
           (s/field "attributionEvidence" (s/array evidence)
             "Доказательства области действия: заголовок, указание на позицию, номер строки или общую применимость. Для unresolved пустой массив. Соседство текста само по себе не доказывает привязку.")))
       (unresolved
         (s/object
           (s/field "text" (s/string)
             "Неясная связь, неразрешённая ссылка, конфликт или неполнота доступного текста. Объясни, что нельзя установить, без догадок.")
           (s/field "candidatePositionIds" (s/array (s/string))
             "Возможные затронутые позиции из positions; это кандидаты, не подтверждённая применимость. Если неизвестны, пустой массив.")
           (s/field "evidence" (s/array evidence)
             "Фрагменты, из которых видна неопределённость. Отсутствие файла устанавливает приложение вне модели."))))
  (s/object
    (s/field "positions" (s/array position)
      "Все запрашиваемые позиции в предоставленном тексте. Не считай общие условия отдельными товарами. Пустой массив допустим, если позиций нет; это не доказательство полноты комплекта.")
    (s/field "conditions" (s/array condition)
      "Явные условия и значения с областью действия. Противоречащие утверждения сохраняй отдельно, не выбирай победителя. Не превращай срок лицензии в срок поддержки.")
    (s/field "unresolved" (s/array unresolved)
      "Все обнаруженные неопределённости связывания и противоречия. Пустой массив не подтверждает, что все приложения прочитаны.")))
