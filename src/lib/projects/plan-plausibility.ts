// Contrôle de VRAISEMBLANCE de la géométrie reconstruite (ticket « RECONSTRUCTION 3D FAUSSE SUR
// DOSSIER ARCHITECTURAL RÉEL », points 3, 4, 7 et 8).
//
// POURQUOI CE MODULE EXISTE
//
// Un dossier réel (villa, 7 documents, plans RDC + étage + 4 façades) a produit en production
// « 30 pièces, 74 murs, 0 ouverture, 85 % de confiance ». Aucune de ces trois premières valeurs
// n'était vraie, et la quatrième affirmait le contraire. Le diagnostic a montré que le problème
// n'est PAS un cas limite de validation : la géométrie renvoyée par la lecture d'un plan RASTER est
// STRUCTURELLEMENT VALIDE et pourtant fabriquée. Mesures réelles sur le même fichier `plan rdc.png`
// (trois lectures successives du pipeline existant) :
//
//   — lecture A : 56 murs, TOUS longs de 3,00 m exactement, 56 ouvertures TOUTES larges de 0,90 m ;
//   — lecture B : 136 murs de 0,42 à 3,46 m sur une emprise de 30,58 m — aucun mur de façade ;
//   — production : 60 murs de 0,77 à 1,20 m sur 16,25 m, et pour l'étage 10 murs de 14,42 / 33,06 m
//     qui sont exactement la chaîne de cotation imprimée sur le dessin.
//
// Chacune de ces sorties passe `validateAndNormalizePlan` (les murs ont une longueur positive, les
// ouvertures sont sur leur mur hôte, les pièces ont un contour) et chacune passe la porte de qualité
// existante, qui vérifie la STRUCTURE et les RÉFÉRENCES — jamais la vraisemblance architecturale.
// D'où l'affichage « 85 % » : la confiance était recopiée du modèle, qui ne peut pas savoir qu'il
// invente.
//
// CE QUE FAIT CE MODULE — ET CE QU'IL NE FAIT PAS
//
// Il ne lit aucun document, n'appelle aucun modèle, ne corrige aucune coordonnée et ne supprime
// aucun mur. Il MESURE une géométrie déjà produite et dit ce qui, dans cette géométrie, est
// architecturalement impossible. Chaque constat porte les nombres qui l'ont déclenché, pour qu'il
// soit vérifiable plutôt que d'être un avis.
//
// C'est volontairement DÉTERMINISTE et sans IA : le rôle de ce module est justement d'être le seul
// endroit de la chaîne qui ne peut pas halluciner.
import { cadPerimeter } from "../cad/cad-perimeter.ts";
import type { Coordinate, PlanReliability, PlausibilityFinding, ProjectPlan, Wall } from "../../types";
import type { ElevationReading } from "../architecture/vertical-constraints.ts";

// Le contrat (PlausibilityCode / PlausibilityFinding / PlanReliability) est déclaré dans src/types
// parce qu'il voyage avec le ProjectPlan enregistré ; il est ré-exporté ici pour que les appelants
// de ce module n'aient qu'un seul import à faire.
export type { PlanReliability, PlausibilityCode, PlausibilityFinding } from "../../types";

// --- Seuils --------------------------------------------------------------------------------------
// Exportés pour que les tests raisonnent sur les mêmes valeurs que le code, et volontairement
// LARGES : le rôle de ce module est d'attraper l'absurde, pas de juger un plan imparfait.

/** Part des murs partageant une même longueur (au centimètre) au-delà de laquelle la trame est
 *  fabriquée. Un vrai plan a des murs de longueurs variées ; la lecture A en avait 100 % à 3,00 m. */
export const UNIFORM_LENGTH_SHARE = 0.7;
/** Nombre de murs en dessous duquel la statistique n'a pas de sens. */
export const MIN_WALLS_FOR_STATISTICS = 8;
/** Le mur le plus long doit atteindre au moins cette fraction du plus grand côté de l'emprise.
 *  Un bâtiment a forcément des murs de façade ; 0,35 laisse passer une façade brisée en trois
 *  tronçons, et rejette des fragments de 1 m sur 16 m (0,07) ou de 3,46 m sur 30,58 m (0,11). */
export const PERIMETER_LENGTH_RATIO = 0.35;
/** Tolérance de « sur le bord de l'emprise », en fraction de la diagonale. */
export const BORDER_TOLERANCE_RATIO = 0.02;
/** Débord admis d'un niveau SUPÉRIEUR au-delà de l'emprise du niveau de référence.
 *
 *  Le critère n'est volontairement PAS « les deux emprises se ressemblent » : un étage partiel, en
 *  retrait, plus petit que le rez-de-chaussée, est exactement ce que le ticket demande de préserver
 *  — le pénaliser reviendrait à exiger le « grand rectangle commun » qu'il interdit. Ce qui n'existe
 *  pas, en revanche, c'est un étage NETTEMENT PLUS GRAND que le niveau qui le porte : un balcon ou
 *  un débord de dalle se compte en dizaines de centimètres, jamais en doublement de l'emprise.
 *  Le dossier réel donnait un étage de 33,06 × 14,42 m sur un RDC de 16,25 × 8,53 m (2,03 ×) : les
 *  deux plans n'avaient tout simplement pas été lus dans le même système de mesure. */
export const LEVEL_OVERHANG_RATIO = 1.35;

/** Plafond de confiance quand un constat bloquant existe. Volontairement bas : la scène est
 *  affichée (elle reste modifiable à la main) mais rien ne doit laisser croire qu'elle décrit le
 *  dossier. */
export const BLOCKING_CEILING = 0.2;
/** Plafond quand seuls des avertissements subsistent. */
export const WARNING_CEILING = 0.6;

// --- Mesures élémentaires ------------------------------------------------------------------------

const distance = (a: Coordinate, b: Coordinate) => Math.hypot(b.x - a.x, b.y - a.y);

export interface Footprint { minX: number; minY: number; maxX: number; maxY: number; width: number; height: number; diagonal: number }

export function footprintOf(walls: Wall[]): Footprint | null {
  if (walls.length === 0) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const wall of walls) {
    for (const point of [wall.start, wall.end]) {
      minX = Math.min(minX, point.x); minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x); maxY = Math.max(maxY, point.y);
    }
  }
  const width = maxX - minX, height = maxY - minY;
  return { minX, minY, maxX, maxY, width, height, diagonal: Math.hypot(width, height) };
}

/** Un mur est « sur le bord » quand ses DEUX extrémités touchent le même côté de l'emprise. Un mur
 *  intérieur, lui, traverse : au moins une de ses extrémités est à l'intérieur. */
function onBorder(wall: Wall, box: Footprint): boolean {
  const tolerance = box.diagonal * BORDER_TOLERANCE_RATIO;
  const near = (value: number, edge: number) => Math.abs(value - edge) <= tolerance;
  const sides = [
    (point: Coordinate) => near(point.x, box.minX),
    (point: Coordinate) => near(point.x, box.maxX),
    (point: Coordinate) => near(point.y, box.minY),
    (point: Coordinate) => near(point.y, box.maxY),
  ];
  return sides.some((side) => side(wall.start) && side(wall.end));
}

// --- Constats sur UN document --------------------------------------------------------------------

/** Vraisemblance de la géométrie d'UN plan, telle qu'elle sort de sa lecture. Ne regarde que le
 *  plan : aucune comparaison entre documents ici (voir assembledPlanFindings). */
export function geometryFindings(
  plan: Pick<ProjectPlan, "walls" | "rooms" | "doors" | "windows" | "openings">,
  options: {
    levelId?: string;
    /** `false` pour une toiture ou une terrasse de toit : un tel niveau n'a aucune raison de
     *  porter des portes ou des fenêtres, et l'absence d'ouverture n'y est pas une anomalie. */
    habitable?: boolean;
  } = {},
): PlausibilityFinding[] {
  const { levelId, habitable = true } = options;
  const findings: PlausibilityFinding[] = [];
  const walls = plan.walls;
  const cadSupports = walls.some(wall => wall.provenance?.provider === "cad-walls" || wall.provenance?.provider === "cad-solid");
  const box = footprintOf(walls);
  const withLevel = (finding: Omit<PlausibilityFinding, "levelId">): PlausibilityFinding => (levelId ? { ...finding, levelId } : finding);

  if (cadSupports) {
    const perimeter = cadPerimeter(walls);
    if (perimeter.status !== "resolved") findings.push(withLevel({
      code: "NO_PERIMETER_WALL", severity: "blocking",
      message: "L'enveloppe extérieure reste à confirmer dans les supports CAD.",
      measured: perimeter.reason,
    }));
  }

  if (walls.length >= MIN_WALLS_FOR_STATISTICS && box) {
    // 1. Trame fabriquée — la signature la plus nette d'une invention : des murs tous identiques.
    const counts = new Map<number, number>();
    for (const wall of walls) {
      const rounded = Math.round(distance(wall.start, wall.end) * 100);
      counts.set(rounded, (counts.get(rounded) ?? 0) + 1);
    }
    let dominantLength = 0, dominantCount = 0;
    for (const [length, count] of counts) if (count > dominantCount) { dominantCount = count; dominantLength = length; }
    const share = dominantCount / walls.length;
    if (share >= UNIFORM_LENGTH_SHARE) {
      findings.push(withLevel({
        code: "FABRICATED_GRID", severity: "blocking",
        message: "Les murs relevés forment une trame régulière : ce n'est pas la géométrie du plan.",
        measured: `${dominantCount} murs sur ${walls.length} (${Math.round(share * 100)} %) mesurent exactement ${(dominantLength / 100).toFixed(2)} m.`,
      }));
    }

    // 2. Aucun mur à l'échelle du bâtiment — des fragments, ou la cotation prise pour des murs.
    const longest = walls.reduce((max, wall) => Math.max(max, distance(wall.start, wall.end)), 0);
    const span = Math.max(box.width, box.height);
    if (!cadSupports && span > 0 && longest < span * PERIMETER_LENGTH_RATIO) {
      findings.push(withLevel({
        code: "NO_PERIMETER_WALL", severity: "blocking",
        message: "Aucun mur ne fait la longueur du bâtiment : les murs de façade n'ont pas été relevés.",
        measured: `mur le plus long ${longest.toFixed(2)} m pour une emprise de ${span.toFixed(2)} m (${Math.round((longest / span) * 100)} %).`,
      }));
    }
  }

  // 3. Des pièces, mais aucune cloison : les « murs » retenus sont le cadre du dessin.
  // Le constat vise un CADRE : au moins quatre murs formant un vrai rectangle. En dessous, la
  // notion de « bord de l'emprise » n'a pas de sens — un ou deux murs SONT leur propre emprise, et
  // les déclarer « tous sur le bord » serait une tautologie, pas une mesure.
  if (box && box.width > 0 && box.height > 0 && plan.rooms.length >= 2 && walls.length >= 4 && walls.every((wall) => onBorder(wall, box))) {
    findings.push(withLevel({
      code: "NO_INTERIOR_WALL", severity: "blocking",
      message: "Aucun mur intérieur : les traits retenus sont le contour ou la cotation du dessin, pas les cloisons.",
      measured: `${plan.rooms.length} pièces pour ${walls.length} murs, tous situés sur le bord de l'emprise ${box.width.toFixed(2)} × ${box.height.toFixed(2)} m.`,
    }));
  }

  // 4. Un bâtiment habité sans une seule ouverture n'existe pas. Un plan de TOITURE, lui, n'en
  //    porte légitimement AUCUNE (option habitable:false, décidée par le rôle de page lu par la
  //    compréhension) : ses « pièces » sont les surfaces de toiture-terrasse, pas des espaces
  //    habités — l'exiger lui ferait refuser le niveau toiture entier.
  const openingCount = plan.doors.length + plan.windows.length + plan.openings.length;
  if (habitable && openingCount === 0 && walls.length >= 4 && plan.rooms.length >= 1) {
    findings.push(withLevel({
      code: "NO_OPENING", severity: "blocking",
      message: "Aucune ouverture n'a été résolue alors que le plan comporte des pièces et des murs.",
      measured: `${plan.rooms.length} pièces, ${walls.length} murs, 0 porte, 0 fenêtre, 0 baie.`,
    }));
  }

  return findings;
}

// --- Constats sur le bâtiment ASSEMBLÉ ------------------------------------------------------------

/** Emprise des murs de chaque niveau, dans l'ordre des niveaux. */
function footprintsByLevel(plan: Pick<ProjectPlan, "walls" | "levels">): Array<{ levelId: string; name: string; box: Footprint }> {
  return plan.levels.flatMap((level) => {
    const box = footprintOf(plan.walls.filter((wall) => wall.levelId === level.id));
    return box ? [{ levelId: level.id, name: level.name, box }] : [];
  });
}

/** L'ÉCHELLE D'UNE PLANCHE RESTÉE À CONFIRMER, remontée jusqu'à l'avertissement du Studio.
 *
 *  Une planche réduite garde le cartouche de son ORIGINAL : la lecture mesure alors un bâtiment à
 *  la mauvaise taille sans qu'aucun mur ne paraisse absurde. La contradiction est relevée à la
 *  lecture de la page (`scaleContradiction`) et voyage avec le plan comme point de résolution
 *  utilisateur ; ici elle redevient un CONSTAT affiché, pour que personne ne prenne des dimensions
 *  provisoires pour des dimensions mesurées.
 *
 *  Elle n'est jamais BLOQUANTE : ce qui a été lu reste lu, et l'utilisateur seul peut donner la
 *  vraie échelle — la déduire d'une inégalité serait l'inventer. */
/** Sur quoi une échelle estimée repose (voir pdf-vector-plan.ts) : c'est dit à l'utilisateur. */
function estimateBasis(metadata: Record<string, unknown>): string {
  if (metadata.scaleBasis === "doors") return `sur la largeur de ses portes${typeof metadata.doorLeafCount === "number" ? ` (${metadata.doorLeafCount} portes)` : ""}`;
  if (metadata.scaleBasis === "harmonised") return "en accord avec les autres niveaux du bâtiment";
  return "sur l'épaisseur des murs";
}

export function unresolvedScaleFindings(elements: ProjectPlan["detectedElements"]): PlausibilityFinding[] {
  const findings: PlausibilityFinding[] = [];
  for (const element of elements) {
    if (element.metadata?.kind !== "page-scale" || element.metadata.status !== "requires_user_resolution") continue;
    const { page, statedDenominator, minimumDenominator, printedSurfaceM2, sheetSurfaceM2, documentId } = element.metadata;
    // ÉCHELLE ESTIMÉE (image sans cotes lisibles) : ce n'est pas un cartouche contredit, c'est une
    // échelle que rien n'a mesurée. Le constat le dit, et propose de la fixer par une dimension.
    const estimatedExtentM = element.metadata.estimatedExtentM;
    if (element.metadata.estimated === 1 && typeof estimatedExtentM === "number") {
      findings.push({
        code: "PAGE_SCALE_UNCONFIRMED",
        severity: "warning",
        message: "Échelle du plan estimée : les dimensions de ce niveau sont provisoires.",
        measured: `l'image ne porte pas de cotes lisibles ; l'échelle a été estimée ${estimateBasis(element.metadata)}, et la plus grande dimension du bâtiment sort à ${estimatedExtentM.toFixed(2)} m.`,
        ...(typeof documentId === "string" && typeof page === "number" && typeof statedDenominator === "number" && typeof minimumDenominator === "number"
          ? { resolution: { kind: "page-scale" as const, documentId, page, statedDenominator, minimumDenominator, estimatedExtentM } }
          : {}),
      });
      continue;
    }
    findings.push({
      code: "PAGE_SCALE_UNCONFIRMED",
      severity: "warning",
      message: `Échelle de la page ${page} à confirmer : les dimensions de ce niveau sont provisoires.`,
      measured: `cartouche 1/${statedDenominator} → planche ${sheetSurfaceM2} m², alors que le plan porte « ${printedSurfaceM2} m² » ; l'échelle réelle est au moins 1/${minimumDenominator}.`,
      // La RÉSOLUTION n'accompagne le constat que si le document a pu lui être rattaché : sans lui,
      // il n'y a rien à corriger, et proposer une action qui ne mène nulle part serait pire que de
      // n'en proposer aucune.
      ...(typeof documentId === "string" && typeof page === "number" && typeof statedDenominator === "number" && typeof minimumDenominator === "number"
        ? { resolution: { kind: "page-scale" as const, documentId, page, statedDenominator, minimumDenominator } }
        : {}),
    });
  }
  return findings;
}

/** Contradictions visibles seulement une fois les niveaux réunis. Ne fusionne, n'aligne et ne
 *  redimensionne RIEN : deux niveaux incompatibles restent tels quels et le disent (point 7 :
 *  « si deux documents se contredisent : afficher une incohérence »). */
export function assembledPlanFindings(plan: Pick<ProjectPlan, "walls" | "levels">): PlausibilityFinding[] {
  const findings: PlausibilityFinding[] = [];
  const boxes = footprintsByLevel(plan);
  // Un niveau supérieur DÉBORDANT largement celui qui le porte n'est pas un décrochement : c'est le
  // signe que les deux plans n'ont pas été lus dans le même système de mesure. Un étage plus PETIT,
  // lui, n'est jamais signalé — c'est un étage en retrait, et le ticket exige de le conserver.
  // La référence est le REZ-DE-CHAUSSÉE (altitude 0) quand il existe : un sous-sol, plus petit que
  // la maison ou plus grand qu'elle (parking), ne dit rien de l'échelle des étages — le prendre pour
  // niveau porteur signalait comme « autre système de mesure » un rez-de-chaussée simplement plus
  // grand que son sous-sol.
  const elevationOf = (levelId: string) => plan.levels.find((level) => level.id === levelId)?.elevationZ ?? 0;
  const groundIndex = Math.max(0, boxes.findIndex((entry) => Math.abs(elevationOf(entry.levelId)) < 1e-6));
  for (let index = groundIndex + 1; index < boxes.length; index++) {
    const reference = boxes[groundIndex], current = boxes[index];
    const overhang = (upper: number, lower: number) => (lower > 0 ? upper / lower : Infinity);
    const widthOverhang = overhang(current.box.width, reference.box.width);
    const heightOverhang = overhang(current.box.height, reference.box.height);
    if (widthOverhang > LEVEL_OVERHANG_RATIO || heightOverhang > LEVEL_OVERHANG_RATIO) {
      findings.push({
        code: "LEVEL_SCALE_MISMATCH", severity: "blocking", levelId: current.levelId,
        message: `« ${current.name} » déborde très largement « ${reference.name} » : les deux plans n'ont pas été lus dans le même système de mesure.`,
        measured: `${reference.name} ${reference.box.width.toFixed(2)} × ${reference.box.height.toFixed(2)} m contre ${current.name} ${current.box.width.toFixed(2)} × ${current.box.height.toFixed(2)} m (soit ${Math.max(widthOverhang, heightOverhang).toFixed(2)} × l'emprise du niveau porteur).`,
      });
    }
  }
  return findings;
}

/** Croisement PLAN ↔ FAÇADE sur les ouvertures (points 4, 7 et 8). Une façade ne crée jamais une
 *  ouverture — elle n'en a pas la position en plan — mais quand elle en montre et que le plan n'en
 *  a produit aucune, la reconstruction est fausse et doit le dire. C'est exactement le cas du
 *  dossier qui a motivé ce ticket : quatre façades lues, chacune rapportant des baies, et un plan à
 *  zéro ouverture affiché à 85 % de confiance. */
export function openingsAgainstElevationsFindings(
  plan: Pick<ProjectPlan, "doors" | "windows" | "openings">,
  elevations: Array<Pick<ElevationReading, "documentName" | "openings">>,
): PlausibilityFinding[] {
  const seenOnElevations = elevations.reduce((total, elevation) => total + elevation.openings.reduce((sum, group) => sum + (group.count ?? (group.sillHeight !== undefined || group.height !== undefined ? 1 : 0)), 0), 0);
  if (seenOnElevations === 0) return [];
  if (plan.doors.length + plan.windows.length + plan.openings.length > 0) return [];
  return [{
    code: "OPENINGS_CONTRADICT_ELEVATION", severity: "blocking",
    message: "Reconstruction à vérifier — les ouvertures des plans/façades n'ont pas été correctement résolues.",
    measured: `${elevations.length} façade(s) montrent ${seenOnElevations} ouverture(s) ; la géométrie des plans n'en contient aucune.`,
  }];
}

// --- Synthèse ------------------------------------------------------------------------------------

/** Traduit une liste de constats en fiabilité. Aucun constat ⇒ aucun plafond (1) : ce module ne
 *  pénalise jamais un plan qu'il n'a rien à reprocher. */
export function reliabilityOf(findings: PlausibilityFinding[]): PlanReliability {
  const blocking = findings.some((finding) => finding.severity === "blocking");
  const ceiling = blocking ? BLOCKING_CEILING : findings.length > 0 ? WARNING_CEILING : 1;
  return { trustworthy: !blocking, ceiling, findings };
}

/** Applique la fiabilité à un plan : la confiance affichée devient le minimum entre celle déclarée
 *  par la lecture et le plafond mesuré. Ne touche à AUCUNE coordonnée. */
export function withReliability<T extends ProjectPlan>(plan: T, findings: PlausibilityFinding[]): T {
  // UN DESSIN JUGÉ FIDÈLE N'EST PAS « UNE GÉOMÉTRIE QUI NE CORRESPOND PAS AU DOSSIER ». Quand le juge
  // CAD (cad-fidelity.ts) a mesuré que chaque mur suit un trait coupé du dessin et que le bâtiment
  // est d'un seul tenant, une enveloppe extérieure que les supports ne referment pas en une face
  // unique (un muret en saillie, une aile ouverte, une pergola) reste À CONFIRMER — plus un motif de
  // rejet. Mesuré : une villa fidèle à 91-95 % de ses traits affichée « ne correspond pas au dossier ».
  const faithful = plan.sourceFidelity?.status === "faithful";
  const judged = faithful
    ? findings.map((finding) => (finding.code === "NO_PERIMETER_WALL" && finding.severity === "blocking" && /supports CAD/.test(finding.message)
      ? { ...finding, severity: "warning" as const, message: "L'enveloppe extérieure reste à confirmer : les murs suivent le dessin, mais ne referment pas une face extérieure unique." }
      : finding))
    : findings;
  const reliability = reliabilityOf(judged);
  return { ...plan, confidence: Math.min(plan.confidence, reliability.ceiling), reliability };
}
