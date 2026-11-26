# Scan command

`pnpm --filter @forge/cli start scan examples/replay/scan.json` runs a wholly local synthetic replay. It writes a scan snapshot and a reusable `dataset-*.json` under `outputs/scan-replay`, generates an XLSX, and places the message in the configured file outbox. The CLI prints `datasetPath`; set `REPORT_DATASET` to that path for the morning worker. The example product has no confirmed price or VAT, so it cannot yield a ready quotation.

For a live scan, use a JSON config with `mode: "live"`, `sourceId: "b2b-center"` or `"fabrikant"`, a listing URL, and an explicit `catalogPath` to a validated product JSON array. Set `SAMOSBOR_URL`, `SAMOSBOR_TOKEN`, and `CLOUD_RU_MODELS_KEY_SECRET` in `.env`. The model is fixed to Cloud.ru `GigaChat/GigaChat-4-708B-A41` at `https://foundation-models.api.cloud.ru/v1`; the key stays out of the config and snapshot. The file outbox is the default mail mode.

The source adapters recognize observed procedure URL patterns on one listing page. They do not validate pagination or claim complete marketplace coverage. The current Samosbor HTTP adapter reads listing HTML and detail text but does not enumerate linked attachments. A failed detail read or extraction stays in the report as an unparsed row. Sage decisions remain unverified proposals because the available SDK contract supplies no source quote. Confirmed catalog prices must be imported; the scanner does not invent them.

Live Cloud.ru probe on synthetic replay text (26 November 2026): one discovery call returned JSON and reported 262 input and 136 output tokens, but a one-step budget left discovery incomplete. Fixed-field extraction timed out at both 30 and 120 seconds, so fixed extraction remains unverified live. The replay example is the working end-to-end path.
