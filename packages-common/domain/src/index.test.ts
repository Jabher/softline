import { test } from "node:test";
import { strict as assert } from "node:assert";
import { opportunityInputSchema, procurementSchema } from "./index.js";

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

test("procurementSchema parses valid procurement and defaults attachments", () => {
  const parsed = procurementSchema.parse(base);
  assert.equal(parsed.id, "p");
  assert.deepEqual(parsed.attachments, []);
});

test("opportunityInputSchema rejects empty rule sets", () => {
  assert.throws(() =>
    opportunityInputSchema.parse({
      opportunityId: "opp-1",
      offerId: "off-1",
      revision: "r1",
      asOf: "2026-11-26",
      policyStatus: "reviewed",
      minConfidence: 0.7,
      documents: [],
      facts: [],
      rule: { kind: "any", rules: [] },
      quantity: 1,
      packSize: 1,
      price: { kind: "quote-required" },
    }),
  );
});
