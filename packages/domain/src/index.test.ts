import { test } from "node:test";
import { strict as assert } from "node:assert";
import { procurementSchema, qualify } from "./index.js";
const base = {
  id: "p",
  externalId: "p",
  sourceId: "test",
  url: "https://example.invalid/p",
  title: "ПО",
  customer: null,
  observedAt: "2026-11-26T00:00:00Z",
  publishedAt: null,
  deadline: "2026-12-01T00:00:00Z",
  provenance: "mock",
  documentId: "d",
  status: "open",
  amountKopecks: 100_000_000,
  currency: "RUB",
  isSoftware: true,
  simplified: true,
  mspOnly: false,
  hasSpecification: false,
  payment: "Постоплата",
  contract: null,
  delivery: null,
  quoteValidUntil: null,
  features: [],
  items: [],
};
test("inclusive amount boundary; unknown is not rejection; postpayment allowed", () => {
  assert.equal(
    qualify(procurementSchema.parse(base), new Date("2026-11-26")).kind,
    "eligible",
  );
  assert.equal(
    qualify(
      procurementSchema.parse({ ...base, mspOnly: null }),
      new Date("2026-11-26"),
    ).kind,
    "needs-review",
  );
  assert.equal(
    qualify(
      procurementSchema.parse({ ...base, mspOnly: true }),
      new Date("2026-11-26"),
    ).kind,
    "rejected",
  );
  assert.equal(
    qualify(procurementSchema.parse(base), new Date("2026-12-02")).kind,
    "rejected",
  );
});
