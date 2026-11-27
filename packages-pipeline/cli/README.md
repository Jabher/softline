# CLI

- `pnpm --filter @forge/cli start demo` — синтетический локальный выпуск, без внешней отправки.
- `pnpm --filter @forge/cli start report /absolute/path/dataset.json` — выпуск из подготовленного Dataset.
- `pnpm --filter @forge/cli start scan packages-datasets/b2b-static/scan.json` — публичный статический B2B-Center: обнаружение ссылок, ограниченная пагинация, чтение карточек, нормализованные снимки и отчёт. Coverage отражает бюджет обхода и ошибки; вложения автоматически не читаются.
- `pnpm --filter @forge/cli start migrate` — миграция runtime-хранилища при заданном DATABASE_URL.

`scan` не вызывает модели. Полнота извлечения требований остаётся неизвестной до подключения актуальных Arrival workflow. Неизвестные цены и условия не превращаются в готовое КП. Samosbor live-scan и replay старого JSON-extraction удалены; воспроизводимый отчёт строится через `report` по сохранённому Dataset.

По умолчанию почта сохраняется в файловый outbox. Внешняя отправка использует явную MAIL_MODE-конфигурацию; подробности в [корневом README](../../README.md).
