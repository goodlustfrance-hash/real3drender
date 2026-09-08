// Ticket « FINITION ADMIN & VITRINE » — 8 tests ciblés, un par exigence vérifiable sans navigateur
// (le reste — animation, mobile 390, débordements — est vérifié en production au navigateur).
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, copyFile, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createUpdateAdminUserHandler } from "../src/lib/admin/admin-users-handler.ts";
import { createFileMediaLibraryStore } from "../src/lib/media/media-library-store.ts";
import { createLocalMediaStorage } from "../src/lib/media/media-storage.ts";
import { createFilePortfolioStore } from "../src/lib/portfolio/portfolio-store.ts";
import { toPublicPortfolioItem } from "../src/lib/portfolio/portfolio-types.ts";
import { createFileTestimonialStore } from "../src/lib/testimonials/testimonial-store.ts";
import { toPublicTestimonial, sanitizeRating } from "../src/lib/testimonials/testimonial-types.ts";
import { probeImageDimensions, probeMp4DurationSeconds, formatDuration } from "../src/lib/media/media-probe.ts";
import { ForbiddenError } from "../src/lib/auth/errors.ts";

const ROOT = "/var/www/real3drender";
const SUPER = { userId: "super-1", email: "super@real3drender.test" };
/** Emplacement RÉEL du dépôt, référencé par plusieurs pages : c'est exactement le cas que le
 *  point 6 protège (« ne jamais produire d'image cassée silencieusement »). */
const USED_KEY = "media/home/showcase-living.webp";

async function makeMediaStore() {
  const base = await mkdtemp(join(tmpdir(), "r3d-media-"));
  const publicDir = join(base, "public");
  await mkdir(join(publicDir, "media", "home"), { recursive: true });
  await copyFile(join(ROOT, "public", USED_KEY), join(publicDir, USED_KEY));
  const storage = createLocalMediaStorage({ root: join(base, "data", "media") });
  return { base, publicDir, storage, store: createFileMediaLibraryStore({ publicDir, dataDir: join(base, "data"), storage }) };
}
function pngBytes(): Uint8Array {
  // PNG 2×3 minimal, réellement décodable : signature + IHDR renseigné (largeur 2, hauteur 3).
  const png = new Uint8Array(33);
  png.set([137, 80, 78, 71, 13, 10, 26, 10], 0);
  png.set([0, 0, 0, 13], 8);
  png.set([73, 72, 68, 82], 12);
  png.set([0, 0, 0, 2], 16);
  png.set([0, 0, 0, 3], 20);
  return png;
}

// --- 1 ---------------------------------------------------------------------------------------
test("droits admin : le bouton n'accorde que « admin », jamais super_admin, et seul un super administrateur peut agir", async () => {
  const granted: (string | null)[] = [];
  const deps = {
    requireAdmin: async () => SUPER,
    requireSuperAdmin: async () => SUPER,
    setSuspended: async () => ({ ok: true } as const),
    setRole: async (_id: string, role: "admin" | "super_admin" | null) => { granted.push(role); return { ok: true } as const; },
  };
  const patch = (body: unknown) => createUpdateAdminUserHandler(deps)(
    new Request("http://localhost/api/admin/users/u2", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    { params: Promise.resolve({ id: "u2" }) });

  const ok = await patch({ role: "admin" });
  assert.equal(ok.status, 200);
  assert.deepEqual(granted, ["admin"]);

  const refused = await patch({ role: "super_admin" });
  assert.equal(refused.status, 400);
  assert.equal((await refused.json()).code, "SUPER_ADMIN_NOT_GRANTABLE");
  assert.deepEqual(granted, ["admin"], "aucune écriture de rôle ne doit avoir eu lieu");

  // Un administrateur simple : la lecture lui reste ouverte, l'écriture sur un compte non.
  const asAdminOnly = createUpdateAdminUserHandler({ ...deps, requireSuperAdmin: async () => { throw new ForbiddenError(); } });
  const forbidden = await asAdminOnly(new Request("http://localhost/api/admin/users/u2", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ role: "admin" }) }), { params: Promise.resolve({ id: "u2" }) });
  assert.equal(forbidden.status, 403);
  assert.deepEqual(granted, ["admin"]);
});

// --- 2 ---------------------------------------------------------------------------------------
test("médiathèque : une image ajoutée n'est visible nulle part, puis devient visible dans l'usage réel de l'emplacement choisi", async () => {
  const { store, publicDir, base } = await makeMediaStore();
  const added = await store.upload({ filename: "canape.png", mimeType: "image/png", bytes: pngBytes() });
  assert.equal(added.origin, "admin");
  assert.deepEqual(added.usages, [], "un média ajouté ne s'auto-publie jamais");
  assert.equal(added.title, "canape");

  const target = await store.get(USED_KEY);
  assert.ok(target && target.usages.length > 0, "l'emplacement de test doit être réellement référencé dans le code");

  const updated = await store.assign(added.id, USED_KEY);
  // Le fichier public porte maintenant les octets ajoutés : tout ce qui référence ce chemin suit.
  assert.deepEqual(new Uint8Array(await readFile(join(publicDir, USED_KEY))), pngBytes());
  assert.equal(updated.legacyPath, USED_KEY);

  const source = await store.get(added.id);
  assert.ok(source);
  assert.equal(source.usages.length, 1);
  assert.match(source.usages[0], /Remplace media\/home\/showcase-living\.webp/);
  assert.match(source.usages[0], new RegExp(target.usages[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), "l'usage annoncé est celui réellement lu dans le code");
  await rm(base, { recursive: true, force: true });
});

// --- 3 ---------------------------------------------------------------------------------------
test("remplacement : aucune image cassée, version précédente sauvegardée, provenance conservée, restauration possible", async () => {
  const { store, publicDir, base } = await makeMediaStore();
  const before = await store.get(USED_KEY);
  assert.ok(before?.provenance, "le média livré doit porter la provenance lue dans MEDIA-SOURCES.md");
  const originalBytes = await readFile(join(publicDir, USED_KEY));

  const replaced = await store.replace(USED_KEY, { filename: "neuf.png", mimeType: "image/png", bytes: pngBytes() });
  // Le fichier existe toujours à la même adresse — jamais de 404 pour les pages qui l'affichent.
  assert.deepEqual(new Uint8Array(await readFile(join(publicDir, USED_KEY))), pngBytes());
  assert.equal(replaced.provenance?.note, "Fourni par Real3DRender / Super Admin");
  assert.equal(replaced.history?.[0]?.provenance?.note, before.provenance!.note, "la provenance d'origine n'est jamais perdue");
  assert.deepEqual(replaced.usages, before.usages, "les usages ne changent pas : c'est le même emplacement");

  const restored = await store.restore(USED_KEY);
  assert.deepEqual(await readFile(join(publicDir, USED_KEY)), originalBytes, "la version d'origine revient à l'octet près");
  assert.equal(restored.provenance?.note, before.provenance!.note);
  await rm(base, { recursive: true, force: true });
});

// --- 4 ---------------------------------------------------------------------------------------
test("médiathèque : suppression refusée tant qu'un média est utilisé, autorisée quand il ne l'est pas", async () => {
  const { store, base } = await makeMediaStore();
  // Média livré avec l'application et référencé : refus, avec la raison affichée à l'admin.
  const shipped = await store.get(USED_KEY);
  assert.equal(shipped?.deletable, false);
  assert.match(shipped!.deleteBlockedReason!, /livré avec l'application/);
  await assert.rejects(() => store.remove(USED_KEY), /MEDIA_IN_USE|Média livré/);

  const added = await store.upload({ filename: "libre.png", mimeType: "image/png", bytes: pngBytes() });
  assert.equal(added.deletable, true);
  await store.assign(added.id, USED_KEY);
  const nowUsed = await store.get(added.id);
  assert.equal(nowUsed?.deletable, false, "affecté à un emplacement, il n'est plus supprimable");
  await assert.rejects(() => store.remove(added.id));

  await store.restore(USED_KEY);
  const freed = await store.get(added.id);
  assert.equal(freed?.deletable, true);
  await store.remove(added.id);
  assert.equal(await store.get(added.id), null);
  await rm(base, { recursive: true, force: true });
});

// --- 5 ---------------------------------------------------------------------------------------
test("portfolio : galerie multi-médias réellement stockée, servie et exposée publiquement", async () => {
  const dir = await mkdtemp(join(tmpdir(), "r3d-portfolio-"));
  const store = createFilePortfolioStore(dir);
  const item = await store.create({ title: "Villa Aurore", category: "architecture", isDemo: true });
  await store.saveMediaFile(item.id, "media", { mimeType: "image/png", bytes: pngBytes() });
  await store.addGalleryFile(item.id, { mimeType: "image/png", bytes: pngBytes() });
  const withVideo = await store.addGalleryFile(item.id, { mimeType: "video/mp4", bytes: new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 105, 115, 111, 109, 0, 0, 0, 1]) });

  assert.equal(withVideo.gallery?.length, 2);
  assert.deepEqual(withVideo.gallery?.map((media) => media.type), ["image", "video"]);
  assert.ok(await store.readMediaFile(item.id, "g0"), "la vue 1 est servie");
  assert.ok(await store.readMediaFile(item.id, "g1"), "la vue 2 est servie");
  assert.equal(await store.readMediaFile(item.id, "g9"), null, "une position inexistante ne sert rien");
  assert.equal(await store.readMediaFile(item.id, "../item"), null, "aucune remontée de chemin");

  // La vitrine reçoit bien la galerie : c'est ce qui alimente la lightbox multi-médias.
  const published = await store.update(item.id, { published: true, title: "Villa Aurore — 2026" });
  const publicView = toPublicPortfolioItem(published);
  assert.equal(publicView.title, "Villa Aurore — 2026");
  assert.equal(publicView.gallery?.length, 2);
  assert.equal("published" in publicView, false);
  assert.equal((await store.listPublished()).length, 1, "la modification est immédiatement publique");

  const pruned = await store.removeGalleryFile(item.id, 0);
  assert.equal(pruned.gallery?.length, 1);
  assert.equal(pruned.mediaFile, published.mediaFile, "retirer une vue ne touche jamais la couverture");
  await rm(dir, { recursive: true, force: true });
});

// --- 6 ---------------------------------------------------------------------------------------
test("témoignages : note 1→5 réellement persistée, jamais inventée, et seuls les approuvés sont publics", async () => {
  const dir = await mkdtemp(join(tmpdir(), "r3d-testimonial-"));
  const store = createFileTestimonialStore(dir);

  const rated = await store.create({ quote: "Gain de temps réel.", authorName: "Studio Nord", role: "Architecte", company: "Nord", rating: 5 });
  assert.equal(rated.rating, 5);
  assert.equal(rated.approved, false, "jamais public sans approbation explicite");

  const unrated = await store.create({ quote: "Sans note.", authorName: "Sans Note" });
  assert.equal(unrated.rating, undefined, "aucune note par défaut n'est inventée");
  // Valeurs refusées : hors bornes, non entières, non numériques.
  assert.equal(sanitizeRating(0), undefined);
  assert.equal(sanitizeRating(6), undefined);
  assert.equal(sanitizeRating(4.5), undefined);
  assert.equal(sanitizeRating("5"), undefined);

  assert.equal((await store.listApproved()).length, 0);
  const approved = await store.update(rated.id, { approved: true });
  assert.equal(approved.rating, 5, "l'approbation ne perd pas la note");
  const publicList = await store.listApproved();
  assert.equal(publicList.length, 1);
  assert.equal(toPublicTestimonial(publicList[0]).rating, 5, "la homepage reçoit la note réelle");

  assert.equal((await store.update(rated.id, { rating: 3 })).rating, 3);
  assert.equal((await store.update(rated.id, { rating: null })).rating, undefined, "une note peut être retirée");
  await rm(dir, { recursive: true, force: true });
});

// --- 7 ---------------------------------------------------------------------------------------
test("médiathèque : dimensions et durée LUES dans les fichiers réels du dépôt, absentes quand illisibles", async () => {
  const webp = await readFile(join(ROOT, "public/media/home/showcase-living.webp"));
  const webpSize = probeImageDimensions(new Uint8Array(webp));
  assert.ok(webpSize && webpSize.width > 100 && webpSize.height > 100, `WEBP mesuré : ${JSON.stringify(webpSize)}`);

  const png = await readFile(join(ROOT, "public/brand/real3drender-logo-v3-transparent.png")).catch(() => null);
  if (png) {
    const size = probeImageDimensions(new Uint8Array(png));
    assert.ok(size && size.width > 0 && size.height > 0);
  }
  assert.deepEqual(probeImageDimensions(pngBytes()), { width: 2, height: 3 });

  const mp4 = await readFile(join(ROOT, "public/media/home/hero-interior.mp4"));
  const duration = probeMp4DurationSeconds(new Uint8Array(mp4.subarray(0, 512 * 1024)));
  assert.ok(duration && duration > 1, `durée MP4 mesurée : ${duration}`);
  assert.match(formatDuration(duration)!, /s$/);

  // Rien à mesurer : rien n'est affiché, jamais un 0 ni une estimation.
  assert.equal(probeImageDimensions(new Uint8Array([1, 2, 3])), null);
  assert.equal(probeMp4DurationSeconds(new Uint8Array([1, 2, 3])), null);
  assert.equal(formatDuration(null), null);
});

// --- 8 ---------------------------------------------------------------------------------------
test("navigation retour : destination interne déterministe sur chaque page secondaire, jamais history.back()", () => {
  const pages = ["utilisateurs", "projets", "catalogue", "mediatheque", "portfolio", "testimonials", "providers", "usage-ia", "credits", "systeme"];
  for (const page of pages) {
    const source = readFileSync(join(ROOT, `src/app/admin/${page}/page.tsx`), "utf8");
    assert.match(source, /<BackLink href="\/admin"/, `/admin/${page} n'a pas de retour explicite`);
  }
  // Le commentaire du composant EXPLIQUE pourquoi history.back() est écarté : on n'analyse donc
  // que le code, commentaires retirés.
  const backLink = readFileSync(join(ROOT, "src/components/ui/BackLink.tsx"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*/g, "");
  assert.match(backLink, /next\/link/);
  assert.doesNotMatch(backLink, /history\.back|router\.back/, "un retour ne doit jamais pouvoir sortir de Real3DRender");

  // Le carrousel respecte réellement prefers-reduced-motion et ne double jamais le contenu lu.
  const marquee = readFileSync(join(ROOT, "src/components/marketing/TestimonialsCarousel.tsx"), "utf8");
  assert.match(marquee, /prefers-reduced-motion: reduce/);
  assert.match(marquee, /if \(!track \|\| reduced \|\| !loops\) return;/, "aucune animation sous reduced-motion");
  assert.match(marquee, /aria-hidden=\{duplicate/, "le doublon technique reste invisible aux lecteurs d'écran");
});
