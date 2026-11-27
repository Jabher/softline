(s/object
  (s/field "blocks"
    (s/array (s/object
      (s/field "id" (s/string) "Точный block ID из документа. Каждый исходный блок должен быть обработан ровно один раз.")
      (s/field "scope" (s/enum "position" "shared" "unresolved" "irrelevant") "position: полезен указанным позициям; shared: общие условия или контекст всей закупки; unresolved: применимость нельзя установить; irrelevant: не относится к закупке. Не путай отсутствие явного названия товара с нерелевантностью.")
      (s/field "positionIds" (s/array (s/string)) "Все ID из registry, для которых нужен этот блок. Может содержать несколько ID. Учитывай отрицания, исключения, заголовки и ссылки. Для shared/unresolved/irrelevant пустой массив.")))
    "Полная карта исходных блоков. Реестр registry уже задан: не извлекай товары повторно."))
