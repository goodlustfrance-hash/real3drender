import assert from "node:assert/strict";
import test from "node:test";
import { withCatalogMembership } from "../src/lib/catalog/catalog-membership.ts";
import { AuthError } from "../src/lib/auth/errors.ts";

test("guest, invalid or suspended session: no catalogue data/file handler executes", async () => {
  let reads = 0;
  const get = withCatalogMembership(async () => { throw new AuthError(); }, async () => { reads++; return Response.json({ secretProduct: "private" }); });
  const response = await get();
  assert.equal(response.status, 401);
  assert.equal(reads, 0);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal((await response.json()).secretProduct, undefined);
});

test("member retains handler arguments/status and cannot populate a public cache", async () => {
  const get = withCatalogMembership(async () => ({ userId: "member" }), async (id: string) => Response.json({ id }, { status: 206, headers: { "Cache-Control": "public, max-age=86400" } }));
  const response = await get("chair");
  assert.equal(response.status, 206);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await response.json(), { id: "chair" });
});

test("unexpected auth/storage error never falls through to catalogue content", async () => {
  let reads = 0;
  const get = withCatalogMembership(async () => { throw new Error("storage unavailable"); }, async () => { reads++; return new Response(); });
  await assert.rejects(get(), /storage unavailable/);
  assert.equal(reads, 0);
});
