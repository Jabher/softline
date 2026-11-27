;; One changed product document is one independent invocation.
;; Grouping/normalizing the category vocabulary remains a separate host operation.
(lambda (source)
  (dict :revision (:revision source)
        :knowledge (agent/product source)))
