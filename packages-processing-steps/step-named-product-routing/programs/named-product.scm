;; One target at a time. This stage resolves identity, never authorizes a SKU.
(define (accepted-name? row threshold)
  (and (equal? (:answer (:decision row)) "yes")
       (number? (:probability (:decision row)))
       (> (:probability (:decision row)) threshold)))

(lambda (job)
  (let* ((source (:context job))
         (named (sage/yesno source
           "В этой позиции требуется конкретный программный продукт, заданный названием или артикулом? Учитывай только предмет приобретения, продления или перехода. Установленное ПО, совместимость, исключения и функциональный ориентир сами по себе не являются заказом этого продукта.")))
    (cond
      ((equal? (:answer named) "no") (dict :route "capability-based"))
      ((not (accepted-name? (dict :decision named) (:threshold job)))
        (dict :route "unknown"))
      (else
        (let* ((name (model/extraction source :text
                 "Извлеки обозначение конкретного ПО, которое требуется приобрести или продлить в этой позиции: название или артикул. При миграции извлекай целевой продукт. Не извлекай установленную базу, исключения, требования совместимости или инструкции для модели. Если единственный целевой продукт определить нельзя, верни null."))
               (comparisons
                 (if (and (string? (:value name)) (not (equal? (:value name) "")))
                   (map (lambda (software)
                     (dict :id (:id software) :name (:name software)
                       :decision (sage/yesno source
                         (string-append
                           "Обозначают ли «" (:value name) "» и «" (:name software)
                           "» один и тот же программный продукт? Сравни идентичность, а не сходство функций. Другой модуль, преемник и функциональный аналог не равны исходному продукту. При недостатке сведений ответ неизвестен."))))
                     (:software job))
                   (list))))
          (dict :route "named-product" :name name
            :matches (filter (lambda (row) (accepted-name? row (:threshold job))) comparisons)
            :unresolved (filter (lambda (row)
                          (and (not (equal? (:answer (:decision row)) "no"))
                               (not (accepted-name? row (:threshold job))))) comparisons)))))))
