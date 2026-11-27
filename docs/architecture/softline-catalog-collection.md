# Public Softline catalog collection

Collected 2026-11-26 from `https://store.softline.ru/` without an account. Run:

```sh
node scripts/collect-softline-catalog.mjs
```

`--reuse-existing` reprocesses saved HTML and fetches only missing artifacts. The script uses the installed Cheerio dependency of `packages-processing-steps/source-softline`; it does not change the source plugin or other runtime packages.

## Artifacts and scope

- `outputs/softline-catalog/catalog.json`: 195 listed product records with names, descriptions, source URLs, brand where explicitly published, and 1,620 embedded SKU records. Of the 195, 188 are product families and 7 are standalone Yandex products (smart speakers and related hardware). All 195 listed product records have a description, from Product JSON-LD or the page's description section.
- `outputs/softline-catalog/coverage.json`: per-vendor listing coverage and errors.
- `outputs/softline-catalog/raw/`: 14 listing pages, 195 listed product pages and 12 direct SKU pages checked for descriptions. `catalog.json.rawIndex` gives the URL and SHA-256 of each indexed HTML artifact (221 total). It includes an `reusedFromDisk` marker when a saved page was replayed.

The 1,620 SKU URLs are unique. SKU entries come from Product JSON-LD embedded on listed product pages; they are **not** a proven complete variant set. Twelve SKU descriptions remain null after checking their direct public pages: five ContentAI and seven РЕД СОФТ records. Their URLs are in `skuDescriptionsUnavailable`. No errors occurred in the completed run.

| Vendor section | Listed products read | Displayed total | Embedded SKU entries |
| --- | ---: | ---: | ---: |
| ГК Астра (`/astralinux/`) | 21 | not shown | 532 |
| ContentAI | 15 | not shown | 49 |
| CryptoPro | 15 | not shown | 2 |
| Cyberprotect | 8 | not shown | 164 |
| Dr.Web | 15 | not shown | 332 |
| Kaspersky | 38 | 38 | 165 |
| Pro32 | 7 | not shown | 20 |
| UserGate (`/entensys/`) | 5 | not shown | 0 |
| Yandex / Яндекс | 36 | 36 | 53 |
| Базальт СПО (`/basealt/`) | 7 | not shown | 132 |
| Positive Technologies | 21 | not shown | 60 |
| РедСофт | 7 | not shown | 111 |

For Kaspersky and Yandex, two distinct listing pages were read and the unique product links equal the displayed totals (38 and 36). Their listing coverage is complete **against those displayed totals at collection time**. Each of the other ten sections showed one listing page, no pagination or load-more control and no total; every visible product card linked to a read detail page. Their broader section coverage remains unverified. The Astra count covers the `/astralinux/` section labeled “Группа Астра”; it does not establish a complete inventory of all companies or brands in the group, including Rusbitech.

The seven Yandex standalone entries had no `data-family_id`; the collector includes them as `standalone-product`. The script checks that each detail URL agrees with its canonical URL and each detail page has an `h1`; it selects matching Product JSON-LD by heading, falling back to the page description only when needed. Product/SKU descriptions are source claims. Prices, availability, license constraints, combinatorial configurator variants, and fulfillment have not been independently verified. A family AggregateOffer is not a SKU price.

## Replay and audit

```sh
node scripts/collect-softline-catalog.mjs --reuse-existing
```

The replay rebuilds `catalog.json` and `coverage.json` from saved HTML. The catalog is a collection snapshot, not a live feed. For a fresh capture, run without `--reuse-existing` and compare the new coverage and hashes.
