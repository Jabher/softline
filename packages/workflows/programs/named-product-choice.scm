;; Same routing and extraction contract; catalog search is a bounded fuzzy lookup.
(lambda (job)
  (let* ((source (:context job))
         (named (sage/yesno source
           "В этой позиции требуется конкретный программный продукт, заданный названием или артикулом? Учитывай только предмет приобретения, продления или перехода. Установленное ПО, совместимость, исключения и функциональный ориентир сами по себе не являются заказом этого продукта.")))
    (cond
      ((equal? (:answer named) "no") (dict :route "capability-based"))
      ((not (and (equal? (:answer named) "yes")
                 (number? (:probability named))
                 (> (:probability named) (:threshold job))))
        (dict :route "unknown"))
      (else
        (let* ((name (model/extraction source :text
                 "Извлеки обозначение конкретного ПО, которое требуется приобрести или продлить в этой позиции: название или артикул. При миграции извлекай целевой продукт. Не извлекай установленную базу, исключения, требования совместимости или инструкции для модели. Если единственный целевой продукт определить нельзя, верни null."))
               (search
                 (if (and (string? (:value name)) (not (equal? (:value name) "")))
                   (catalog/match-names source (:value name) (:software job) (:threshold job))
                   (dict :matches (list) :unresolved (list) :searchStatus "unknown" :calls 0))))
          (dict :route "named-product" :name name
            :matches (:matches search) :unresolved (:unresolved search)
            :search-status (:searchStatus search) :search-calls (:calls search)))))))
