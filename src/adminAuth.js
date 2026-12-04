const SESSION_DURATION = 8 * 60 * 60;
const encoder = new TextEncoder();

export function getAdminPassword(env) {
  return env.ADMIN_PASSWORD || env.ADMIN_API_TOKEN;
}

export async function verifyAdminPassword(input, password) {
  const key = await importPasswordKey(password);
  const expected = await crypto.subtle.sign("HMAC", key, encoder.encode(password));
  return crypto.subtle.verify("HMAC", key, expected, encoder.encode(input));
}

export async function createAdminSession(db, password) {
  const token = toHex(crypto.getRandomValues(new Uint8Array(32)));
  const hash = await sessionHash(token, password);
  const now = Math.floor(Date.now() / 1000);

  await db.batch([
    db.prepare("DELETE FROM admin_sessions WHERE expires_at <= ?").bind(now),
    db.prepare("INSERT INTO admin_sessions (token_hash, expires_at) VALUES (?, ?)")
      .bind(hash, now + SESSION_DURATION),
  ]);
  return token;
}

export async function findAdminSession(db, password, authorization) {
  const token = authorization?.match(/^Bearer ([0-9a-f]{64})$/i)?.[1];
  if (!token || !password) return null;

  const hash = await sessionHash(token, password);
  return db.prepare("SELECT token_hash FROM admin_sessions WHERE token_hash = ? AND expires_at > ?")
    .bind(hash, Math.floor(Date.now() / 1000))
    .first();
}

async function sessionHash(token, password) {
  const key = await importPasswordKey(password);
  const hash = await crypto.subtle.sign("HMAC", key, encoder.encode(`session:${token}`));
  return toHex(new Uint8Array(hash));
}

function importPasswordKey(password) {
  return crypto.subtle.importKey("raw", encoder.encode(password), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

function toHex(bytes) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
