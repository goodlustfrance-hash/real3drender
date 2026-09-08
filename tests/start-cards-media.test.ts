import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

/** Toutes les images référencées par les cartes de démarrage des DEUX écrans concernés. */
function referencedMedia(source: string): string[] {
  return [...source.matchAll(/["']\/media\/[a-z0-9/-]+\.(?:webp|avif|jpg|png)["']/g)].map((m) => m[0].slice(1, -1));
}

// Captures WebGL basse définition de la scène de démonstration : exactes, mais illisibles comme
// visuel d'entrée — c'est précisément ce que le ticket interdit comme image marketing.
// Cette liste a été établie en OUVRANT chaque fichier, pas d'après son nom : `facade.webp` et
// `rendu-exterieur.webp` sont des captures malgré leur nom, tandis que `rendu-apres.webp` — la
// moitié « après » d'un avant/après — est un vrai rendu photoréaliste et reste utilisable.
const LOW_POLY_CAPTURES = [
  "/media/tools/plan-vers-3d.webp", "/media/tools/rendu-avant.webp",
  "/media/tools/structure.webp", "/media/tools/mobilier.webp", "/media/tools/piscine-terrasse.webp",
  "/media/tools/interieur.webp", "/media/tools/amenagement.webp", "/media/tools/materiaux.webp",
  "/media/tools/paysagisme.webp", "/media/home/real-studio-exterieur.webp",
  // Ajoutés après vérification VISUELLE fichier par fichier : malgré leurs noms, ces deux-là sont
  // eux aussi des captures de la scène de démonstration, pas des photos.
  "/media/tools/facade.webp", "/media/tools/rendu-exterieur.webp",
];

test("aucune capture low-poly ne sert de visuel aux cartes de démarrage", () => {
  for (const file of ["src/components/projects/NewProjectForm.tsx", "src/app/dashboard/page.tsx"]) {
    const used = referencedMedia(read(file));
    const offending = used.filter((media) => LOW_POLY_CAPTURES.includes(media));
    assert.deepEqual(offending, [], `${file} utilise encore ${offending.join(", ")}`);
  }
});

test("chaque image référencée par ces deux écrans existe réellement sur le disque", () => {
  for (const file of ["src/components/projects/NewProjectForm.tsx", "src/app/dashboard/page.tsx"]) {
    for (const media of referencedMedia(read(file))) {
      assert.equal(existsSync(join(ROOT, "public", media)), true, `${media} (référencé par ${file}) est introuvable`);
    }
  }
});

test("les trois cartes de /projets/nouveau montrent l'action, chacune avec un visuel distinct et un texte alternatif descriptif", () => {
  const source = read("src/components/projects/NewProjectForm.tsx");
  const choices = [...source.matchAll(/title: "([^"]+)", copy: "[^"]*", image: "([^"]+)", alt: "([^"]+)"/g)]
    .map(([, title, image, alt]) => ({ title, image, alt }));
  assert.deepEqual(choices.map((c) => c.title), ["Importer un plan", "Transformer une pièce", "Produit → Pièce"]);
  // Un visuel par carte : réutiliser la même image sur deux entrées différentes annulerait l'idée
  // même « le visuel explique l'action avant le titre ».
  assert.equal(new Set(choices.map((c) => c.image)).size, 3);
  for (const choice of choices) assert.ok(choice.alt.length > 25, `alt trop court pour « ${choice.title} » : ${choice.alt}`);
});

test("les masters de cartes sont au ratio 3:2 des cartes et restent légers", async () => {
  const sharp = (await import("sharp")).default;
  const cards = ["salon-contemporain", "produit-piece-premium", "interieur-loft", "imagine-styles"];
  for (const name of cards) {
    const path = join(ROOT, "public/media/tools", `${name}.webp`);
    const meta = await sharp(path).metadata();
    assert.equal(meta.format, "webp", `${name} n'est pas en WebP`);
    assert.deepEqual([meta.width, meta.height], [1600, 1067], `${name} n'est pas au format des cartes`);
    // Un master de carte au-delà de 400 Ko pèserait plus que la page elle-même sur mobile.
    assert.ok(statSync(path).size < 400 * 1024, `${name} pèse ${(statSync(path).size / 1024).toFixed(0)} Ko`);
  }
});

test("l'optimiseur d'images sert l'AVIF, et les sources des médias sont documentées", () => {
  assert.match(read("next.config.ts"), /formats:\s*\["image\/avif",\s*"image\/webp"\]/);
  const sources = read("MEDIA-SOURCES.md");
  for (const name of ["salon-contemporain", "produit-piece-premium", "interieur-loft", "imagine-styles"]) {
    assert.ok(sources.includes(`${name}.webp`), `${name}.webp n'est pas documenté dans MEDIA-SOURCES.md`);
  }
  // Les propositions Depositphotos existent et n'ont jamais impliqué le compte du propriétaire.
  const deposit = read("DEPOSITPHOTOS-SELECTION.md");
  assert.ok(deposit.includes("aucun mot de passe n'est stocké"));
  assert.ok(deposit.includes("aucune connexion au compte Depositphotos n'a été tentée"));
});
