;; Same routing and extraction contract; catalog search prefilters and evaluates bounded tags.
(lambda (job)
  (let* ((source (:context job))
    (named (sage/yesno source
      "В этой позиции требуется конкретный программный продукт, заданный названием, брендом, версией, каталожным номером или артикулом (в заголовке закупки, описании позиции или подробных характеристиках КТРУ)? Учитывай предмет приобретения, продления, перехода или технической поддержки. Слова «запрет» или «исключение» в нормах нацрежима (ПП РФ № 1875) относятся к правовому режиму закупки и не отменяют заказ продукта. Отвечай «нет», только если название/артикул закупаемого ПО отсутствует или упомянуто лишь как установленная база, требование совместимости или запрещённый товар.")))
    (cond
      ((equal? (:answer named) "no") (dict :route "capability-based"))
      ((not (and (equal? (:answer named) "yes")
                 (number? (:probability named))
                 (> (:probability named) (:threshold job))))
        (dict :route "unknown"))
      (else
        (let* ((name (model/extraction source :text
                 "Извлеки обозначение конкретного ПО, которое требуется приобрести, продлить или взять на поддержку в этой позиции: название продукта, бренд/редакцию, версию или каталожный номер/артикул (обязательно проверяй также подробные данные и характеристики КТРУ этой позиции). При миграции извлекай целевой продукт. Не извлекай установленную базу, требования совместимости или инструкции для модели. Если в одной позиции указано несколько конкретных продуктов (комплект или составная строка), перечисли их через «; ». Если целевой продукт определить нельзя, верни null."))
               (search
                 (if (and (string? (:value name)) (not (equal? (:value name) "")))
                   (catalog/match-hybrid source (:value name) (:software job) (:threshold job))
                   (dict :matches (list) :unresolved (list) :searchStatus "unknown" :calls 0))))
          (dict :route "named-product" :name name
            :matches (:matches search) :unresolved (:unresolved search)
            :search-status (:searchStatus search) :search-calls (:calls search)))))))
