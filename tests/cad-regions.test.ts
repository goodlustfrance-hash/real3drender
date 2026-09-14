// Régions d'un DWG multi-dessins SANS UNITÉ DÉCLARÉE (ticket « IMPORT DWG — ORDRE DU PIPELINE »).
//
// Un DWG converti localement (LibreDWG → DXF) n'a pas toujours son $INSUNITS : l'écart entre
// dessins ne peut plus être « 2 % de la diagonale » prise sur min/max, que trois entités perdues
// très loin gonflent au point de recoller toute la planche en un seul dessin — et l'écran
// d'import demandait alors un rôle UNIQUE pour le fichier entier, bloqué sur « autre document ».
// Ces tests tiennent la chaîne corrigée : découpage spatial robuste, titres chinois, bandes de
// titres soudées, même-titre-même-niveau jamais deux étages, mono-dessin sûr débloqué.
//
// Aucun appel réseau, aucun appel IA : tout est géométrie synthétique et textes écrits.
import assert from "node:assert/strict";
import test from "node:test";
import { detectCADViews, roleFromTitle } from "../src/lib/cad/cad-views.ts";
import { createCanonicalDocument, type CanonicalCADDocument } from "../src/lib/cad/canonical-cad.ts";

/** Un dessin rectangulaire de bâtiment (`w × h` en unités du fichier) posé en (`x`, `y`), avec ses
 *  murs sur un calque nommé et son titre écrit SOUS lui — au-delà d'une bande de cotes, comme sur
 *  une vraie planche. */
interface Drawing { x: number; y: number; w: number; h: number; title: string; layer?: string }
const planche = (drawings: Drawing[], strays: Array<{ x: number; y: number }> = []): CanonicalCADDocument => {
  const lines: Array<{ id: string; layer: string; start: { x: number; y: number }; end: { x: number; y: number } }> = [];
  const texts: Array<{ id: string; layer: string; position: { x: number; y: number }; value: string; height: number }> = [];
  let counter = 0;
  for (const drawing of drawings) {
    const layer = drawing.layer ?? "WALL";
    const corners = [[0, 0], [drawing.w, 0], [drawing.w, drawing.h], [0, drawing.h]];
    for (let index = 0; index < 4; index += 1) {
      const [ax, ay] = corners[index], [bx, by] = corners[(index + 1) % 4];
      lines.push({ id: `l${counter += 1}`, layer, start: { x: drawing.x + ax, y: drawing.y + ay }, end: { x: drawing.x + bx, y: drawing.y + by } });
    }
    // Quelques cloisons intérieures : un vrai dessin ne se réduit pas à son contour.
    lines.push({ id: `l${counter += 1}`, layer, start: { x: drawing.x + drawing.w / 2, y: drawing.y }, end: { x: drawing.x + drawing.w / 2, y: drawing.y + drawing.h } });
    lines.push({ id: `l${counter += 1}`, layer, start: { x: drawing.x, y: drawing.y + drawing.h / 2 }, end: { x: drawing.x + drawing.w / 2, y: drawing.y + drawing.h / 2 } });
    // Le titre : écrit SOUS le dessin, à trois quarts de sa taille — de l'autre côté de la bande
    // de cotes, assez loin pour se détacher en un groupe spatial à part.
    texts.push({ id: `t${counter += 1}`, layer: "TEXT", position: { x: drawing.x + drawing.w / 2, y: drawing.y - drawing.w * 0.6 }, value: drawing.title, height: drawing.w / 20 });
  }
  for (const stray of strays) lines.push({ id: `l${counter += 1}`, layer: "WALL", start: stray, end: { x: stray.x + 10, y: stray.y + 10 } });
  return createCanonicalDocument({ sourceFormat: "dwg", producedBy: "dwg-local", units: "unknown", lines, texts });
};

test("les titres chinois portent les mêmes rôles que les autres langues", () => {
  assert.deepEqual(roleFromTitle("首层平面图"), { role: "floor_plan", level: 0, confidence: 0.9 });
  assert.deepEqual(roleFromTitle("二层平面图"), { role: "floor_plan", level: 1, confidence: 0.9 });
  assert.deepEqual(roleFromTitle("三层平面图"), { role: "floor_plan", level: 2, confidence: 0.9 });
  assert.deepEqual(roleFromTitle("屋面层平面图"), { role: "roof_plan", level: "roof", confidence: 0.88 });
  assert.deepEqual(roleFromTitle("~ 立面图"), { role: "elevation", level: null, confidence: 0.9 });
  assert.deepEqual(roleFromTitle("I~I剖面图"), { role: "section", level: null, confidence: 0.9 });
  assert.deepEqual(roleFromTitle("预埋件做法"), { role: "detail", level: null, confidence: 0.7 });
  assert.deepEqual(roleFromTitle("餐厅"), null, "un nom de pièce n'est pas un titre de dessin");
});

test("sans unité ni titre latin : trois dessins séparés restent trois régions, malgré des entités perdues très loin", () => {
  // Trois dessins de 20 000 unités posés à 50 000 d'écart — et DEUX traits perdus à des
  // dizaines de millions d'unités, qui gonflent min/max au point de valoir la largeur d'un
  // quartier. C'est le défaut réel : l'écart relatif pris sur l'emprise TOTALE recollait tout.
  const document = planche([
    { x: 0, y: 0, w: 20000, h: 16000, title: "首层平面图" },
    { x: 90000, y: 0, w: 20000, h: 16000, title: "二层平面图" },
    { x: 0, y: 60000, w: 24000, h: 8000, title: "~ 立面图" },
  ], [{ x: 40_000_000, y: 9_000_000 }, { x: -8_000_000, y: -30_000_000 }]);
  const views = detectCADViews(document);
  assert.equal(views.length, 3, JSON.stringify(views.map((view) => [view.name, view.bounds])));
  const byName = new Map(views.map((view) => [view.name, view] as const));
  assert.equal(byName.get("首层平面图")?.role, "floor_plan");
  assert.equal(byName.get("首层平面图")?.level, 0);
  assert.equal(byName.get("二层平面图")?.level, 1);
  assert.equal(byName.get("~ 立面图")?.role, "elevation");
  // Aucune vue n'est un doublon : trois dessins distincts, trois rôles distincts.
  assert.ok(views.every((view) => view.duplicateOf === undefined));
});

test("deux régions portant le MÊME titre de niveau ne deviennent jamais deux étages identiques", () => {
  // Le rez-de-chaussée et un morceau détaché de sa terrasse, tous deux sous « 首层平面图 » :
  // c'est une copie ou un fragment, jamais un second niveau 0.
  const document = planche([
    { x: 0, y: 0, w: 20000, h: 16000, title: "首层平面图" },
    { x: 0, y: 60000, w: 8000, h: 6000, title: "首层平面图" },
    { x: 90000, y: 0, w: 20000, h: 16000, title: "二层平面图" },
  ]);
  const views = detectCADViews(document);
  const grounds = views.filter((view) => view.level === 0);
  assert.equal(grounds.length, 2, "les deux régions existent, visibles et corrigeables");
  assert.equal(grounds.filter((view) => view.duplicateOf === undefined).length, 1, "une seule est l'originale");
  const copy = grounds.find((view) => view.duplicateOf !== undefined);
  assert.ok(copy, "l'autre désigne l'originale");
  assert.match(copy!.reason, /Même titre/);
});

test("un seul dessin au rôle sûr, dans un fichier sans indice de nom : une vue, un niveau", () => {
  const document = planche([{ x: 0, y: 0, w: 12000, h: 9000, title: "GROUND FLOOR PLAN" }]);
  const views = detectCADViews(document);
  assert.equal(views.length, 1);
  assert.equal(views[0].role, "floor_plan");
  assert.equal(views[0].level, 0);
  assert.ok(views[0].confidence >= 0.85, "rôle suffisamment sûr pour continuer sans confirmation");
});

test("une flèche du nord perdue entre les dessins ne devient pas une région", () => {
  // Huit petits traits à l'écart : une flèche du nord, pas un dessin de bâtiment.
  const document = planche([
    { x: 0, y: 0, w: 20000, h: 16000, title: "首层平面图" },
    { x: 90000, y: 0, w: 20000, h: 16000, title: "二层平面图" },
  ]);
  for (let index = 0; index < 8; index += 1) {
    document.lines.push({ id: `north-${index}`, layer: "WALL", start: { x: 45000 + index * 40, y: 3000 }, end: { x: 45080 + index * 40, y: 3080 } });
  }
  const views = detectCADViews(document);
  assert.equal(views.length, 2, JSON.stringify(views.map((view) => view.name)));
});
