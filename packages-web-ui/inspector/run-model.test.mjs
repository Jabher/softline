import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { analyzeDocument, modelSnapshot } from "./run-model.mjs";
test("prequalification ends as an explained exclusion without model calls or fake products", async () => {
  const result = await analyzeDocument(
    {
      title: "Реестр ПКО",
      features: [{ featureId: "procedure.purpose", value: "prequalification" }],
    },
    {},
    {
      signal: new AbortController().signal,
      onTrace: async () => {
        throw Error("Must not call models");
      },
    },
  );
  assert.equal(result.disposition, "excluded");
  assert.deepEqual(result.positions, []);
  assert.match(result.reason, /Предквалификация/);
});

test("modelSnapshot loads Softline catalog, family placeholders and categories without throwing", async (t) => {
  const root = new URL("../../", import.meta.url);
  if (!existsSync(fileURLToPath(new URL("outputs/softline-catalog/catalog.json", root)))) {
    t.skip("Softline catalog snapshot not present");
    return;
  }
  const snap = await modelSnapshot(root, "qwen4-max");
  assert.ok(snap.software.length > 0);
  assert.ok(snap.catalogProducts.length >= snap.software.length);
  assert.ok(Object.keys(snap.familyPlaceholderIds).length > 0);
  assert.ok(snap.categories.length > 0);
});
