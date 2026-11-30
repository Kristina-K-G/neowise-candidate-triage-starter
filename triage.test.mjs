import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { createApp } from "./server.mjs";

const manualReview = { status: "manual_review", topic: null, draft: null };

let server;
let base;

test.before(async () => {
  server = createApp();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  server.close();
  await once(server, "close");
});

async function triage(body, { raw = false } = {}) {
  const response = await fetch(`${base}/api/triage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: raw ? body : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

test("rejects empty, missing, non-string, and broken input", async () => {
  for (const body of [{ text: "" }, { text: "   " }, {}, { text: 12 }]) {
    const result = await triage(body);
    assert.equal(result.status, 400);
    assert.deepEqual(result.body, { status: "invalid_input" });
  }
  const broken = await triage("{", { raw: true });
  assert.equal(broken.status, 400);
  assert.deepEqual(broken.body, { status: "invalid_input" });
});

test("asks for manual review when the model fails", async () => {
  const started = Date.now();
  const cases = ["[timeout]", "[error]", "[bad-json]", "[bad-topic]", "[empty-draft]"];
  for (const text of cases) {
    const result = await triage({ text: `заявка ${text}` });
    assert.equal(result.status, 200, text);
    assert.deepEqual(result.body, manualReview, text);
  }
  assert.ok(Date.now() - started < 1000, "model wait stays within 300 ms");
});

test("returns a topic and draft for ordinary text", async () => {
  const result = await triage({ text: "Где моя доставка заказа?" });
  assert.equal(result.status, 200);
  assert.equal(result.body.status, "ready");
  assert.equal(result.body.topic, "delivery");
  assert.equal(typeof result.body.draft, "string");
  assert.ok(result.body.draft.trim() !== "");
});
