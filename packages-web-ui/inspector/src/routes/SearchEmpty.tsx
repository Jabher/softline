import { FileSearch } from "lucide-react";

export function SearchEmpty() {
  return (
    <div className="empty-state">
      <span className="empty-mark" aria-hidden="true">
        <FileSearch size={18} strokeWidth={1.75} />
      </span>
      <h2>Выберите сделку из очереди</h2>
      <p className="muted prose-limit">
        Откроются условия закупки, основания из ТЗ, сопоставление с каталогом
        Softline и расчёт КП. Переключать строки можно клавишами ↑ и ↓.
      </p>
    </div>
  );
}
