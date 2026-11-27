import test from "node:test";
import assert from "node:assert/strict";
import { discover, normalizeJson, plugin } from "./index.js";

const fixtureJson = JSON.stringify({
  success: true,
  data: {
    list: [
      {
        auction: null,
        customer: {
          id: "9a8a5af6-699c-4077-963c-63b24d22d64c",
          short_name: 'МБОУ "ГИМНАЗИЯ № 24"',
          web_info: null,
        },
        from_description: true,
        id: "ffae61fe-1fe6-4a6e-a1c6-7856bce016a0",
        integration_code: null,
        is_auction: false,
        name: "приобретение программного обеспечения (лицензии).",
        need_condition: { total_price: 446328.0 },
        number: 77841556,
        public_request_status: "receiving_kp",
        published_at: "2026-11-27T20:23:15+03:00",
        send_kp_until_at: "2026-12-01T13:01:00+03:00",
        without_start_price: false,
      },
      {
        customer: { short_name: "ООО Тест" },
        id: "11111111-1111-1111-1111-111111111111",
        is_auction: false,
        name: "Поставка ПО без НМЦ",
        need_condition: { total_price: null },
        number: 77841557,
        public_request_status: "completed",
        published_at: "2026-11-26T10:00:00+03:00",
        send_kp_until_at: null,
        without_start_price: true,
      },
    ],
    total: 11,
    infinite: false,
  },
});

test("sberb2b discover and normalizeJson parse live public-requests API shape", () => {
  const listing = discover({
    url: "https://sberb2b.ru/request/public-requests",
    html: fixtureJson,
    observedAt: "2026-11-27T18:00:00Z",
    provenance: "replay",
  });
  assert.equal(listing.links.length, 2);
  assert.equal(listing.links[0]?.externalId, "77841556");

  const obs = normalizeJson({
    url: "https://sberb2b.ru/request/get-public-requests",
    json: fixtureJson,
    observedAt: "2026-11-27T18:00:00Z",
    provenance: "replay",
    artifactUri: "fixtures/sberb2b.json",
  });
  assert.equal(obs.transport, "api-json");
  assert.equal(obs.records.length, 2);
  const first = obs.records[0];
  assert.ok(first?.kind === "procurement");
  assert.equal(
    first.data.prices.entries[0]?.amount.state === "known" &&
      first.data.prices.entries[0].amount.value,
    "446328.00",
  );
  assert.equal(
    first.data.stage.state === "known" && first.data.stage.value,
    "accepting",
  );
  assert.equal(
    first.data.procedure.method.state === "known" &&
      first.data.procedure.method.value,
    "Запрос КП (ЗМО СберБ2Б)",
  );
  assert.equal(
    first.data.dates.submissionEndsAt.state === "known" &&
      first.data.dates.submissionEndsAt.value.instantUtc,
    "2026-12-01T10:01:00.000Z",
  );

  const second = obs.records[1];
  assert.ok(second?.kind === "procurement");
  assert.equal(second.data.prices.completeness, "not-read");
  assert.equal(plugin.id, "sberb2b");
});

test("sberb2b rejects invalid origin or malformed payload", () => {
  assert.throws(() =>
    normalizeJson({
      url: "https://evil.test/request/get-public-requests",
      json: fixtureJson,
      observedAt: "2026-11-27T18:00:00Z",
      provenance: "replay",
      artifactUri: "x",
    }),
  );
  assert.throws(() =>
    normalizeJson({
      url: "https://sberb2b.ru/request/get-public-requests",
      json: '{"success":false}',
      observedAt: "2026-11-27T18:00:00Z",
      provenance: "replay",
      artifactUri: "x",
    }),
  );
});
