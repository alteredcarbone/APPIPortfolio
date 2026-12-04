import { createAdminSession, findAdminSession, getAdminPassword, verifyAdminPassword } from "./adminAuth.js";

const STATUS_VALUES = new Set(["new", "read", "archived"]);
const CONTACT_ADMIN_URL = "https://m-dupont.com/admin";

export default {
  async fetch(request, env, ctx) {
    if (request.method === "OPTIONS") {
      return optionsResponse(request, env);
    }

    try {
      if (!isAllowedCorsRequest(request, env)) {
        return json({ error: "Origin not allowed" }, 403, request, env);
      }

      const url = new URL(request.url);
      const pathname = normalizePath(url.pathname);
      const method = request.method.toUpperCase();

      if (method === "GET" && (pathname === "/" || pathname === "/api")) {
        return json(apiDescription(), 200, request, env);
      }

      if (method === "GET" && pathname === "/api/health") {
        return json({ ok: true, database: Boolean(env.DB) }, 200, request, env);
      }

      requireDatabase(env);

      if (method === "POST" && pathname === "/api/admin/login") {
        return await loginAdmin(request, env);
      }

      if (pathname === "/api/admin/session" && (method === "GET" || method === "DELETE")) {
        const session = await requireAdmin(request, env);
        if (method === "DELETE") {
          await env.DB.prepare("DELETE FROM admin_sessions WHERE token_hash = ?")
            .bind(session.token_hash)
            .run();
        }
        return json({ ok: true }, 200, request, env);
      }

      if (method === "GET" && pathname === "/api/projects") {
        return await listProjects(request, env);
      }

      const projectMatch = pathname.match(/^\/api\/projects\/(\d+)$/);
      if (projectMatch && method === "GET") {
        return await getProject(Number(projectMatch[1]), request, env);
      }

      if (projectMatch && method === "POST") {
        return methodNotAllowed(request, env, "GET, PUT, DELETE");
      }

      if (projectMatch && method === "PUT") {
        await requireAdmin(request, env);
        return await updateProject(Number(projectMatch[1]), request, env);
      }

      if (projectMatch && method === "DELETE") {
        await requireAdmin(request, env);
        return await archiveProject(Number(projectMatch[1]), request, env);
      }

      if (method === "POST" && pathname === "/api/projects") {
        await requireAdmin(request, env);
        return await createProject(request, env);
      }

      if (method === "GET" && pathname === "/api/social-links") {
        return await listSocialLinks(request, env);
      }

      if (method === "POST" && pathname === "/api/contact") {
        return await createContactMessage(request, env, ctx);
      }

      if (method === "GET" && pathname === "/api/contact-messages") {
        await requireAdmin(request, env);
        return await listContactMessages(request, env);
      }

      const contactMessageMatch = pathname.match(/^\/api\/contact-messages\/(\d+)\/status$/);
      if (contactMessageMatch && method === "PATCH") {
        await requireAdmin(request, env);
        return await updateContactMessageStatus(Number(contactMessageMatch[1]), request, env);
      }

      return json({ error: "Not found" }, 404, request, env);
    } catch (error) {
      if (error instanceof ApiError) {
        return json(error.toResponseBody(), error.status, request, env);
      }

      const missingSessionTable = [error?.message, error?.cause?.message].some(
        (message) => typeof message === "string" && /\bno such table:\s*(?:\w+\.)?admin_sessions\b/i.test(message)
      );
      if (missingSessionTable) {
        return json({
          error: "Admin sessions migration required",
          details: { code: "ADMIN_MIGRATION_REQUIRED" },
        }, 503, request, env);
      }

      console.error(error);
      return json({ error: "Internal server error" }, 500, request, env);
    }
  },
};

function apiDescription() {
  return {
    ok: true,
    service: "portfolio-api",
    endpoints: [
      "GET /api/health",
      "GET /api/projects",
      "GET /api/projects/:id",
      "GET /api/social-links",
      "POST /api/contact",
      "POST /api/admin/login",
      "GET /api/admin/session",
      "DELETE /api/admin/session",
      "GET /api/contact-messages",
      "PATCH /api/contact-messages/:id/status",
      "POST /api/projects",
      "PUT /api/projects/:id",
      "DELETE /api/projects/:id",
    ],
  };
}

async function listProjects(request, env) {
  const url = new URL(request.url);
  const stack = cleanText(url.searchParams.get("stack"), 40);
  const { results } = await env.DB.prepare(
    `SELECT id, title, description, stacks, github_url, demo_url, featured, sort_order, created_at, updated_at
     FROM projects
     WHERE is_published = 1
     ORDER BY sort_order ASC, id ASC`
  ).all();

  let projects = (results || []).map(formatProject);

  if (stack && stack.toLowerCase() !== "tous") {
    projects = projects.filter((project) => project.stacks.includes(stack));
  }

  return json({ projects }, 200, request, env);
}

async function getProject(id, request, env) {
  const row = await env.DB.prepare(
    `SELECT id, title, description, stacks, github_url, demo_url, featured, sort_order, created_at, updated_at
     FROM projects
     WHERE id = ? AND is_published = 1`
  )
    .bind(id)
    .first();

  if (!row) {
    throw new ApiError(404, "Project not found");
  }

  return json({ project: formatProject(row) }, 200, request, env);
}

async function createProject(request, env) {
  const payload = await readJson(request);
  const project = validateProjectPayload(payload);
  const result = await env.DB.prepare(
    `INSERT INTO projects (title, description, stacks, github_url, demo_url, featured, sort_order, is_published)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
  )
    .bind(
      project.title,
      project.description,
      JSON.stringify(project.stacks),
      project.githubUrl,
      project.demoUrl,
      project.featured,
      project.sortOrder
    )
    .run();

  return json({ ok: true, id: result.meta?.last_row_id || null }, 201, request, env);
}

async function updateProject(id, request, env) {
  await requireProjectExists(id, env);

  const payload = await readJson(request);
  const project = validateProjectPayload(payload);

  await env.DB.prepare(
    `UPDATE projects
     SET title = ?,
         description = ?,
         stacks = ?,
         github_url = ?,
         demo_url = ?,
         featured = ?,
         sort_order = ?,
         is_published = 1,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id = ?`
  )
    .bind(
      project.title,
      project.description,
      JSON.stringify(project.stacks),
      project.githubUrl,
      project.demoUrl,
      project.featured,
      project.sortOrder,
      id
    )
    .run();

  return json({ ok: true }, 200, request, env);
}

async function archiveProject(id, request, env) {
  await requireProjectExists(id, env);

  await env.DB.prepare(
    `UPDATE projects
     SET is_published = 0,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id = ?`
  )
    .bind(id)
    .run();

  return json({ ok: true }, 200, request, env);
}

async function listSocialLinks(request, env) {
  const { results } = await env.DB.prepare(
    `SELECT id, platform, url, sort_order
     FROM social_links
     WHERE is_active = 1
     ORDER BY sort_order ASC, id ASC`
  ).all();

  return json({ socialLinks: results || [] }, 200, request, env);
}

async function createContactMessage(request, env, ctx) {
  const limited = await rateLimitResponse(request, env, env.CONTACT_RATE_LIMITER, "Too many contact submissions");
  if (limited) return limited;

  const payload = await readJson(request);
  if (cleanText(payload.website, 200)) {
    return json({ ok: true }, 201, request, env);
  }

  const contactMessage = validateContactPayload(payload);
  const result = await env.DB.prepare(
    `INSERT INTO contact_messages (last_name, first_name, company, user_email, message)
     VALUES (?, ?, ?, ?, ?)`
  )
    .bind(
      contactMessage.lastName,
      contactMessage.firstName,
      contactMessage.company,
      contactMessage.userEmail,
      contactMessage.message
    )
    .run();

  const id = result.meta?.last_row_id || null;
  if (id && env.CONTACT_EMAIL && env.CONTACT_EMAIL_FROM && env.CONTACT_EMAIL_TO) {
    ctx.waitUntil(notifyContactMessage(env, id));
  }

  return json({ ok: true, id }, 201, request, env);
}

async function notifyContactMessage(env, id) {
  const notice = `Le message n°${id} est disponible dans l’administration du portfolio.`;

  try {
    await env.CONTACT_EMAIL.send({
      from: env.CONTACT_EMAIL_FROM,
      to: env.CONTACT_EMAIL_TO,
      subject: "Nouveau message sur ton portfolio",
      text: `${notice}\n\n${CONTACT_ADMIN_URL}`,
      html: `<p>${notice}</p><p><a href="${CONTACT_ADMIN_URL}">Ouvrir l’administration</a></p>`,
    });
  } catch (error) {
    console.error({
      event: "contact_notification_failed",
      messageId: id,
      code: error?.code || "UNKNOWN",
    });
  }
}

async function listContactMessages(request, env) {
  const url = new URL(request.url);
  const status = cleanText(url.searchParams.get("status"), 20);
  const limit = clampNumber(Number(url.searchParams.get("limit") || 50), 1, 200);

  const filters = [];
  const params = [];

  if (status) {
    if (!STATUS_VALUES.has(status)) {
      throw new ApiError(400, "Invalid status", { status: "Use new, read, or archived" });
    }
    filters.push("status = ?");
    params.push(status);
  }

  const whereClause = filters.length ? `WHERE ${filters.join(" AND ")}` : "";
  const { results } = await env.DB.prepare(
    `SELECT id, last_name, first_name, company, user_email, message, status, created_at, updated_at
     FROM contact_messages
     ${whereClause}
     ORDER BY created_at DESC
     LIMIT ?`
  )
    .bind(...params, limit)
    .all();

  return json({ contactMessages: results || [] }, 200, request, env);
}

async function updateContactMessageStatus(id, request, env) {
  const payload = await readJson(request);
  const status = cleanText(payload.status, 20);

  if (!STATUS_VALUES.has(status)) {
    throw new ApiError(400, "Invalid status", { status: "Use new, read, or archived" });
  }

  const result = await env.DB.prepare(
    `UPDATE contact_messages
     SET status = ?,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id = ?`
  )
    .bind(status, id)
    .run();

  if (result.meta?.changes === 0) {
    throw new ApiError(404, "Contact message not found");
  }

  return json({ ok: true }, 200, request, env);
}

async function requireProjectExists(id, env) {
  const existingProject = await env.DB.prepare("SELECT id FROM projects WHERE id = ?")
    .bind(id)
    .first();

  if (!existingProject) {
    throw new ApiError(404, "Project not found");
  }
}

function validateProjectPayload(payload) {
  const title = requiredText(payload.title, "title", 120);
  const description = requiredText(payload.description, "description", 2000);
  const stacks = normalizeStacks(payload.stacks);
  const githubUrl = optionalUrl(payload.github || payload.github_url, "github");
  const demoUrl = optionalUrl(payload.demo || payload.demo_url, "demo");
  const featured = parseBoolean(payload.featured) ? 1 : 0;
  const sortOrder = parseInteger(payload.sort_order ?? payload.sortOrder, 0);

  if (!stacks.length) {
    throw new ApiError(400, "Validation failed", { stacks: "At least one stack is required" });
  }

  return {
    title,
    description,
    stacks,
    githubUrl,
    demoUrl,
    featured,
    sortOrder,
  };
}

function validateContactPayload(payload) {
  const lastName = requiredText(payload.last_name, "last_name", 100);
  const firstName = requiredText(payload.first_name, "first_name", 100);
  const company = cleanText(payload.company, 160) || null;
  const userEmail = requiredText(payload.user_email, "user_email", 255).toLowerCase();
  const message = requiredText(payload.message, "message", 3000);

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(userEmail)) {
    throw new ApiError(400, "Validation failed", { user_email: "Invalid email address" });
  }

  return {
    lastName,
    firstName,
    company,
    userEmail,
    message,
  };
}

function normalizeStacks(stacks) {
  if (Array.isArray(stacks)) {
    return stacks.map((stack) => cleanText(stack, 40)).filter(Boolean);
  }

  if (typeof stacks === "string") {
    return stacks
      .split(",")
      .map((stack) => cleanText(stack, 40))
      .filter(Boolean);
  }

  return [];
}

function formatProject(row) {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    stacks: safeJsonArray(row.stacks),
    github: row.github_url,
    demo: row.demo_url,
    featured: Boolean(row.featured),
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function safeJsonArray(value) {
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function readJson(request) {
  const contentType = request.headers.get("content-type") || "";

  if (!contentType.toLowerCase().includes("application/json")) {
    throw new ApiError(415, "Content-Type must be application/json");
  }

  let payload;
  try {
    payload = await request.json();
  } catch {
    throw new ApiError(400, "Invalid JSON body");
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new ApiError(400, "JSON body must be an object");
  }
  return payload;
}

function requiredText(value, field, maxLength) {
  const text = cleanText(value, maxLength);

  if (!text) {
    throw new ApiError(400, "Validation failed", { [field]: "This field is required" });
  }

  return text;
}

function cleanText(value, maxLength) {
  if (typeof value !== "string") {
    return "";
  }

  return value.trim().slice(0, maxLength);
}

function optionalUrl(value, field) {
  const text = cleanText(value, 500);

  if (!text) {
    return null;
  }

  try {
    return new URL(text).toString();
  } catch {
    throw new ApiError(400, "Validation failed", { [field]: "Invalid URL" });
  }
}

function clampNumber(value, min, max) {
  if (!Number.isFinite(value)) {
    return min;
  }

  return Math.min(max, Math.max(min, Math.trunc(value)));
}

function parseBoolean(value) {
  return value === true || value === 1 || value === "1" || value === "true";
}

function parseInteger(value, fallback) {
  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? Math.trunc(numberValue) : fallback;
}

function requireDatabase(env) {
  if (!env.DB) {
    throw new ApiError(500, "D1 binding DB is not configured");
  }
}

async function loginAdmin(request, env) {
  const password = getAdminPassword(env);
  if (!password) {
    throw new ApiError(503, "Admin password is not configured");
  }
  if (!env.ADMIN_LOGIN_RATE_LIMITER) {
    throw new ApiError(503, "Admin rate limiter is not configured", { code: "ADMIN_RATE_LIMITER_MISSING" });
  }

  const limited = await rateLimitResponse(request, env, env.ADMIN_LOGIN_RATE_LIMITER, "Too many login attempts");
  if (limited) return limited;

  const payload = await readJson(request);
  if (typeof payload.password !== "string" || !payload.password || payload.password.length > 256) {
    throw new ApiError(400, "A password is required");
  }
  if (!await verifyAdminPassword(payload.password, password)) {
    throw new ApiError(401, "Incorrect password");
  }

  const token = await createAdminSession(env.DB, password);
  return json({ token }, 201, request, env);
}

async function requireAdmin(request, env) {
  const session = await findAdminSession(env.DB, getAdminPassword(env), request.headers.get("authorization"));
  if (!session) {
    throw new ApiError(401, "Unauthorized");
  }
  return session;
}

async function rateLimitResponse(request, env, limiter, message) {
  const key = request.headers.get("CF-Connecting-IP") || "unknown";
  const { success } = await limiter.limit({ key });
  if (success) return null;

  const response = json({ error: message }, 429, request, env);
  response.headers.set("Retry-After", "60");
  return response;
}

function normalizePath(pathname) {
  if (pathname === "/") {
    return "/";
  }

  return pathname.replace(/\/+$/, "");
}

function methodNotAllowed(request, env, allow) {
  const response = json({ error: "Method not allowed" }, 405, request, env);
  response.headers.set("Allow", allow);
  return response;
}

function optionsResponse(request, env) {
  if (!isAllowedCorsRequest(request, env)) {
    return new Response(null, { status: 403 });
  }

  return new Response(null, {
    status: 204,
    headers: corsHeaders(request, env),
  });
}

function json(body, status, request, env) {
  const headers = corsHeaders(request, env);
  const pathname = new URL(request.url).pathname;
  if (pathname.startsWith("/api/admin/") || request.headers.has("authorization") || pathname.startsWith("/api/contact-messages")) {
    headers["Cache-Control"] = "no-store";
  }
  return Response.json(body, {
    status,
    headers,
  });
}

function corsHeaders(request, env) {
  const origin = request.headers.get("origin");
  const allowedOrigins = getAllowedOrigins(env);
  const headers = {
    "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
  };

  if (allowedOrigins.includes("*")) {
    headers["Access-Control-Allow-Origin"] = "*";
    return headers;
  }

  if (origin && allowedOrigins.includes(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers.Vary = "Origin";
  }

  return headers;
}

function isAllowedCorsRequest(request, env) {
  const origin = request.headers.get("origin");

  if (!origin) {
    return true;
  }

  const allowedOrigins = getAllowedOrigins(env);
  return allowedOrigins.includes("*") || allowedOrigins.includes(origin);
}

function getAllowedOrigins(env) {
  return String(env.CORS_ORIGIN || "*")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
}

class ApiError extends Error {
  constructor(status, message, details = null) {
    super(message);
    this.status = status;
    this.details = details;
  }

  toResponseBody() {
    return this.details ? { error: this.message, details: this.details } : { error: this.message };
  }
}
