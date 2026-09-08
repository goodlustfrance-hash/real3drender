import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { TOOL_CATALOG, toolsByFamily } from "../src/lib/workspace/tool-catalog.ts";

const ROOT = join(import.meta.dirname, "..");
const publicPath = (ref: string) => join(ROOT, "public", ref);

test("les 4 outils vidéo ont un aperçu vidéo réel, avec son poster, et plus une simple icône", () => {
  const expected = ["video-interior", "video-orbit", "video-travelling", "video-from-image"];
  for (const id of expected) {
    const tool = TOOL_CATALOG.find((entry) => entry.id === id);
    assert.ok(tool, `outil ${id} introuvable`);
    assert.ok(tool.videoPreview, `${id} n'a pas d'aperçu vidéo`);
    assert.ok(existsSync(publicPath(tool.videoPreview.src)), `${tool.videoPreview.src} manquant`);
    assert.ok(existsSync(publicPath(tool.videoPreview.poster)), `${tool.videoPreview.poster} manquant`);
  }
  // Chaque mouvement a SA vidéo : réutiliser le même fichier reviendrait à ne rien expliquer.
  const sources = expected.map((id) => TOOL_CATALOG.find((entry) => entry.id === id)!.videoPreview!.src);
  assert.equal(new Set(sources).size, 4);
});

test("les vidéos d'aperçu restent légères et démarrent sans télécharger tout le fichier", () => {
  for (const tool of TOOL_CATALOG.filter((entry) => entry.videoPreview)) {
    const path = publicPath(tool.videoPreview!.src);
    const size = statSync(path).size;
    // Une vignette au-delà de 2,5 Mo coûterait plus cher que la page entière sur mobile.
    assert.ok(size < 2.5 * 1024 * 1024, `${tool.videoPreview!.src} pèse ${(size / 1024 / 1024).toFixed(2)} Mo`);
    // `moov` avant `mdat` (faststart) : sans cela le lecteur doit tout charger avant la 1re image.
    const head = readFileSync(path).subarray(0, 8192).toString("latin1");
    const moov = head.indexOf("moov");
    const mdat = head.indexOf("mdat");
    assert.ok(moov !== -1 && (mdat === -1 || moov < mdat), `${tool.videoPreview!.src} n'est pas en faststart`);
  }
});

test("aucun visuel n'est réutilisé abusivement : le canapé sombre ne sert plus qu'à l'outil qu'il documente", () => {
  const BLACK_SOFA = "/media/home/real-photo-studio-result.webp";
  const users = TOOL_CATALOG.filter((tool) => tool.preview === BLACK_SOFA).map((tool) => tool.id);
  // C'est une VRAIE sortie Photo Studio : elle reste légitime sur « Redesign complet », et nulle part ailleurs.
  assert.deepEqual(users, ["photo-redesign"]);
});

test("chaque outil Photo Studio a un visuel distinct qui montre le sujet de son action", () => {
  const photo = toolsByFamily("Photo");
  assert.ok(photo.length >= 7, `${photo.length} outils Photo`);
  const previews = photo.map((tool) => tool.preview);
  assert.ok(previews.every((preview) => typeof preview === "string"), "un outil Photo n'a pas d'aperçu");
  assert.equal(new Set(previews).size, previews.length, `visuels répétés : ${previews.join(", ")}`);
  // Le fichier retenu porte le sujet de l'action dans son nom ET existe réellement.
  const expected: Record<string, string> = {
    "photo-add-furniture": "photo-piece-vide", "photo-replace": "photo-meuble-hero",
    "photo-remove": "photo-objet-a-retirer", "photo-floor": "photo-sol",
    "photo-walls": "photo-murs", "photo-decor": "photo-decoration",
  };
  for (const [id, name] of Object.entries(expected)) {
    const tool = photo.find((entry) => entry.id === id)!;
    assert.match(tool.preview!, new RegExp(`${name}\\.webp$`), `${id} : ${tool.preview}`);
    assert.ok(existsSync(publicPath(tool.preview!)), `${tool.preview} manquant`);
  }
});

test("aucune capture low-poly ne sert d'aperçu dans le catalogue d'outils", () => {
  // Liste établie en OUVRANT chaque fichier (voir MEDIA-SOURCES.md, « piège de nommage ») :
  // plusieurs portent un nom de photo mais sont des captures de la scène de démonstration.
  const LOW_POLY = ["plan-vers-3d.webp", "rendu-avant.webp", "piscine-terrasse.webp", "facade.webp", "rendu-exterieur.webp", "real-studio-exterieur.webp"];
  const offending = TOOL_CATALOG.filter((tool) => tool.preview && LOW_POLY.some((name) => tool.preview!.endsWith(name)));
  assert.deepEqual(offending.map((tool) => `${tool.id}:${tool.preview}`), []);
});
