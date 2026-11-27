import { useEffect, useState } from "react";

export type ToastTone = "neutral" | "success" | "error";

interface ToastEntry {
  id: number;
  text: string;
  tone: ToastTone;
}

type Listener = (items: ToastEntry[]) => void;

let seq = 1;
let entries: ToastEntry[] = [];
const listeners = new Set<Listener>();

function emit() {
  for (const fn of listeners) fn(entries);
}

export function dismissToast(id: number) {
  entries = entries.filter((t) => t.id !== id);
  emit();
}

export function toast(text: string, tone: ToastTone = "neutral") {
  const id = seq++;
  entries = [...entries, { id, text, tone }];
  emit();
  setTimeout(() => dismissToast(id), tone === "error" ? 10000 : 4500);
}

export function Toaster() {
  const [items, setItems] = useState<ToastEntry[]>(entries);

  useEffect(() => {
    listeners.add(setItems);
    return () => {
      listeners.delete(setItems);
    };
  }, []);

  return (
    <div id="toaster" className="toaster" aria-live="polite" aria-label="Уведомления">
      {items.map((t) => (
        <div
          key={t.id}
          className={`toast ${t.tone === "success" ? "is-success" : t.tone === "error" ? "is-error" : ""}`}
          role={t.tone === "error" ? "alert" : "status"}
        >
          <span>{t.text}</span>
          <button
            type="button"
            className="toast-close"
            aria-label="Закрыть"
            onClick={() => dismissToast(t.id)}
          >
            ✕
          </button>
        </div>
      ))}
    </div>
  );
}
