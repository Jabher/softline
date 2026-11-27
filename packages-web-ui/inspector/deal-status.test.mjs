import test from "node:test";
import assert from "node:assert/strict";
import {
  computeDealStatusSummary,
  computeSoftwareSummary,
  humanizeJobError,
  pluralRu,
  splitReasonStrings,
} from "./deal-status.mjs";

const makeLine = (idx, { sku = "SKU-1", name = "Kaspersky Standard", isPlaceholder = false, isVendorFallback = false, familyId = null } = {}) => ({
  itemId: `proc:position:${idx}`,
  product: {
    id: `softline:${idx}`,
    sku,
    name,
    features: [
      ...(isPlaceholder ? [{ featureId: "softline.isPlaceholder", status: "known", value: true }] : []),
      ...(isVendorFallback ? [{ featureId: "softline.isVendorFallback", status: "known", value: true }] : []),
      ...(familyId ? [{ featureId: "softline.familyId", status: "known", value: familyId }] : []),
    ],
  },
  packs: 1,
  quantity: 1,
  totalKopecks: isPlaceholder ? null : 100_000,
});

test("splitReasonStrings and pluralRu handle edge cases", () => {
  assert.equal(pluralRu(1, "позиция", "позиции", "позиций"), "1 позиция");
  assert.equal(pluralRu(2, "позиция", "позиции", "позиций"), "2 позиции");
  assert.equal(pluralRu(5, "позиция", "позиции", "позиций"), "5 позиций");
  assert.deepEqual(
    splitReasonStrings([
      "Упрощённая подача КП: критерий не выполнен; НМЦ превышает предел 1 млн RUB",
      "НМЦ превышает предел 1 млн RUB",
    ]),
    ["Упрощённая подача КП: критерий не выполнен", "НМЦ превышает предел 1 млн RUB"],
  );
});

test("software summary matrix: single product, category, and outside-catalog", () => {
  // 1. Concrete product in catalog (real SKU) -> green
  const pGreen = computeSoftwareSummary(
    {
      status: "done",
      result: {
        positions: [
          {
            number: 1,
            route: "named-product",
            status: "matched",
            identity: { name: { value: "Kaspersky Endpoint Security" }, matches: [{ id: "softline:3953", name: "KESB" }] },
          },
        ],
      },
    },
    { offer: { lines: [makeLine(1, { sku: "KL-1234", name: "KESB" })] } },
  );
  assert.equal(pGreen.kind, "product");
  assert.equal(pGreen.tone, "green");
  assert.equal(pGreen.label, "Kaspersky Endpoint Security");

  // 2. Concrete product exact matched with placeholder SKU -> green (confirmed product match)
  const pExactPlaceholder = computeSoftwareSummary(
    {
      status: "done",
      result: {
        positions: [
          {
            number: 1,
            route: "named-product",
            status: "matched",
            identity: { name: { value: "Kaspersky Standard" }, matches: [{ id: "softline:3953", name: "KESB Standard" }] },
          },
        ],
      },
    },
    { offer: { lines: [makeLine(1, { sku: "По запросу", isPlaceholder: true, familyId: "softline:3953" })] } },
  );
  assert.equal(pExactPlaceholder.kind, "product");
  assert.equal(pExactPlaceholder.tone, "green");

  // 3. Vendor fallback / family without exact SKU -> yellow
  const pYellowVendor = computeSoftwareSummary(
    {
      status: "done",
      result: {
        positions: [
          {
            number: 1,
            route: "named-product",
            status: "needs-review",
            identity: { name: { value: "Kaspersky" }, matches: [] },
          },
        ],
      },
    },
    { offer: { lines: [makeLine(1, { sku: "По запросу", name: "Kaspersky (уточнить редакцию)", isPlaceholder: true, isVendorFallback: true })] } },
  );
  assert.equal(pYellowVendor.kind, "product");
  assert.equal(pYellowVendor.tone, "yellow");
  assert.equal(pYellowVendor.label, "Kaspersky");

  // 4. Concrete product missing from catalog -> red
  const pRed = computeSoftwareSummary(
    {
      status: "done",
      result: {
        positions: [
          {
            number: 1,
            route: "named-product",
            status: "needs-review",
            identity: { name: { value: "КонсультантПлюс" }, matches: [] },
          },
        ],
      },
    },
    { offer: { lines: [] } },
  );
  assert.equal(pRed.kind, "product");
  assert.equal(pRed.tone, "red");
  assert.equal(pRed.label, "КонсультантПлюс");

  // 5. Category green / yellow / red
  const cGreen = computeSoftwareSummary(
    {
      status: "done",
      result: {
        positions: [{ number: 1, route: "capability-based", category: "Антивирусная защита", status: "matched" }],
      },
    },
    { offer: { lines: [makeLine(1, { sku: "AV-1", name: "Dr.Web Desktop" })] } },
  );
  assert.equal(cGreen.kind, "category");
  assert.equal(cGreen.tone, "green");
  assert.equal(cGreen.label, "Антивирусная защита");

  const cYellow = computeSoftwareSummary(
    {
      status: "done",
      result: {
        positions: [{ number: 1, route: "capability-based", category: "Офисный пакет", status: "needs-review" }],
      },
    },
    { offer: { lines: [] } },
  );
  assert.equal(cYellow.kind, "category");
  assert.equal(cYellow.tone, "yellow");

  const cRed = computeSoftwareSummary(
    {
      status: "done",
      result: {
        positions: [{ number: 1, route: "capability-based", category: "САПР", status: "outside-catalog" }],
      },
    },
    { offer: { lines: [] } },
  );
  assert.equal(cRed.kind, "category");
  assert.equal(cRed.tone, "red");
});

test("software summary matrix: multi-position aggregation and malformed fields", () => {
  const mkPos = (n, opts) => ({ number: n, route: "named-product", ...opts });

  // All green -> green, count only
  const allGreen = computeSoftwareSummary(
    {
      status: "done",
      result: {
        positions: [
          mkPos(1, { status: "matched", identity: { name: { value: "A" }, matches: [{ id: "f1", name: "A" }] } }),
          mkPos(2, { status: "matched", identity: { name: { value: "B" }, matches: [{ id: "f2", name: "B" }] } }),
        ],
      },
    },
    { offer: { lines: [makeLine(1), makeLine(2)] } },
  );
  assert.equal(allGreen.kind, "multi");
  assert.equal(allGreen.tone, "green");
  assert.equal(allGreen.label, "2 позиции");

  // All red -> red
  const allRed = computeSoftwareSummary(
    {
      status: "done",
      result: {
        positions: [
          mkPos(1, { status: "needs-review", identity: { name: { value: "A" }, matches: [] } }),
          mkPos(2, { status: "needs-review", identity: { name: { value: "B" }, matches: [] } }),
          mkPos(3, { status: "outside-catalog", identity: { name: { value: "C" }, matches: [] } }),
        ],
      },
    },
    { offer: { lines: [] } },
  );
  assert.equal(allRed.kind, "multi");
  assert.equal(allRed.tone, "red");
  assert.equal(allRed.label, "3 позиции");

  // All yellow -> yellow
  const allYellow = computeSoftwareSummary(
    {
      status: "done",
      result: {
        positions: [
          mkPos(1, { status: "needs-review", identity: { name: { value: "A" }, matches: [{ id: "f1", name: "A" }] } }),
          mkPos(2, { status: "needs-review", identity: { name: { value: "B" }, matches: [{ id: "f2", name: "B" }] } }),
        ],
      },
    },
    { offer: { lines: [] } },
  );
  assert.equal(allYellow.tone, "yellow");

  // Mixes: green+yellow, yellow+red, green+red, green+yellow+red -> all yellow
  const greenRed = computeSoftwareSummary(
    {
      status: "done",
      result: {
        positions: [
          mkPos(1, { status: "matched", identity: { name: { value: "A" }, matches: [{ id: "f1", name: "A" }] } }),
          mkPos(2, { status: "outside-catalog", identity: { name: { value: "B" }, matches: [] } }),
        ],
      },
    },
    { offer: { lines: [makeLine(1)] } },
  );
  assert.equal(greenRed.tone, "yellow");
  assert.deepEqual(greenRed.counts, { green: 1, yellow: 0, red: 1 });

  const greenYellow = computeSoftwareSummary(
    {
      status: "done",
      result: {
        positions: [
          mkPos(1, { status: "matched", identity: { name: { value: "A" }, matches: [{ id: "f1", name: "A" }] } }),
          mkPos(2, { status: "needs-review", identity: { name: { value: "B" }, matches: [{ id: "f2", name: "B" }] } }),
        ],
      },
    },
    { offer: { lines: [makeLine(1)] } },
  );
  assert.equal(greenYellow.tone, "yellow");

  const yellowRed = computeSoftwareSummary(
    {
      status: "done",
      result: {
        positions: [
          mkPos(1, { status: "needs-review", identity: { name: { value: "A" }, matches: [{ id: "f1", name: "A" }] } }),
          mkPos(2, { status: "needs-review", identity: { name: { value: "B" }, matches: [] } }),
        ],
      },
    },
    { offer: { lines: [] } },
  );
  assert.equal(yellowRed.tone, "yellow");

  const allThree = computeSoftwareSummary(
    {
      status: "done",
      result: {
        positions: [
          mkPos(1, { status: "matched", identity: { name: { value: "A" }, matches: [{ id: "f1", name: "A" }] } }),
          mkPos(2, { status: "needs-review", identity: { name: { value: "B" }, matches: [{ id: "f2", name: "B" }] } }),
          mkPos(3, { status: "outside-catalog", identity: { name: { value: "C" }, matches: [] } }),
        ],
      },
    },
    { offer: { lines: [makeLine(1)] } },
  );
  assert.equal(allThree.tone, "yellow");
  assert.equal(allThree.label, "3 позиции");

  // Malformed non-string identity.name.value (e.g. []) does not throw
  const malformed = computeSoftwareSummary(
    {
      status: "done",
      result: {
        positions: [{ number: 1, route: "named-product", status: "needs-review", identity: { name: { value: [] }, matches: [] } }],
      },
    },
    { procurement: { items: [{ name: "Astra Linux" }] } },
  );
  assert.equal(malformed.label, "Astra Linux");
  assert.equal(malformed.tone, "red");

  // Early-rejected / preFiltered deals never show catalog match even if offer/manager lines exist
  const earlyRejected = computeSoftwareSummary(
    {
      status: "done",
      result: { preFiltered: true, disposition: "excluded", positions: [] },
    },
    {
      offer: {
        lines: [makeLine(1, { name: "Услуги по технической поддержке информационных технологий" })],
      },
    },
  );
  assert.equal(earlyRejected.kind, "none");
  assert.equal(earlyRejected.tone, "muted");
  assert.equal(earlyRejected.label, "—");

  // Manual draft KP lines (licenseKind: "manual" / id: "manual:*") do not turn catalog match green
  const manualDraftOnly = computeSoftwareSummary(
    {
      status: "done",
      result: {
        positions: [
          {
            number: 1,
            route: "named-product",
            status: "needs-review",
            identity: { name: { value: "КонсультантПлюс" }, matches: [] },
          },
        ],
      },
    },
    {
      offer: {
        lines: [
          {
            itemId: "pos-1",
            product: { id: "manual:1", sku: "", name: "КонсультантПлюс", licenseKind: "manual", features: [] },
            packs: 1,
            quantity: 1,
            totalKopecks: null,
          },
        ],
      },
    },
  );
  assert.equal(manualDraftOnly.kind, "product");
  assert.equal(manualDraftOnly.tone, "red");
  assert.equal(manualDraftOnly.label, "КонсультантПлюс");
});

test("deal status summary matrix: lifecycle, manager, rejected, clarify, eligible", () => {
  // Lifecycle
  assert.equal(computeDealStatusSummary({ status: "queued" }, {}).label, "В очереди");
  assert.equal(computeDealStatusSummary({ status: "analyzing", stage: "yesno" }, {}).label, "Разбирается");
  assert.equal(computeDealStatusSummary({ status: "error", error: "429" }, {}).label, "Сбой чтения");
  assert.equal(computeDealStatusSummary({ status: "cancelled" }, {}).label, "Остановлена");
  assert.equal(computeDealStatusSummary({ status: "interrupted" }, {}).label, "Прервана");

  // Single-reason rejections
  const singleRejections = [
    ["Приём закрыт", "Уже закрыто"],
    ["Срок подачи истёк", "Срок истёк"],
    ["НМЦ превышает предел 1 млн RUB", "НМЦ > 1 млн ₽"],
    ["Только МСП: критерий не выполнен", "Только МСП"],
    ["Предквалификация: включение в реестр, а не закупка с упрощённой подачей КП", "ПКО (реестр)"],
    ["Упрощённая подача КП: критерий не выполнен", "Не упрощённое КП"],
    ["Программное обеспечение: критерий не выполнен", "Не ПО"],
    ["Валюта не RUB", "Не в рублях"],
  ];
  for (const [raw, expected] of singleRejections) {
    const s = computeDealStatusSummary({ status: "done" }, { eligibility: { kind: "rejected", reasons: [raw] } });
    assert.equal(s.label, expected);
    assert.equal(s.tone, "destructive");
  }

  // Procedure method surfaced on not-simplified rejection
  const auctionRej = computeDealStatusSummary(
    {
      status: "done",
      document: {
        features: [{ featureId: "procedure.method", status: "known", value: "ЭЛЕКТРОННЫЙ АУКЦИОН" }],
      },
    },
    { eligibility: { kind: "rejected", reasons: ["Упрощённая подача КП: критерий не выполнен"] } },
  );
  assert.equal(auctionRej.label, "Не упрощённое КП");
  assert.equal(auctionRej.detail, "Электронный аукцион");
  assert.equal(auctionRej.fullText, "Не упрощённое КП: Электронный аукцион");

  // Multi-reason rejection
  const multiRej = computeDealStatusSummary(
    { status: "done" },
    {
      eligibility: {
        kind: "rejected",
        reasons: ["Упрощённая подача КП: критерий не выполнен; НМЦ превышает предел 1 млн RUB"],
      },
    },
  );
  assert.equal(multiRej.label, "Не подходит");
  assert.equal(multiRej.detail, "НМЦ > 1 млн ₽, не упрощённое КП");

  // Clarify with specific missing checks + unread attachments
  const clarify = computeDealStatusSummary(
    { status: "done" },
    {
      eligibility: {
        kind: "needs-review",
        reasons: ["Только МСП: неизвестно", "Упрощённая подача КП: неизвестно"],
      },
      riskFlags: ["unread-attachments"],
    },
  );
  assert.equal(clarify.label, "Уточнить");
  assert.equal(clarify.tone, "mark");
  assert.equal(clarify.detail, "не МСП, тип КП, вложения");

  // Clarify with 4+ reasons truncates with +N
  const clarifyMany = computeDealStatusSummary(
    { status: "done" },
    {
      eligibility: {
        kind: "needs-review",
        reasons: [
          "Только МСП: неизвестно",
          "Упрощённая подача КП: неизвестно",
          "Программное обеспечение: неизвестно",
          "НМЦ или валюта неизвестны",
        ],
      },
    },
  );
  assert.equal(clarifyMany.detail, "не МСП, тип КП, ПО ли это +1");

  // Eligible combinations across software tones
  const greenSw = { kind: "product", tone: "green", label: "KESB", detail: "Есть в каталоге", count: 1, counts: { green: 1, yellow: 0, red: 0 }, items: [] };
  const yellowSw = { kind: "product", tone: "yellow", label: "Kaspersky", detail: "Есть семейство", count: 1, counts: { green: 0, yellow: 1, red: 0 }, items: [] };
  const redSw = { kind: "product", tone: "red", label: "КонсультантПлюс", detail: "Нет в каталоге", count: 1, counts: { green: 0, yellow: 0, red: 1 }, items: [] };

  const ready = computeDealStatusSummary(
    { status: "done" },
    { eligibility: { kind: "eligible", reasons: [] }, offer: { status: "ready", lines: [makeLine(1)] } },
    greenSw,
  );
  assert.equal(ready.label, "Готова к КП");
  assert.equal(ready.detail, null);

  const readyDraft = computeDealStatusSummary(
    { status: "done" },
    { eligibility: { kind: "eligible", reasons: [] }, offer: { status: "needs-review", lines: [makeLine(1)] } },
    greenSw,
  );
  assert.equal(readyDraft.label, "Готова к КП");
  assert.equal(readyDraft.detail, "уточнить цены");

  const eligYellow = computeDealStatusSummary(
    { status: "done" },
    { eligibility: { kind: "eligible", reasons: [] }, offer: { status: "needs-review", lines: [makeLine(1, { isVendorFallback: true })] } },
    yellowSw,
  );
  assert.equal(eligYellow.label, "Подходит");
  assert.equal(eligYellow.detail, "уточнить SKU");

  const eligRed = computeDealStatusSummary(
    { status: "done" },
    { eligibility: { kind: "eligible", reasons: [] }, offer: { status: "unmatched", lines: [] } },
    redSw,
  );
  assert.equal(eligRed.label, "Подходит");
  assert.equal(eligRed.detail, "нет в каталоге");

  // Error status uses humanized Russian detail rather than raw English or Zod JSON
  const errSummary = computeDealStatusSummary(
    {
      status: "error",
      error: '[{"expected":"string","code":"invalid_type","path":["choices",0,"message","content"]}]',
    },
    {},
  );
  assert.equal(errSummary.label, "Сбой чтения");
  assert.equal(errSummary.detail, "Некорректный формат ответа модели — повторите разбор");

  // needs-review + outside-catalog shows "вне каталога" first and skips "ПО ли это"
  const outsideReviewSw = {
    kind: "outside",
    tone: "red",
    label: "Вне каталога",
    detail: "Вне каталога Softline",
    count: 1,
    counts: { green: 0, yellow: 0, red: 1 },
    items: [{ number: 1, kind: "outside", label: "Вне каталога", tone: "red", matchLabel: "Вне каталога Softline" }],
  };
  const outsideClarify = computeDealStatusSummary(
    { status: "done" },
    {
      eligibility: {
        kind: "needs-review",
        reasons: [
          "Программное обеспечение: неизвестно",
          "Только МСП: неизвестно",
          "Упрощённая подача КП: неизвестно",
        ],
      },
    },
    outsideReviewSw,
  );
  assert.equal(outsideClarify.label, "Уточнить");
  assert.equal(outsideClarify.detail, "вне каталога, не МСП, тип КП");
  assert.ok(!outsideClarify.reasons.includes("ПО ли это"));
});

test("humanizeJobError maps raw technical/English/Zod errors into crisp Russian", () => {
  assert.equal(humanizeJobError(null), null);
  assert.equal(humanizeJobError("   "), null);
  assert.match(humanizeJobError("Sage tags HTTP 429"), /HTTP 429/);
  assert.match(
    humanizeJobError("Card exceeds 200 positions; requires separate large-card processing"),
    /> 200/,
  );
  assert.match(
    humanizeJobError("Unrecognized card markup or access challenge"),
    /защита от ботов|нестандартная разметка/,
  );
  assert.match(
    humanizeJobError("Extraction quote absent from source"),
    /цитатой/,
  );
  assert.match(
    humanizeJobError('[{"expected":"string","code":"invalid_type","path":["choices"]}]'),
    /Некорректный формат ответа модели/,
  );
  assert.match(
    humanizeJobError("UND_ERR_CONNECT_TIMEOUT while fetching card"),
    /Таймаут/,
  );
  assert.equal(
    humanizeJobError("Короткая русская ошибка"),
    "Короткая русская ошибка",
  );
  assert.equal(
    humanizeJobError("Some unexpected internal exception trace"),
    "Ошибка разбора карточки (подробности в «Отладке»)",
  );
});
