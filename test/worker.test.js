import assert from "node:assert/strict";
import test from "node:test";
import worker from "../src/index.js";

const origin = "https://m-dupont.com";
const contact = {
  first_name: "Test",
  last_name: "Portfolio",
  user_email: "visitor@example.com",
  message: "Message de test",
};

function request(path, options = {}) {
  const headers = new Headers(options.headers);
  headers.set("Origin", origin);
  return new Request(new URL(path, origin), { ...options, headers });
}

function submit(body) {
  return request("/api/contact", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "CF-Connecting-IP": "192.0.2.1",
    },
    body,
  });
}

function contactBindings(t) {
  const run = t.mock.fn(async () => ({ meta: { last_row_id: 17 } }));
  const send = t.mock.fn(async () => ({ messageId: "test-mail" }));
  const pending = [];
  return {
    env: {
      CORS_ORIGIN: origin,
      DB: { prepare: () => ({ bind: () => ({ run }) }) },
      CONTACT_RATE_LIMITER: { limit: t.mock.fn(async () => ({ success: true })) },
      CONTACT_EMAIL: { send },
      CONTACT_EMAIL_FROM: "portfolio@example.com",
      CONTACT_EMAIL_TO: "owner@example.com",
    },
    ctx: { waitUntil: (promise) => pending.push(promise) },
    pending,
    run,
    send,
  };
}

test("un projet absent renvoie une réponse JSON 404 avec CORS", async () => {
  const DB = { prepare: () => ({ bind: () => ({ first: async () => null }) }) };
  const response = await worker.fetch(request("/api/projects/999"), { DB, CORS_ORIGIN: origin });

  assert.equal(response.status, 404);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), origin);
  assert.deepEqual(await response.json(), { error: "Project not found" });
});

test("une erreur asynchrone de D1 renvoie une réponse JSON 500", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  const DB = { prepare: () => ({ all: async () => { throw new Error("D1 indisponible"); } }) };
  const response = await worker.fetch(request("/api/projects"), { DB, CORS_ORIGIN: origin });

  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { error: "Internal server error" });
  assert.equal(log.mock.callCount(), 1);
});

test("le formulaire refuse le JSON invalide et les valeurs non objet", async (t) => {
  const { env, ctx, run, pending } = contactBindings(t);
  for (const [body, message] of [
    ["{", "Invalid JSON body"],
    ["null", "JSON body must be an object"],
    ["[]", "JSON body must be an object"],
  ]) {
    const response = await worker.fetch(submit(body), env, ctx);
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: message });
  }
  assert.equal(run.mock.callCount(), 0);
  assert.equal(pending.length, 0);
});

test("un dépassement de la limite répond 429 avant toute écriture", async (t) => {
  const { env, ctx, run, pending } = contactBindings(t);
  const limit = t.mock.fn(async () => ({ success: false }));
  env.CONTACT_RATE_LIMITER.limit = limit;
  const response = await worker.fetch(submit(JSON.stringify(contact)), env, ctx);

  assert.equal(response.status, 429);
  assert.equal(response.headers.get("Retry-After"), "60");
  assert.deepEqual(limit.mock.calls[0].arguments, [{ key: "192.0.2.1" }]);
  assert.equal(run.mock.callCount(), 0);
  assert.equal(pending.length, 0);
});

test("le champ piège rempli déclenche une réponse sans écriture ni notification", async (t) => {
  const { env, ctx, run, pending } = contactBindings(t);
  const response = await worker.fetch(submit(JSON.stringify({ ...contact, website: "spam" })), env, ctx);

  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { ok: true });
  assert.equal(run.mock.callCount(), 0);
  assert.equal(pending.length, 0);
});

test("un message enregistré déclenche une notification avec le lien d’administration", async (t) => {
  const { env, ctx, run, send, pending } = contactBindings(t);
  const response = await worker.fetch(submit(JSON.stringify({ ...contact, website: "" })), env, ctx);

  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { ok: true, id: 17 });
  assert.equal(run.mock.callCount(), 1);
  assert.equal(pending.length, 1);
  await Promise.all(pending);
  assert.equal(send.mock.callCount(), 1);
  const [email] = send.mock.calls[0].arguments;
  assert.equal(email.to, env.CONTACT_EMAIL_TO);
  assert.match(email.text, /https:\/\/m-dupont\.com\/admin/);
  assert.equal(email.text.includes(contact.message), false);
});

test("un échec de notification ne transforme pas un enregistrement réussi en erreur", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  const { env, ctx, run, pending } = contactBindings(t);
  env.CONTACT_EMAIL.send = async () => {
    throw Object.assign(new Error("Service indisponible"), { code: "TEST_FAILURE" });
  };
  const response = await worker.fetch(submit(JSON.stringify(contact)), env, ctx);

  assert.equal(response.status, 201);
  assert.equal(run.mock.callCount(), 1);
  await Promise.all(pending);
  assert.deepEqual(log.mock.calls[0].arguments, [{
    event: "contact_notification_failed",
    messageId: 17,
    code: "TEST_FAILURE",
  }]);
});
