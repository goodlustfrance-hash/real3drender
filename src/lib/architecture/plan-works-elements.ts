// DES OUVRAGES LUS SUR UN PLAN AUX VOLUMES DE LA MAQUETTE (voir plan-import/terrace-works.ts).
//
// Le plan donne l'emprise, dans le repère de sa page ; la maquette veut des volumes, dans le repère
// du bâtiment et à la bonne altitude. Ce module fait ce passage, et rien d'autre : il ne lit rien.
//
// CE QUI VIENT DU DOSSIER : l'emprise de chaque ouvrage, son niveau, et — si une façade l'écrit —
// que les garde-corps sont en verre. CE QUI EST UNE PRÉSENTATION, et le dit (`thicknessStatus`) :
// les hauteurs (garde-corps d'un mètre, margelle du bassin, épaisseur des lames).
import type { Coordinate, Level } from "../../types/index.ts";
import type { PlanWorks } from "../plan-import/terrace-works.ts";
import type { DocumentaryReference, FacadeElement, SurfaceFinish } from "./documented-presentation.ts";

export const WORK_SIZES = {
  guardrailHeightM: 1, glassThicknessM: 0.03, parapetThicknessM: 0.15,
  /** Lames de pergola : posées juste sous le plancher du niveau qui les dessine. */
  beamDropM: 0.45, beamDepthM: 0.18,
  tubRimHeightM: 0.7, tubRimM: 0.12, tubWaterDropM: 0.12,
} as const;
const WOOD = "#8b5e3c", SHELL = "#eceae4";

export function elementsFromPlanWorks(input: { works: PlanWorks; level: Level; offset: Coordinate; source: DocumentaryReference; glassGuardrails: boolean }): { elements: FacadeElement[]; finishes: SurfaceFinish[] } {
  const { works, level, offset, source, glassGuardrails } = input;
  const shift = (point: Coordinate) => ({ x: Math.round((point.x + offset.x) * 1000) / 1000, y: Math.round((point.y + offset.y) * 1000) / 1000 });
  const base = level.elevationZ;
  const elements: FacadeElement[] = [], finishes: SurfaceFinish[] = [];
  const finish = (id: string, type: SurfaceFinish["type"], label: string, colour: string) =>
    finishes.push({ id: `finish:${id}`, type, targetSurface: { kind: "facade-element", id }, sourceLabel: label, sources: [{ ...source, label }], confidence: 0.8, presentationColour: colour });
  works.guardrails.forEach((rail, index) => {
    elements.push({ id: `works:${level.id}:garde-corps:${index}`, kind: glassGuardrails ? "guardrail" : "parapet", start: shift(rail.start), end: shift(rail.end), bottomZ: base, topZ: base + WORK_SIZES.guardrailHeightM,
      levelId: level.id, thickness: glassGuardrails ? WORK_SIZES.glassThicknessM : WORK_SIZES.parapetThicknessM, thicknessStatus: "presentation", sources: [{ ...source, label: "Garde-corps de terrasse" }] });
  });
  works.beams.forEach((beam, index) => {
    const id = `works:${level.id}:pergola:${index}`;
    elements.push({ id, kind: "screen", start: shift(beam.start), end: shift(beam.end), bottomZ: base - WORK_SIZES.beamDropM, topZ: base - WORK_SIZES.beamDropM + WORK_SIZES.beamDepthM,
      levelId: level.id, thickness: beam.width, thicknessStatus: "documented", sources: [{ ...source, label: "Pergola en bois" }] });
    finish(id, "wood", "Pergola en bois", WOOD);
  });
  works.tubs.forEach((tub, index) => {
    const a = shift({ x: tub.minX, y: tub.minY }), b = shift({ x: tub.maxX, y: tub.maxY });
    const rim = WORK_SIZES.tubRimM, top = base + WORK_SIZES.tubRimHeightM, midY = (a.y + b.y) / 2;
    const sides: Array<[Coordinate, Coordinate]> = [[{ x: a.x, y: a.y + rim / 2 }, { x: b.x, y: a.y + rim / 2 }], [{ x: a.x, y: b.y - rim / 2 }, { x: b.x, y: b.y - rim / 2 }], [{ x: a.x + rim / 2, y: a.y }, { x: a.x + rim / 2, y: b.y }], [{ x: b.x - rim / 2, y: a.y }, { x: b.x - rim / 2, y: b.y }]];
    sides.forEach(([start, end], side) => {
      const id = `works:${level.id}:bassin:${index}:margelle:${side}`;
      elements.push({ id, kind: "parapet", start, end, bottomZ: base, topZ: top, levelId: level.id, thickness: rim, thicknessStatus: "presentation", sources: [{ ...source, label: tub.label }] });
      finish(id, "documented-colour", tub.label, SHELL);
    });
    // Le plan d'eau : une lame translucide, à quelques centimètres sous la margelle.
    elements.push({ id: `works:${level.id}:bassin:${index}:eau`, kind: "guardrail", start: { x: a.x + rim, y: midY }, end: { x: b.x - rim, y: midY }, bottomZ: top - WORK_SIZES.tubWaterDropM - 0.04, topZ: top - WORK_SIZES.tubWaterDropM,
      levelId: level.id, thickness: Math.max(0.2, b.y - a.y - 2 * rim), thicknessStatus: "presentation", sources: [{ ...source, label: tub.label }] });
  });
  return { elements, finishes };
}
