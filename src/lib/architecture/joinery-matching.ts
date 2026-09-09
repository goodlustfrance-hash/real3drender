// RAPPROCHEMENT PLAN ↔ REPÉRAGE MENUISERIE (ticket « MENUISERIES + FAÇADES + COUPES + HSP »,
// point 3).
//
// LES DEUX MOITIÉS D'UNE OUVERTURE
//
// Le plan donne un TROU MESURÉ : sa position exacte dans un mur et sa largeur. Le repérage donne une
// FICHE : hauteur, allège, linteau, matériau, type d'ouvrant. Aucun des deux ne suffit — et rien ne
// les relie, sinon le repère « P-7 » écrit sur le plan à côté du trou.
//
// L'ORDRE DE PRIORITÉ EST CELUI DU TICKET, et il n'est pas négociable :
//   1. le repère textuel présent sur le plan ;
//   2. le niveau ;
//   3. la position ;
//   4. la largeur mesurée ;
//   5. la cohérence de façade.
//
// « Ne jamais matcher uniquement "par largeur" si plusieurs ouvertures possibles » : une villa a
// quatorze portes dont neuf font 0,95 m. Rapprocher à la largeur seule en attribuerait une au
// hasard, et la fiche fausse serait ensuite indiscernable d'une fiche juste. Quand plusieurs
// ouvertures conviennent, ce module ne tranche pas : il le DIT.
//
// Ce module ne crée aucune ouverture et n'en déplace aucune : une fiche sans trou correspondant
// ressort en avertissement (« le tableau menuiserie enrichit une ouverture existante »).
import type { Coordinate, Opening } from "../../types";
import type { JoineryItem } from "./menuiserie-schedule.ts";

/** Un repère lu SUR LE PLAN, avec sa position en mètres dans le repère du plan. */
export interface PlanMark { reference: string; position: Coordinate }

export type MatchMethod = "reference-mark" | "width-unique" | "documented-bay";

export interface JoineryMatch {
  openingId: string;
  reference: string;
  method: MatchMethod;
  confidence: number;
  /** Distance entre le repère écrit et l'ouverture retenue, en mètres. */
  distance: number | null;
  /** Écart entre la largeur MESURÉE sur le plan et la largeur du tableau, en mètres. */
  widthDelta: number | null;
  documentId: string;
  page: number;
  warnings: string[];
}

export interface MatchingResult {
  matches: JoineryMatch[];
  /** Fiches du tableau qu'aucune ouverture du plan ne porte. Avertissement, jamais invention. */
  unmatchedItems: Array<{ reference: string; reason: string }>;
  /** Repères écrits sur le plan sans fiche correspondante dans le tableau. */
  unmatchedMarks: Array<{ reference: string; reason: string }>;
  /** Ouvertures restées GÉNÉRIQUES : mesurées, mais sans hauteur ni nature. */
  unmatchedOpenings: string[];
}

/** Un repère est écrit à côté de son ouverture, souvent décalé hors du mur pour rester lisible.
 *  Au-delà de cette distance, ce n'est plus « à côté » : c'est une autre pièce. Mesuré sur le
 *  dossier réel, les repères tombent tous à moins de 2 m de leur baie. */
export const MAX_MARK_DISTANCE_M = 3;
/** Écart admis entre la largeur mesurée dans la maçonnerie et la largeur du tableau. Le trou de
 *  maçonnerie est un peu plus large que la menuiserie (jeu de pose, tableau, feuillure). */
export const WIDTH_TOLERANCE_M = 0.25;

const distanceBetween = (first: Coordinate, second: Coordinate): number => Math.hypot(first.x - second.x, first.y - second.y);

/** Rapproche les fiches du tableau des ouvertures MESURÉES d'un niveau. */
export function matchJoinery(input: {
  openings: Array<Pick<Opening, "id" | "position" | "width">>;
  marks: PlanMark[];
  items: JoineryItem[];
  documentId: string;
  page: number;
}): MatchingResult {
  const byReference = new Map(input.items.map((item) => [item.reference, item] as const));
  const takenOpenings = new Set<string>();
  const takenReferences = new Set<string>();
  const matches: JoineryMatch[] = [];
  const unmatchedMarks: MatchingResult["unmatchedMarks"] = [];

  // --- 1. LE REPÈRE ÉCRIT SUR LE PLAN -------------------------------------------------------
  //
  // C'est le rapprochement le plus sûr : le dessinateur a lui-même désigné l'ouverture. Position et
  // largeur ne servent alors qu'à choisir LAQUELLE des ouvertures voisines il désignait, et à
  // vérifier que le trou mesuré a bien la largeur annoncée.
  const candidates: Array<{ mark: PlanMark; opening: (typeof input.openings)[number]; distance: number; widthDelta: number | null; cost: number }> = [];
  const marked = new Set(input.marks.map((mark) => mark.reference));
  for (const mark of input.marks) {
    const item = byReference.get(mark.reference);
    if (!item) {
      unmatchedMarks.push({ reference: mark.reference, reason: "Repère écrit sur le plan mais absent du repérage menuiserie : hauteur et allège inconnues." });
      continue;
    }
    for (const opening of input.openings) {
      const distance = distanceBetween(mark.position, opening.position);
      if (distance > MAX_MARK_DISTANCE_M) continue;
      const widthDelta = typeof opening.width === "number" ? Number((opening.width - item.width).toFixed(3)) : null;
      // La largeur départage deux ouvertures voisines : à 20 cm près, un mètre d'écart de largeur
      // pèse autant qu'un mètre d'écart de position.
      const cost = distance + (widthDelta === null ? 0.5 : Math.abs(widthDelta));
      candidates.push({ mark, opening, distance, widthDelta, cost });
    }
  }
  candidates.sort((first, second) => first.cost - second.cost);
  for (const candidate of candidates) {
    if (takenOpenings.has(candidate.opening.id) || takenReferences.has(candidate.mark.reference)) continue;
    const item = byReference.get(candidate.mark.reference)!;
    const warnings: string[] = [];
    if (candidate.widthDelta !== null && Math.abs(candidate.widthDelta) > WIDTH_TOLERANCE_M) {
      warnings.push(`Largeur mesurée sur le plan ${(item.width + candidate.widthDelta).toFixed(2)} m contre ${item.width.toFixed(2)} m au repérage (écart ${candidate.widthDelta > 0 ? "+" : ""}${candidate.widthDelta.toFixed(2)} m).`);
    }
    takenOpenings.add(candidate.opening.id);
    takenReferences.add(candidate.mark.reference);
    matches.push({
      openingId: candidate.opening.id,
      reference: candidate.mark.reference,
      method: "reference-mark",
      // Un repère écrit est une désignation directe. Une largeur qui ne suit pas ne l'annule pas —
      // elle la rend moins sûre, et le dit.
      confidence: warnings.length > 0 ? 0.6 : 0.95,
      distance: Number(candidate.distance.toFixed(3)),
      widthDelta: candidate.widthDelta,
      documentId: input.documentId,
      page: input.page,
      warnings,
    });
  }

  // --- 2. LA LARGEUR, ET SEULEMENT SI ELLE DÉSIGNE UNE SEULE OUVERTURE ------------------------
  const unmatchedItems: MatchingResult["unmatchedItems"] = [];
  for (const item of input.items) {
    if (takenReferences.has(item.reference)) continue;
    const fits = input.openings.filter((opening) => !takenOpenings.has(opening.id) && typeof opening.width === "number" && Math.abs(opening.width - item.width) <= WIDTH_TOLERANCE_M);
    // Le motif du refus doit être exploitable : « le repère est là mais le trou n'a pas été isolé »
    // et « le trou est là mais rien ne dit lequel » appellent des corrections opposées.
    if (fits.length === 0) {
      unmatchedItems.push({
        reference: item.reference,
        reason: marked.has(item.reference)
          ? `Repère « ${item.reference} » écrit sur le plan, mais aucune ouverture libre de ${item.width.toFixed(2)} m mesurée à moins de ${MAX_MARK_DISTANCE_M} m : le trou correspondant n'a pas été isolé.`
          : `Aucune ouverture de ${item.width.toFixed(2)} m mesurée sur ce plan : la fiche n'a été appliquée à rien.`,
      });
      continue;
    }
    if (fits.length > 1) {
      // EXIGENCE EXPLICITE DU TICKET. Choisir « la plus proche » serait un choix arbitraire présenté
      // comme une mesure.
      unmatchedItems.push({ reference: item.reference, reason: `${fits.length} ouvertures de ${item.width.toFixed(2)} m sur ce plan et aucun repère exploitable : rapprochement impossible sans arbitraire.` });
      continue;
    }
    takenOpenings.add(fits[0].id);
    takenReferences.add(item.reference);
    matches.push({
      openingId: fits[0].id,
      reference: item.reference,
      method: "width-unique",
      confidence: 0.7,
      distance: null,
      widthDelta: Number(((fits[0].width ?? 0) - item.width).toFixed(3)),
      documentId: input.documentId,
      page: input.page,
      warnings: [],
    });
  }

  return { matches, unmatchedItems, unmatchedMarks, unmatchedOpenings: input.openings.filter((opening) => !takenOpenings.has(opening.id)).map((opening) => opening.id) };
}

/** Les repères tels qu'ils sont écrits sur un plan : « P-7 », « B-12 », « F-3 » — ou collés, « A10 »,
 *  comme sur une nomenclature aluminium. Le libellé canonique « A-10 » est le même des deux côtés. */
export const PLAN_MARK = /^([A-Z])\s*-?\s*(\d{1,2})$/;

/** Relève les repères d'un plan et les ramène en MÈTRES avec l'échelle de la page. */
export function readPlanMarks(texts: Array<{ text: string; x: number; y: number }>, metresPerPoint: number): PlanMark[] {
  const marks: PlanMark[] = [];
  for (const item of texts) {
    const match = PLAN_MARK.exec(item.text.trim());
    if (!match) continue;
    marks.push({ reference: `${match[1]}-${Number(match[2])}`, position: { x: item.x * metresPerPoint, y: item.y * metresPerPoint } });
  }
  return marks;
}
