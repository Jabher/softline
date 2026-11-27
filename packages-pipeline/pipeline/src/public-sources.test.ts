import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scanPublicSources, identifyPublicSource } from "./public-sources.js";
const date = "2026-11-27T02:00:00Z";
const bidzaar = await readFile(
  new URL("../../../packages-processing-steps/source-bidzaar/src/fixtures/card.html", import.meta.url),
  "utf8",
);
const roseltorg = await readFile(
  new URL("../../../packages-processing-steps/source-roseltorg/src/fixtures/registry.html", import.meta.url),
  "utf8",
);
test("source identity, full description and prequalification survive shared pipeline projection", async () => {
  const cases: [string, string, string][] = [
    [
      "https://bidzaar.com/app/process/light/view/01a21836-db06-7171-8e76-c506a4d641b0",
      bidzaar,
      "bidzaar",
    ],
    ["https://rostelecom.roseltorg.ru/reestr", roseltorg, "roseltorg"],
  ];
  for (const [url, html, id] of cases) {
    const directory = await mkdtemp(join(tmpdir(), "forge-source-"));
    try {
      const result = await scanPublicSources(
        { listingUrl: url, stateDir: directory, maxPages: 1, maxLinks: 1 },
        date,
        {
          wait: async () => {},
          fetchImpl: async () =>
            new Response(html, { headers: { "content-type": "text/html" } }),
        },
      );
      assert.equal(result.procurements.length, 1);
      const p = result.procurements[0];
      assert.ok(p);
      assert.equal(p.sourceId, id);
      assert.equal(p.amountKopecks, null);
      assert.ok(p.features.some((f) => f.featureId === "items.source-context"));
      if (id === "roseltorg") {
        assert.equal(p.simplified, false);
        assert.ok(p.url.startsWith("https://www.roseltorg.ru/procedure/"));
        assert.equal(result.coverage.discovered, 112);
      } else assert.equal(p.attachments.length, 4);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }
});
test("unknown hosts and foreign redirects cannot enter the public source transport", async () => {
  for (const url of [
    "http://127.0.0.1",
    "https://bidzaar.com.evil.test/app/requests/public/buy",
    "https://user:secret@bidzaar.com/app/requests/public/buy",
    "https://www.roseltorg.ru/procedures",
  ])
    assert.throws(() => identifyPublicSource(url));
  const dir = await mkdtemp(join(tmpdir(), "forge-source-"));
  try {
    await assert.rejects(
      scanPublicSources(
        {
          listingUrl: "https://bidzaar.com/app/requests/public/buy",
          stateDir: dir,
          maxPages: 1,
          maxLinks: 1,
        },
        date,
        {
          wait: async () => {},
          fetchImpl: async () =>
            new Response(null, {
              status: 302,
              headers: { location: "http://127.0.0.1/" },
            }),
        },
      ),
      /host/,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
test("failed public card remains an unread job, not a successful empty scan", async () => {
  const dir = await mkdtemp(join(tmpdir(), "forge-source-"));
  try {
    const result = await scanPublicSources(
      {
        listingUrl:
          "https://bidzaar.com/app/process/light/view/01a21836-db06-7171-8e76-c506a4d641b0",
        stateDir: dir,
        maxPages: 1,
        maxLinks: 1,
      },
      date,
      {
        fetchImpl: async () =>
          new Response("<html>shell</html>", {
            headers: { "content-type": "text/html" },
          }),
      },
    );
    assert.equal(result.coverage.status, "failed");
    assert.equal(result.coverage.read, 0);
    assert.equal(result.procurements.length, 1);
    assert.ok(
      result.procurements[0]?.features.some(
        (f) => f.featureId === "scan.read-error",
      ),
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
