// Ticket « PLAN DE MASSE / AMÉNAGEMENT : PISCINE + TERRASSES + PERGOLA + EXTÉRIEURS ».
//
// CE QUI A ÉTÉ MESURÉ SUR LA PAGE RÉELLE (Villa Mimoun, PDF Maçonnerie p.6) et que ces tests
// tiennent :
//
//   • le cartouche annonce 1/100 — la page est en réalité 5,2 % plus petite. Croire le cartouche
//     posait une piscine de 4,09 m là où le dessin en cote 3,87 ;
//   • le bassin est cerné de lignes de hachure qui forment, elles aussi, des contours fermés :
//     seules les COTES IMPRIMÉES et les repères de profondeur désignent le vrai ;
//   • le contour maçonné de la page ne sert qu'à recaler, et le recalage se refuse quand il est
//     ambigu — une piscine posée de travers atterrirait dans le salon ;
//   • le mot « pergola » n'apparaît nulle part sur cette planche : il ne doit rien en sortir ;
//   • et le bâtiment déjà reconstruit ne bouge pas d'un millimètre.
import assert from "node:assert/strict";
import test from "node:test";
import { calibrateSiteScale, masonryOutline, registerOnBuilding, type SiteSegment, type SiteTextItem } from "../src/lib/plan-import/pdf-site-plan.ts";
import { buildSitePlan } from "../src/lib/plan-import/pdf-site-reader.ts";
import { createRebuildProjectHandler } from "../src/lib/projects/project-rebuild-handler.ts";
import { guessDocumentRole, type ProjectDocument } from "../src/lib/projects/project-document.ts";
import type { ProjectPlan, SitePlan } from "../src/types/index.ts";

/** Échelle du dessin de test : 1 point = 4 cm. Le cartouche, lui, annoncera 1/100 (3,53 cm/pt). */
const M = 0.04;
const seg = (ax: number, ay: number, bx: number, by: number, width = 0.12, colour = "#000000"): SiteSegment => ({ ax, ay, bx, by, width, colour });
const text = (value: string, x: number, y: number): SiteTextItem => ({ text: value, x, y });
/** Un rectangle tracé d'un trait continu sur ses quatre côtés. */
const box = (x0: number, y0: number, x1: number, y1: number, width = 0.12): SiteSegment[] => [
  seg(x0, y0, x1, y0, width), seg(x0, y1, x1, y1, width), seg(x0, y0, x0, y1, width), seg(x1, y0, x1, y1, width),
];
/** Le bruit de fond d'une planche : sans lui, la page passerait pour raster. */
const filler = (count: number): SiteSegment[] => Array.from({ length: count }, (_, i) => seg(2000 + (i % 40), 2000 + Math.floor(i / 40), 2000 + (i % 40) + 0.4, 2000 + Math.floor(i / 40)));

test("l'échelle est MESURÉE sur les cotes imprimées, jamais crue sur parole", () => {
  // Un carré de 100 pt coté « 4.00 » : la page est donc à 0,04 m/pt, pas aux 0,0353 du 1/100.
  const segments = [
    ...box(100, 100, 200, 200, 0.24), ...box(300, 100, 500, 300, 0.24),
    ...box(100, 400, 250, 550, 0.24), ...box(300, 400, 425, 600, 0.24),
  ];
  const texts = [
    text("1/100", 50, 900),
    text("4.00", 150, 90), text("4.00", 90, 150), text("4.00", 210, 150),
    text("8.00", 400, 90), text("8.00", 290, 200), text("8.00", 510, 200),
    text("6.00", 175, 390), text("6.00", 90, 475), text("6.00", 260, 475),
    text("5.00", 360, 390), text("8.00", 290, 500), text("5.00", 435, 500),
  ];
  const scale = calibrateSiteScale(segments, texts, (0.0254 / 72) * 100);
  assert.ok(scale, "l'échelle doit être trouvée");
  assert.ok(Math.abs(scale.metresPerPoint - M) < 0.0002, `échelle mesurée ${scale.metresPerPoint} au lieu de ${M}`);
  // Et l'écart au cartouche est DIT : c'est ce qui rend l'erreur du cartouche visible.
  assert.ok((scale.nominalDeviation ?? 0) > 0.1, "l'écart au cartouche doit être rapporté");
  assert.ok(scale.matches >= 3, "la mesure doit s'appuyer sur plusieurs cotes concordantes");
});

test("un recalage ambigu est refusé, jamais posé au hasard", () => {
  // Bâtiment reconstruit : un L de 20 × 10 m, franchement asymétrique.
  const walls = [
    { ax: 0, ay: 0, bx: 20, by: 0 }, { ax: 20, ay: 0, bx: 20, by: 10 },
    { ax: 20, ay: 10, bx: 8, by: 10 }, { ax: 8, ay: 10, bx: 8, by: 4 }, { ax: 8, ay: 4, bx: 0, by: 4 }, { ax: 0, ay: 4, bx: 0, by: 0 },
  ];
  // Le MÊME contour dessiné sur la page (en points, à 0,04 m/pt), en trait de maçonnerie.
  const drawn: SiteSegment[] = [
    seg(0, 0, 500, 0, 0.96), seg(500, 0, 500, 250, 0.96), seg(500, 250, 200, 250, 0.96),
    seg(200, 250, 200, 100, 0.96), seg(200, 100, 0, 100, 0.96), seg(0, 100, 0, 0, 0.96),
  ];
  const ok = registerOnBuilding(masonryOutline(drawn, M, { width: 20, height: 10 }), walls);
  assert.ok(!("refused" in ok), "le contour identique doit se recaler");
  assert.ok(ok.matchRatio > 0.9, `recalage ${ok.matchRatio}`);
  assert.ok(ok.margin >= 0.15, `marge sur le miroir ${ok.margin}`);

  // Une emprise qui ne colle pas : refus argumenté, avec les DEUX mesures.
  const wrong = registerOnBuilding(masonryOutline(drawn, M, { width: 40, height: 10 }), [{ ax: 0, ay: 0, bx: 40, by: 0 }, { ax: 40, ay: 0, bx: 40, by: 10 }, { ax: 0, ay: 10, bx: 40, by: 10 }]);
  assert.ok("refused" in wrong, "une emprise qui ne correspond pas doit être refusée");
  assert.match(wrong.refused, /20\.00 × 10\.00 m.*40\.00 × 10\.00 m/);
});

test("le bassin est le contour COTÉ qui contient toutes les profondeurs, pas la première hachure", () => {
  // Bâtiment de référence, et son contour dessiné : sans recalage, rien n'est lu.
  const walls = [{ ax: 0, ay: 0, bx: 20, by: 0 }, { ax: 20, ay: 0, bx: 20, by: 10 }, { ax: 20, ay: 10, bx: 0, by: 10 }, { ax: 0, ay: 10, bx: 0, by: 0 }];
  const building = [seg(0, 0, 500, 0, 0.96), seg(500, 0, 500, 250, 0.96), seg(500, 250, 0, 250, 0.96), seg(0, 250, 0, 0, 0.96)];
  // Bassin de 4 × 10 m (100 × 250 pt) posé plus bas, rempli d'une hachure horizontale : chaque
  // paire de lignes de hachure forme un contour fermé parfaitement valable.
  const basin = box(600, 400, 700, 650);
  const hatch = Array.from({ length: 24 }, (_, i) => seg(600, 410 + i * 10, 700, 410 + i * 10));
  const segments = [...building, ...basin, ...hatch, ...filler(420)];
  const texts = [
    text("1/100", 20, 900),
    text("Piscine", 650, 520), text("4.00", 650, 390), text("10.00", 590, 525),
    text("-30cm", 650, 420), text("-160cm", 650, 630),
    // Une cote qui décrirait la hachure : elle ne doit pas l'emporter.
    text("2.00", 660, 470),
  ];
  const read = buildSitePlan({ segments, texts, pageNumber: 6, documentId: "d", documentName: "masse.pdf", buildingWalls: walls });
  assert.ok(read.ok, `lecture refusée : ${read.ok ? "" : read.reason}`);
  assert.equal(read.site.pools.length, 1);
  const pool = read.site.pools[0];
  assert.ok(Math.abs(pool.length - 10) < 0.1, `longueur ${pool.length}`);
  assert.ok(Math.abs(pool.width - 4) < 0.1, `largeur ${pool.width}`);
  // La profondeur vient des cotes écrites DANS le bassin, et c'est la plus profonde qui compte.
  assert.equal(pool.depth, 1.6);
  assert.equal(pool.depthStatus, "measured");
  assert.deepEqual(pool.depthMarks, [0.3, 1.6]);
});

test("rien n'est inventé : ni pergola absente, ni ouvrage que le plan dit ne pas connaître", () => {
  const walls = [{ ax: 0, ay: 0, bx: 20, by: 0 }, { ax: 20, ay: 0, bx: 20, by: 10 }, { ax: 20, ay: 10, bx: 0, by: 10 }, { ax: 0, ay: 10, bx: 0, by: 0 }];
  const building = [seg(0, 0, 500, 0, 0.96), seg(500, 0, 500, 250, 0.96), seg(500, 250, 0, 250, 0.96), seg(0, 250, 0, 0, 0.96)];
  // DEUX platelages identiques : l'un porte le mot « Terrasse », l'autre non. Seul le premier est
  // un sol ; le second n'est qu'une hachure, et rien ne permet de dire ce qu'il représente.
  const named = Array.from({ length: 12 }, (_, i) => seg(600, 300 + i * 4, 750, 300 + i * 4));
  const anonymous = Array.from({ length: 12 }, (_, i) => seg(600, 700 + i * 4, 750, 700 + i * 4));
  const segments = [...building, ...named, ...anonymous, ...filler(420)];
  const texts = [
    text("1/100", 20, 900),
    // Les cotes du bâtiment : sans elles, l'échelle de la page n'est pas mesurable et rien n'est lu.
    text("20.00", 250, 10), text("20.00", 250, 260), text("10.00", 10, 125), text("10.00", 510, 125),
    text("20.00", 250, 20), text("10.00", 20, 125), text("20.00", 250, 240), text("10.00", 490, 125),
    text("Terrasse", 670, 320), text("+0.10m", 670, 330),
    text("L.T piscine + bâche a eau", 800, 500), text("dimensions à déterminer", 800, 515), text("par le BET", 800, 530),
  ];
  const read = buildSitePlan({ segments, texts, pageNumber: 6, documentId: "d", documentName: "masse.pdf", buildingWalls: walls });
  assert.ok(read.ok);
  // Aucune pergola : le mot n'est pas sur la planche.
  assert.equal(read.site.pergolas.length, 0);
  // La bande NOMMÉE devient une terrasse, à son altitude imprimée ramenée au plancher.
  assert.equal(read.site.surfaces.length, 1);
  assert.equal(read.site.surfaces[0].kind, "terrace");
  // La bande ANONYME, identique en tout point, est REFUSÉE — et on dit pourquoi.
  assert.ok(read.site.refused.some((entry) => /Aucun repère « Terrasse »/.test(entry.reason)), JSON.stringify(read.site.refused));
  // Et l'ouvrage que le plan lui-même déclare indéterminé n'est pas construit à sa place.
  assert.ok(read.site.refused.some((entry) => /à déterminer par le BET/.test(entry.reason)), JSON.stringify(read.site.refused));
});

test("le plan de masse n'ajoute QUE de l'extérieur : murs, ouvertures et niveaux intacts", async () => {
  const documents: ProjectDocument[] = [
    { id: "d1", projectId: "p1", filename: "PLAN_RDC.pdf", mimeType: "application/pdf", byteSize: 10, ...guessDocumentRole("PLAN_RDC.pdf", "application/pdf"), confirmedByUser: true, source: "filename", order: 0, analysisStatus: "pending", createdAt: "", viewId: "p3" },
    { id: "d2", projectId: "p1", filename: "PLAN DE MASSE.pdf", mimeType: "application/pdf", byteSize: 10, ...guessDocumentRole("PLAN DE MASSE.pdf", "application/pdf"), confirmedByUser: true, source: "filename", order: 1, analysisStatus: "pending", createdAt: "", pageType: "plan_masse", viewId: "p6" },
  ];
  const level = { id: "level-0", name: "Niveau 0", index: 0, elevationZ: 0, height: 2.6, heightStatus: "known", unit: "m" };
  const source = {
    schemaVersion: "1.0", unit: "m", confidence: 0.9,
    coordinateSystem: { unit: "m", origin: { x: 0, y: 0 }, axisX: { x: 1, y: 0 }, axisY: { x: 0, y: 1 }, positiveX: "right", positiveY: "down", documentOrientation: "landscape" },
    levels: [level], rooms: [], doors: [], windows: [], openings: [], stairs: [], detectedElements: [],
    walls: [[0, 0, 12, 0], [12, 0, 12, 9], [12, 9, 0, 9], [0, 9, 0, 0]].map(([x1, y1, x2, y2], index) => ({ id: `wall-${index}`, start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thicknessStatus: "known", thickness: 0.2, height: 2.6, baseElevationZ: 0, confidence: 1 })),
  } as unknown as ProjectPlan;

  const canned: SitePlan = {
    documentId: "d2", documentName: "PLAN DE MASSE.pdf", page: 6,
    metresPerPoint: 0.04, scaleMatches: 12, nominalMetresPerPoint: 0.0353, nominalDeviation: 0.13,
    registration: { offset: { x: 0, y: 0 }, matchRatio: 0.94, margin: 0.3, drawn: { width: 12, height: 9 }, built: { width: 12, height: 9 } },
    datumOffset: 0.2,
    pools: [{ id: "site-pool-0", polygon: [{ x: 20, y: 2 }, { x: 24, y: 2 }, { x: 24, y: 12 }, { x: 20, y: 12 }], length: 10, width: 4, depth: 1.6, depthStatus: "measured", depthMarks: [0.3, 1.6], waterElevationZ: -0.2, label: "Piscine", confidence: 0.9 }],
    surfaces: [], landscape: [], pergolas: [], refused: [],
  };

  const run = async (withSite: boolean) => {
    let saved: ProjectPlan | null = null;
    await createRebuildProjectHandler({
      requireUser: async () => ({ userId: "u1", email: "u@test" }),
      getProject: async () => ({ id: "p1", documents }),
      getFile: async () => Buffer.from([1, 2, 3]),
      analyze: async () => { throw new Error("aucun appel IA"); },
      readPdfVector: async () => source,
      ...(withSite ? { readSitePlan: async () => ({ ok: true as const, site: canned }) } : {}),
      savePlan: async (_id, _user, plan) => { saved = plan; },
      saveDocuments: async () => {},
    })(new Request("http://x", { method: "POST" }), { params: Promise.resolve({ id: "p1" }) });
    return saved as ProjectPlan | null;
  };

  const without = await run(false);
  const withPlan = await run(true);
  assert.ok(without && withPlan, "les deux reconstructions doivent aboutir");
  // LE POINT 10 : à part `site`, les deux plans sont RIGOUREUSEMENT identiques.
  assert.deepEqual({ ...withPlan, site: undefined }, { ...without, site: undefined });
  assert.equal(withPlan.walls.length, without.walls.length);
  assert.equal(withPlan.levels.length, without.levels.length);
  // Et l'extérieur est bien arrivé, dans son propre champ — pas sous forme de murs.
  assert.equal(withPlan.site?.pools.length, 1);
  assert.equal(without.site, undefined);
});
