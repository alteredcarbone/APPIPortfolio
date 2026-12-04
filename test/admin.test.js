import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import worker from "../src/index.js";

const origin = "https://m-dupont.com";
const password = "mot-de-passe-de-test";

function adminFixture(t) {
  const sqlite = new DatabaseSync(":memory:");
  t.after(() => sqlite.close());

  for (const migration of ["0001_init.sql", "0004_admin_sessions.sql"]) {
    sqlite.exec(readFileSync(new URL(`../migrations/${migration}`, import.meta.url), "utf8"));
  }

  const DB = {
    prepare(sql) {
      const statement = sqlite.prepare(sql);
      return {
        bind: (...params) => ({
          first: async () => statement.get(...params),
          run: async () => statement.run(...params),
          all: async () => ({ results: statement.all(...params) }),
        }),
      };
    },
    async batch(statements) {
      sqlite.exec("BEGIN");
      try {
        const results = [];
        for (const statement of statements) results.push(await statement.run());
        sqlite.exec("COMMIT");
        return results;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  };
  const env = {
    DB,
    CORS_ORIGIN: origin,
    ADMIN_PASSWORD: password,
    ADMIN_LOGIN_RATE_LIMITER: { limit: async () => ({ success: true }) },
  };

  const call = (path, { token, method = "GET", payload } = {}) => {
    const headers = new Headers({ Origin: origin });
    if (token) headers.set("Authorization", `Bearer ${token}`);
    if (payload) headers.set("Content-Type", "application/json");
    return worker.fetch(new Request(new URL(path, origin), {
      headers,
      method,
      body: payload && JSON.stringify(payload),
    }), env);
  };

  return {
    env,
    sqlite,
    call,
    login: (input = password) => call("/api/admin/login", { method: "POST", payload: { password: input } }),
  };
}

test("la connexion crée une session, protège les messages et permet de se déconnecter", async (t) => {
  const { call, login, sqlite } = adminFixture(t);
  assert.equal((await call("/api/contact-messages")).status, 401);

  const response = await login();
  assert.equal(response.status, 201);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), origin);
  const { token } = await response.json();
  assert.match(token, /^[0-9a-f]{64}$/);
  assert.notEqual(sqlite.prepare("SELECT token_hash FROM admin_sessions").get().token_hash, token);

  assert.equal((await call("/api/admin/session", { token })).status, 200);
  const messages = await call("/api/contact-messages", { token });
  assert.deepEqual(await messages.json(), { contactMessages: [] });
  assert.equal(messages.headers.get("Cache-Control"), "no-store");
  assert.equal((await call("/api/admin/session", { token, method: "DELETE" })).status, 200);
  assert.equal((await call("/api/admin/session", { token })).status, 401);
  assert.equal(sqlite.prepare("SELECT count(*) AS total FROM admin_sessions").get().total, 0);
});

test("une tentative invalide, limitée ou sans secret ne crée pas de session", async (t) => {
  const { login, sqlite, env } = adminFixture(t);
  assert.equal((await login("incorrect")).status, 401);
  env.ADMIN_LOGIN_RATE_LIMITER.limit = async () => ({ success: false });
  const limited = await login();
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("Retry-After"), "60");
  delete env.ADMIN_PASSWORD;
  assert.equal((await login()).status, 503);
  assert.equal(sqlite.prepare("SELECT count(*) AS total FROM admin_sessions").get().total, 0);
});

test("la connexion identifie un Worker sans la configuration de limitation", async (t) => {
  const { login, env } = adminFixture(t);
  delete env.ADMIN_LOGIN_RATE_LIMITER;

  const response = await login();
  assert.equal(response.status, 503);
  assert.equal((await response.json()).details.code, "ADMIN_RATE_LIMITER_MISSING");
});

test("la connexion identifie une base D1 sans migration de sessions", async (t) => {
  const { login, sqlite } = adminFixture(t);
  sqlite.exec("DROP TABLE admin_sessions");

  const response = await login();
  assert.equal(response.status, 503);
  assert.equal((await response.json()).details.code, "ADMIN_MIGRATION_REQUIRED");
});

test("le renouvellement retire les sessions expirées et un nouveau mot de passe invalide les anciennes", async (t) => {
  const { call, login, sqlite, env } = adminFixture(t);
  const { token: expiredToken } = await (await login()).json();
  sqlite.prepare("UPDATE admin_sessions SET expires_at = 0").run();
  assert.equal((await call("/api/contact-messages", { token: expiredToken })).status, 401);

  const { token } = await (await login()).json();
  assert.equal(sqlite.prepare("SELECT count(*) AS total FROM admin_sessions").get().total, 1);
  env.ADMIN_PASSWORD = "autre-mot-de-passe-de-test";
  assert.equal((await call("/api/contact-messages", { token })).status, 401);
});

test("l’ancien secret peut servir de mot de passe lors de la transition", async (t) => {
  const { call, login, env } = adminFixture(t);
  delete env.ADMIN_PASSWORD;
  env.ADMIN_API_TOKEN = password;

  assert.equal((await login()).status, 201);
  assert.equal((await call("/api/admin/session", { token: password })).status, 401);
  env.ADMIN_PASSWORD = "autre-mot-de-passe-de-test";
  assert.equal((await login()).status, 401);
});
