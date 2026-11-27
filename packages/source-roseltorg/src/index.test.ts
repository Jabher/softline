import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { normalizeHtml, discover } from "./index.js";
const input = {
  url: "https://rostelecom.roseltorg.ru/reestr",
  html: await readFile(
    new URL("../src/fixtures/registry.html", import.meta.url),
    "utf8",
  ),
  observedAt: "2026-11-27T02:00:00Z",
  provenance: "replay" as const,
  artifactUri: "fixtures/registry.html",
};
test("public registry retains all rows as prequalification, never as a priced purchase", () => {
  const o = normalizeHtml(input);
  assert.equal(o.records.length, 112);
  for (const r of o.records) {
    assert.ok(r.kind === "procurement");
    assert.equal(
      r.data.procedure.purpose.state === "known" &&
        r.data.procedure.purpose.value,
      "prequalification",
    );
    assert.equal(r.data.prices.completeness, "not-read");
  }
  assert.equal(discover(input).links.length, 112);
});
test("unverified Roseltorg sections and error pages fail closed", () => {
  assert.throws(() =>
    normalizeHtml({ ...input, url: "https://www.roseltorg.ru/procedures" }),
  );
  assert.throws(() => normalizeHtml({ ...input, html: "login" }));
});
