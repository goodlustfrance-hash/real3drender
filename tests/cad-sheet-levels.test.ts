// UNE PLANCHE DWG À PLUSIEURS CADRES DEVIENT LE BON BÂTIMENT (ticket « DWG FIDÈLE »).
//
// Fixture générique dérivée d'une planche réelle (un DWG de villa exporté d'un logiciel BIM) : quatre
// cadres côte à côte, chacun avec son titre en bas à gauche — donc plus près du dessin VOISIN que du
// sien —, le sous-sol, le rez-de-chaussée (avec une pergola dessinée en trait fin), l'étage (avec les
// toitures du rez-de-chaussée vues d'en haut, en trait fin) et une façade tracée sur le calque des
// murs. En millimètres, avec les épaisseurs de trait du fichier : 0,30 mm pour ce que le plan coupe,
// 0,13 mm pour ce qu'il voit.
//
// Ce qui était faux, et que ces tests interdisent : un titre rattaché au dessin voisin, un sous-sol
// écarté comme « copie » du rez-de-chaussée, un « plan ETAGE » jamais extrudé, une pergola et des
// toitures devenues des murs de 2,5 m, une façade mêlée aux niveaux, un sous-sol posé au sol.
import assert from "node:assert/strict";
import test from "node:test";
import { detectCADViews, roleFromTitle } from "../src/lib/cad/cad-views.ts";
import { buildingFromCadDocument, CadReconstructionRejected, decideRegions } from "../src/lib/cad/cad-building.ts";
import { assessCadFidelity } from "../src/lib/cad/cad-fidelity.ts";
import { registerLevel } from "../src/lib/projects/level-registration.ts";
import { createCanonicalDocument, type CanonicalCADDocument } from "../src/lib/cad/canonical-cad.ts";
import type { Wall } from "../src/types/index.ts";

const CUT = 0.3, SEEN = 0.13;

interface Options { etageTitle?: string; heavyGardenIslands?: boolean }

function planche(options: Options = {}): CanonicalCADDocument {
  const document = createCanonicalDocument({ sourceFormat: "dwg", producedBy: "dwg-local", units: "mm" });
  let counter = 0;
  const line = (layer: string, weight: number, x1: number, y1: number, x2: number, y2: number) =>
    document.lines.push({ id: `l${counter += 1}`, layer, start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, weight });
  const text = (value: string, x: number, y: number, height: number) => document.texts.push({ id: `t${counter += 1}`, layer: "TEXTE", position: { x, y }, value, height });
  /** Un rectangle de murs dessiné par ses deux faces (épaisseur 200 mm), baies éventuelles sur la
   *  face sud : la maçonnerie s'interrompt, l'allège est dessinée en trait fin. */
  const walls = (x: number, y: number, w: number, h: number, weight: number, southGaps: Array<[number, number]> = []) => {
    for (const offset of [0, 200]) {
      const [x0, y0, x1, y1] = [x + offset, y + offset, x + w - offset, y + h - offset];
      let from = x0;
      for (const [a, b] of southGaps) {
        line("MURS", weight, from, y0, x + a, y0);
        line("MURS", SEEN, x + a, y0, x + b, y0);
        from = x + b;
      }
      line("MURS", weight, from, y0, x1, y0);
      line("MURS", weight, x1, y0, x1, y1);
      line("MURS", weight, x1, y1, x0, y1);
      line("MURS", weight, x0, y1, x0, y0);
    }
  };
  // Quatre cadres de 60 × 50 m, côte à côte ; le titre de chacun en bas à gauche.
  const titles = ["plan SOUS SOL", "plan REZ DE CHAUSSEE", options.etageTitle ?? "plan ETAGE", "FACADE SUD"];
  titles.forEach((title, index) => {
    const x = index * 60000;
    line("CARTOUCHE", 0.5, x, 0, x + 60000, 0); line("CARTOUCHE", 0.5, x + 60000, 0, x + 60000, 50000);
    line("CARTOUCHE", 0.5, x + 60000, 50000, x, 50000); line("CARTOUCHE", 0.5, x, 50000, x, 0);
    text(title, x + 1000, 16000, 3000);
  });
  // SOUS-SOL : sous la partie est du rez-de-chaussée, son mur ouest sous le refend (axes superposés,
  // comme des porteurs), à la même hauteur de planche.
  walls(41900, 20000, 8100, 12000, CUT);
  text("PLAN SOUS SOL", 46000, 26000, 700);
  // REZ-DE-CHAUSSÉE : 20 × 12 m, un refend à 12 m, une baie à allège fine, une pergola fine à l'est.
  walls(90000, 20000, 20000, 12000, CUT, [[3000, 5000]]);
  line("MURS", CUT, 101900, 20200, 101900, 31800); line("MURS", CUT, 102100, 20200, 102100, 31800);
  for (const y of [22000, 25000, 28000, 31000]) { line("MURS", SEEN, 110000, y, 116000, y); line("MURS", SEEN, 110000, y + 100, 116000, y + 100); }
  line("MURS", SEEN, 116000, 21000, 116000, 31200);
  if (options.heavyGardenIslands) {
    // Des bacs maçonnés disjoints du bâtiment, reliés à lui par des bordures fines : un autre dessin
    // (le jardin) mêlé au plan du niveau.
    for (const y of [20500, 23500, 26500, 29500]) { walls(112000, y, 2000, 2000, CUT); line("MURS", SEEN, 110000, y + 1000, 112000, y + 1000); }
  }
  // ÉTAGE : un bloc de 8 × 6 m sur l'est du rez-de-chaussée (axes sur le refend et la façade est), et
  // la toiture du rez-de-chaussée VUE
  // d'en haut, en trait fin : son contour et ses arêtiers.
  walls(161900, 23000, 8100, 6000, CUT);
  for (const offset of [0, 200]) {
    const [x0, y0, x1, y1] = [150000 + offset, 20000 + offset, 170000 - offset, 32000 - offset];
    line("MURS", SEEN, x0, y0, x1, y0); line("MURS", SEEN, x1, y0, x1, y1); line("MURS", SEEN, x1, y1, x0, y1); line("MURS", SEEN, x0, y1, x0, y0);
  }
  line("MURS", SEEN, 150000, 20000, 156000, 26000); line("MURS", SEEN, 150000, 32000, 156000, 26000);
  // FAÇADE SUD, tracée sur le calque des murs (le pire cas) : jamais un niveau.
  walls(210000, 20000, 20000, 6000, CUT);
  for (const x of [213000, 219000, 225000]) { line("MURS", CUT, x, 21500, x + 1500, 21500); line("MURS", CUT, x + 1500, 21500, x + 1500, 24000); line("MURS", CUT, x + 1500, 24000, x, 24000); line("MURS", CUT, x, 24000, x, 21500); }
  return document;
}

const source = { filename: "planche.dwg", mimeType: "application/acad" };
const boundsOf = (walls: Array<{ start: { x: number; y: number }; end: { x: number; y: number } }>) => {
  const xs = walls.flatMap((wall) => [wall.start.x, wall.end.x]), ys = walls.flatMap((wall) => [wall.start.y, wall.end.y]);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
};

test("« PLAN ÉTAGE » sans numéro est le premier étage ; les étages numérotés l'emportent, ni « étagère » ni « étages »", () => {
  assert.deepEqual(roleFromTitle("plan ETAGE"), { role: "floor_plan", level: 1, confidence: 0.85 });
  assert.deepEqual(roleFromTitle("Plan de l'étage"), { role: "floor_plan", level: 1, confidence: 0.85 });
  assert.equal(roleFromTitle("2ème étage")?.level, 2);
  assert.notEqual(roleFromTitle("étagère murale")?.level, 1);
  assert.notEqual(roleFromTitle("PLAN DES ÉTAGES")?.level, 1);
});

test("planche à cadres : chaque titre légende le dessin de SON cadre, même plus proche du dessin voisin", () => {
  const views = detectCADViews(planche());
  const byLevel = (level: number) => views.filter((view) => view.level === level && !view.duplicateOf);
  assert.equal(byLevel(-1).length, 1, JSON.stringify(views.map((view) => [view.name, view.level])));
  assert.equal(byLevel(0).length, 1);
  assert.equal(byLevel(1).length, 1);
  assert.match(byLevel(0)[0].name, /REZ DE CHAUSSEE/);
  assert.match(byLevel(1)[0].name, /ETAGE/);
  // Le sous-sol n'est jamais la « copie » du rez-de-chaussée dont le titre est plus près de lui.
  assert.ok(views.every((view) => !(view.level === -1 && view.duplicateOf)));
  assert.equal(views.find((view) => view.name === "FACADE SUD")?.role, "elevation");
});

test("la façade de la planche n'est jamais extrudée, et seuls les trois plans deviennent des niveaux", () => {
  const decision = decideRegions(planche());
  assert.equal(decision.confident, true, decision.ambiguities.join(" / "));
  assert.deepEqual(decision.chosen.map((entry) => entry.level), [-1, 0, 1]);
  const facade = decision.proposals.find((proposal) => proposal.role === "elevation");
  assert.equal(facade?.decision, "not-extruded");
});

test("le bon bâtiment : sous-sol sous terre, rez-de-chaussée au sol, étage sans les toitures, rez-de-chaussée sans la pergola", () => {
  const { plan } = buildingFromCadDocument(planche(), source);
  const levels = [...plan.levels].sort((first, second) => first.elevationZ - second.elevationZ);
  assert.deepEqual(levels.map((level) => level.name), ["Sous-sol 1", "RDC", "Étage 1"]);
  assert.ok(levels[0].elevationZ < 0, "le sous-sol descend sous le terrain");
  assert.equal(levels[1].elevationZ, 0, "le rez-de-chaussée reste au sol");
  assert.ok(levels[2].elevationZ > 0);
  const wallsOf = (index: number) => plan.walls.filter((wall) => wall.levelId === levels[index].id);
  const [basement, ground, upper] = [0, 1, 2].map((index) => boundsOf(wallsOf(index)));
  // Les traits VUS ne font pas de murs : la pergola (6 m à l'est) et la toiture (20 × 12 m) restent
  // des éléments vus ; les murs sont ceux que le plan coupe.
  assert.ok(ground.maxX - ground.minX < 20.5, `rez-de-chaussée ${(ground.maxX - ground.minX).toFixed(2)} m de large : pergola extrudée`);
  assert.ok(upper.maxX - upper.minX < 8.5 && upper.maxY - upper.minY < 6.5, `étage ${(upper.maxX - upper.minX).toFixed(2)} × ${(upper.maxY - upper.minY).toFixed(2)} m : toiture extrudée`);
  // Superposés au bon endroit : l'est du sous-sol et de l'étage sous l'est du rez-de-chaussée.
  assert.ok(Math.abs(basement.maxX - ground.maxX) < 0.1, `sous-sol décalé de ${(basement.maxX - ground.maxX).toFixed(2)} m`);
  assert.ok(Math.abs(upper.maxX - ground.maxX) < 0.1, `étage décalé de ${(upper.maxX - ground.maxX).toFixed(2)} m`);
  assert.ok(Math.abs(basement.minY - ground.minY) < 0.1);
  // Aucun mur ne vient de la façade : chaque niveau tient dans son propre dessin.
  assert.equal(plan.walls.filter((wall) => !levels.some((level) => level.id === wall.levelId)).length, 0);
  // Et le juge l'atteste, niveau par niveau.
  assert.equal(plan.sourceFidelity?.status, "faithful", plan.sourceFidelity?.reasons.join(" / "));
});

test("un plan de niveau sans niveau identifié n'est jamais écarté en silence : il est demandé", () => {
  const decision = decideRegions(planche({ etageTitle: "PLAN" }));
  assert.equal(decision.confident, false);
  assert.ok(decision.ambiguities.some((ambiguity) => /aucun titre ne dit lequel/.test(ambiguity)), decision.ambiguities.join(" / "));
  assert.ok(decision.proposals.some((proposal) => proposal.decision === "needs-confirmation"));
});

test("le juge refuse une reconstruction mêlée d'îlots de murs : rien n'est construit, et il dit pourquoi", () => {
  assert.throws(() => buildingFromCadDocument(planche({ heavyGardenIslands: true }), source), (error: unknown) => {
    assert.ok(error instanceof CadReconstructionRejected);
    assert.ok(error.reasons.some((reason) => /RDC : .*disjoints/.test(reason)), error.reasons.join(" / "));
    return true;
  });
});

test("le juge : murs posés sur les traits coupés, traits retrouvés, un seul tenant", () => {
  const box = (x: number, y: number, w: number, h: number) => [
    { start: { x, y }, end: { x: x + w, y } }, { start: { x: x + w, y }, end: { x: x + w, y: y + h } },
    { start: { x: x + w, y: y + h }, end: { x, y: y + h } }, { start: { x, y: y + h }, end: { x, y } },
  ].map((wall) => ({ ...wall, thickness: 0.2, derived: false }));
  const facesOf = (walls: ReturnType<typeof box>) => walls.flatMap((wall) => {
    const dx = wall.end.x - wall.start.x, dy = wall.end.y - wall.start.y, length = Math.hypot(dx, dy), nx = -dy / length * 0.1, ny = dx / length * 0.1;
    return [1, -1].map((sign) => ({ a: { x: wall.start.x + sign * nx, y: wall.start.y + sign * ny }, b: { x: wall.end.x + sign * nx, y: wall.end.y + sign * ny } }));
  });
  const building = box(0, 0, 20, 12);
  assert.equal(assessCadFidelity({ walls: building, openings: [], faces: facesOf(building) }).status, "faithful");
  const garden = [4, 9, 14, 19, 24].flatMap((x) => box(x, -8, 2, 2));
  const mixed = assessCadFidelity({ walls: [...building, ...garden], openings: [], faces: facesOf([...building, ...garden]) });
  assert.equal(mixed.status, "mismatch");
  assert.match(mixed.reasons.join(" "), /5 ensemble\(s\) de murs disjoints/);
  // Des murs posés là où le dessin n'a aucun trait : inventés.
  const invented = assessCadFidelity({ walls: building, openings: [], faces: facesOf(building.slice(0, 1)) });
  assert.equal(invented.status, "mismatch");
});

test("recalage : sur une même planche, l'axe que les murs laissent ambigu prend la position de planche ; hors planche, rien ne change", () => {
  const wall = (id: string, ax: number, ay: number, bx: number, by: number): Wall => ({ id, start: { x: ax, y: ay }, end: { x: bx, y: by }, thickness: 0.2, thicknessStatus: "known", height: 2.7, baseElevationZ: 0, confidence: 1 } as Wall);
  const reference = [wall("r1", 0, 0, 0, 10), wall("r2", 10, 0, 10, 10), wall("r3", 20, 0, 20, 10), wall("r4", 0, 0, 20, 0), wall("r5", 0, 10, 20, 10)];
  // Les mêmes refends, décalés de 3 m en x ; aucun mur horizontal en commun : y reste ambigu.
  const moving = [wall("m1", 3, 0, 3, 10), wall("m2", 13, 0, 13, 10), wall("m3", 23, 0, 23, 10), wall("m4", 3, 4.3, 8, 4.3), wall("m5", 14, 7.7, 19, 7.7)];
  const plain = registerLevel(reference, moving);
  assert.equal(plain.method, "bounds", "sans planche commune : l'ancien repli, inchangé");
  const sheet = registerLevel(reference, moving, { y: 0 });
  assert.equal(sheet.method, "sheet");
  assert.ok(Math.abs(sheet.offset.x + 3) < 0.05, `x prouvé par les murs : ${sheet.offset.x}`);
  assert.equal(sheet.offset.y, 0, "y lu sur la planche");
});

test("un dessin de 200 000 points a un aperçu et des régions : plus de débordement de pile", async () => {
  const { viewPreviewSvg } = await import("../src/lib/cad/cad-view-preview.ts");
  const { guessDocumentRole } = await import("../src/lib/projects/project-document.ts");
  const document = createCanonicalDocument({ sourceFormat: "dwg", producedBy: "dwg-local", units: "mm" });
  for (let index = 0; index < 120_000; index += 1) document.lines.push({ id: `l${index}`, layer: "MURS", start: { x: (index % 400) * 100, y: Math.floor(index / 400) * 100 }, end: { x: (index % 400) * 100 + 80, y: Math.floor(index / 400) * 100 } });
  assert.ok(viewPreviewSvg(document), "aperçu rendu");
  assert.equal(detectCADViews(document).length, 1);
  // Et le fichier n'est jamais pris pour une photo, même envoyé en « image/vnd.dwg » par le navigateur.
  assert.notEqual(guessDocumentRole("VILLA.dwg", "image/vnd.dwg").type, "reference_image");
  assert.notEqual(guessDocumentRole("plan.dxf", "image/vnd.dxf").type, "reference_image");
});

test("un niveau CAD jugé fidèle n'est plus « une géométrie qui ne correspond pas au dossier » : l'enveloppe reste à confirmer", async () => {
  const { withReliability } = await import("../src/lib/projects/plan-plausibility.ts");
  const { plan } = buildingFromCadDocument(planche(), source);
  const envelope = { code: "NO_PERIMETER_WALL" as const, severity: "blocking" as const, message: "L'enveloppe extérieure reste à confirmer dans les supports CAD.", measured: "des supports dépassent la face fermée", levelId: "level-0" };
  const judged = withReliability(plan, [envelope]);
  assert.equal(judged.sourceFidelity?.status, "faithful");
  assert.equal(judged.reliability?.trustworthy, true);
  assert.equal(judged.reliability?.findings[0]?.severity, "warning", "signalée, à confirmer, jamais bloquante");
  // Sans fidélité mesurée, rien ne change : le constat reste bloquant.
  const unjudged = withReliability({ ...plan, sourceFidelity: undefined }, [envelope]);
  assert.equal(unjudged.reliability?.trustworthy, false);
});
