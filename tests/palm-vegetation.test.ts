// Ticket « PALMIERS PREMIUM + VÉGÉTATION EXTÉRIEURE HAUT DE GAMME ».
//
// Trois contrôles, pas un de plus, et chacun tient une des trois promesses du ticket :
//   1. le palmier est un OUVRAGE (folioles fines, stipe en relief, trois silhouettes), calé sur le
//      cercle réellement dessiné sur le plan de masse ;
//   2. les trois finesses divisent le coût SANS changer la silhouette — sinon un sujet grandirait
//      ou rétrécirait à l'écran au moment de la bascule ;
//   3. les onze positions du dossier ne bougent pas, et un massif ne pose plus deux fois la même
//      plante côte à côte.
import assert from "node:assert/strict";
import test from "node:test";
import { buildPalm, PALM_CROWN_RATIO, PALM_VARIANTS, palmShape, type PalmDetail } from "../src/lib/3d/palm-geometry.ts";
import { planSiteVegetation } from "../src/lib/3d/site-vegetation.ts";
import type { Coordinate, SiteLandscapeZone, SitePlan } from "../src/types/index.ts";

const DETAILS: PalmDetail[] = ["near", "medium", "far"];
/** Coût d'UN sujet dans le modèle d'arbre glTF employé avant ce ticket (arbre carquois, Poly Haven),
 *  mesuré sur ses accesseurs : 150 124 triangles et 8,47 Mo pour 2 appels de dessin. C'est le repère
 *  contre lequel le budget est jugé. */
const PREVIOUS_TREE_TRIANGLES = 150124;

/** Les onze symboles d'arbre et les cinq massifs RÉELLEMENT relevés page 6 du dossier Villa Mimoun,
 *  avec leurs coordonnées et leurs envergures exactes. */
const TREES: Array<[string, number, number, number]> = [
  ["site-green-2", 36.043, 36.555, 4.55], ["site-green-3", 46.543, 45.48, 4.9], ["site-green-4", 2.793, 8.555, 4.55],
  ["site-green-5", 2.793, 16.605, 4.55], ["site-green-7", 46.543, 37.605, 4.55], ["site-green-8", 46.543, 27.105, 4.55],
  ["site-green-9", 17.843, 46.705, 4.55], ["site-green-10", 37.443, 46.355, 4.55], ["site-green-11", 26.243, 46.705, 4.55],
  ["site-green-12", 2.793, 26.055, 4.55], ["site-green-13", 2.793, 36.38, 4.9],
];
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
const site = { datumOffset: 0.2, pools: [], surfaces: [], landscape, pergolas: [], refused: [] } as unknown as SitePlan;

/** Une facette est du FEUILLAGE si elle est plus verte que rouge. Les couleurs sont portées par les
 *  sommets (il n'y a pas de texture), ce qui donne un critère exact plutôt qu'un découpage à
 *  l'indice — et qui reste juste si l'ordre d'assemblage change. */
function facets(data: ReturnType<typeof buildPalm>) {
  const foliage: number[] = [];
  let trunk = 0;
  for (let i = 0; i < data.indices.length; i += 3) {
    const ids = [data.indices[i], data.indices[i + 1], data.indices[i + 2]];
    let red = 0, green = 0;
    for (const id of ids) { red += data.colors[id * 3]; green += data.colors[id * 3 + 1]; }
    const [a, b, c] = ids.map((id) => [data.positions[id * 3], data.positions[id * 3 + 1], data.positions[id * 3 + 2]]);
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const area = 0.5 * Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]);
    if (green > red) foliage.push(area); else trunk += 1;
  }
  return { foliage, trunk };
}

test("le palmier est construit foliole par foliole, calé sur le cercle du plan, en trois silhouettes", async () => {
  const signatures = new Set<string>();
  for (let variant = 0; variant < PALM_VARIANTS; variant += 1) {
    const data = buildPalm(variant, "near");
    // LE CALAGE. Le plan de masse ne donne qu'une chose de l'arbre : le DIAMÈTRE de son cercle
    // d'implantation. La hauteur en est tirée (1,5 × l'envergure), donc le rayon vaut le tiers de la
    // hauteur : une couronne construite à ce rapport tombe SUR le cercle dessiné. Le modèle glTF
    // précédent, lui, n'en remplissait que les deux tiers — l'arbre affiché était plus étroit que
    // l'arbre relevé.
    // Tolérance au millionième : les sommets sont stockés en simple précision, ce qui borne la
    // fidélité à 10⁻⁷ environ. Ce n'est pas une marge de tolérance sur le calage, c'est la précision
    // du format — un calage seulement approché s'écarterait de plusieurs pour cent.
    assert.ok(Math.abs(data.height - 1) < 1e-6, `hauteur normalisée ${data.height}`);
    assert.ok(Math.abs(data.crownRadius - PALM_CROWN_RATIO) < 1e-6, `couronne ${data.crownRadius} au lieu de ${PALM_CROWN_RATIO}`);

    const { foliage, trunk } = facets(data);
    // DES FOLIOLES, PAS DES BLOCS. Le palmier posé à la main avant ce ticket faisait chaque palme
    // d'une sphère aplatie : une poignée de grandes facettes couvrant toute la palme. Ici la plus
    // grande facette de feuillage couvre moins de 2 % du carré du rayon de couronne — c'est la
    // définition mesurable de « feuilles fines, pas blocs grossiers ».
    assert.ok(foliage.length >= 1500, `couronne trop grossière : ${foliage.length} facettes de feuillage`);
    const largest = Math.max(...foliage) / PALM_CROWN_RATIO ** 2;
    assert.ok(largest < 0.02, `facette de feuillage trop large : ${largest.toFixed(4)} du carré du rayon`);
    // UN STIPE, PAS UN TUYAU. Le rayon varie autour d'un même anneau : ce sont les losanges laissés
    // par les bases de palmes coupées. Un cylindre les aurait tous égaux.
    assert.ok(trunk >= 200, `stipe trop sommaire : ${trunk} facettes`);
    const base = [...Array(data.vertices).keys()].filter((index) => Math.abs(data.positions[index * 3 + 1] - data.positions[1]) < 1e-6)
      .map((index) => Math.hypot(data.positions[index * 3], data.positions[index * 3 + 2]));
    assert.ok(Math.max(...base) - Math.min(...base) > 0.0005, "stipe sans relief : tous les rayons d'un même anneau sont égaux");

    signatures.add(`${palmShape(variant).fronds}:${data.triangles}:${data.positions.reduce((total, value) => total + value, 0).toFixed(6)}`);
  }
  // TROIS SILHOUETTES RÉELLEMENT DIFFÉRENTES : trois variantes qui ne différeraient que par leur
  // rotation seraient un seul arbre cloné onze fois, ce que le point 1 refuse.
  assert.equal(signatures.size, PALM_VARIANTS, "les variantes de palmier ne sont pas distinctes");

  // DÉTERMINISME. Deux instances INDÉPENDANTES du module doivent produire exactement la même
  // géométrie : un `Math.random` glissé dans la construction ferait danser le jardin d'un
  // rechargement à l'autre, et le cache interne le masquerait dans un même processus.
  // Le suffixe force une SECONDE instanciation du module : sans lui, le cache interne renverrait
  // l'objet déjà construit et le contrôle ne prouverait rien. Le spécificateur passe par une
  // variable parce qu'il n'est pas résoluble statiquement.
  const specifier = "../src/lib/3d/palm-geometry.ts?instance=2";
  const other = await import(specifier) as typeof import("../src/lib/3d/palm-geometry.ts");
  for (let variant = 0; variant < PALM_VARIANTS; variant += 1) {
    assert.deepEqual([...other.buildPalm(variant, "near").positions], [...buildPalm(variant, "near").positions], `variante ${variant} non reproductible`);
  }
});

test("les trois finesses divisent le coût sans changer la silhouette", () => {
  for (let variant = 0; variant < PALM_VARIANTS; variant += 1) {
    const reference = buildPalm(variant, "near");
    // Le sujet doit garder SA TAILLE en changeant de finesse : un palmier qui grandit de 5 % au
    // passage d'un seuil se voit comme un clignotement, et c'est le défaut classique d'un LOD.
    for (const detail of DETAILS) {
      const data = buildPalm(variant, detail);
      assert.ok(Math.abs(data.height - reference.height) / reference.height < 0.02, `${detail} : hauteur écartée de ${(Math.abs(data.height - reference.height) / reference.height * 100).toFixed(1)} %`);
      assert.ok(Math.abs(data.crownRadius - reference.crownRadius) / reference.crownRadius < 0.02, `${detail} : couronne écartée`);
    }
    // …et il doit vraiment coûter moins cher, sinon le niveau de détail n'est qu'un décor.
    assert.ok(reference.triangles <= 3400, `finesse maximale trop chère : ${reference.triangles} triangles`);
    assert.ok(buildPalm(variant, "medium").triangles < reference.triangles * 0.55, "la finesse moyenne n'allège pas assez");
    assert.ok(buildPalm(variant, "far").triangles < reference.triangles * 0.3, "la finesse lointaine n'allège pas assez");
  }

  // LE BUDGET DU JARDIN. Onze sujets à la finesse maximale doivent tenir sous le coût d'UN SEUL
  // arbre du modèle glTF précédent — c'est la mesure du point 2 : une image meilleure ET plus légère.
  const vegetation = planSiteVegetation(site, "m");
  const total = vegetation.trees.reduce((sum, palm) => sum + buildPalm(palm.variant, "near").triangles, 0);
  assert.equal(vegetation.trees.length, 11);
  assert.ok(total < PREVIOUS_TREE_TRIANGLES, `${total} triangles pour onze palmiers, contre ${PREVIOUS_TREE_TRIANGLES} pour un seul arbre auparavant`);
  // GÉOMÉTRIE PARTAGÉE : onze sujets, au plus trois maillages par finesse. C'est ce partage qui
  // ramène les appels de dessin de vingt-deux à trois.
  assert.ok(new Set(vegetation.trees.map((palm) => palm.variant)).size <= PALM_VARIANTS);
  assert.ok(new Set(vegetation.trees.map((palm) => palm.variant)).size >= 2, "onze sujets sur une seule silhouette, c'est un clone répété onze fois");
});

test("les onze sujets ne bougent pas, et un massif ne pose plus deux fois la même plante côte à côte", () => {
  const before = JSON.stringify(landscape);
  const vegetation = planSiteVegetation(site, "m");

  for (const [id, x, y] of TREES) {
    const palm = vegetation.trees.find((tree) => tree.zoneId === id);
    assert.ok(palm, `arbre manquant : ${id}`);
    // Égalité STRICTE : la position est recopiée du dossier, jamais recalculée ni « replacée ».
    assert.equal(palm.position.x, x);
    assert.equal(palm.position.y, y);
    assert.equal(palm.elevationZ, -0.2);
  }
  assert.equal(before, JSON.stringify(landscape), "le relevé du dossier a été modifié par l'habillage");

  for (const [id, x, y, width, height] of BEDS) {
    const plants = vegetation.understory.filter((plant) => plant.zoneId === id);
    assert.ok(plants.length >= 1, `massif vide : ${id}`);
    // RETRAIT AU BORD : une plante posée sur la limite déborde de moitié sur l'allée. Le contour
    // documenté ne bouge pas — c'est la plantation qui rentre, du dixième du plus petit côté.
    const margin = Math.min(0.3, Math.min(width, height) * 0.1);
    for (const plant of plants) {
      assert.ok(plant.position.x >= x + margin && plant.position.x <= x + width - margin, `plante au ras du bord : ${plant.id}`);
      assert.ok(plant.position.y >= y + margin && plant.position.y <= y + height - margin, `plante au ras du bord : ${plant.id}`);
    }
    // MOINS D'EFFET RÉPÉTITIF : la plus proche voisine d'une plante n'est jamais de la même nature.
    // Un tirage indépendant par emplacement produisait au contraire des doublons collés.
    for (const plant of plants) {
      const others = plants.filter((other) => other.id !== plant.id);
      if (others.length === 0) continue;
      const nearest = others.reduce((closest, other) =>
        Math.hypot(other.position.x - plant.position.x, other.position.y - plant.position.y) < Math.hypot(closest.position.x - plant.position.x, closest.position.y - plant.position.y) ? other : closest);
      assert.notEqual(plant.assetId, nearest.assetId, `deux ${plant.assetId} côte à côte dans ${id}`);
    }
    // PAS DE TRAME VISIBLE. Sur une grille régulière, toutes les plantes d'une même colonne
    // partagent exactement la même abscisse et l'alignement se lit d'un coup d'œil. Le quinconce et
    // le décalage dans la case font qu'aucune coordonnée ne se répète.
    if (plants.length >= 3) {
      assert.equal(new Set(plants.map((plant) => plant.position.x.toFixed(3))).size, plants.length, `plantes alignées en colonne dans ${id}`);
      // …et elles ne sont pas non plus toutes de la même taille, ce qui referait un motif.
      assert.ok(new Set(plants.map((plant) => plant.scale.toFixed(3))).size >= plants.length - 1, `massif uniforme : ${id}`);
    }
  }
});
