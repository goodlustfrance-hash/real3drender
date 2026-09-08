// LECTURE DU REPÉRAGE MENUISERIE (ticket « MENUISERIES + FAÇADES + COUPES + HSP », point 2).
//
// CE QUE CE MODULE APPORTE
//
// Après la lecture vectorielle du plan, une ouverture est un TROU MESURÉ dans un mur : sa largeur
// et sa position sont exactes, mais elle n'a ni hauteur, ni allège, ni nature — un plan est une
// coupe horizontale, il ne les porte pas. Le repérage menuiserie, lui, porte tout cela, pour chaque
// référence : « P-1 | Bois | 280/160 | allège - | linteau 280 | Porte pivot ».
//
// C'est donc la moitié manquante de l'ouverture, et elle est ÉCRITE dans le dossier. Aucun modèle
// n'a besoin de la deviner.
//
// RÈGLE NON NÉGOCIABLE DU TICKET
//
// « Le tableau menuiserie enrichit une ouverture existante. Il ne crée jamais un mur. » Ce module
// ne produit donc aucune géométrie : il produit une liste de FICHES, que joinery-matching.ts
// rapproche ensuite d'ouvertures déjà mesurées. Une fiche sans ouverture correspondante ressort en
// avertissement, jamais en trou percé quelque part au jugé.
//
// L'OUVRAGE VOISIN NE DOIT PAS CONTAMINER LA VILLA
//
// La page 9 du dossier réel porte, dans la même planche, l'étage de la villa ET le bâtiment « Loge
// Gardien » — avec des repères qui se répètent (P-1, P-2, F-1 des deux côtés). Les distinguer n'est
// pas une heuristique : la colonne « Niveau » est une cellule fusionnée, et le trait horizontal qui
// la coupe est dessiné dans le PDF (voir pdf-ruled-grid.ts). Une fiche portant un ouvrage nommé est
// conservée avec son nom et écartée de la villa par l'appelant.
import { readRuledGrid, type GridTextItem, type RuledGrid } from "../plan-import/pdf-ruled-grid.ts";
import { normalise } from "../projects/pdf-page-classification.ts";
import type { VectorSegment } from "../plan-import/pdf-vector-walls.ts";
import type { LevelKey } from "./vertical-constraints.ts";

export type JoineryKind = "porte" | "fenetre" | "baie";

/** Un vantail d'un ensemble composé (« Composée : - Porte 280/160 - Fenêtres fixe 280/60 »).
 *  Conservé tel quel : le trou dans le mur est l'ensemble, mais la composition reste vérifiable. */
export interface JoineryPart { height: number; width: number; sill?: number; leaves?: number; operation?: string }

/** UNE FICHE du repérage. Toutes les longueurs sont en MÈTRES. Un champ absent reste absent : le
 *  tableau ne le disait pas, et une valeur par défaut se ferait passer pour une lecture. */
export interface JoineryItem {
  documentId?: string;
  reference: string;
  kind: JoineryKind;
  /** Niveau tel que la colonne « Niveau » le nomme. `null` = la cellule ne le dit pas. */
  level: LevelKey | null;
  /** Ouvrage nommé par la cellule « Niveau » — « Loge gardien ». `null` = l'ouvrage principal. */
  structure: string | null;
  width: number;
  height: number;
  /** Allège. `0` quand le tableau écrit « - » : c'est une lecture, pas une valeur par défaut. */
  sill: number | null;
  lintel: number | null;
  material: string | null;
  /** Type d'ouvrant, tel qu'écrit : « Porte battante simple », « Coulisse 2 vantaux ». */
  operation: string | null;
  leaves: number | null;
  composed: boolean;
  /** `true` quand les composants sont SUPERPOSÉS (même largeur) et non juxtaposés. */
  stacked: boolean;
  parts: JoineryPart[];
  page: number;
  confidence: number;
  /** Ce que la fiche a d'incohérent AVEC ELLE-MÊME (allège + hauteur ≠ linteau). Jamais corrigé en
   *  silence : le ticket interdit de résoudre un conflit sans le dire. */
  issues: string[];
}

export interface MenuiserieScheduleReading {
  documentId: string;
  documentName: string;
  page: number;
  items: JoineryItem[];
  /** Lignes repérées mais illisibles : le dire évite de faire passer un tableau amputé pour complet. */
  unreadable: Array<{ reference: string | null; reason: string }>;
}

const REFERENCE = /^([A-Z])\s*-\s*(\d{1,2})$/;
/** « 280/160 » = HAUTEUR / LARGEUR en centimètres. L'ordre est celui du dossier, et il est
 *  vérifiable : la fiche P-8 porte « 245/100 » avec un linteau à 245 — c'est bien la hauteur qui
 *  vient en premier. */
const DIMENSION = /(\d{2,3})\s*\/\s*(\d{2,3})/g;
const SECTION_HEADER = /les\s+(portes|fenetres|baies)/;
const KIND_BY_LETTER: Record<string, JoineryKind> = { P: "porte", F: "fenetre", B: "baie" };
const KIND_BY_SECTION: Record<string, JoineryKind> = { portes: "porte", fenetres: "fenetre", baies: "baie" };
/** Écart toléré entre « allège + hauteur » et le linteau écrit : 2 cm, l'arrondi d'un tableau coté
 *  au centimètre. Au-delà, les deux valeurs ne peuvent pas décrire la même menuiserie. */
export const LINTEL_TOLERANCE_M = 0.02;
/** Une menuiserie hors de ces bornes n'est pas une cote mal arrondie : c'est une case mal lue. */
const PLAUSIBLE_WIDTH: [number, number] = [0.4, 12];
const PLAUSIBLE_HEIGHT: [number, number] = [0.4, 8];

const MATERIAL = /\b(bois|alu|aluminium|pvc|fer|acier|metal|métal)\b/i;

/** LES COLONNES SE RECONNAISSENT À LEUR CONTENU, PAS À LEUR RANG.
 *
 *  L'ordre du dossier est constant — Niveau, Repérage, Type, Détail, Dimension, Allège, Linteau,
 *  Type d'ouvrant — mais leur INDEX ne l'est pas : la colonne « Détail » contient des croquis, et
 *  l'encadré d'un croquis descend parfois jusqu'au pied du tableau, où il est alors indiscernable
 *  d'une vraie séparation. Compter « la troisième colonne après le repère » lisait dans ce cas la
 *  largeur d'une menuiserie dans une case de dessin.
 *
 *  On repère donc la colonne « Dimension » à ce qu'elle contient — des cotes « hauteur/largeur » —
 *  et les trois dernières colonnes se comptent à partir d'elle : elles sont étroites et jamais
 *  traversées par un croquis. */
function resolveColumns(grid: RuledGrid, reference: number): { niveau: number; material: number; dimension: number; sill: number; lintel: number; operation: number } | null {
  const sample = (column: number, test: RegExp): number => {
    if (column < 0 || column >= grid.columns.length) return 0;
    const bounds = grid.rowBounds(column);
    let hits = 0;
    for (let row = 0; row < bounds.length - 1; row += 1) {
      const cell = grid.cellAt(column, (bounds[row] + bounds[row + 1]) / 2);
      if (cell && test.test(cell.text)) hits += 1;
    }
    return hits;
  };
  const material = sample(reference + 1, MATERIAL) >= 2 ? reference + 1 : -1;
  if (material < 0) return null;
  let dimension = -1;
  for (let column = material + 1; column < grid.columns.length; column += 1) {
    if (sample(column, /\d{2,3}\s*\/\s*\d{2,3}/) >= 2) { dimension = column; break; }
  }
  if (dimension < 0 || dimension + 3 >= grid.columns.length || reference - 1 < 0) return null;
  return { niveau: reference - 1, material, dimension, sill: dimension + 1, lintel: dimension + 2, operation: dimension + 3 };
}

/** La cellule « Niveau » d'un repérage est FUSIONNÉE sur tout un groupe de lignes, et son libellé
 *  n'est écrit qu'une fois. Certaines réglures de la moitié voisine de la planche débordent et
 *  découpent cette cellule en tranches dont une seule porte le texte : les autres ne sont pas des
 *  groupes sans niveau, ce sont des morceaux du même groupe. On reprend donc le libellé de la
 *  cellule renseignée la plus PROCHE dans la même colonne — au-dessus comme en dessous, puisqu'un
 *  débordement peut tomber des deux côtés du libellé.
 *
 *  Ce repli ne peut pas confondre deux groupes : une cellule qui porte réellement un libellé (« Loge
 *  Gardien ») n'est jamais vide, elle n'hérite donc de rien. */
function nearestLabelled(grid: RuledGrid, column: number, y: number): { text: string; inherited: boolean } {
  const own = grid.cellAt(column, y);
  if (own && own.text.trim() !== "") return { text: own.text, inherited: false };
  const bounds = grid.rowBounds(column);
  let best: { text: string; distance: number } | null = null;
  for (let row = 0; row < bounds.length - 1; row += 1) {
    const middle = (bounds[row] + bounds[row + 1]) / 2;
    const cell = grid.cellAt(column, middle);
    if (!cell || cell.text.trim() === "") continue;
    const distance = y < cell.y0 ? cell.y0 - y : y > cell.y1 ? y - cell.y1 : 0;
    if (best === null || distance < best.distance) best = { text: cell.text, distance };
  }
  return best ? { text: best.text, inherited: true } : { text: "", inherited: false };
}

function readLevelCell(text: string): { level: LevelKey | null; structure: string | null } {
  const normalised = normalise(text);
  const structure = /\bloge\s+(du\s+)?gardien\b/.test(normalised) ? "Loge gardien" : null;
  if (/\bsous[ -]?sol\b/.test(normalised)) return { level: "-1", structure };
  if (/\brdc\b|rez[ -]de[ -]chauss/.test(normalised)) return { level: "0", structure };
  if (/\betage\b/.test(normalised)) return { level: "1", structure };
  return { level: null, structure };
}

const inRange = (value: number, range: [number, number]) => Number.isFinite(value) && value >= range[0] && value <= range[1];

/** « - » veut dire « aucune » et c'est une lecture ; une cellule vide veut dire « non lu ». Une
 *  ligne composée porte un tiret par composant (« - - ») : c'est toujours « aucune allège ». */
function readLength(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === "" ) return null;
  if (/^[-–—\s]+$/.test(trimmed)) return 0;
  const match = /(\d{1,3})(?:[.,](\d{1,2}))?/.exec(trimmed);
  if (!match) return null;
  // Les colonnes sont cotées en CENTIMÈTRES (l'en-tête l'écrit) : « 280 » est 2,80 m.
  return match[2] === undefined ? Number(match[1]) / 100 : Number(`${match[1]}.${match[2]}`);
}

/** Lit le repérage menuiserie d'UNE page. `null` si la page ne porte pas de tableau réglé
 *  exploitable : ce module ne devine jamais un tableau à partir d'un alignement de texte. */
export function readMenuiserieSchedule(input: {
  segments: VectorSegment[];
  texts: GridTextItem[];
  documentId: string;
  documentName: string;
  page: number;
}): MenuiserieScheduleReading | null {
  const grid = readRuledGrid(input.segments, input.texts);
  if (!grid) return null;

  const items: JoineryItem[] = [];
  const unreadable: MenuiserieScheduleReading["unreadable"] = [];

  // La colonne « Repérage » est celle qui porte des repères — pas celle que l'en-tête nomme. Sur les
  // pages réelles, l'en-tête de la moitié droite est parfois absent ou décalé ; le CONTENU, lui, ne
  // ment pas. Une planche porte souvent deux repérages côte à côte : chacun a sa colonne.
  const referenceColumns: number[] = [];
  for (let column = 0; column < grid.columns.length; column += 1) {
    const bounds = grid.rowBounds(column);
    let hits = 0;
    for (let row = 0; row < bounds.length - 1; row += 1) {
      const cell = grid.cellAt(column, (bounds[row] + bounds[row + 1]) / 2);
      if (cell && REFERENCE.test(cell.text.trim())) hits += 1;
    }
    if (hits >= 2) referenceColumns.push(column);
  }
  if (referenceColumns.length === 0) return null;

  for (const reference of referenceColumns) {
    const resolved = resolveColumns(grid, reference);
    if (!resolved) {
      unreadable.push({ reference: null, reason: "Colonnes du repérage incomplètes sur cette page." });
      continue;
    }
    const { niveau, material, dimension, sill, lintel, operation } = resolved;
    const last = operation;

    // Les intitulés de section (« LES PORTES ») sont écrits en travers du tableau, dans la colonne
    // du croquis. On les relève sur toute la largeur du repérage, avec leur ordonnée : une fiche
    // appartient à la dernière section ouverte au-dessus d'elle.
    const left = grid.columns[niveau].x0, right = grid.columns[last].x1;
    const sections = input.texts
      .filter((item) => item.x >= left && item.x < right && SECTION_HEADER.test(normalise(item.text)))
      .map((item) => ({ y: item.y, kind: KIND_BY_SECTION[SECTION_HEADER.exec(normalise(item.text))![1]] }))
      .sort((first, second) => first.y - second.y);

    const bounds = grid.rowBounds(reference);
    for (let row = 0; row < bounds.length - 1; row += 1) {
      const y = (bounds[row] + bounds[row + 1]) / 2;
      const cell = grid.cellAt(reference, y);
      const match = cell ? REFERENCE.exec(cell.text.trim()) : null;
      if (!cell || !match) continue;
      const label = `${match[1]}-${Number(match[2])}`;

      // Les champs se lisent sur la BANDE DU REPÈRE, pas sur les sous-cellules de leur propre
      // colonne : une ligne composée encadre séparément chacun de ses composants dans la colonne
      // « Dimension », et ne lire qu'une sous-cellule ne rapporterait qu'un demi-ensemble.
      const band = { y0: bounds[row], y1: bounds[row + 1] };
      const parts: JoineryPart[] = [];
      for (const found of (grid.textIn(dimension, band.y0, band.y1)?.text ?? "").matchAll(DIMENSION)) {
        const token = grid.textIn(dimension, band.y0, band.y1)?.items.find(t => t.text.replace(/\s/g, "").includes(`${found[1]}/${found[2]}`));
        const componentSill = token ? readLength(grid.cellAt(sill, token.y)?.text ?? "") : null;
        const componentOperation = token ? grid.cellAt(operation, token.y)?.text.trim() : undefined;
        const componentLeaves = componentOperation ? /(\d+)\s*(vantaux|vantail|railles?|chassis|châssis)/i.exec(componentOperation) : null;
        parts.push({ height: Number(found[1]) / 100, width: Number(found[2]) / 100,
          ...(componentSill !== null ? { sill: componentSill } : {}),
          ...(componentOperation ? { operation: componentOperation } : {}),
          ...(componentLeaves ? { leaves: Number(componentLeaves[1]) } : {}) });
      }
      if (parts.length === 0) { unreadable.push({ reference: label, reason: "Aucune dimension lisible dans la colonne « Dimension »." }); continue; }
      // UN ENSEMBLE COMPOSÉ PERCE UN SEUL TROU, et le sens de la composition se lit dans les cotes
      // elles-mêmes : deux composants de MÊME HAUTEUR sont côte à côte (une porte et son imposte
      // latérale : 280/160 + 280/60 = une baie de 2,20 m), deux composants de MÊME LARGEUR sont
      // superposés (des baies vitrées surmontées d'un châssis fixe : 300/810 + 400/810 = 7,00 m de
      // haut). Additionner systématiquement les largeurs faisait de la seconde une baie de 16 m.
      const sameWidth = parts.every((part) => Math.abs(part.width - parts[0].width) <= 0.01);
      const stacked = parts.length > 1 && sameWidth;
      const width = stacked ? Math.max(...parts.map((part) => part.width)) : parts.reduce((total, part) => total + part.width, 0);
      const height = stacked ? parts.reduce((total, part) => total + part.height, 0) : Math.max(...parts.map((part) => part.height));
      if (!inRange(width, PLAUSIBLE_WIDTH) || !inRange(height, PLAUSIBLE_HEIGHT)) {
        unreadable.push({ reference: label, reason: `Dimensions hors bornes plausibles (${height.toFixed(2)} × ${width.toFixed(2)} m).` });
        continue;
      }

      const levelCell = nearestLabelled(grid, niveau, y);
      const { level, structure } = readLevelCell(levelCell.text);
      const section = [...sections].reverse().find((entry) => entry.y <= bounds[row]);
      const byLetter = KIND_BY_LETTER[match[1]];
      const kind = section?.kind ?? byLetter ?? "fenetre";
      const issues: string[] = [];
      if (section && byLetter && section.kind !== byLetter) {
        issues.push(`Section « ${section.kind} » mais repère « ${label} » : la nature de la menuiserie n'est pas confirmée.`);
      }

      const printedSill = readLength(grid.textIn(sill, band.y0, band.y1)?.text ?? "");
      const lintelValue = readLength(grid.textIn(lintel, band.y0, band.y1)?.text ?? "");
      // CONTRÔLE INTERNE À LA FICHE : allège + hauteur doit donner le linteau. Sur le dossier réel il
      // tombe juste partout sauf sur une fiche — et cette fiche-là doit le DIRE, pas être recalée en
      // douce sur l'une des deux valeurs.
      let sillValue = printedSill;
      const agrees = (value: number | null) => value !== null && lintelValue !== null && Math.abs(value + height - lintelValue) <= LINTEL_TOLERANCE_M;
      if (!agrees(printedSill) && lintelValue !== null) {
        // Sur un ensemble SUPERPOSÉ, l'allège imprimée est celle d'un composant (le châssis posé sur
        // la baie), pas celle du trou entier. Celle de l'ensemble se déduit alors du linteau moins la
        // hauteur totale — une soustraction entre deux valeurs écrites, pas une invention. Le fait
        // que la case ne décrive pas l'ensemble est DIT, jamais effacé.
        const derived = Number((lintelValue - height).toFixed(3));
        if (stacked && derived >= 0) {
          sillValue = derived;
          issues.push(`Allège ${printedSill === null ? "non lue" : `${printedSill.toFixed(2)} m`} : c'est celle d'un composant de l'ensemble. Allège de la baie entière déduite du linteau ${lintelValue.toFixed(2)} m moins la hauteur ${height.toFixed(2)} m.`);
        } else if (printedSill !== null) {
          issues.push(`Allège ${printedSill.toFixed(2)} m + hauteur ${height.toFixed(2)} m = ${(printedSill + height).toFixed(2)} m, mais le linteau est coté ${lintelValue.toFixed(2)} m.`);
        }
      }

      const operationText = grid.textIn(operation, band.y0, band.y1)?.text.trim() ?? "";
      const leaves = /(\d+)\s*(vantaux|vantail|railles?|chassis|châssis)/i.exec(operationText);
      items.push({
        documentId: input.documentId,
        reference: label,
        kind,
        level,
        structure,
        width,
        height,
        sill: sillValue,
        lintel: lintelValue,
        material: grid.textIn(material, band.y0, band.y1)?.text.trim() || null,
        operation: operationText || null,
        leaves: leaves ? Number(leaves[1]) : null,
        composed: parts.length > 1,
        stacked,
        parts,
        page: input.page,
        // Une fiche lue dans un tableau réglé est une lecture DIRECTE. Elle perd de la confiance dès
        // qu'elle se contredit elle-même.
        confidence: issues.length > 0 ? 0.6 : 0.95,
        issues,
      });
    }
  }

  return { documentId: input.documentId, documentName: input.documentName, page: input.page, items, unreadable };
}

/** Fusionne les repérages de plusieurs pages. Le dossier réel imprime deux fois le même tableau (la
 *  planche « Façades » reprend le repérage RDC de la planche « Maçonnerie ») : garder les deux
 *  ferait croire à un doublon d'ouvertures. Deux fiches sont la MÊME quand elles portent le même
 *  repère, le même niveau, le même ouvrage et les mêmes dimensions. */
export function mergeSchedules(readings: MenuiserieScheduleReading[]): JoineryItem[] {
  const seen = new Map<string, JoineryItem>();
  for (const reading of readings) {
    for (const item of reading.items) {
      const key = `${item.structure ?? ""}|${item.level ?? ""}|${item.reference}|${item.height.toFixed(2)}|${item.width.toFixed(2)}`;
      const existing = seen.get(key);
      if (!existing || item.confidence > existing.confidence) seen.set(key, item);
    }
  }
  return [...seen.values()];
}
