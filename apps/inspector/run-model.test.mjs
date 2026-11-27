import test from "node:test";
import assert from "node:assert/strict";
import { analyzeDocument } from "./run-model.mjs";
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
