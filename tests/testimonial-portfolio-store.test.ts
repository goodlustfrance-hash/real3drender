import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFileTestimonialStore, TestimonialValidationError } from "../src/lib/testimonials/testimonial-store.ts";
import { toPublicTestimonial } from "../src/lib/testimonials/testimonial-types.ts";
import { createFilePortfolioStore, PortfolioValidationError } from "../src/lib/portfolio/portfolio-store.ts";
import { toPublicPortfolioItem } from "../src/lib/portfolio/portfolio-types.ts";

async function freshTestimonials() { return createFileTestimonialStore(await mkdtemp(join(tmpdir(), "testimonials-"))); }
async function freshPortfolio() { return createFilePortfolioStore(await mkdtemp(join(tmpdir(), "portfolio-"))); }

test("Testimonial : create() démarre TOUJOURS non approuvé, jamais public par défaut", async () => {
  const store = await freshTestimonials();
  const item = await store.create({ quote: "Très bien", authorName: "X" });
  assert.equal(item.approved, false);
  assert.deepEqual(await store.listApproved(), []);
});

test("Testimonial : listApproved() ne renvoie JAMAIS un témoignage non approuvé, même après plusieurs créations", async () => {
  const store = await freshTestimonials();
  const a = await store.create({ quote: "A", authorName: "A" });
  await store.create({ quote: "B", authorName: "B" });
  await store.update(a.id, { approved: true });
  const approved = await store.listApproved();
  assert.equal(approved.length, 1);
  assert.equal(approved[0].id, a.id);
});

test("Testimonial : toPublicTestimonial() ne renvoie jamais le champ `approved`", async () => {
  const store = await freshTestimonials();
  const item = await store.create({ quote: "A", authorName: "A" });
  const view = toPublicTestimonial(item) as unknown as Record<string, unknown>;
  assert.equal(view.approved, undefined);
});

test("Testimonial : image dont la signature ne correspond pas au type déclaré -> refusée", async () => {
  const store = await freshTestimonials();
  const item = await store.create({ quote: "A", authorName: "A" });
  await assert.rejects(() => store.saveImageFile(item.id, { mimeType: "image/png", bytes: new Uint8Array([1, 2, 3, 4]) }), TestimonialValidationError);
});

test("Portfolio : create() démarre TOUJOURS non publié, sans média", async () => {
  const store = await freshPortfolio();
  const item = await store.create({ title: "Salon", category: "interieur", isDemo: true });
  assert.equal(item.published, false);
  assert.equal(item.mediaFile, "");
});

test("Portfolio : impossible de publier sans média réellement téléversé (garde-fou métier)", async () => {
  const store = await freshPortfolio();
  const item = await store.create({ title: "Salon", category: "interieur", isDemo: true });
  await assert.rejects(() => store.update(item.id, { published: true }), PortfolioValidationError);
});

test("Portfolio : listPublished() ne renvoie JAMAIS un élément non publié ou sans média", async () => {
  const store = await freshPortfolio();
  const withMedia = await store.create({ title: "Avec média", category: "rendu", isDemo: true });
  await store.saveMediaFile(withMedia.id, "media", { mimeType: "image/png", bytes: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0]) });
  await store.update(withMedia.id, { published: true });
  await store.create({ title: "Sans média", category: "rendu", isDemo: true });
  const published = await store.listPublished();
  assert.equal(published.length, 1);
  assert.equal(published[0].id, withMedia.id);
});

test("Portfolio : toPublicPortfolioItem() ne renvoie jamais le champ `published`", async () => {
  const store = await freshPortfolio();
  const item = await store.create({ title: "X", category: "rendu", isDemo: true });
  const view = toPublicPortfolioItem(item) as unknown as Record<string, unknown>;
  assert.equal(view.published, undefined);
});

test("Portfolio : les anciens libellés sont actualisés sans modifier les données ni les projets clients", async () => {
  const store = await freshPortfolio();
  const item = await store.create({ title: "Villa & architecture — Démo", description: "La villa de démonstration.", category: "architecture", isDemo: true });
  const view = toPublicPortfolioItem(item);
  assert.equal(view.title, "Villa & architecture");
  assert.equal(view.description, "La villa d'exemple.");
  assert.equal(view.isDemo, true);
  assert.equal(item.title, "Villa & architecture — Démo");
  assert.equal(item.description, "La villa de démonstration.");
  const clientView = toPublicPortfolioItem({ ...item, isDemo: false });
  assert.equal(clientView.title, item.title);
  assert.equal(clientView.description, item.description);
});

test("Portfolio : vidéo dont la signature ne correspond pas au type déclaré -> refusée (jamais accepté sur la seule extension)", async () => {
  const store = await freshPortfolio();
  const item = await store.create({ title: "Vidéo", category: "video", isDemo: true });
  await assert.rejects(() => store.saveMediaFile(item.id, "media", { mimeType: "video/mp4", bytes: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]) }), PortfolioValidationError);
});
