// Exploitation RÉELLE des coupes et des façades (ticket « COUPES / FAÇADES + DAT PDF », points 1 à 3).
//
// Jusqu'ici, une coupe ou une façade déposée dans un projet était classée, stockée… et rien de plus :
// la reconstruction n'utilisait que les plans de niveau, donc uniquement du XY, et toutes les
// hauteurs venaient soit d'un plan (rarement coté verticalement), soit d'une valeur par défaut.
//
// Ce module apporte la moitié manquante : le Z. Il ne dessine rien, n'appelle rien, ne lit aucun
// fichier — il prend des LECTURES de documents (voir section-reading.ts pour leur production) et le
// bâtiment déjà assemblé en XY, et il en tire les hauteurs, les élévations, le terrain et la
// toiture.
//
// Trois règles non négociables, directement issues du ticket :
//
//  1. UNE COUPE NE CRÉE JAMAIS UN NIVEAU. Les plans d'étage, et eux seuls, décident de la liste des
//     niveaux. Une hauteur lue pour un niveau qui n'existe pas dans les plans est ignorée — et dite
//     (voir `ignored`), jamais appliquée en douce à un niveau voisin.
//  2. AUCUNE INVENTION SILENCIEUSE. Quand une coupe contredit un plan, l'écart devient une
//     « Incohérence détectée » visible, avec les deux valeurs et leur origine.
//  3. LA COTE EXPLICITE PRIME — SI ELLE EST FIABLE. Une cote lue avec une confiance suffisante
//     remplace une hauteur estimée. En dessous du seuil, on garde la valeur du plan et on DEMANDE
//     confirmation plutôt que de trancher tout seul.
import type { ProjectDocumentLevel } from "../projects/project-document.ts";

/** Clé de niveau, identique à celle d'un document : "0" (RDC), "1", "-1", "roof", "roof_terrace". */
export type LevelKey = string;

export function levelKeyOf(level: Exclude<ProjectDocumentLevel, null>): LevelKey { return String(level); }

// --- Lectures de documents ----------------------------------------------------------------------

/** Ce qu'une COUPE apporte. Tous les champs sont facultatifs : une coupe partielle reste utile, et
 *  un champ absent ne doit jamais être remplacé par une valeur inventée. Longueurs en MÈTRES. */
export interface SectionReading {
  documentId: string;
  documentName: string;
  /** `true` quand les cotes ont été LUES telles qu'écrites sur le document (texte du PDF), et non
   *  estimées par un modèle de vision. Voir `best()` : une cote lue prime sur une cote estimée. */
  deterministic?: boolean;
  /** Hauteurs lues niveau par niveau. `ceilingHeight` = hauteur sous plafond, `slabThickness` =
   *  épaisseur de la dalle AU-DESSUS de ce niveau, `floorElevation` = altitude du plancher fini. */
  levels: Array<{ level: LevelKey; ceilingHeight?: number; slabThickness?: number; floorElevation?: number }>;
  /** Altitude du terrain naturel par rapport au 0.00 du projet (négatif = terrain sous le dallage). */
  terrainOffset?: number;
  /** Hauteur totale du bâtiment, du terrain au point le plus haut. */
  totalHeight?: number;
  roofPitchDegrees?: number;
  /** Hauteur du faîtage au-dessus du dernier plancher. */
  ridgeHeight?: number;
  /** Hauteur d'acrotère (toiture-terrasse). */
  acroteriumHeight?: number;
  roofTerrace?: boolean;
  /** Position verticale des ouvertures, par niveau : allège et hauteur de baie. */
  openings: Array<{ level: LevelKey; sillHeight?: number; height?: number }>;
  stairsVisible?: boolean;
  confidence: number;
}

/** Ce qu'une FAÇADE apporte : un CONTRÔLE, pas une géométrie. Elle ne fabrique aucun mur — elle
 *  vérifie le nombre d'étages, la position des ouvertures et la toiture (point 1 du ticket). */
export interface ElevationReading {
  documentId: string;
  documentName: string;
  /** `true` quand les cotes ont été LUES telles qu'écrites (voir SectionReading.deterministic). */
  deterministic?: boolean;
  orientation: "nord" | "sud" | "est" | "ouest" | "inconnue";
  /** Nombre de niveaux HABITABLES visibles sur la façade (jamais la toiture). */
  floorCount?: number;
  /** Cotes d'altitude RÉELLEMENT écrites sur la façade (« Niveau dalle +4.65m »). Elles ne créent
   *  aucun niveau : elles contraignent la hauteur et l'altitude de niveaux déjà décidés par les
   *  plans (point 5 du ticket « RECONSTRUCTION 3D FAUSSE »). Une coupe reste prioritaire quand elle
   *  cote la même chose : elle voit l'intérieur, la façade seulement l'extérieur. */
  levels?: Array<{ level: LevelKey; ceilingHeight?: number; floorElevation?: number }>;
  openings: Array<{ level: LevelKey; sillHeight?: number; height?: number; count?: number }>;
  ridgeHeight?: number;
  roofPitchDegrees?: number;
  /** Hauteur totale visible du terrain au faîtage. */
  totalHeight?: number;
  confidence: number;
}

// --- Résultat du croisement ---------------------------------------------------------------------

export type MeasureOrigin = "section" | "elevation" | "plan" | "default";

export interface ResolvedMeasure {
  value: number;
  origin: MeasureOrigin;
  confidence: number;
  documentId?: string;
  documentName?: string;
}

/** Une contradiction VISIBLE entre deux documents du même projet. `resolution` dit ce qui a
 *  réellement été appliqué : "document" (la cote a gagné), "plan" (le plan a gagné), "confirm"
 *  (rien n'a été tranché — l'utilisateur doit choisir). */
export interface ArchitectureInconsistency {
  id: string;
  label: string;
  planValue: number | null;
  documentValue: number;
  unit: "m" | "°" | "niveau";
  documentId: string;
  documentName: string;
  resolution: "document" | "plan" | "confirm";
  detail: string;
}

export interface VerticalConstraints {
  levelHeights: Record<LevelKey, ResolvedMeasure>;
  slabThickness: Record<LevelKey, ResolvedMeasure>;
  floorElevations: Record<LevelKey, ResolvedMeasure>;
  openings: Record<LevelKey, { sillHeight?: ResolvedMeasure; height?: ResolvedMeasure }>;
  terrainOffset?: ResolvedMeasure;
  totalHeight?: ResolvedMeasure;
  roof: { pitchDegrees?: ResolvedMeasure; ridgeHeight?: ResolvedMeasure; acroteriumHeight?: ResolvedMeasure; terrace?: boolean };
  stairsVisible: boolean;
  inconsistencies: ArchitectureInconsistency[];
  /** Hauteurs lues pour un niveau ABSENT des plans : jamais appliquées (règle 1), toujours dites. */
  ignored: Array<{ level: LevelKey; documentId: string; documentName: string; reason: string }>;
}

export const EMPTY_CONSTRAINTS: VerticalConstraints = { levelHeights: {}, slabThickness: {}, floorElevations: {}, openings: {}, roof: {}, stairsVisible: false, inconsistencies: [], ignored: [] };

/** Au-dessus de ce seuil, une cote lue est considérée comme « explicitement lisible et fiable » et
 *  prime sur une hauteur du plan (point 3 du ticket). En dessous, elle ne fait que déclencher une
 *  demande de confirmation. */
export const RELIABLE_READING = 0.7;
/** Tolérance d'écart avant de parler d'incohérence : 5 cm sur une hauteur. En dessous, deux sources
 *  disent la même chose à l'arrondi de lecture près. */
export const HEIGHT_TOLERANCE_M = 0.05;
/** Épaisseur de plancher retenue quand aucun document ne la donne. Déclarée ICI parce que la
 *  hauteur d'un niveau se déduit de deux altitudes de plancher MOINS cette épaisseur (voir plus
 *  bas) ; multi-level-plan.ts la ré-exporte pour l'empilement, afin que les deux calculs ne puissent
 *  pas diverger. */
export const DEFAULT_SLAB_M = 0.25;
export const ANGLE_TOLERANCE_DEG = 2;

/** Bornes de vraisemblance. Une « hauteur sous plafond » de 40 m ou de 40 cm n'est pas une cote mal
 *  arrondie : c'est une lecture ratée, et l'appliquer produirait un bâtiment absurde. */
const PLAUSIBLE = { ceilingHeight: [1.8, 12], slab: [0.05, 1.2], terrain: [-20, 20], total: [1.8, 120], ridge: [0.1, 30], acroterium: [0.05, 3], pitch: [0, 70], sill: [0, 5], opening: [0.2, 6] } as const;

function plausible(value: number | undefined, range: readonly [number, number]): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= range[0] && value <= range[1];
}

export interface PlanLevelContext {
  /** Clé du niveau telle que fournie par le document de plan. */
  level: LevelKey;
  name: string;
  /** Hauteur venant du plan lui-même. */
  height: number;
  /** `true` seulement si le PLAN portait réellement la hauteur (heightStatus "known"). */
  heightKnown: boolean;
  /** `true` pour un niveau habitable (jamais la toiture) — sert au contrôle du nombre d'étages. */
  habitable: boolean;
}

interface Candidate { value: number; confidence: number; documentId: string; documentName: string; origin: MeasureOrigin; deterministic?: boolean }

/** Retient la meilleure lecture parmi plusieurs documents. À égalité, la première l'emporte : aucune
 *  moyenne n'est calculée entre deux cotes divergentes — une moyenne produirait une valeur que AUCUN
 *  document ne porte.
 *
 *  UNE COTE LUE PRIME SUR UNE COTE ESTIMÉE, avant toute comparaison de confiance. Une cote lue vient
 *  du texte même du PDF (« Niveau dalle +4.65m ») : elle est exacte ou absente. Une cote estimée
 *  vient d'un modèle de vision qui annonce lui-même sa confiance — et qui peut annoncer 95 % sur une
 *  valeur fausse. Sur le dossier réel, une coupe lue par vision affirmait 2,60 m pour un
 *  rez-de-chaussée dont la façade imprime « 4.20 » et dont la chaîne de cotes
 *  (0,20 + 4,20 + 0,25 + 3,20 + 0,25 = 8,10) retombe exactement sur l'altitude de la dalle de
 *  couverture. Comparer les deux à la seule confiance laissait gagner l'estimation, et écrasait un
 *  bâtiment d'un mètre et demi par niveau. Le désaccord, lui, reste signalé. */
function best(candidates: Candidate[]): Candidate | null {
  return candidates.reduce<Candidate | null>((winner, candidate) => {
    if (winner === null) return candidate;
    const read = candidate.deterministic === true, winnerRead = winner.deterministic === true;
    if (read !== winnerRead) return read ? candidate : winner;
    return candidate.confidence > winner.confidence ? candidate : winner;
  }, null);
}

const toMeasure = (candidate: Candidate): ResolvedMeasure => ({ value: candidate.value, origin: candidate.origin, confidence: candidate.confidence, documentId: candidate.documentId, documentName: candidate.documentName });

/** Croise les plans de niveau (XY, déjà analysés) avec les coupes et les façades (Z). Ne modifie
 *  rien : produit la liste des contraintes verticales retenues, et la liste des contradictions. */
export function crossCheckVerticalConstraints(input: { levels: PlanLevelContext[]; sections: SectionReading[]; elevations: ElevationReading[] }): VerticalConstraints {
  const { levels, sections, elevations } = input;
  const known = new Map(levels.map((level) => [level.level, level] as const));
  const constraints: VerticalConstraints = { levelHeights: {}, slabThickness: {}, floorElevations: {}, openings: {}, roof: {}, stairsVisible: false, inconsistencies: [], ignored: [] };
  const inconsistency = (entry: ArchitectureInconsistency) => { constraints.inconsistencies.push(entry); };

  // --- Hauteurs par niveau (coupes ET façades cotées : voir la boucle sur `elevations` plus bas) -
  const heightCandidates = new Map<LevelKey, Candidate[]>();
  const slabCandidates = new Map<LevelKey, Candidate[]>();
  const elevationCandidates = new Map<LevelKey, Candidate[]>();
  const push = (map: Map<LevelKey, Candidate[]>, key: LevelKey, candidate: Candidate) => { map.set(key, [...(map.get(key) ?? []), candidate]); };

  for (const section of sections) {
    for (const reading of section.levels) {
      if (!known.has(reading.level)) {
        // Règle 1 : une coupe ne crée jamais un niveau. On le DIT plutôt que de l'appliquer ailleurs.
        constraints.ignored.push({ level: reading.level, documentId: section.documentId, documentName: section.documentName, reason: "Aucun plan de niveau ne correspond : une coupe ne crée jamais un niveau." });
        continue;
      }
      const base = { confidence: section.confidence, documentId: section.documentId, documentName: section.documentName, origin: "section" as const, deterministic: section.deterministic };
      if (plausible(reading.ceilingHeight, PLAUSIBLE.ceilingHeight)) push(heightCandidates, reading.level, { ...base, value: reading.ceilingHeight });
      if (plausible(reading.slabThickness, PLAUSIBLE.slab)) push(slabCandidates, reading.level, { ...base, value: reading.slabThickness });
      if (typeof reading.floorElevation === "number" && Number.isFinite(reading.floorElevation)) push(elevationCandidates, reading.level, { ...base, value: reading.floorElevation });
    }
    if (section.stairsVisible) constraints.stairsVisible = true;
  }

  // Les FAÇADES cotent elles aussi le Z quand le dessin porte les repères d'altitude. Elles entrent
  // dans les MÊMES listes de candidats que les coupes : `best()` retient ensuite la lecture la plus
  // sûre, et à confiance égale la coupe l'emporte parce qu'elle a été poussée en premier. Une
  // façade ne crée toujours aucun niveau — une cote pour un niveau absent des plans est écartée et
  // dite, exactement comme pour une coupe.
  for (const elevation of elevations) {
    for (const reading of elevation.levels ?? []) {
      if (!known.has(reading.level)) {
        constraints.ignored.push({ level: reading.level, documentId: elevation.documentId, documentName: elevation.documentName, reason: "Aucun plan de niveau ne correspond : une façade ne crée jamais un niveau." });
        continue;
      }
      const base = { confidence: elevation.confidence, documentId: elevation.documentId, documentName: elevation.documentName, origin: "elevation" as const, deterministic: elevation.deterministic };
      if (plausible(reading.ceilingHeight, PLAUSIBLE.ceilingHeight)) push(heightCandidates, reading.level, { ...base, value: reading.ceilingHeight });
      if (typeof reading.floorElevation === "number" && Number.isFinite(reading.floorElevation)) push(elevationCandidates, reading.level, { ...base, value: reading.floorElevation });
    }
  }

  // Les ALTITUDES DE PLANCHER sont résolues d'abord : elles servent à déduire les hauteurs
  // manquantes juste après, avant que celles-ci ne soient arbitrées.
  const deterministicFloors = new Set<LevelKey>();
  for (const [level, candidates] of elevationCandidates) {
    const winner = best(candidates);
    if (!winner) continue;
    constraints.floorElevations[level] = toMeasure(winner);
    if (winner.deterministic === true) deterministicFloors.add(level);
  }

  // --- Hauteur DÉDUITE de deux altitudes de plancher consécutives -------------------------------
  //
  // Une façade ne cote pratiquement jamais une « hauteur sous plafond » : elle porte des REPÈRES
  // D'ALTITUDE (« Niveau dalle +4.65m », « ±0.00 »). Deux repères successifs donnent pourtant la
  // hauteur d'un niveau sans la moindre invention : c'est une soustraction.
  //
  // Sans ce calcul, le dossier réel qui a motivé ce ticket lisait « +4.65 m » pour le plancher de
  // l'étage sur ses QUATRE façades — et gardait quand même la hauteur de prévisualisation de 2,50 m
  // pour le rez-de-chaussée. La façade « contraignait » alors des métadonnées, pas le bâtiment.
  //
  // Une cote directement lue reste prioritaire : la déduction n'est ajoutée que pour un niveau dont
  // aucun document ne donne la hauteur. Hors bornes de vraisemblance, rien n'est ajouté.
  for (let index = 0; index < levels.length - 1; index++) {
    const lower = levels[index], upper = levels[index + 1];
    // LA DÉDUCTION DOIT CONCOURIR, PAS SE TAIRE. Elle ne s'abstenait que si AUCUNE hauteur n'avait
    // été lue pour ce niveau — si bien qu'une coupe lue par vision, en annonçant 2,60 m, empêchait
    // la soustraction entre deux altitudes ÉCRITES d'être seulement calculée : la valeur juste
    // n'était pas écartée par l'arbitrage, elle n'existait jamais. Elle est donc toujours calculée,
    // sauf si une cote de même nature — lue, elle aussi — est déjà là.
    if ((heightCandidates.get(lower.level) ?? []).some((candidate) => candidate.deterministic === true)) continue;
    const lowerFloor = constraints.floorElevations[lower.level];
    const upperFloor = constraints.floorElevations[upper.level];
    if (!lowerFloor || !upperFloor) continue;
    const slab = constraints.slabThickness[lower.level]?.value ?? DEFAULT_SLAB_M;
    const derived = upperFloor.value - lowerFloor.value - slab;
    if (!plausible(derived, PLAUSIBLE.ceilingHeight)) continue;
    push(heightCandidates, lower.level, {
      value: derived,
      // La déduction ne peut pas être plus sûre que la moins sûre des deux lectures qui la portent.
      confidence: Math.min(lowerFloor.confidence, upperFloor.confidence),
      documentId: upperFloor.documentId ?? lowerFloor.documentId ?? "",
      documentName: upperFloor.documentName ?? lowerFloor.documentName ?? "",
      origin: upperFloor.origin,
      // Une hauteur DÉDUITE de deux altitudes lues est elle-même une lecture : c'est une
      // soustraction entre deux cotes écrites, pas une estimation.
      deterministic: deterministicFloors.has(lower.level) && deterministicFloors.has(upper.level),
    });
  }

  for (const [level, candidates] of heightCandidates) {
    const winner = best(candidates);
    if (!winner) continue;
    const context = known.get(level);
    if (!context) continue;

    // DEUX DOCUMENTS QUI NE DISENT PAS LA MÊME CHOSE (ticket « MENUISERIES + FAÇADES + COUPES +
    // HSP », point 7 : « façade/coupe non contradictoires »). Jusqu'ici, `best()` retenait la
    // lecture la plus sûre et l'autre disparaissait sans un mot : une coupe mal lue pouvait donc
    // écraser une façade cotée, et rien ne le disait. La valeur retenue ne change pas — c'est
    // toujours la plus sûre — mais le désaccord devient visible.
    for (const other of candidates) {
      if (other === winner || other.documentId === winner.documentId) continue;
      if (Math.abs(other.value - winner.value) <= HEIGHT_TOLERANCE_M) continue;
      inconsistency({
        id: `height-sources:${level}:${other.documentId}`,
        label: `Hauteur — ${context.name} : deux documents divergent`,
        planValue: winner.value,
        documentValue: other.value,
        unit: "m",
        // Le document NOMMÉ ici est celui qui a été RETENU : l'interface affiche « Retenu : … » à
        // partir de ce champ, et y mettre le document écarté annoncerait exactement l'inverse de ce
        // qui a été appliqué.
        documentId: winner.documentId,
        documentName: winner.documentName,
        resolution: "document",
        detail: `${winner.origin === "elevation" ? "La façade" : "La coupe"} ${winner.documentName} indique ${winner.value.toFixed(2)} m ; ${other.origin === "elevation" ? "la façade" : "la coupe"} ${other.documentName} indique ${other.value.toFixed(2)} m. La ${winner.deterministic === true ? "cote LUE sur le document" : `lecture la plus sûre (${Math.round(winner.confidence * 100)} %)`} a été appliquée ; vérifiez laquelle correspond au dossier.`,
      });
    }

    const gap = Math.abs(winner.value - context.height);
    if (!context.heightKnown) {
      // Le plan n'a jamais coté cette hauteur (valeur par défaut) : la coupe apporte une information
      // que rien ne contredit. Aucune incohérence, mais l'origine reste tracée.
      constraints.levelHeights[level] = toMeasure(winner);
      continue;
    }
    if (gap <= HEIGHT_TOLERANCE_M) { constraints.levelHeights[level] = toMeasure(winner); continue; }
    const reliable = winner.confidence >= RELIABLE_READING;
    constraints.levelHeights[level] = reliable ? toMeasure(winner) : { value: context.height, origin: "plan", confidence: 0.5 };
    inconsistency({
      id: `height:${level}`,
      label: `Hauteur — ${context.name}`,
      planValue: context.height,
      documentValue: winner.value,
      unit: "m",
      documentId: winner.documentId,
      documentName: winner.documentName,
      resolution: reliable ? "document" : "confirm",
      detail: reliable
        ? `Cote lisible sur ${winner.documentName} (${winner.value.toFixed(2)} m) retenue à la place de la hauteur estimée sur le plan (${context.height.toFixed(2)} m).`
        : `${winner.origin === "elevation" ? "La façade" : "La coupe"} ${winner.documentName} indique ${winner.value.toFixed(2)} m, le plan ${context.height.toFixed(2)} m. Lecture trop incertaine pour trancher : confirmez la valeur à retenir.`,
    });
  }

  for (const [level, candidates] of slabCandidates) {
    const winner = best(candidates);
    if (winner) constraints.slabThickness[level] = toMeasure(winner);
  }
  // --- Terrain, hauteur totale, toiture ---------------------------------------------------------
  const scalar = <T>(items: T[], pick: (item: T) => number | undefined, range: readonly [number, number], meta: (item: T) => { confidence: number; documentId: string; documentName: string; origin: MeasureOrigin }): Candidate | null =>
    best(items.flatMap((item) => { const value = pick(item); return plausible(value, range) ? [{ value, ...meta(item) }] : []; }));

  const sectionMeta = (section: SectionReading) => ({ confidence: section.confidence, documentId: section.documentId, documentName: section.documentName, origin: "section" as const, deterministic: section.deterministic });
  const elevationMeta = (elevation: ElevationReading) => ({ confidence: elevation.confidence, documentId: elevation.documentId, documentName: elevation.documentName, origin: "elevation" as const, deterministic: elevation.deterministic });

  const terrain = scalar(sections, (section) => section.terrainOffset, PLAUSIBLE.terrain, sectionMeta);
  if (terrain) constraints.terrainOffset = toMeasure(terrain);

  const totalFromSection = scalar(sections, (section) => section.totalHeight, PLAUSIBLE.total, sectionMeta);
  const totalFromElevation = scalar(elevations, (elevation) => elevation.totalHeight, PLAUSIBLE.total, elevationMeta);
  const total = best([totalFromSection, totalFromElevation].filter((candidate): candidate is Candidate => candidate !== null));
  if (total) constraints.totalHeight = toMeasure(total);
  if (totalFromSection && totalFromElevation && Math.abs(totalFromSection.value - totalFromElevation.value) > HEIGHT_TOLERANCE_M * 4) {
    inconsistency({ id: "total-height", label: "Hauteur totale", planValue: totalFromSection.value, documentValue: totalFromElevation.value, unit: "m", documentId: totalFromElevation.documentId, documentName: totalFromElevation.documentName, resolution: "confirm", detail: `${totalFromSection.documentName} indique ${totalFromSection.value.toFixed(2)} m et ${totalFromElevation.documentName} ${totalFromElevation.value.toFixed(2)} m.` });
  }

  const ridgeSection = scalar(sections, (section) => section.ridgeHeight, PLAUSIBLE.ridge, sectionMeta);
  const ridgeElevation = scalar(elevations, (elevation) => elevation.ridgeHeight, PLAUSIBLE.ridge, elevationMeta);
  const ridge = best([ridgeSection, ridgeElevation].filter((candidate): candidate is Candidate => candidate !== null));
  if (ridge) constraints.roof.ridgeHeight = toMeasure(ridge);
  if (ridgeSection && ridgeElevation && Math.abs(ridgeSection.value - ridgeElevation.value) > HEIGHT_TOLERANCE_M * 2) {
    inconsistency({ id: "ridge-height", label: "Hauteur de faîtage", planValue: ridgeSection.value, documentValue: ridgeElevation.value, unit: "m", documentId: ridgeElevation.documentId, documentName: ridgeElevation.documentName, resolution: "confirm", detail: `La coupe ${ridgeSection.documentName} donne ${ridgeSection.value.toFixed(2)} m, la façade ${ridgeElevation.documentName} ${ridgeElevation.value.toFixed(2)} m.` });
  }

  const pitchSection = scalar(sections, (section) => section.roofPitchDegrees, PLAUSIBLE.pitch, sectionMeta);
  const pitchElevation = scalar(elevations, (elevation) => elevation.roofPitchDegrees, PLAUSIBLE.pitch, elevationMeta);
  const pitch = best([pitchSection, pitchElevation].filter((candidate): candidate is Candidate => candidate !== null));
  if (pitch) constraints.roof.pitchDegrees = toMeasure(pitch);
  if (pitchSection && pitchElevation && Math.abs(pitchSection.value - pitchElevation.value) > ANGLE_TOLERANCE_DEG) {
    inconsistency({ id: "roof-pitch", label: "Pente de toiture", planValue: pitchSection.value, documentValue: pitchElevation.value, unit: "°", documentId: pitchElevation.documentId, documentName: pitchElevation.documentName, resolution: "confirm", detail: `Coupe : ${pitchSection.value.toFixed(0)}°, façade : ${pitchElevation.value.toFixed(0)}°.` });
  }

  const acroterium = scalar(sections, (section) => section.acroteriumHeight, PLAUSIBLE.acroterium, sectionMeta);
  if (acroterium) constraints.roof.acroteriumHeight = toMeasure(acroterium);
  const terraceReading = sections.find((section) => section.roofTerrace !== undefined);
  if (terraceReading) constraints.roof.terrace = terraceReading.roofTerrace;

  // --- Ouvertures : position verticale ----------------------------------------------------------
  const openingCandidates = new Map<LevelKey, { sill: Candidate[]; height: Candidate[] }>();
  const pushOpening = (level: LevelKey, kind: "sill" | "height", candidate: Candidate) => {
    const entry = openingCandidates.get(level) ?? { sill: [], height: [] };
    entry[kind].push(candidate);
    openingCandidates.set(level, entry);
  };
  for (const section of sections) {
    for (const opening of section.openings) {
      if (!known.has(opening.level)) continue;
      if (plausible(opening.sillHeight, PLAUSIBLE.sill)) pushOpening(opening.level, "sill", { value: opening.sillHeight, ...sectionMeta(section) });
      if (plausible(opening.height, PLAUSIBLE.opening)) pushOpening(opening.level, "height", { value: opening.height, ...sectionMeta(section) });
    }
  }
  for (const elevation of elevations) {
    for (const opening of elevation.openings) {
      if (!known.has(opening.level)) continue;
      if (plausible(opening.sillHeight, PLAUSIBLE.sill)) pushOpening(opening.level, "sill", { value: opening.sillHeight, ...elevationMeta(elevation) });
      if (plausible(opening.height, PLAUSIBLE.opening)) pushOpening(opening.level, "height", { value: opening.height, ...elevationMeta(elevation) });
    }
  }
  for (const [level, entry] of openingCandidates) {
    const sill = best(entry.sill);
    const height = best(entry.height);
    constraints.openings[level] = { ...(sill ? { sillHeight: toMeasure(sill) } : {}), ...(height ? { height: toMeasure(height) } : {}) };
  }

  // --- Contrôle du nombre d'étages par la façade (jamais une création de niveau) -----------------
  const habitable = levels.filter((level) => level.habitable).length;
  for (const elevation of elevations) {
    if (typeof elevation.floorCount !== "number" || !Number.isFinite(elevation.floorCount)) continue;
    if (elevation.floorCount === habitable) continue;
    inconsistency({
      id: `floor-count:${elevation.documentId}`,
      label: "Nombre de niveaux",
      planValue: habitable,
      documentValue: elevation.floorCount,
      unit: "niveau",
      documentId: elevation.documentId,
      documentName: elevation.documentName,
      resolution: "confirm",
      detail: `${elevation.documentName} montre ${elevation.floorCount} niveau(x) habitable(s), le dossier en contient ${habitable}. Une façade ne crée jamais un niveau : ajoutez le plan manquant si un étage n'a pas été fourni.`,
    });
  }

  return constraints;
}

/** Les seules contraintes RÉELLEMENT appliquées à la géométrie : celles qui ne sont pas en attente
 *  de confirmation. Une incohérence non tranchée laisse la valeur du plan en place. */
export function appliedHeight(constraints: VerticalConstraints, level: LevelKey): ResolvedMeasure | null {
  const measure = constraints.levelHeights[level];
  return measure && measure.origin !== "plan" ? measure : null;
}

export function appliedSlab(constraints: VerticalConstraints, level: LevelKey): number | null {
  const measure = constraints.slabThickness[level];
  return measure ? measure.value : null;
}

export function hasConstraints(constraints: VerticalConstraints): boolean {
  return Object.keys(constraints.levelHeights).length > 0 || Object.keys(constraints.slabThickness).length > 0 || constraints.terrainOffset !== undefined || constraints.totalHeight !== undefined || constraints.roof.ridgeHeight !== undefined || constraints.roof.pitchDegrees !== undefined || Object.keys(constraints.openings).length > 0;
}

/** Résumé lisible d'une contrainte, pour l'interface et pour le DAT. */
export function describeMeasure(measure: ResolvedMeasure, unit: "m" | "°" = "m"): string {
  const value = unit === "°" ? `${measure.value.toFixed(0)}°` : `${measure.value.toFixed(2)} m`;
  if (measure.origin === "section") return `${value} — coupe ${measure.documentName ?? ""}`.trim();
  if (measure.origin === "elevation") return `${value} — façade ${measure.documentName ?? ""}`.trim();
  if (measure.origin === "plan") return `${value} — plan de niveau`;
  return `${value} — valeur par défaut`;
}
