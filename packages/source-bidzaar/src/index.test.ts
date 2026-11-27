import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { discover, normalizeHtml } from "./index.js";
const base = {
  observedAt: "2026-11-27T02:00:00Z",
  provenance: "replay" as const,
  artifactUri: "fixtures/card.html",
};
const listing = await readFile(
  new URL("../src/fixtures/listing.html", import.meta.url),
  "utf8",
);
const html = await readFile(
  new URL("../src/fixtures/card.html", import.meta.url),
  "utf8",
);
const url =
  "https://bidzaar.com/app/process/light/view/01a21836-db06-7171-8e76-c506a4d641b0";
test("real SSR listing discovers purchases without login or integrator credentials", () => {
  const result = discover({
    ...base,
    url: "https://bidzaar.com/app/requests/public/buy",
    html: listing,
  });
  assert.equal(result.links.length, 50);
  assert.ok(result.links.some((l) => l.url === url));
  assert.equal(result.coverage.status, "partial");
});
test("real card retains RFI, questionnaire, positions and inaccessible attachment metadata without inventing price", () => {
  const o = normalizeHtml({ ...base, url, html });
  const r = o.records[0];
  assert.ok(r?.kind === "procurement");
  assert.equal(r.data.prices.completeness, "not-read");
  assert.equal(r.data.attachments.entries.length, 4);
  assert.equal(r.data.unassignedItems.entries.length, 1);
  assert.deepEqual(
    r.data.procedure.purpose.state === "known" &&
      r.data.procedure.purpose.value,
    "price-research",
  );
  assert.ok(
    r.data.description.state === "known" &&
      r.data.description.value.includes("Обязательства организатора"),
  );
  assert.equal(r.data.dates.submissionEndsAt.state, "known");
});
test("challenge and unrelated SSR card cannot be interpreted as a procurement", () => {
  assert.throws(
    () => normalizeHtml({ ...base, url, html: "<html>Войдите</html>" }),
    /SSR/,
  );
  assert.throws(() =>
    normalizeHtml({ ...base, url: url.replace("641b0", "641b1"), html }),
  );
});
test("only current version and its questionnaire contribute facts; HTML NBSP is normalized before quoting", () => {
  const match = html.match(
    /<script id="bidzaar-state" type="application\/json">(.*?)<\/script>/s,
  );
  assert.ok(match?.[1]);
  const data = JSON.parse(match[1]);
  data.unrelatedPositions = {
    s: 200,
    u: "https://bidzaar.com/api/process/light/procedures/read/01a21836-db06-7171-8e76-c506a4d641b0/versions/00000000-0000-4000-8000-000000000000/positions",
    b: [
      {
        id: "00000000-0000-4000-8000-000000000001",
        name: "UNRELATED",
        description: null,
        count: 900,
        unit: "шт",
      },
    ],
  };
  data.unrelatedQuestionnaire = {
    s: 200,
    u: "https://bidzaar.com/api/questionnairenew/requests/00000000-0000-4000-8000-000000000000",
    b: {
      groups: [
        {
          name: "OTHER",
          items: [{ text: "UNRELATED REQUIREMENT", comment: "OTHER" }],
        },
      ],
    },
  };
  const changed = html.replace(match[1], JSON.stringify(data));
  const r = normalizeHtml({ ...base, url, html: changed }).records[0];
  assert.ok(r?.kind === "procurement");
  assert.equal(r.data.unassignedItems.entries.length, 1);
  assert.ok(r.data.description.state === "known");
  assert.ok(!r.data.description.value.includes("UNRELATED"));
  assert.ok(!r.data.description.value.includes("\u00a0"));
});
