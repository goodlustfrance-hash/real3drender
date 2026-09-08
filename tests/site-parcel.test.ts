// Ticket « TERRAIN / PARCELLE RÉELLE POUR LE PLAN DE MASSE ».
//
// CE QUI EST DESSINÉ SUR LA PAGE RÉELLE (Villa Mimoun, PDF Maçonnerie p.6) et que ces tests
// tiennent :
//
//   • la limite de propriété est un MUR DE CLÔTURE tracé en double ligne de 0,20 m — la page écrit
//     « 0.20 » dessus — percé d'un portail de 5,00 m et d'un portillon de 1,20 m, eux aussi cotés ;
//   • le côté droit est coté en chaîne : 16,65 + 3,00 + 12,91 = 32,56 m, exactement la longueur
//     mesurée. La parcelle est donc un ouvrage DESSINÉ ET COTÉ, jamais une bordure de dessin ;
//   • le cadre de page est tracé plus épais encore, et le contour de la villa aussi : c'est le JEU
//     autour du bâtiment qui distingue une parcelle de son propre contour ;
//   • et le Studio affichait « 0 pièce · 100 % de confiance » — un chiffre qui affirmait une
//     certitude totale sur ce que la reconstruction n'avait pas produit.
import assert from "node:assert/strict";
import test from "node:test";
import { parcelOutline, type SiteSegment, type SiteTextItem } from "../src/lib/plan-import/pdf-site-plan.ts";
import { buildSitePlan } from "../src/lib/plan-import/pdf-site-reader.ts";
import { certaintyGap, certaintyLabel, planCertainty } from "../src/lib/3d/plan-certainty.ts";
import type { ProjectPlan } from "../src/types/index.ts";

/** Échelle du dessin de test : 1 point = 4 cm. */
const M = 0.04;
const seg = (ax: number, ay: number, bx: number, by: number, width = 0.12): SiteSegment => ({ ax, ay, bx, by, width, colour: "#000000" });
const text = (value: string, x: number, y: number): SiteTextItem => ({ text: value, x, y });
const box = (x0: number, y0: number, x1: number, y1: number, width = 0.12): SiteSegment[] => [
  seg(x0, y0, x1, y0, width), seg(x0, y1, x1, y1, width), seg(x0, y0, x0, y1, width), seg(x1, y0, x1, y1, width),
];
const filler = (count: number): SiteSegment[] => Array.from({ length: count }, (_, i) => seg(2000 + (i % 40), 2000 + Math.floor(i / 40), 2000 + (i % 40) + 0.4, 2000 + Math.floor(i / 40)));
const PAGE = { width: 60, height: 60 };
/** Le bâtiment, en mètres : 6 → 18 m sur les deux axes. */
const BUILDING = [{ x: 6, y: 6 }, { x: 18, y: 6 }, { x: 18, y: 18 }, { x: 6, y: 18 }];

test("la parcelle est le contour RÉELLEMENT tracé, pas son rectangle englobant", () => {
  // Une parcelle en L : 32 × 32 m amputés d'un carré de 16 × 16 m. Son rectangle englobant ferait
  // 1 024 m² — soit un tiers de terrain qui n'existe pas.
  const enclosure = [
    seg(100, 100, 900, 100, 0.36), seg(900, 100, 900, 500, 0.36), seg(900, 500, 500, 500, 0.36),
    seg(500, 500, 500, 900, 0.36), seg(500, 900, 100, 900, 0.36), seg(100, 900, 100, 100, 0.36),
  ];
  const parcel = parcelOutline([...enclosure, ...filler(200)], M, BUILDING, PAGE);
  assert.ok(!("refused" in parcel), `parcelle refusée : ${"refused" in parcel ? parcel.refused : ""}`);
  assert.equal(parcel.sides, 6, "un terrain en L a six sommets, pas quatre");
  assert.ok(Math.abs(parcel.areaM2 - 768) < 4, `aire ${parcel.areaM2} m² (attendu ≈ 768)`);
  assert.ok(parcel.areaM2 < 32 * 32 * 0.85, "le rectangle englobant ajouterait 256 m² de terrain inexistant");
});

test("sans enceinte dessinée, aucun terrain n'est fabriqué autour du bâtiment", () => {
  // La page porte son CADRE (tracé au bord de la feuille) et le contour de la villa. Ni l'un ni
  // l'autre n'est une limite de propriété : le premier est le papier, le second est le bâtiment.
  const frame = box(0, 0, PAGE.width / M, PAGE.height / M, 0.72);
  const villa = box(150, 150, 450, 450, 0.96);
  const parcel = parcelOutline([...frame, ...villa, ...filler(200)], M, BUILDING, PAGE);
  assert.ok("refused" in parcel, "un cadre de page n'est pas une parcelle");
  assert.match(parcel.refused, /aucun rectangle n'est fabriqué|ne figure pas/);
  // Et la même page, une enceinte ajoutée, la trouve : c'est bien l'enceinte qui décide.
  const enclosure = box(100, 100, 900, 900, 0.36);
  const found = parcelOutline([...frame, ...villa, ...enclosure, ...filler(200)], M, BUILDING, PAGE);
  assert.ok(!("refused" in found), "une enceinte dessinée doit être trouvée");
  assert.ok(Math.abs(found.areaM2 - 32 * 32) < 4, `aire ${found.areaM2} m²`);
});

test("les altitudes du dossier sont respectées et le bassin est creusé DANS le terrain", () => {
  const walls = [{ ax: 0, ay: 0, bx: 20, by: 0 }, { ax: 20, ay: 0, bx: 20, by: 10 }, { ax: 20, ay: 10, bx: 0, by: 10 }, { ax: 0, ay: 10, bx: 0, by: 0 }];
  const building = [seg(200, 200, 700, 200, 0.96), seg(700, 200, 700, 450, 0.96), seg(700, 450, 200, 450, 0.96), seg(200, 450, 200, 200, 0.96)];
  // L'enceinte de la parcelle : elle enferme la villa, le bassin et la terrasse, avec du jeu.
  const enclosure = box(50, 50, 1200, 1000, 0.36);
  const basin = box(800, 600, 900, 850);
  const hatch = Array.from({ length: 24 }, (_, i) => seg(800, 610 + i * 10, 900, 610 + i * 10));
  const deck = Array.from({ length: 12 }, (_, i) => seg(950, 300 + i * 4, 1100, 300 + i * 4));
  const segments = [...building, ...enclosure, ...basin, ...hatch, ...deck, ...filler(420)];
  const texts = [
    text("1/100", 1300, 1150),
    text("20.00", 450, 190), text("20.00", 450, 460), text("10.00", 190, 325), text("10.00", 710, 325),
    text("20.00", 450, 210), text("20.00", 450, 440), text("10.00", 210, 325), text("10.00", 690, 325),
    // Le niveau fini de la villa, écrit DANS son contour : c'est lui qui décale tout le reste.
    text("+20 cm", 450, 325),
    text("Piscine", 850, 720), text("4.00", 850, 590), text("10.00", 790, 725),
    text("-30cm", 850, 620), text("-160cm", 850, 830),
    text("Terrasse", 1020, 320), text("+0.10m", 1020, 330),
  ];
  const read = buildSitePlan({ segments, texts, pageNumber: 6, documentId: "d", documentName: "masse.pdf", buildingWalls: walls, pageSize: { width: 1400, height: 1200 } });
  assert.ok(read.ok, `lecture refusée : ${read.ok ? "" : read.reason}`);
  const parcel = read.site.parcel;
  assert.ok(parcel, `aucune parcelle : ${JSON.stringify(read.site.refused)}`);

  // 1. Rien n'est aplati à la même altitude : chaque surface garde la sienne, telle qu'imprimée.
  assert.equal(read.site.datumOffset, 0.2, "la villa est cotée +20 cm au-dessus du terrain");
  assert.equal(parcel.elevationZ, -0.2, "le terrain naturel est 20 cm SOUS le plancher fini");
  assert.equal(parcel.platform?.elevationZ, 0, "la villa repose sur sa plateforme, au niveau de son plancher");
  assert.equal(read.site.surfaces.find((surface) => surface.kind === "terrace")?.elevationZ, -0.1);

  // 2. Le bassin est PERCÉ dans le terrain, et son fond descend sous le sol naturel : c'est ce qui
  //    fait une piscine creusée plutôt qu'un bassin posé sur une dalle.
  assert.equal(read.site.pools.length, 1);
  assert.deepEqual(parcel.holes, read.site.pools.map((pool) => pool.polygon));
  const pool = read.site.pools[0];
  assert.ok(pool.waterElevationZ - (pool.depth ?? 0) < parcel.elevationZ, "le fond du bassin doit passer sous le terrain naturel");

  // 3. Le terrain se déclare : d'où il vient, et avec quelle assurance.
  assert.equal(parcel.sourceDocument, "masse.pdf");
  assert.equal(parcel.page, 6);
  assert.ok(parcel.confidence > 0 && parcel.confidence <= 1);
});

test("la confiance affichée ne couvre plus ce que la reconstruction n'a pas produit", () => {
  // Ancien cas de régression (avant canonicalisation) : 206 murs, 38 ouvertures, AUCUNE pièce — et « 100 % de confiance » affiché.
  const plan = {
    rooms: [],
    walls: Array.from({ length: 206 }, () => ({ confidence: 1 })),
    doors: Array.from({ length: 14 }, () => ({ confidence: 0.932 })),
    windows: Array.from({ length: 14 }, () => ({ confidence: 0.95 })),
    openings: Array.from({ length: 10 }, () => ({ confidence: 1 })),
    confidence: 1,
  } as unknown as ProjectPlan;
  const certainty = planCertainty(plan);
  // Le chiffre est celui des éléments RÉELLEMENT reconstruits, pas le 1 stocké dans le plan.
  assert.ok(certainty.percent !== null && certainty.percent < 100, `confiance affichée ${certainty.percent} %`);
  // Et il DIT ce qu'il couvre, au lieu de laisser croire qu'il couvre le plan entier.
  assert.deepEqual(certainty.covers, ["murs", "ouvertures"]);
  assert.deepEqual(certainty.missing, ["pièces"]);
  assert.equal(certaintyLabel(certainty), "confiance murs et ouvertures");
  assert.match(certaintyGap(certainty) ?? "", /ne contient aucune pièce/);

  // Un plan complet, lui, n'a rien à signaler : aucune phrase parasite.
  const complete = { ...plan, rooms: [{ confidence: 0.8 }] } as unknown as ProjectPlan;
  assert.equal(certaintyGap(planCertainty(complete)), null);
  assert.equal(certaintyLabel(planCertainty(complete)), "confiance");

  // Un plan vide n'affiche PAS « 0 % » — il n'y a rien à noter, et un zéro se lirait comme un échec.
  const empty = { rooms: [], walls: [], doors: [], windows: [], openings: [], confidence: 1 } as unknown as ProjectPlan;
  assert.equal(planCertainty(empty).percent, null);
});
