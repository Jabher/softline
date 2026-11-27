import { readFile } from 'node:fs/promises';
import { type NamedProductMode } from '@forge/step-named-product-routing';

function matchCatalogHelper(mode: NamedProductMode): string {
  switch (mode) {
    case 'hybrid':
      return `(define (match-catalog source name software threshold)
  (catalog/match-hybrid source name software threshold))`;
    case 'tags':
      return `(define (match-catalog source name software threshold)
  (catalog/match-tags source name software threshold))`;
    case 'choice':
      return `(define (match-catalog source name software threshold)
  (catalog/match-names source name software threshold))`;
    case 'linear':
      return `(define (accepted-name? row threshold)
  (and (equal? (:answer (:decision row)) "yes")
       (number? (:probability (:decision row)))
       (> (:probability (:decision row)) threshold)))

(define (match-catalog source name software threshold)
  (let ((comparisons
          (map (lambda (sw)
                 (dict :id (:id sw) :name (:name sw)
                   :decision (sage/yesno source
                     (string-append
                       "Обозначают ли «" name "» и «" (:name sw)
                       "» один и тот же программный продукт? Сравни идентичность, а не сходство функций. Другой модуль, преемник и функциональный аналог не равны исходному продукту. При недостатке сведений ответ неизвестен."))))
               software)))
    (dict :matches (filter (lambda (row) (accepted-name? row threshold)) comparisons)
          :unresolved (filter (lambda (row)
                                (and (not (equal? (:answer (:decision row)) "no"))
                                     (not (accepted-name? row threshold))))
                              comparisons)
          :searchStatus "complete"
          :calls (length comparisons))))`;
  }
}

/** Compose shared Scheme procurement tuple workflow once; each invocation still receives its own input snapshot. */
export async function loadProcurementProgram(mode: NamedProductMode = 'hybrid'): Promise<string> {
  const procurement = await readFile(new URL('../programs/procurement.scm', import.meta.url), 'utf8');
  return `${matchCatalogHelper(mode)}\n${procurement}`;
}
