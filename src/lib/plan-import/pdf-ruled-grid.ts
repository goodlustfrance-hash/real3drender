// LECTURE D'UN TABLEAU RÉGLÉ DANS UNE PAGE PDF VECTORIELLE (ticket « MENUISERIES + FAÇADES +
// COUPES + HSP »).
//
// POURQUOI CE MODULE EXISTE
//
// Un repérage menuiserie est un TABLEAU : « P-1 | Bois | 280/160 | - | 280 | Porte pivot ». Ses
// valeurs ne veulent rien dire hors de leur colonne — « 280 » est une hauteur dans la colonne
// Dimension et un linteau dans la colonne Linteau. Lire la page comme un flot de texte perdrait
// donc précisément l'information qu'on vient y chercher, et devinerait à la place.
//
// Ces tableaux sont RÉGLÉS : leurs traits de séparation sont des segments vectoriels du PDF, au même
// titre que les murs d'un plan. Les colonnes et les lignes ne sont donc pas à deviner — elles sont
// dessinées. Ce module les lit.
//
// LES CELLULES FUSIONNÉES SONT LE POINT CLÉ
//
// La colonne « Niveau » d'un repérage ne porte pas une valeur par ligne : elle porte UNE cellule
// haute qui couvre tout un groupe de lignes (« Plan RDC » sur huit menuiseries d'affilée). Sur la
// page 9 du dossier Villa Mimoun, c'est exactement ce qui sépare l'étage de la villa du bâtiment
// « Loge Gardien » : une seule ligne horizontale, à y = 397, coupe la colonne Niveau en deux.
//
// D'où le choix de structure : on ne construit PAS une grille rectangulaire commune. Chaque colonne
// a SES propres bornes de ligne — celles des traits qui la traversent réellement. Une cellule
// fusionnée en a simplement moins, et se retrouve naturellement plus haute. Aucune heuristique.
import type { VectorSegment } from "./pdf-vector-walls.ts";

export interface GridTextItem { text: string; x: number; y: number }

/** Tolérance d'alignement d'un trait, en points : au-delà, ce n'est pas une réglure mais un dessin. */
export const RULE_TOLERANCE_PT = 0.8;
/** Longueur minimale d'une réglure, en points. En dessous, c'est une cote, une flèche ou un détail
 *  du croquis dessiné DANS la colonne « Détail » — pas une séparation de tableau. */
export const MIN_RULE_LENGTH_PT = 40;
/** Deux réglures plus proches que cela sont la même : un tableau est souvent tracé deux fois
 *  (cadre + remplissage), et un doublon inventerait une colonne vide de 0,3 pt. */
export const MERGE_TOLERANCE_PT = 3;
/** Écart toléré pour dire que deux traits verticaux se referment sur le MÊME pied de tableau.
 *  8 pt absorbent les arrondis de tracé sans confondre deux tableaux distincts. */
export const FRAME_TOLERANCE_PT = 8;

export interface GridColumn { x0: number; x1: number }
export interface GridCell { x0: number; x1: number; y0: number; y1: number; text: string; items: GridTextItem[] }

export interface RuledGrid {
  columns: GridColumn[];
  /** Bornes du tableau, en points. */
  top: number;
  bottom: number;
  /** Bornes de ligne PROPRES à une colonne : uniquement les réglures qui la traversent d'un bord à
   *  l'autre. Une cellule fusionnée en a moins, et couvre donc plusieurs lignes de données. */
  rowBounds: (columnIndex: number) => number[];
  /** La cellule de cette colonne qui contient l'ordonnée `y`. */
  cellAt: (columnIndex: number, y: number) => GridCell | null;
  /** Le texte d'une colonne sur une BANDE imposée, sans tenir compte de ses propres réglures.
   *  Indispensable pour une ligne composée : « Composée : - Porte 280/160 - Fenêtres fixe 280/60 »
   *  encadre ses deux composants dans la colonne « Dimension », qui porte donc deux sous-cellules
   *  là où la colonne « Repérage » n'a qu'une ligne. La bande de référence est celle du repère. */
  textIn: (columnIndex: number, y0: number, y1: number) => GridCell | null;
}

interface Rule { position: number; from: number; to: number }
/** Une séparation, telle qu'elle est réellement tracée : une abscisse et les MORCEAUX qui la
 *  composent. Un séparateur de colonne est interrompu à chaque intitulé de section (« LES PORTES »
 *  traverse le tableau de part en part) : il arrive en quatre morceaux séparés par des trous de
 *  33 pt. Le cartouche du bas ajoute par-dessus un morceau sans rapport, à la même abscisse et à
 *  15 pt seulement du dernier — un simple écart ne permet donc pas de les distinguer, et c'est
 *  pourquoi on garde les morceaux plutôt qu'une étendue fusionnée. */
interface Separator { position: number; from: number; pieces: Array<{ from: number; to: number }> }

/** Regroupe les traits par abscisse, sans rien fusionner : chaque morceau reste visible. */
function group(rules: Rule[]): Separator[] {
  const sorted = [...rules].sort((first, second) => first.position - second.position);
  const separators: Separator[] = [];
  for (const rule of sorted) {
    const last = separators[separators.length - 1];
    if (last && rule.position - last.position <= MERGE_TOLERANCE_PT) {
      last.pieces.push({ from: rule.from, to: rule.to });
      last.from = Math.min(last.from, rule.from);
      continue;
    }
    separators.push({ position: rule.position, from: rule.from, pieces: [{ from: rule.from, to: rule.to }] });
  }
  return separators;
}

/** Regroupe des réglures colinéaires en fusionnant leurs étendues. Réservé aux HORIZONTALES : une
 *  ligne de tableau tracée en plusieurs traits reste une seule ligne, et deux lignes distinctes ne
 *  partagent jamais leur ordonnée. */
function cluster(rules: Rule[]): Rule[] {
  const sorted = [...rules].sort((first, second) => first.position - second.position);
  const merged: Rule[] = [];
  for (const rule of sorted) {
    const last = merged[merged.length - 1];
    if (last && rule.position - last.position <= MERGE_TOLERANCE_PT) {
      last.from = Math.min(last.from, rule.from);
      last.to = Math.max(last.to, rule.to);
      continue;
    }
    merged.push({ ...rule });
  }
  return merged;
}

/** Lit le tableau réglé d'une page. `null` quand la page n'en porte pas : ce module ne fabrique
 *  jamais un tableau à partir de l'alignement du texte — un alignement n'est pas une réglure. */
export function readRuledGrid(segments: VectorSegment[], texts: GridTextItem[]): RuledGrid | null {
  const horizontals: Rule[] = [];
  const verticals: Rule[] = [];
  for (const segment of segments) {
    const dx = Math.abs(segment.bx - segment.ax);
    const dy = Math.abs(segment.by - segment.ay);
    if (dy <= RULE_TOLERANCE_PT && dx >= MIN_RULE_LENGTH_PT) {
      horizontals.push({ position: (segment.ay + segment.by) / 2, from: Math.min(segment.ax, segment.bx), to: Math.max(segment.ax, segment.bx) });
    } else if (dx <= RULE_TOLERANCE_PT && dy >= MIN_RULE_LENGTH_PT) {
      verticals.push({ position: (segment.ax + segment.bx) / 2, from: Math.min(segment.ay, segment.by), to: Math.max(segment.ay, segment.by) });
    }
  }
  if (horizontals.length < 2 || verticals.length < 2) return null;

  const rows = cluster(horizontals);
  const separators = group(verticals);
  // LE CADRE DU TABLEAU, ET POURQUOI CE N'EST NI « LE PLUS GRAND TRAIT » NI « LE PLUS FRÉQUENT ».
  //
  // Le plus grand trait vertical d'une planche est le bord de la feuille ou le cadre du dessin ; le
  // prendre pour le tableau laissait passer les traits verticaux des CROQUIS de la colonne
  // « Détail » comme s'ils étaient des colonnes, décalant tout le reste d'un cran — donc lisant la
  // largeur d'une menuiserie dans la case du dessin.
  //
  // Les séparations d'un même tableau ne partagent pas non plus leur HAUT : le cadre extérieur monte
  // jusqu'à l'en-tête, les séparations intérieures commencent sous lui. Ce qu'elles partagent, c'est
  // leur PIED : un tableau se ferme d'un seul trait, et chaque colonne y descend. C'est donc le pied
  // commun qui identifie le tableau ; le haut du corps s'en déduit ensuite.
  const feet = new Map<number, Set<Separator>>();
  for (const separator of separators) {
    for (const piece of separator.pieces) {
      const key = [...feet.keys()].find((value) => Math.abs(value - piece.to) <= FRAME_TOLERANCE_PT) ?? piece.to;
      const entry = feet.get(key) ?? new Set<Separator>();
      entry.add(separator);
      feet.set(key, entry);
    }
  }
  const foot = [...feet.entries()].reduce<{ y: number; members: Separator[] }>((best, [y, members]) => (members.size > best.members.length ? { y, members: [...members] } : best), { y: 0, members: [] });
  if (foot.members.length < 3) return null;
  const bottom = foot.y;
  // Un trait nettement plus court que ses voisins n'atteint le pied du tableau que par hasard (une
  // cote, un croquis qui affleure la dernière ligne) : il ne borne pas une colonne.
  const longest = Math.max(...foot.members.map((separator) => bottom - separator.from));
  const kept = foot.members.filter((separator) => bottom - separator.from >= longest / 2).sort((first, second) => first.position - second.position);
  if (kept.length < 2) return null;
  // Le corps du tableau commence sous l'en-tête, donc à la plus basse des amorces de colonne — mais
  // pas à celle d'un encadré de croquis qui descendrait par hasard jusqu'au pied : on écarte le
  // quart supérieur des amorces avant de prendre la plus basse des autres.
  const starts = kept.map((separator) => separator.from).sort((first, second) => first - second);
  const top = starts[Math.min(starts.length - 1, Math.floor(starts.length * 0.75))];
  if (bottom - top <= 0) return null;

  const columns: GridColumn[] = [];
  for (let index = 1; index < kept.length; index += 1) columns.push({ x0: kept[index - 1].position, x1: kept[index].position });

  const boundsCache = new Map<number, number[]>();
  const rowBounds = (columnIndex: number): number[] => {
    const cached = boundsCache.get(columnIndex);
    if (cached) return cached;
    const column = columns[columnIndex];
    if (!column) return [];
    // Une réglure ne borne cette colonne que si elle la traverse RÉELLEMENT d'un bord à l'autre.
    // C'est toute la mécanique des cellules fusionnées : la ligne qui sépare deux menuiseries
    // s'arrête au bord de la colonne « Niveau » et ne la coupe donc pas.
    const crossing = rows
      .filter((rule) => rule.from <= column.x0 + MERGE_TOLERANCE_PT && rule.to >= column.x1 - MERGE_TOLERANCE_PT && rule.position >= top - MERGE_TOLERANCE_PT && rule.position <= bottom + MERGE_TOLERANCE_PT)
      .map((rule) => rule.position);
    const bounds = [...new Set([top, ...crossing, bottom])].sort((first, second) => first - second);
    boundsCache.set(columnIndex, bounds);
    return bounds;
  };

  const textIn = (columnIndex: number, y0: number, y1: number): GridCell | null => {
    const column = columns[columnIndex];
    if (!column) return null;
    const items = texts
      .filter((item) => item.x >= column.x0 && item.x < column.x1 && item.y > y0 && item.y <= y1)
      .sort((first, second) => (Math.abs(first.y - second.y) > 3 ? first.y - second.y : first.x - second.x));
    return { x0: column.x0, x1: column.x1, y0, y1, items, text: items.map((item) => item.text).join(" ").replace(/\s+/g, " ").trim() };
  };

  const cellAt = (columnIndex: number, y: number): GridCell | null => {
    const bounds = rowBounds(columnIndex);
    if (bounds.length < 2) return null;
    let index = -1;
    for (let cursor = 0; cursor < bounds.length - 1; cursor += 1) if (y >= bounds[cursor] && y <= bounds[cursor + 1]) { index = cursor; break; }
    if (index < 0) return null;
    return textIn(columnIndex, bounds[index], bounds[index + 1]);
  };

  return { columns, top, bottom, rowBounds, cellAt, textIn };
}
