;; Workflow vocabulary: map positions, choose a category, check its requirements,
;; discover the residual only after the known checks pass.
(define (discover-extras source known collected remaining)
  (if (= remaining 0)
      (dict :status "budget-exhausted" :requirements collected)
      (let ((next (agent/next-requirement source known collected)))
        (if next
            (discover-extras source known
              (append collected (list next)) (- remaining 1))
            (dict :status "complete" :requirements collected)))))

(define (position-metrics source)
  (dict
    :quantity (model/extraction source :decimal "Требуемое количество этой позиции")
    :unit (model/extraction source :text "Единица измерения количества этой позиции")
    :total (model/extraction source :money "Общая стоимость этой позиции, если указана")
    :license-term (model/extraction source :duration "Срок действия лицензии этой позиции")
    :support-term (model/extraction source :duration "Срок технической поддержки этой позиции")))

(define (parse-functional-position job number)
  (let* ((source (position/context (:context job) number))
         (category
           (categories/select
             (map (lambda (category)
                    (dict :category category
                      :decision (sage/yesno source
                        (string-append "Относится ли эта позиция к категории: "
                                       (:description category) "?"))))
                  (:categories job))
             (:threshold job))))
    (if category
        (let* ((checks
                 (map (lambda (feature)
                        (dict :feature feature
                          :decision (sage/yesno source (:question feature))))
                      (:features category)))
               (status (features/status checks)))
          (if (equal? status "pass")
              (let* ((known (map (lambda (feature) (:question feature))
                                 (:features category)))
                     (extra-check
                       (sage/yesno source
                         (string-append
                           "Есть ли дополнительные требования к продукту, поставщику или условиям сделки за пределами списка: "
                           (apply string-append
                             (map (lambda (question) (string-append "\n- " question)) known)))))
                     (extras
                       (cond
                         ((equal? (:answer extra-check) "no")
                           (dict :status "none" :requirements (list)))
                         ((equal? (:answer extra-check) "yes")
                           (discover-extras source known (list) (:discoveryLimit job)))
                         (else
                           (dict :status "unknown" :requirements (list))))))
                (dict :number number :category (:id category) :status status
                  :checks checks :extra-check extra-check :extras extras
                  :metrics (position-metrics source)))
              (dict :number number :category (:id category) :status status
                :checks checks :extras (dict :status "not-requested" :requirements (list)))))
        (dict :number number :category #f :status "outside-catalog"
          :details (if (:extractUncovered job)
                       (dict :status "extracted" :requirements (agent/position source))
                       (dict :status "not-requested" :requirements (list)))))))

;; route-named-product is linked by loadProcurementProgram from the shared program.
(define (parse-position job number)
  (let* ((identity (route-named-product
                    (dict :context (position/context (:context job) number)
                          :software (:software job) :threshold (:threshold job))))
         (route (:route identity)))
    (if (equal? route "capability-based")
        (parse-functional-position job number)
        (if (equal? route "named-product")
          (dict :number number :route route
              :status "needs-review" :identity identity
              :extras (discover-extras (position/context (:context job) number) (list) (list) (:discoveryLimit job))
              :metrics (position-metrics (position/context (:context job) number)))
          (dict :number number :route route :status "needs-review" :identity identity)))))

(define (parse-procurement job)
  (let ((count (model/extraction (:context job) :integer
                 "Сколько отдельных товарных позиций в закупке? Считай позиции, а не единицы товара. Карточка и приложения могут описывать одни и те же позиции: объединяй повторные упоминания, не считай их дважды. Не считай примеры и инструкции новыми товарами.")))
    (dict :revision (:revision (:context job))
      :requirements (agent/position (:context job))
      :positions
        (map (lambda (number) (parse-position job number))
             (positions/numbers count (:maxPositions job))))))

parse-procurement
