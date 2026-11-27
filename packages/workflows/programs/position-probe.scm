;; Diagnostic stage probe: position scope is supplied explicitly by the eval fixture.
;; This does NOT replace or repair positionsCount in the procurement workflow.
(lambda (job)
  (let ((source (:context job)))
    (dict
      :category
        (categories/select
          (map (lambda (category)
                 (dict :category category
                   :decision (sage/yesno source
                     (string-append "Относится ли эта позиция к категории: "
                                    (:description category) "?"))))
               (:categories job))
          (:threshold job))
      :edr-required (sage/yesno source "Обязательно ли наличие EDR в этой позиции? Желательное наличие не является обязательным.")
      :edr-forbidden (sage/yesno source "Запрещено ли наличие EDR в этой позиции?")
      :edr-desirable (sage/yesno source "Указан ли EDR как желательная, но необязательная возможность этой позиции?")
      :quantity (model/extraction source :decimal "Количество лицензируемых устройств этой позиции, не срок и не стоимость")
      :license-term (model/extraction source :duration "Срок действия лицензии этой позиции, не срок поддержки и не действия КП"))))
