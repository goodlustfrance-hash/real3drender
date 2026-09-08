// Ticket « PLAN DE MASSE : REMPLACER LES BOULES VERTES PAR DE LA VRAIE VÉGÉTATION 3D ».
//
// Les 16 zones ci-dessous sont celles RÉELLEMENT extraites de la page 6 du dossier Villa Mimoun
// (11 symboles d'arbre, 5 zones plantées), avec leurs coordonnées et leurs envergures exactes. Ce
// ticket ne change que l'habillage : ce que ces tests tiennent, c'est que l'habillage ne déplace
// rien, n'invente aucune espèce, ne pointe aucun modèle absent, et donne la même scène à chaque
// ouverture du Studio.
import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { GENERIC_VEGETATION_NOTE, PALM_LABEL, planSiteVegetation, resolveVegetationAssets, SITE_UNDERSTORY_ASSET_IDS } from "../src/lib/3d/site-vegetation.ts";
import { PALM_VARIANTS } from "../src/lib/3d/palm-geometry.ts";
import { demoFurnitureCatalog } from "../src/lib/3d/furniture-catalog.ts";
import type { Coordinate, SiteLandscapeZone, SitePlan } from "../src/types/index.ts";

const TREES: Array<[string, number, number, number]> = [
  ["site-green-2", 36.04, 36.55, 4.55], ["site-green-3", 46.54, 45.48, 4.9], ["site-green-4", 2.79, 8.55, 4.55],
  ["site-green-5", 2.79, 16.61, 4.55], ["site-green-7", 46.54, 37.6, 4.55], ["site-green-8", 46.54, 27.11, 4.55],
  ["site-green-9", 17.84, 46.7, 4.55], ["site-green-10", 37.44, 46.35, 4.55], ["site-green-11", 26.24, 46.7, 4.55],
  ["site-green-12", 2.79, 26.05, 4.55], ["site-green-13", 2.79, 36.38, 4.9],
];
// Contours réels des 5 massifs (emprises 2,45×4,20 · 2,45×4,20 · 8,75×8,40 · 2,45×2,45 · 1,05×2,10).
const BEDS: Array<[string, number, number, number, number]> = [
  ["site-green-0", 8.05, 12.6, 2.45, 4.2], ["site-green-1", 8.05, 20.65, 2.45, 4.2],
  ["site-green-6", 20.3, 30.1, 8.75, 8.4], ["site-green-14", 40.6, 12.6, 2.45, 2.45],
  ["site-green-15", 12.25, 5.25, 1.05, 2.1],
];
const rectangle = (x: number, y: number, width: number, height: number): Coordinate[] =>
  [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }];

const landscape: SiteLandscapeZone[] = [
  ...TREES.map(([id, x, y, spread]) => ({ id, kind: "tree" as const, polygon: rectangle(x - spread / 2, y - spread / 2, spread, spread), position: { x, y }, spread, confidence: 0.8 })),
  ...BEDS.map(([id, x, y, width, height]) => ({ id, kind: "planting" as const, polygon: rectangle(x, y, width, height), position: { x: x + width / 2, y: y + height / 2 }, spread: Math.max(width, height), confidence: 0.8 })),
];
const site = {
  documentId: "doc-maconnerie", documentName: "Maçonnerie", page: 6,
  metresPerPoint: 0.03345498783454987, scaleMatches: 193, nominalMetresPerPoint: 0.0352778, nominalDeviation: 0.052,
  registration: { matchRatio: 0.928, margin: 0.239, offsetX: -5.082, offsetY: -0.02, orientation: "identity" as const },
  // La villa est cotée +20 cm au-dessus du terrain : le sol du jardin est donc à −0,20 m.
  datumOffset: 0.2,
  pools: [], surfaces: [], landscape, pergolas: [], refused: [],
} as unknown as SitePlan;

const inside = (point: Coordinate, polygon: Coordinate[]): boolean => {
  let hit = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const a = polygon[i], b = polygon[j];
    if ((a.y > point.y) !== (b.y > point.y) && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
};

test("les 11 arbres gardent leur position, leur nombre et l'altitude du terrain", () => {
  const vegetation = planSiteVegetation(site, "m");
  assert.equal(vegetation.trees.length, 11, "un symbole du plan = un arbre, ni plus ni moins");
  for (const [id, x, y] of TREES) {
    const placement = vegetation.trees.find((tree) => tree.zoneId === id);
    assert.ok(placement, `arbre manquant pour ${id}`);
    // Égalité STRICTE : pas de tolérance, la coordonnée est recopiée, jamais recalculée.
    assert.equal(placement.position.x, x);
    assert.equal(placement.position.y, y);
    // Le sol du jardin, pas le zéro du bâtiment : à 0 l'arbre flotterait 20 cm au-dessus de la
    // plage de piscine et du stationnement, tous deux posés à −0,20 m.
    assert.equal(placement.elevationZ, -0.2);
  }
  assert.equal(vegetation.groundElevationZ, -0.2);
  // L'envergure dessinée commande la taille de l'arbre : un symbole plus large donne un sujet plus
  // grand, et la hauteur reste celle d'un arbre de jardin, pas d'un mât. Cette loi est celle
  // d'avant le passage au palmier construit : la silhouette a changé, pas le gabarit.
  const wide = vegetation.trees.find((tree) => tree.zoneId === "site-green-3")!;
  const narrow = vegetation.trees.find((tree) => tree.zoneId === "site-green-4")!;
  assert.ok(Math.abs(wide.height - 4.9 * 1.5) < 4.9 * 1.5 * 0.1, "la hauteur doit suivre la cote dessinée à 10 % près (jeu de variation)");
  assert.ok(Math.abs(narrow.height - 4.55 * 1.5) < 4.55 * 1.5 * 0.1);
  // La villa fait environ 8 m au faîtage : un arbre de 11 m au tronc filiforme, c'est le modèle
  // étiré jusqu'à ce que sa couronne colle au cercle — pas un arbre.
  for (const tree of vegetation.trees) assert.ok(tree.height <= 9, `arbre de ${tree.height.toFixed(1)} m`);
});

test("deux ouvertures du Studio donnent exactement la même végétation", () => {
  assert.deepEqual(planSiteVegetation(site, "m"), planSiteVegetation(site, "m"));
  // …et pourtant les 11 arbres ne sont pas des clones stricts : rotations et échelles diffèrent.
  const trees = planSiteVegetation(site, "m").trees;
  assert.ok(new Set(trees.map((tree) => tree.rotationY.toFixed(4))).size >= 10, "des arbres tournés à l'identique feraient une plantation mécanique");
  assert.ok(new Set(trees.map((tree) => tree.height.toFixed(4))).size >= 10);
});

test("chaque plante pointe un modèle réellement présent dans la bibliothèque, sans espèce inventée", () => {
  const vegetation = planSiteVegetation(site, "m");
  // Les arbres ne pointent plus aucun fichier : leur géométrie est CONSTRUITE (palm-geometry.ts).
  // Ce qu'ils doivent tenir, c'est de ne rien affirmer que le plan ne dit pas.
  for (const tree of vegetation.trees) {
    assert.ok(tree.variant >= 0 && tree.variant < PALM_VARIANTS, `silhouette hors catalogue : ${tree.variant}`);
    assert.equal(tree.species, null, "le plan de masse ne nomme aucune essence");
    assert.equal(tree.label, PALM_LABEL);
    assert.equal(tree.note, GENERIC_VEGETATION_NOTE);
  }
  const placements = vegetation.understory;
  assert.ok(placements.length > 0);
  for (const placement of placements) {
    const asset = demoFurnitureCatalog.find((entry) => entry.id === placement.assetId);
    assert.ok(asset, `asset absent du catalogue : ${placement.assetId}`);
    assert.equal(asset.kind, "gltf", "un placeholder n'est pas de la végétation");
    assert.equal(placement.modelRef, asset.modelRef);
    // Le fichier doit exister sur le disque : un catalogue qui référence un modèle absent
    // afficherait un trou, pas un arbre.
    assert.ok(existsSync(`public${placement.modelRef}`), `modèle absent du disque : ${placement.modelRef}`);
    // Le plan de masse ne nomme aucune essence : rien ne doit prétendre en connaître une.
    assert.equal(placement.species, null);
    assert.equal(placement.note, GENERIC_VEGETATION_NOTE);
  }
});

test("les massifs sont garnis dans leur contour réel, sans être remplis à l'excès", () => {
  const vegetation = planSiteVegetation(site, "m");
  const beds = landscape.filter((zone) => zone.kind === "planting");
  for (const bed of beds) {
    const plants = vegetation.understory.filter((plant) => plant.zoneId === bed.id);
    assert.ok(plants.length >= 1, `massif vide : ${bed.id}`);
    const area = Math.abs((bed.polygon[1].x - bed.polygon[0].x) * (bed.polygon[2].y - bed.polygon[1].y));
    assert.ok(plants.length <= Math.max(1, area / 2.5), `massif surchargé : ${bed.id} (${plants.length} pour ${area.toFixed(1)} m²)`);
    assert.ok(plants.length <= 14, "plafond par zone");
    for (const plant of plants) {
      assert.ok(inside(plant.position, bed.polygon), `plante hors du contour : ${plant.id}`);
      // Ces modèles sont des plantes scannées à leur taille réelle : les grossir inventerait une
      // taille que le dossier ne donne pas, et les ferait déborder du massif.
      assert.ok(plant.scale <= 1.3, `plante agrandie hors de sa taille naturelle : ${plant.id}`);
    }
  }
  // Couvre-sol, arbustes, graminées, plantes : plusieurs natures, pas un seul modèle répété.
  assert.ok(new Set(vegetation.understory.map((plant) => plant.assetId)).size >= 3);
  assert.equal(resolveVegetationAssets(SITE_UNDERSTORY_ASSET_IDS).length, SITE_UNDERSTORY_ASSET_IDS.length, "tous les modèles de massif doivent être résolus");
});
