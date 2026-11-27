import test from "node:test";
import assert from "node:assert/strict";
import { request } from "node:http";
import { once } from "node:events";
import { createInspectorServer } from "./server.mjs";

test("inspector serves bounded read-only artifacts without arbitrary filesystem access", async (t) => {
  const server = createInspectorServer({runStore:{list:()=>[]}});
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const overview = await fetch(base + "/api/overview");
  assert.equal(overview.status, 200);
  const data = await overview.json();
  assert.equal(data.models.length, 2);
  assert.ok(Array.isArray(data.documents));
  for (const path of [
    "/.env",
    "/../../.env",
    "/server.mjs",
    "/api/document?model=../../.env",
  ]) {
    const response = await fetch(base + path);
    assert.ok([400, 404].includes(response.status));
  }
  assert.equal(
    (await fetch(base + "/api/overview", { method: "POST" })).status,
    405,
  );
  assert.equal(
    (
      await fetch(base + "/api/overview", {
        headers: { origin: "https://example.org" },
      })
    ).status,
    403,
  );
  const foreignHost = await new Promise((resolve, reject) => {
    const req = request(
      base + "/api/overview",
      { headers: { host: "example.org" } },
      (res) => {
        res.resume();
        resolve(res.statusCode);
      },
    );
    req.on("error", reject);
    req.end();
  });
  assert.equal(foreignHost, 403);
  if (data.documents.length) {
    const detail = await (
      await fetch(
        base +
          "/api/document?" +
          new URLSearchParams({
            model: data.models[0].id,
            id: data.documents[0].id,
          }),
      )
    ).json();
    assert.ok(detail.calls.length <= 40);
    assert.equal(detail.document.id, data.documents[0].id);
    assert.ok(
      detail.calls.every(
        (c) => c.request.context.text === undefined && c.response === undefined,
      ),
    );
  }
  const page = await fetch(base);
  assert.match(
    page.headers.get("content-security-policy"),
    /frame-ancestors 'none'/,
  );
});
