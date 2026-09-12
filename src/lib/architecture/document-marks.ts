// LECTURE DES COTES ÉCRITES SUR LES FAÇADES, LES COUPES ET LES PLANS DE FAUX PLAFOND
// (ticket « MENUISERIES + FAÇADES + COUPES + HSP », points 4, 5 et 6).
//
// POURQUOI DÉTERMINISTE
//
// Une façade d'exécution ne se devine pas : elle porte ses repères d'altitude en toutes lettres —
// « +0.00m », « Niveau dalle +4.65m », « +8.50m ». Un plan de faux plafond porte ses hauteurs sous
// plafond de la même façon — « hsp 260 », « hsp 370 ». Ce sont des TEXTES du PDF. Les faire relire
// par un modèle de vision coûterait un appel par page pour un résultat moins sûr qu'une lecture
// directe, et exposerait le bâtiment à une hauteur hallucinée.
//
// LA RÈGLE DU TICKET : « Associer chaque cote à son élément réel. Ne pas appliquer toutes les cotes
// à tout le bâtiment. »
//
// Sur le dossier réel, sept altitudes coexistent — +0.00, +0.20, +4.65, +5.65, +6.65, +6.85, +8.10,
// +8.50 — et elles ne décrivent PAS la même chose. Deux seulement sont des planchers (+4.65 et
// +8.10, les seules que le dessin annote « Niveau dalle ») ; +5.65 est un garde-corps de terrasse,
// +8.50 un acrotère, +6.65/+6.85 des éléments d'habillage qui ne sont même pas à la même hauteur
// selon la façade. Les appliquer toutes au bâtiment fabriquerait des niveaux qui n'existent pas.
//
// Ce module lit les cotes ET ce que le dessin en dit sur la même ligne de repère. Ce qui n'est pas
// qualifié reste `unknown` : ce n'est pas une dalle par défaut.
import { normalise } from "../projects/pdf-page-classification.ts";
import type { LevelKey } from "./vertical-constraints.ts";

export interface MarkTextItem { text: string; x: number; y: number }

/** Ce qu'une altitude désigne, quand le dessin le dit. `unknown` n'est jamais promu en plancher. */
export type MarkElement = "ground" | "slab" | "guardrail" | "acroterium" | "cladding" | "pergola" | "lintel" | "eaves" | "ridge" | "unknown";

export interface AltitudeMark {
  altitude: number;
  x: number;
  y: number;
  element: MarkElement;
  /** Le texte qui a qualifié la cote (« Niveau dalle », « Garde corps en verre »). */
  label: string | null;
  documentId: string;
  documentName: string;
  page: number;
}

/** « +4.65m », « -0.50 m », « ±0.00 ». L'unité est le mètre : c'est la convention d'un repère
 *  d'altitude, et le dossier l'écrit explicitement. */
const ALTITUDE = /^([+\-±])\s*(\d{1,2})[.,](\d{2})\s*m?$/;
/** UNE COTE COLLÉE À SON LIBELLÉ. Beaucoup de façades écrivent le repère d'un seul tenant —
 *  « Linteau+2.15 », « Faîtage +4.37 », « Sablière+2.73 » — et la cote n'est alors pas un texte
 *  isolé. La chercher seule laissait passer, sur un dossier réel, la hauteur de linteau (donc la
 *  hauteur des ouvertures) et toute la toiture. Ici le libellé est DANS le même texte : il qualifie
 *  la cote directement, sans avoir à chercher la ligne de rappel. */
const LABELLED_ALTITUDE = /^(.*[A-Za-zÀ-ÿ])\s*([+\-±])\s*(\d{1,2})[.,](\d{2})\s*m?$/;
/** Une cote de repère et son libellé sont portés par la MÊME ligne de rappel, qui traverse tout le
 *  dessin : « Niveau dalle » est écrit à gauche, « +4.65m » à droite, 1 000 points plus loin. C'est
 *  donc l'alignement vertical qui les relie, jamais la distance. */
export const SAME_LINE_PT = 10;

const ELEMENT_WORDS: Array<{ test: RegExp; element: MarkElement; }> = [
  { test: /niveau\s+dalle|\bdalle\b|\bplancher\b/, element: "slab" },
  { test: /garde[\s-]?corps/, element: "guardrail" },
  { test: /acrotere/, element: "acroterium" },
  { test: /pergola/, element: "pergola" },
  { test: /lamelles|habillage|bardage/, element: "cladding" },
  // LE LINTEAU est le dessus des baies : c'est lui qui donne leur HAUTEUR, que le plan ne porte pas.
  { test: /linteau/, element: "lintel" },
  // LA SABLIÈRE est le haut du mur, où la charpente s'appuie ; LE FAÎTAGE, le point le plus haut de
  // la toiture. Les deux ensemble donnent la pente d'un toit, et donc un toit.
  { test: /sabliere|panne\s*sabliere/, element: "eaves" },
  { test: /faitage|faîtage/, element: "ridge" },
];

/** Relève les repères d'altitude d'une façade ou d'une coupe, avec l'élément que le dessin leur
 *  associe sur la même ligne. */
export function readAltitudeMarks(input: { texts: MarkTextItem[]; documentId: string; documentName: string; page: number }): AltitudeMark[] {
  const marks: AltitudeMark[] = [];
  for (const item of input.texts) {
    const text = item.text.trim();
    const match = ALTITUDE.exec(text);
    const labelled = match ? null : LABELLED_ALTITUDE.exec(text);
    if (!match && !labelled) continue;
    const parts = match ?? labelled!;
    const offset = match ? 0 : 1;
    const magnitude = Number(`${parts[2 + offset]}.${parts[3 + offset]}`);
    const altitude = parts[1 + offset] === "-" ? -magnitude : magnitude;
    let element: MarkElement = altitude === 0 ? "ground" : "unknown";
    let label: string | null = null;
    // Le libellé collé à la cote la qualifie lui-même ; sinon, c'est la ligne de rappel qui les
    // relie — « Niveau dalle » à gauche, « +4.65m » mille points plus loin à droite.
    const carried = labelled ? labelled[1].trim() : null;
    const own = carried ? ELEMENT_WORDS.find((entry) => entry.test.test(normalise(carried))) : undefined;
    if (carried) label = carried;
    if (own) element = own.element;
    const sameLine = own ? [] : input.texts.filter((other) => other !== item && Math.abs(other.y - item.y) <= SAME_LINE_PT);
    for (const other of sameLine) {
      const found = ELEMENT_WORDS.find((entry) => entry.test.test(normalise(other.text)));
      if (!found) continue;
      element = found.element;
      label = other.text;
      break;
    }
    marks.push({ altitude, x: item.x, y: item.y, element, label, documentId: input.documentId, documentName: input.documentName, page: input.page });
  }
  return marks;
}

export interface FloorAssignment { level: LevelKey; elevation: number; from: "slab-mark" | "lowest-mark" | "ground" }

export interface ElevationModel {
  /** Altitude de référence du dossier : le 0.00. */
  ground: number;
  /** Plancher fini de chaque niveau RÉELLEMENT présent dans les plans. Aucun niveau créé ici. */
  floors: FloorAssignment[];
  /** Dalle de couverture, au-dessus du dernier niveau. `null` si le dossier ne la cote pas. */
  roofSlab: number | null;
  /** Hauteur d'acrotère : ce qui dépasse la dalle de couverture. */
  acroterium: number | null;
  /** Point le plus haut coté du dossier. */
  highest: number | null;
  /** Les cotes qui ne sont NI le sol NI un plancher : garde-corps, acrotères, habillages. Elles
   *  contraignent un élément, pas le bâtiment entier — c'est l'exigence explicite du ticket. */
  elements: AltitudeMark[];
  /** Ce qui n'a pas pu être rattaché, et pourquoi. Jamais appliqué en silence. */
  unassigned: Array<{ altitude: number; reason: string }>;
}

/** Écart en dessous duquel deux repères lus sur deux façades différentes sont la même cote. */
export const ALTITUDE_TOLERANCE_M = 0.005;

/** Rattache les altitudes lues aux niveaux QUE LES PLANS ONT DÉCIDÉS. Ce module ne crée jamais un
 *  niveau : `levels` vient des plans d'étage, et une cote qui ne correspond à aucun d'eux devient un
 *  élément ou reste non rattachée. */
export function associateAltitudes(marks: AltitudeMark[], levels: LevelKey[], options: { knownSlabs?: number[] } = {}): ElevationModel {
  const unique = new Map<string, AltitudeMark>();
  for (const mark of marks) {
    const key = mark.altitude.toFixed(2);
    const existing = unique.get(key);
    // Une cote qualifiée (« Niveau dalle ») l'emporte sur la même cote lue sans libellé sur une
    // autre façade : c'est la même altitude, et l'une des deux planches dit ce qu'elle désigne.
    if (!existing || (existing.element === "unknown" && mark.element !== "unknown")) unique.set(key, mark);
  }
  const all = [...unique.values()].sort((first, second) => first.altitude - second.altitude);
  const ground = all.find((mark) => mark.element === "ground")?.altitude ?? 0;
  // UNE COTE QUALIFIÉE AILLEURS DANS LE MÊME DOSSIER RESTE QUALIFIÉE ICI. Les coupes du dossier réel
  // portent exactement les mêmes altitudes que les façades — +0.20, +4.65, +8.10 — mais ne les
  // annotent pas « Niveau dalle » : le repère est écrit sur la façade, la coupe se contente de le
  // reporter. Sans ce report, une coupe ne pouvait rien contraindre et repartait vers une lecture
  // par vision : un appel payant, plus lent et moins sûr, pour une information déjà lue.
  //
  // Ce n'est pas une déduction : c'est la MÊME altitude du MÊME bâtiment, déjà nommée par un
  // document du dossier. Une altitude que rien n'a jamais qualifiée n'en profite pas.
  const known = new Set((options.knownSlabs ?? []).map((value) => value.toFixed(2)));
  const slabs = all.filter((mark) => mark.element === "slab" || known.has(mark.altitude.toFixed(2))).sort((first, second) => first.altitude - second.altitude);

  const floors: FloorAssignment[] = [];
  const unassigned: ElevationModel["unassigned"] = [];
  // SANS COTE « Niveau dalle », AUCUN PLANCHER N'EST ATTRIBUÉ. Les coupes du dossier réel portent
  // les mêmes altitudes que les façades mais ne les annotent pas : rien n'y distingue le plancher
  // de l'étage du garde-corps de la terrasse. Choisir « la plus haute » ou « la plus basse » y
  // placerait un plancher au petit bonheur — on préfère ne rien dire, et le dire.
  if (slabs.length === 0) {
    for (const mark of all) if (mark.element !== "ground") unassigned.push({ altitude: mark.altitude, reason: "Aucune cote « Niveau dalle » sur ce document : les altitudes ne peuvent être rattachées à aucun plancher." });
  } else if (levels.length > 0) {
    // LE PLANCHER DU NIVEAU LE PLUS BAS n'est presque jamais annoté « Niveau dalle » : il n'y a rien
    // en dessous à coter. C'est le repère le plus haut situé SOUS la première dalle et au-dessus du
    // sol — sur le dossier réel, le +0.20 que les quatre façades portent. À défaut, le 0.00.
    const firstSlab = slabs[0]?.altitude ?? Infinity;
    const candidate = all.filter((mark) => mark.altitude > ground && mark.altitude < firstSlab && mark.element !== "slab").pop();
    floors.push(candidate
      ? { level: levels[0], elevation: candidate.altitude, from: "lowest-mark" }
      : { level: levels[0], elevation: ground, from: "ground" });
    for (let index = 1; index < levels.length; index += 1) {
      const slab = slabs[index - 1];
      if (!slab) { unassigned.push({ altitude: Number.NaN, reason: `Aucune cote « Niveau dalle » pour le plancher du niveau ${levels[index]}.` }); continue; }
      floors.push({ level: levels[index], elevation: slab.altitude, from: "slab-mark" });
    }
  }

  // La dalle de COUVERTURE est celle qui vient au-dessus du dernier niveau : elle ferme le bâtiment
  // et ne porte aucun plancher habitable.
  const roofSlab = floors.length > 0 && slabs.length >= levels.length && levels.length > 0 ? slabs[levels.length - 1]?.altitude ?? null : null;
  const usedFloors = new Set(floors.map((floor) => floor.elevation.toFixed(2)));
  const elements = all.filter((mark) => mark.element !== "ground" && !usedFloors.has(mark.altitude.toFixed(2)) && (roofSlab === null || Math.abs(mark.altitude - roofSlab) > ALTITUDE_TOLERANCE_M));
  const highest = all.length > 0 ? all[all.length - 1].altitude : null;
  const acroterium = roofSlab !== null && highest !== null && highest > roofSlab ? Number((highest - roofSlab).toFixed(3)) : null;

  return { ground, floors, roofSlab, acroterium, highest, elements, unassigned };
}

// --- ALLÈGES (plans d'étage) --------------------------------------------------------------------

/** UNE ALLÈGE est la hauteur du DESSOUS d'une baie au-dessus du sol fini. Un plan d'étage l'écrit à
 *  côté de chaque menuiserie — « All 0.90 vr », « All 1.20 vi vf », « All 0.00 » — et c'est une
 *  mesure : elle dit où l'ouverture commence. Avec l'altitude de LINTEAU relevée sur une façade,
 *  elle donne la hauteur de l'ouverture sans qu'aucune valeur soit supposée.
 *
 *  Le suffixe (« vr » pour volet roulant, « vi vf » pour vitrage isolant / verre feuilleté) décrit
 *  la menuiserie, pas sa géométrie : il est conservé tel quel dans le libellé, jamais interprété. */
export interface SillMark {
  /** Hauteur d'allège, en MÈTRES. */
  sill: number;
  /** Position sur la page, dans l'unité des textes fournis — l'appelant connaît l'échelle. */
  x: number;
  y: number;
  label: string;
}

/** Une allège va du ras du sol à un appui haut de fenêtre ; au-delà, ce n'est plus une allège. */
const PLAUSIBLE_SILL: [number, number] = [0, 2.5];
const SILL = /^all(?:[èe]ge)?\.?\s*[:=]?\s*(\d{1,2})[.,](\d{1,2})\b/i;

export function readSillMarks(texts: MarkTextItem[]): SillMark[] {
  const marks: SillMark[] = [];
  for (const item of texts) {
    const match = SILL.exec(item.text.trim());
    if (!match) continue;
    const sill = Number(`${match[1]}.${match[2]}`);
    if (!Number.isFinite(sill) || sill < PLAUSIBLE_SILL[0] || sill > PLAUSIBLE_SILL[1]) continue;
    marks.push({ sill, x: item.x, y: item.y, label: item.text.trim() });
  }
  return marks;
}

/** L'ALTITUDE DE LINTEAU du dossier, quand ses façades s'accordent. Plusieurs façades cotent le même
 *  linteau ; elles doivent dire la même chose. Deux valeurs différentes décrivent deux ouvrages, et
 *  rien ici ne dit lequel va à quelle baie — on préfère alors ne rien affirmer. */
export function dossierLintel(marks: AltitudeMark[]): number | null {
  const values = [...new Set(marks.filter((mark) => mark.element === "lintel").map((mark) => mark.altitude))];
  return values.length === 1 ? values[0] : null;
}

/** LA TOITURE QUE LE DOSSIER COTE : la naissance des pans et leur faîtage, en altitudes absolues.
 *
 *  Une façade d'exécution cote sa SABLIÈRE et son FAÎTAGE en toutes lettres. Ces deux altitudes
 *  suffisent à poser une couverture à deux pans exacte — sa base, sa hauteur, donc sa pente — là où
 *  l'outil n'en propose aujourd'hui qu'un aperçu à 1,60 m de faîtage.
 *
 *  Contrairement au linteau, plusieurs sablières ne se contredisent PAS : un bâtiment à décrochés
 *  en cote une par corps. C'est la PLUS BASSE qui donne la naissance du toit — celle où le pan
 *  rencontre la façade la moins haute —, et le faîtage le plus haut qui en donne le sommet. Un
 *  faîtage qui ne dépasse pas sa sablière ne décrit pas une couverture : rien n'est alors affirmé. */
export function dossierRoof(marks: AltitudeMark[]): { eavesZ: number; ridgeZ: number } | null {
  const eaves = marks.filter((mark) => mark.element === "eaves").map((mark) => mark.altitude);
  const ridges = marks.filter((mark) => mark.element === "ridge").map((mark) => mark.altitude);
  if (eaves.length === 0 || ridges.length === 0) return null;
  const eavesZ = Math.min(...eaves), ridgeZ = Math.max(...ridges);
  return ridgeZ > eavesZ ? { eavesZ, ridgeZ } : null;
}

// --- HAUTEURS SOUS PLAFOND (plans de faux plafond) ----------------------------------------------

export interface CeilingHeightMark {
  /** Hauteur sous plafond, en MÈTRES. */
  height: number;
  /** Position sur la page, en points — convertie en mètres par l'appelant, avec l'échelle de CETTE
   *  page. Le module ne connaît aucune échelle : il lit ce qui est écrit et où. */
  x: number;
  y: number;
  documentId: string;
  documentName: string;
  page: number;
}

/** « hsp 260 » (centimètres), « hsp 2.70 » (mètres) : le dossier réel écrit les deux. Le point
 *  décimal tranche — un nombre entier de cette colonne est toujours en centimètres. Le sigle
 *  s'écrit aussi ponctué (« H.S.P : 2,70 »), et c'est la même mention. */
const CEILING = /\bh\.?\s*s\.?\s*p\.?\s*[:=]?\s*(\d{1,3})(?:[.,](\d{1,2}))?\b/i;
/** Bornes de vraisemblance d'une hauteur sous plafond, en mètres. 7,20 m existe réellement dans le
 *  dossier — c'est le vide sur le rez-de-chaussée — d'où une borne haute généreuse. */
const PLAUSIBLE_CEILING: [number, number] = [1.8, 12];

/** La hauteur sous plafond écrite dans UN texte, en mètres — ou `null` s'il n'en porte pas. */
export function ceilingHeightOf(text: string): number | null {
  const match = CEILING.exec(text.trim());
  if (!match) return null;
  const height = match[2] === undefined ? Number(match[1]) / 100 : Number(`${match[1]}.${match[2]}`);
  return Number.isFinite(height) && height >= PLAUSIBLE_CEILING[0] && height <= PLAUSIBLE_CEILING[1] ? height : null;
}

export function readCeilingHeights(input: { texts: MarkTextItem[]; documentId: string; documentName: string; page: number }): CeilingHeightMark[] {
  const marks: CeilingHeightMark[] = [];
  for (const item of input.texts) {
    const height = ceilingHeightOf(item.text);
    if (height === null) continue;
    marks.push({ height, x: item.x, y: item.y, documentId: input.documentId, documentName: input.documentName, page: input.page });
  }
  return marks;
}

/** LA HAUTEUR SOUS PLAFOND D'UNE PLANCHE ENTIÈRE. Beaucoup de plans d'architecte notent « HSP 2.50 »
 *  dans leurs pièces : c'est une MESURE, et sans elle le produit dresse ses murs à une hauteur
 *  d'aperçu. Deux prudences, et elles sont ce qui distingue une lecture d'une supposition : la
 *  valeur doit être architecturalement possible (`readCeilingHeights` s'en charge), et la planche ne
 *  doit en annoncer qu'UNE SEULE. Un plan qui écrit 2,50 ici et 3,20 là décrit deux volumes, et rien
 *  dans ces textes ne dit lequel va à quel mur — on préfère alors ne rien affirmer.
 *
 *  Attribuer chaque hauteur à sa pièce est un autre travail, déjà outillé pour les plans de faux
 *  plafond : voir `readCeilingHeights`, qui rend les positions. */
export interface PlateCeilingHeight { metres: number; occurrences: number; notes: string[] }
export function plateCeilingHeight(texts: Array<{ text: string }>): PlateCeilingHeight | null {
  const found = new Map<number, string[]>();
  for (const item of texts) {
    const height = ceilingHeightOf(item.text);
    if (height === null) continue;
    found.set(height, [...(found.get(height) ?? []), item.text.trim()]);
  }
  if (found.size !== 1) return null;
  const [metres, notes] = [...found][0];
  return { metres, occurrences: notes.length, notes };
}

/** Les VIDES annoncés en toutes lettres sur un plan (« Vide sur RDC »). Ils ne créent aucune
 *  géométrie : ils confirment qu'une hauteur sous plafond supérieure à celle du niveau est une
 *  double hauteur voulue, et non une lecture ratée.
 *
 *  LE NIVEAU CITÉ EST CELUI QUE LE VIDE TRAVERSE, pas celui du plan qui l'écrit : « Vide sur RDC »
 *  est imprimé sur le plan de l'ÉTAGE — c'est de là qu'on voit le trou — et il décrit le volume du
 *  rez-de-chaussée. L'attribuer au plan qui le porte le rattacherait au mauvais niveau. */
export function readVoidLabels(texts: MarkTextItem[]): Array<{ text: string; level: LevelKey | null }> {
  return texts
    .filter((item) => /\bvide\s+sur\b|\bdouble\s+hauteur\b/.test(normalise(item.text)))
    .map((item) => {
      const normalised = normalise(item.text);
      const level = /\brdc\b|rez[ -]de[ -]chauss/.test(normalised) ? "0"
        : /\bsous[ -]?sol\b/.test(normalised) ? "-1"
        : /\betage\b/.test(normalised) ? "1"
        : null;
      return { text: item.text, level };
    });
}

// --- PASSERELLE VERS LE CROISEMENT DÉJÀ EN PLACE ------------------------------------------------
//
// Le croisement des documents (vertical-constraints.ts) existe, il est testé, et il applique déjà
// les règles « une coupe ne crée jamais un niveau » et « une cote explicite prime si elle est
// fiable ». On ne le refait pas : la lecture déterministe produit exactement le même contrat que la
// lecture par vision, et entre par la même porte.

/** Confiance d'une lecture DÉTERMINISTE : les cotes sont extraites telles qu'écrites, et la seule
 *  incertitude restante est l'association cote → élément. Au-dessus de RELIABLE_READING, donc
 *  prioritaire sur une hauteur estimée — ce qui est le comportement voulu. */
export const DETERMINISTIC_CONFIDENCE = 0.92;

/** Traduit le modèle altimétrique en lecture de document. `slabThickness` sert à déduire la hauteur
 *  libre du DERNIER niveau : les niveaux inférieurs se déduisent de deux planchers consécutifs (le
 *  croisement le fait déjà), mais le dernier n'a pas de plancher au-dessus de lui — seulement la
 *  dalle de couverture. */
export function elevationLevelsOf(model: ElevationModel, slabThickness: number): Array<{ level: LevelKey; floorElevation: number; ceilingHeight?: number }> {
  return model.floors.map((floor, index) => {
    const last = index === model.floors.length - 1;
    const ceiling = last && model.roofSlab !== null ? Number((model.roofSlab - floor.elevation - slabThickness).toFixed(3)) : null;
    return { level: floor.level, floorElevation: floor.elevation, ...(ceiling !== null && ceiling > 0 ? { ceilingHeight: ceiling } : {}) };
  });
}
