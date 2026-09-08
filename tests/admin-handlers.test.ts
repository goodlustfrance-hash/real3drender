import assert from "node:assert/strict";
import test from "node:test";
import { AuthError, ForbiddenError } from "../src/lib/auth/errors.ts";
import { createListAdminUsersHandler, createUpdateAdminUserHandler } from "../src/lib/admin/admin-users-handler.ts";
import { createCreateTestimonialHandler } from "../src/lib/testimonials/testimonial-handler.ts";
import { createCreatePortfolioHandler } from "../src/lib/portfolio/portfolio-handler.ts";

const ADMIN = { userId: "admin-1", email: "admin@example.com" };
const asAdmin = async () => ADMIN;
const unauthenticated = async () => { throw new AuthError(); };
const notAdmin = async () => { throw new ForbiddenError(); };

test("GET /api/admin/users : non authentifié -> 401", async () => {
  const handler = createListAdminUsersHandler({ requireAdmin: unauthenticated, listUsers: async () => [] });
  const response = await handler();
  assert.equal(response.status, 401);
});

test("GET /api/admin/users : authentifié mais pas admin -> 403", async () => {
  const handler = createListAdminUsersHandler({ requireAdmin: notAdmin, listUsers: async () => [] });
  const response = await handler();
  assert.equal(response.status, 403);
});

test("PATCH /api/admin/users/:id : un admin ne peut jamais modifier SON PROPRE compte (anti auto-verrouillage)", async () => {
  const handler = createUpdateAdminUserHandler({ requireAdmin: asAdmin, requireSuperAdmin: asAdmin, setSuspended: async () => ({ ok: true }), setRole: async () => ({ ok: true }) });
  const response = await handler(new Request(`http://localhost/api/admin/users/${ADMIN.userId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ suspended: true }) }), { params: Promise.resolve({ id: ADMIN.userId }) });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, "SELF_ACTION_FORBIDDEN");
});

test("PATCH /api/admin/users/:id : un admin PEUT suspendre un AUTRE compte", async () => {
  let called = false;
  const handler = createUpdateAdminUserHandler({ requireAdmin: asAdmin, requireSuperAdmin: asAdmin, setSuspended: async () => { called = true; return { ok: true }; }, setRole: async () => ({ ok: true }) });
  const response = await handler(new Request("http://localhost/api/admin/users/other-user", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ suspended: true }) }), { params: Promise.resolve({ id: "other-user" }) });
  assert.equal(response.status, 200);
  assert.equal(called, true);
});

test("POST /api/admin/testimonials : non admin -> 403, rien créé", async () => {
  let created = false;
  const handler = createCreateTestimonialHandler({ requireAdmin: notAdmin, store: { create: async () => { created = true; return {} as never; } } as never });
  const response = await handler(new Request("http://localhost/api/admin/testimonials", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ quote: "x", authorName: "y" }) }));
  assert.equal(response.status, 403);
  assert.equal(created, false);
});

test("POST /api/admin/portfolio : non authentifié -> 401, rien créé", async () => {
  let created = false;
  const handler = createCreatePortfolioHandler({ requireAdmin: unauthenticated, store: { create: async () => { created = true; return {} as never; } } as never });
  const response = await handler(new Request("http://localhost/api/admin/portfolio", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: "x", category: "rendu", isDemo: true }) }));
  assert.equal(response.status, 401);
  assert.equal(created, false);
});
