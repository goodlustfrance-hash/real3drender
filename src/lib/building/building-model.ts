// LE MODÈLE ARCHITECTURAL INTERMÉDIAIRE (ticket « MOTEUR GÉNÉRAL PLAN → ARCHITECTURE → 3D »).
//
// PDF vectoriel, page scannée, image et DWG produisent tous un ProjectPlan : des murs, des
// ouvertures, des pièces, des niveaux. Ce qu'aucun lecteur ne produisait, c'est le BÂTIMENT : des
// murs raccordés, des ouvertures réellement percées, une dalle sous chaque niveau, une couverture
// au-dessus, et un contrôle qui refuse d'annoncer « terminé » quand l'ensemble ne tient pas.
//
// Ce fichier décrit ce que la reconstruction ajoute au plan, quelle que soit sa source. Il ne
// connaît aucun format : un lecteur n'a pas le droit d'y écrire, seule la reconstruction le fait
// (voir reconstruct.ts). La scène Three.js ne lit ces données qu'après.
//
// Toutes les géométries sont exprimées dans l'unité du plan, comme les murs dont elles viennent.
// Les altitudes et épaisseurs sont en mètres, comme celles des niveaux dans la scène.
import type { Coordinate } from "../../types";

/** Version du modèle : un plan dont la reconstruction est plus ancienne est reconstruit. */
export const BUILDING_RECONSTRUCTION_VERSION = 3;

/** D'où vient un élément. C'est ce qui permet à l'utilisateur de distinguer ce que le plan dit de
 *  ce que le moteur a déduit.
 *  - documented : lu dans le document (épaisseur mesurée, largeur de baie, cote de faîtage) ;
 *  - inferred : déduit par une règle générale et signalé (hauteur de fenêtre par défaut, dalle
 *    tirée de l'emprise fermée des murs, couverture neutre) ;
 *  - needs_confirmation : plusieurs lectures possibles, l'utilisateur tranche ;
 *  - unresolved : le moteur n'a pas pu l'intégrer à la géométrie, et le dit. */
export type ElementStatus = "documented" | "inferred" | "needs_confirmation" | "unresolved";

export const ELEMENT_STATUS_LABELS: Record<ElementStatus, string> = {
  documented: "Lu sur le plan",
  inferred: "Déduit",
  needs_confirmation: "À confirmer",
  unresolved: "Non résolu",
};

export type StatusCount = Record<ElementStatus, number>;

export const emptyStatusCount = (): StatusCount => ({ documented: 0, inferred: 0, needs_confirmation: 0, unresolved: 0 });

export interface PlanBounds { minX: number; minY: number; maxX: number; maxY: number }

/** Un contour de plancher ou de couverture : un anneau extérieur et ses trous (patio, trémie). */
export interface BuildingSurface {
  id: string;
  levelId: string;
  outer: Coordinate[];
  holes: Coordinate[][];
  /** Surface nette, en m². */
  area: number;
  status: ElementStatus;
  reason: string;
}

/** La dalle d'un niveau : son dessus coïncide avec le plancher du niveau, elle descend de
 *  `thickness`. Aucun mur ne peut donc démarrer dans le vide. */
export interface BuildingSlab extends BuildingSurface { thickness: number }

/** Une couverture déduite, posée sur le haut des murs qu'elle couvre. Elle n'existe que là où rien
 *  n'est construit au-dessus, et seulement quand le dossier ne documente pas la toiture. */
export interface BuildingCover extends BuildingSurface { baseElevationZ: number; thickness: number; overhang: number }

export interface BuildingRoofSummary {
  /** documented : toiture cotée par le dossier ; inferred-cover : couverture neutre déduite ;
   *  open-terrace : terrasse accessible, dont la dalle est le toit ; none : aucune couverture. */
  kind: "documented" | "inferred-cover" | "open-terrace" | "none";
  levelId: string | null;
  status: ElementStatus;
  reason: string;
  /** La couverture s'appuie-t-elle sur le haut des murs qu'elle couvre ? */
  connected: boolean;
}

/** Un ensemble de murs d'un même niveau reliés entre eux. Plusieurs groupes éloignés sur un même
 *  niveau, c'est soit plusieurs bâtiments, soit des dessins mélangés : jamais un détail. */
export interface WallGroup {
  id: string;
  levelId: string;
  wallIds: string[];
  bounds: PlanBounds;
  /** Longueur cumulée, en mètres. */
  length: number;
  main: boolean;
  /** Distance au groupe principal du niveau, en mètres (0 pour le principal). */
  distanceToMain: number;
}

export interface UnresolvedElement {
  id: string;
  kind: "wall" | "opening" | "room" | "slab" | "roof" | "group" | "level";
  levelId?: string;
  status: "needs_confirmation" | "unresolved";
  reason: string;
  position?: Coordinate;
  polygon?: Coordinate[];
}

/** Ce qu'une étape a réellement fait, en clair et en chiffres : chaque étape est inspectable. */
export interface StageReport {
  stage: "normalization" | "topology" | "groups" | "rooms" | "slabs" | "openings" | "roof" | "validation";
  label: string;
  summary: string;
  data: Record<string, number | string | boolean>;
}

export interface ValidationCheck {
  id: string;
  label: string;
  status: "pass" | "warn" | "fail";
  measured: string;
}

export interface BuildingValidation {
  /** `false` : la reconstruction ne peut pas être présentée comme réussie. */
  ok: boolean;
  checks: ValidationCheck[];
  geometryConstructible?: boolean;
  sourceCorrespondence?: 'unverified' | 'mismatch' | 'supported' | 'user_confirmed';
  incomplete?: number;
}

export interface BuildingReconstruction {
  version: number;
  stages: StageReport[];
  groups: WallGroup[];
  slabs: BuildingSlab[];
  covers: BuildingCover[];
  roof: BuildingRoofSummary[];
  openings: { declared: number; retained: number; cut: number; unresolved: number };
  statuses: { walls: StatusCount; openings: StatusCount; rooms: StatusCount; slabs: StatusCount; roof: StatusCount };
  unresolved: UnresolvedElement[];
  validation: BuildingValidation;
}
