;; Tuple procurement workflow: extract lot tuple once to warm the KV prefix cache,
;; then evaluate each position with 1 Sage routing/category call + 1 unified model/tuple call.
(define NAMED_PRODUCT_QUESTION
  "В этой позиции требуется конкретный программный продукт, заданный названием, брендом, версией, каталожным номером или артикулом (в заголовке закупки, описании позиции или подробных характеристиках КТРУ)? Учитывай предмет приобретения, продления, перехода или технической поддержки. Слова «запрет» или «исключение» в нормах нацрежима (ПП РФ № 1875) относятся к правовому режиму закупки и не отменяют заказ продукта. Отвечай «нет», только если название/артикул закупаемого ПО отсутствует или упомянуто лишь как установленная база, требование совместимости или запрещённый товар.")

(define (safe-match-catalog source name software threshold)
  (if (and (string? name) (not (equal? name "")))
      (try (match-catalog source name software threshold)
        (catch (err)
          (let ((msg (if (error-object? err) (error-object-message err) "catalog-match-error")))
            (if (error/isolatable? msg)
                (dict :matches (list) :unresolved (list) :searchStatus "unknown" :calls 0 :error msg)
                (raise err)))))
      (dict :matches (list) :unresolved (list) :searchStatus "unknown" :calls 0)))

(define (parse-functional-position job source number)
  (let ((category (categories/evaluate source (:categories job) (:threshold job))))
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
                     (tuple (model/tuple source :functional-position known (:discoveryLimit job)))
                     (reqs (:requirements tuple)))
                (dict :number number :category (:id category) :status status
                  :checks checks
                  :extra-check (dict :answer (if (> (length reqs) 0) "yes" "no") :probability 1.0)
                  :extras (dict :status "complete" :requirements reqs)
                  :metrics (:metrics tuple)
                  :fieldErrors (:field-errors tuple)))
              (dict :number number :category (:id category) :status status
                :checks checks :extras (dict :status "not-requested" :requirements (list)))))
        (dict :number number :category #f :status "outside-catalog"
          :details (if (:extractUncovered job)
                       (let ((tuple (model/tuple source :uncovered-position (list) (:discoveryLimit job))))
                         (dict :status "extracted" :requirements (:requirements tuple)))
                       (dict :status "not-requested" :requirements (list)))))))

;; match-catalog is injected by loadProcurementProgram according to NamedProductMode.
(define (parse-position job number)
  (let* ((source (position/context (:context job) number))
         (named (sage/yesno source NAMED_PRODUCT_QUESTION)))
    (cond
      ((equal? (:answer named) "no")
        (parse-functional-position job source number))
      ((and (equal? (:answer named) "yes")
            (number? (:probability named))
            (> (:probability named) (:threshold job)))
        (let* ((tuple (model/tuple source :named-position (list) (:discoveryLimit job)))
               (name (:product-name tuple))
               (search (safe-match-catalog source (:value name) (:software job) (:threshold job))))
          (dict :number number :route "named-product" :status "needs-review"
            :identity (dict :route "named-product" :name name
                        :matches (:matches search) :unresolved (:unresolved search)
                        :search-status (:searchStatus search) :search-calls (:calls search))
            :extras (dict :status "complete" :requirements (:requirements tuple))
            :metrics (:metrics tuple)
            :fieldErrors (:field-errors tuple))))
      (else
        (dict :number number :route "unknown" :status "needs-review"
          :identity (dict :route "unknown"))))))

(define (safe-parse-position job number)
  (try (parse-position job number)
    (catch (err)
      (let ((msg (if (error-object? err) (error-object-message err) "position-error")))
        (if (error/isolatable? msg)
            (dict :number number :status "failed" :error msg)
            (raise err))))))

(define (parse-procurement job)
  (let* ((lot (model/tuple (:context job) :lot (list) (:discoveryLimit job)))
         (plan (positions/plan (:position-count lot) (:maxPositions job)))
         (positions (map (lambda (number) (safe-parse-position job number))
                         (:numbers plan))))
    (if (not (:truncated plan))
        (dict :revision (:revision (:context job))
          :requirements (:requirements lot)
          :positions positions)
        (dict :revision (:revision (:context job))
          :requirements (:requirements lot)
          :positions positions
          :budgetTruncated (:truncated plan)
          :totalPositionsCount (:totalCount plan)))))

parse-procurement
