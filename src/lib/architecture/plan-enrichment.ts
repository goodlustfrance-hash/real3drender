// ENRICHISSEMENT DE LA GÉOMÉTRIE VALIDÉE (ticket « MENUISERIES + FAÇADES + COUPES + HSP »,
// points 2, 6, 7 et 8).
//
// L'ORDRE DES CHOSES
//
// Le XY est acquis : les murs et les trous sont MESURÉS sur les traits du PDF (ticket précédent).
// Ce module ne les refait pas. Il ajoute ce qu'un plan ne peut pas porter — la troisième dimension
// et la nature des ouvertures — puis vérifie, AVANT extrusion, que l'ensemble tient debout.
//
// TROIS SÉPARATIONS QUE CE MODULE NE LAISSE JAMAIS SE MÉLANGER :
//
//  1. LARGEUR MESURÉE ≠ LARGEUR DU TABLEAU. Le trou dans la maçonnerie est une mesure du plan ; la
//     menuiserie qu'on y pose est une fiche. Le tableau ENRICHIT l'ouverture (hauteur, allège,
//     nature, matériau) — il ne réécrit pas sa largeur ni sa position, qui sont des mesures. Quand
//     les deux largeurs divergent, l'écart devient une incohérence VISIBLE, jamais un arbitrage
//     silencieux entre deux sources.
//  2. HAUTEUR STRUCTURELLE ≠ HAUTEUR SOUS PLAFOND. La structure va de dalle à dalle ; le faux
//     plafond est accroché dessous. Remplacer l'une par l'autre écraserait le bâtiment de 60 cm par
//     niveau. La HSP devient donc une zone LOCALE, à côté de la hauteur du niveau, jamais à sa
//     place.
//  3. COTE LUE ≠ COTE APPLIQUÉE. Une altitude de garde-corps est une altitude d'élément : elle ne
//     doit rien contraindre du bâtiment.
import type { CeilingZone, Door, FacadeSpan, Level, Opening, ProjectPlan, Window } from "../../types";
import type { CeilingHeightMark } from "./document-marks.ts";
import type { JoineryItem } from "./menuiserie-schedule.ts";
import { openingEvidenceFromSchedule } from "./opening-reconciliation.ts";
import type { JoineryMatch } from "./joinery-matching.ts";

export interface LevelEnrichment {
  levelId: string;
  /** Fiches du repérage retenues pour CE niveau et CET ouvrage. */
  items: JoineryItem[];
  matches: JoineryMatch[];
  /** Hauteurs sous plafond lues sur le plan de faux plafond, positions déjà en MÈTRES. */
  ceilings: CeilingHeightMark[];
  /** Un vide est-il annoncé en toutes lettres sur le plan (« Vide sur RDC ») ? */
  voidDeclared: boolean;
  /** Document d'où vient la page de plan : sert de provenance aux travées de façade, qui n'ont pas
   *  de rapprochement d'ouverture pour la porter. */
  documentId?: string;
}

const JOINERY_PROVENANCE: Opening["provenance"] = { source: "imported", provider: "menuiserie-schedule" };

/** LA BAIE DOCUMENTÉE D'UN PLAN SCANNÉ (moteur générique PDF → 3D).
 *
 *  Sur un PDF vectoriel, une baie sans mur se reconnaît à sa PLUME fine ; un scan n'a pas de plume,
 *  et la menuiserie s'y dessine en traits que rien ne distingue de la maçonnerie. Ce qui reste, ce
 *  sont DEUX signaux indépendants :
 *
 *    - le PLAN : deux murs COLINÉAIRES interrompus par un intervalle de la taille d'une baie — la
 *      maçonnerie ne s'interrompt pas comme ça sans raison, mais l'intervalle seul ne prouve rien
 *      (une cour, un retrait) ;
 *    - la NOMENCLATURE : une fiche dont la largeur est celle de l'intervalle, au jeu de pose près.
 *
 *  L'un sans l'autre ne crée RIEN. Ensemble, ils désignent une baie à une position mesurée — le mur
 *  hôte est prolongé sur l'intervalle (c'est le corps d'allège et de linteau qui existe au-dessus de
 *  la baie, exactement comme l'avance une baie en about du chemin vectoriel), et l'ouverture y est
 *  percée à sa largeur MESURÉE. Une fiche qui ne correspond à aucun intervalle reste non rattachée —
 *  dite, jamais inventée ailleurs. */
export const BAY_GAP_MIN_M = 0.55;
/** Une baie coulissante à quatre vantaux documentée par la nomenclature peut dépasser la largeur
 *  maximale d'un passage ordinaire : la fiche est la preuve, la borne n'est qu'un garde-fou. */
export const BAY_GAP_MAX_M = 8;

export function applyDocumentedBayGaps(input: {
  walls: ProjectPlan["walls"];
  openings: ProjectPlan["openings"];
  items: JoineryItem[];
  levelId: string;
}): { walls: ProjectPlan["walls"]; openings: ProjectPlan["openings"]; applied: Array<{ reference: string; width: number }>; refused: Array<{ reference: string; reason: string }> } {
  const applied: Array<{ reference: string; width: number }> = [];
  const refused: Array<{ reference: string; reason: string }> = [];
  const walls = input.walls.map((wall) => ({ ...wall }));
  const openings = [...input.openings];
  const served = new Set<string>();
  let created = 0;

  for (const axis of ["h", "v"] as const) {
    const onAxis = walls
      .filter((wall) => Math.abs(wall.end.y - wall.start.y) < 0.02 || Math.abs(wall.end.x - wall.start.x) < 0.02)
      .map((wall) => {
        const horizontal = Math.abs(wall.end.y - wall.start.y) < 0.02;
        const fixed = horizontal ? (wall.start.y + wall.end.y) / 2 : (wall.start.x + wall.end.x) / 2;
        return { wall, horizontal, fixed, lo: horizontal ? Math.min(wall.start.x, wall.end.x) : Math.min(wall.start.y, wall.end.y), hi: horizontal ? Math.max(wall.start.x, wall.end.x) : Math.max(wall.start.y, wall.end.y) };
      })
      .filter((entry) => (axis === "h") === entry.horizontal)
      .sort((first, second) => first.fixed - second.fixed || first.lo - second.lo);
    for (let i = 0; i < onAxis.length; i += 1) {
      // Le voisin COLINÉAIRE immédiat après ce mur — même ligne à 4 cm près, début le plus proche.
      const neighbours = onAxis.filter((candidate) => candidate !== onAxis[i]
        && Math.abs(candidate.fixed - onAxis[i].fixed) <= 0.04
        && candidate.lo >= onAxis[i].hi - 0.01);
      const right = neighbours.length > 0 ? neighbours.reduce((nearest, candidate) => (candidate.lo < nearest.lo ? candidate : nearest), neighbours[0]) : undefined;
      if (!right) continue;
      const gap = right.lo - onAxis[i].hi;
      if (gap < BAY_GAP_MIN_M || gap > BAY_GAP_MAX_M) continue;
      // La PREUVE DOCUMENTAIRE : une fiche libre de cette largeur, et une seule. La tolérance
      // CROÎT avec la baie (8 % au-delà du quart de mètre) : une cote de nomenclature est arrondie
      // au centimètre du dormant, un intervalle mesuré sur l'encre d'un scan porte l'épaisseur du
      // trait et du jambage — sur 7 m, un demi-verre d'écart n'est pas une contradiction.
      const tolerance = Math.max(SPAN_WIDTH_TOLERANCE_M, gap * 0.08);
      const fits = input.items.filter((item) => !served.has(item.reference) && Math.abs(item.width - gap) <= tolerance);
      if (fits.length === 0) { refused.push({ reference: "", reason: `Intervalle de ${gap.toFixed(2)} m entre deux murs colinéaires sans fiche de cette largeur : rien n'est percé.` }); continue; }
      if (fits.length > 1) { refused.push({ reference: "", reason: `Intervalle de ${gap.toFixed(2)} m correspondant à ${fits.length} fiches (${fits.map((item) => item.reference).join(", ")}) : aucune baie percée sans désignation.` }); continue; }
      const item = fits[0];
      served.add(item.reference);
      // L'HÔTE est le plus long des deux murs : la baie avance son extrémité, jamais son axe.
      // L'étendue de l'hôte devient l'UNION des deux murs et de l'intervalle — c'est le corps
      // d'allège et de linteau qui existe au-dessus de la baie — et la position de l'ouverture
      // se calcule sur CETTE étendue, jamais sur l'étendue d'avant.
      const host = onAxis[i].hi - onAxis[i].lo >= right.hi - right.lo ? onAxis[i] : right;
      const unionLo = Math.min(onAxis[i].lo, right.lo), unionHi = Math.max(onAxis[i].hi, right.hi);
      const round = (value: number) => Math.round(value * 1000) / 1000;
      if (host.horizontal) {
        host.wall.start = { x: round(unionLo), y: host.wall.start.y };
        host.wall.end = { x: round(unionHi), y: host.wall.end.y };
      } else {
        host.wall.start = { x: host.wall.start.x, y: round(unionLo) };
        host.wall.end = { x: host.wall.end.x, y: round(unionHi) };
      }
      const at = (onAxis[i].hi + right.lo) / 2;
      openings.push({
        id: `${host.wall.id}-bay${created}`,
        type: "opening",
        hostWallId: host.wall.id,
        levelId: input.levelId,
        position: host.horizontal ? { x: round(at), y: host.wall.start.y } : { x: host.wall.start.x, y: round(at) },
        positionStatus: "known",
        positionOnWall: Math.min(1, Math.max(0, (at - unionLo) / (unionHi - unionLo))),
        width: round(gap),
        confidence: 0.7,
        provenance: { source: "imported", provider: "pdf-raster" },
        // L'ASSOCIATION EST PROUVÉE ICI, à la création : un intervalle entre murs maçonnés et une
        // fiche unique de cette largeur. La porter sur l'ouverture évite de la REFAIRE prouver plus
        // tard par un ré-appariement de largeur dont la tolérance, plus serrée, perdrait les grandes
        // baies — précisément celles qu'un mur plein rendrait méconnaissable.
        joinery: {
          reference: item.reference,
          kind: item.kind,
          ...(item.material ? { material: item.material } : {}),
          ...(item.operation ? { operation: item.operation } : {}),
          ...(item.leaves !== null ? { leaves: item.leaves } : {}),
          method: "documented-bay",
          confidence: 0.7,
          documentId: item.documentId ?? "",
          page: item.page,
          warnings: [],
        },
      });
      created += 1;
      applied.push({ reference: item.reference, width: round(gap) });
    }
  }
  return { walls, openings, applied, refused };
}

/** LA HAUTEUR DOCUMENTÉE D'UNE MENUISERIE EST UN PLANCHER POUR SON NIVEAU.
 *
 *  Une nomenclature qui écrit « 3,00 m » pour une fenêtre posée à 0 interdit un niveau de 2,70 m :
 *  le renderer refuserait la découpe (« hauteur hors limites du mur ») et la baie documentée
 *  disparaîtrait de la scène alors que TOUT le reste l'affiche — mesuré sur le dossier scanné
 *  réel. La hauteur de prévisualisation CÈDE donc devant la cote écrite : le niveau monte à la
 *  hauteur nécessaire, les murs qui la suivaient la suivent toujours, et les niveaux supérieurs
 *  montent d'autant pour que les dalles restent au-dessus des murs qu'elles portent.
 *
 *  DEUX LIMITES, POUR NE PAS FABRIQUER L'INVERSE :
 *   - une hauteur RÉELLEMENT mesurée (venue d'une coupe) ne bouge pas : deux mesures ne se
 *     réconcilient pas en silence ;
 *   - un niveau n'est JAMAIS gonflé au-delà de 35 % de sa hauteur : un ensemble composé de 7 m
 *     posé sur un niveau mesuré à 4,20 m n'est pas un niveau trop bas, c'est un ouvrage qui
 *     déborde du niveau (refus de découpe assumé du dossier réel) — le gonfler détruirait la
 *     lecture verticale établie par les coupes. */
/** LA HAUTEUR D'UNE BAIE EST UNE SOUSTRACTION, pas une convention. Un plan d'étage est une coupe
 *  horizontale : il donne la largeur d'une ouverture et, quand il les écrit, son ALLÈGE — la
 *  hauteur de son dessous. Il peut aussi imprimer une cote largeur × hauteur (lue en amont). Les façades, elles,
 *  cotent le LINTEAU en toutes lettres (« Linteau+2.15 »). Les deux ensemble donnent la hauteur
 *  sans qu'aucune valeur soit supposée : hauteur = linteau − allège.
 *
 *  Sans cette hauteur, le renderer refuse la découpe (« hauteur manquante ») et des ouvertures
 *  parfaitement mesurées n'apparaissent nulle part dans la scène : une maison aveugle.
 *
 *  CE QUI N'EST PAS FAIT ICI, ET DÉLIBÉRÉMENT :
 *   - aucune ouverture SANS allège lue n'est complétée — on ne devine pas où elle commence ;
 *   - une hauteur déjà MESURÉE (fiche de menuiserie) n'est jamais remplacée ;
 *   - un résultat invraisemblable est écarté plutôt que corrigé : si la soustraction ne donne pas
 *     une baie possible, c'est que le linteau lu ne concerne pas cette ouverture-là. */
export const PLAUSIBLE_OPENING_HEIGHT_M: [number, number] = [0.5, 3];
export function openingHeightsFromLintel(plan: ProjectPlan, lintel: number | null): ProjectPlan {
  if (lintel === null) return plan;
  const levelElevation = new Map(plan.levels.map((level) => [level.id, level.elevationZ] as const));
  const wallLevel = new Map(plan.walls.map((wall) => [wall.id, wall.levelId] as const));
  let applied = 0;
  const resolve = <T extends Opening>(opening: T): T => {
    if (opening.heightStatus === "known" || opening.height !== undefined) return opening;
    const sill = opening.elevationZ;
    if (sill === undefined || !Number.isFinite(sill)) return opening;
    const levelId = opening.levelId ?? (opening.hostWallId !== undefined ? wallLevel.get(opening.hostWallId) : undefined);
    const base = levelId !== undefined ? levelElevation.get(levelId) ?? 0 : 0;
    const height = Math.round((lintel - base - sill) * 1000) / 1000;
    if (!(height >= PLAUSIBLE_OPENING_HEIGHT_M[0] && height <= PLAUSIBLE_OPENING_HEIGHT_M[1])) return opening;
    applied += 1;
    return { ...opening, height, heightStatus: "known" as const };
  };
  const openings = plan.openings.map(resolve);
  const doors = plan.doors.map(resolve);
  const windows = plan.windows.map(resolve);
  return applied === 0 ? plan : { ...plan, openings, doors, windows };
}

export const OPENING_ACCOMMODATION_MAX_RATIO = 1.35;
export function accommodateDocumentedOpenings(plan: ProjectPlan): ProjectPlan {
  const wallsByHost = new Map(plan.walls.map((wall) => [wall.id, wall] as const));
  const neededByLevel = new Map<string, number>();
  const levelHeight = new Map(plan.levels.map((level) => [level.id, level.height] as const));
  for (const opening of [...plan.openings, ...plan.windows, ...plan.doors]) {
    const documentedHeight = opening.height;
    if (opening.heightStatus !== "known" || documentedHeight === undefined || !(documentedHeight > 0) || opening.hostWallId === undefined) continue;
    const host = wallsByHost.get(opening.hostWallId);
    if (!host) continue;
    const levelId = opening.levelId ?? host.levelId;
    if (!levelId) continue;
    const top = (opening.elevationZ ?? 0) + documentedHeight;
    const cap = (levelHeight.get(levelId) ?? host.height) * OPENING_ACCOMMODATION_MAX_RATIO;
    if (top > cap) continue;
    neededByLevel.set(levelId, Math.max(neededByLevel.get(levelId) ?? 0, top));
  }
  if (neededByLevel.size === 0) return plan;
  const round = (value: number) => Math.round(value * 1000) / 1000;
  let rise = 0;
  const levels = plan.levels.map((level) => {
    const carried = rise;
    if (neededByLevel.has(level.id)) {
      const needed = Math.max(level.height, neededByLevel.get(level.id)!);
      rise += needed - level.height;
      return { ...level, height: round(needed), elevationZ: round(level.elevationZ + carried), heightStatus: "known" as const };
    }
    return carried > 0 ? { ...level, elevationZ: round(level.elevationZ + carried) } : level;
  });
  const walls = plan.walls.map((wall) => {
    if (wall.heightStatus === "known") return wall;
    const level = levels.find((entry) => entry.id === wall.levelId);
    return level ? { ...wall, height: level.height, heightStatus: "derived-from-level" as const } : wall;
  });
  return { ...plan, levels, walls };
}

/** Applique les fiches aux ouvertures MESURÉES. Une ouverture non rapprochée reste générique — elle
 *  n'est ni supprimée ni complétée par une valeur moyenne. */
/** Écart admis entre la largeur mesurée d'une travée et celle de sa fiche — même règle que pour une
 *  ouverture : le dormant est un peu plus étroit que le passage libre. */
export const SPAN_WIDTH_TOLERANCE_M = 0.25;

/** LA CINQUIÈME PREUVE D'UNE TRAVÉE DE FAÇADE : SA FICHE.
 *
 *  La lecture des traits a repéré des paires de nus de menuiserie, avec leur repère imprimé et leur
 *  cote. Elle ne peut pas savoir si ce repère désigne vraiment une baie de façade : c'est le
 *  repérage menuiserie qui le dit, et lui seul porte la hauteur, l'allège et le linteau — un plan
 *  est une coupe horizontale, il ne les contient pas.
 *
 *  Trois refus, et ils sont tous nécessaires :
 *   - AUCUNE FICHE à ce repère : rien n'atteste la baie, la travée n'existe pas ;
 *   - LARGEUR DISCORDANTE : le repère est imprimé à côté d'autre chose que sa baie ;
 *   - REPÈRE DÉJÀ SERVI par une ouverture percée dans un mur : une fiche désigne UNE menuiserie.
 *     Sans cette règle, chaque fenêtre correctement percée serait doublée d'une travée fantôme
 *     posée par-dessus.
 *
 *  Une travée refusée disparaît sans hauteur : elle ne peut donc rien dessiner. C'est l'invariant
 *  qui garantit qu'aucun vitrage n'apparaît sans sa fiche. */
export function confirmFacadeSpans(spans: FacadeSpan[], enrichments: LevelEnrichment[]): FacadeSpan[] {
  const confirmed: FacadeSpan[] = [];
  for (const enrichment of enrichments) {
    const taken = new Set(enrichment.matches.map((match) => match.reference));
    const items = new Map(enrichment.items.map((item) => [item.reference, item] as const));
    for (const span of spans) {
      if (span.levelId !== undefined && span.levelId !== enrichment.levelId) continue;
      if (taken.has(span.reference)) continue;
      const item = items.get(span.reference);
      if (!item) continue;
      const width = Math.hypot(span.end.x - span.start.x, span.end.y - span.start.y);
      if (Math.abs(width - item.width) > SPAN_WIDTH_TOLERANCE_M) continue;
      confirmed.push({
        ...span,
        levelId: enrichment.levelId,
        height: item.height,
        ...(item.sill !== null ? { sillHeight: item.sill } : {}),
        joinery: {
          reference: item.reference,
          kind: item.kind,
          ...(item.material ? { material: item.material } : {}),
          ...(item.operation ? { operation: item.operation } : {}),
          ...(item.leaves !== null ? { leaves: item.leaves } : {}),
          ...(item.lintel !== null ? { lintel: item.lintel } : {}),
          method: "reference-mark",
          confidence: 0.95,
          documentId: enrichment.documentId ?? "",
          page: item.page,
          ...(item.issues.length > 0 ? { warnings: item.issues } : {}),
        },
        confidence: 0.95,
        provenance: JOINERY_PROVENANCE,
      });
    }
  }
  return confirmed;
}

export function applyJoinery(plan: ProjectPlan, enrichments: LevelEnrichment[]): ProjectPlan {
  const byOpening = new Map<string, { match: JoineryMatch; item: JoineryItem }>();
  for (const enrichment of enrichments) {
    const items = new Map(enrichment.items.map((item) => [item.reference, item] as const));
    for (const match of enrichment.matches) {
      const item = items.get(match.reference);
      if (item) byOpening.set(match.openingId, { match, item });
    }
  }

  const doors: Door[] = [...plan.doors];
  const windows: Window[] = [...plan.windows];
  const openings: Opening[] = [];

  for (const opening of plan.openings) {
    let found = byOpening.get(opening.id);
    // UNE BAIE DOCUMENTÉE porte déjà sa preuve : l'intervalle mesuré entre deux murs et la fiche
    // unique de cette largeur se sont rencontrés (applyDocumentedBayGaps). Le repérage par repère
    // écrit ou par largeur ne la remplace pas — il la COMPLÈTERAIT seulement. La qualifier ici,
    // sans ré-appariement, garde l'association prouvée intacte.
    if (!found && opening.joinery?.method === "documented-bay") {
      const enrichment = enrichments.find((entry) => entry.levelId === opening.levelId);
      const item = enrichment?.items.find((candidate) => candidate.reference === opening.joinery!.reference);
      if (item) {
        found = {
          match: {
            openingId: opening.id,
            reference: item.reference,
            method: "documented-bay",
            confidence: opening.joinery.confidence,
            distance: null,
            widthDelta: opening.width !== undefined ? Math.round((opening.width - item.width) * 1000) / 1000 : null,
            documentId: opening.joinery.documentId,
            page: opening.joinery.page,
            warnings: [],
          },
          item,
        };
      }
    }
    if (!found) { openings.push(opening); continue; }
    const { match, item } = found;
    // Une hauteur NON LUE sur la planche (case vide d'un scan) ne devient jamais « connue à 0 m » :
    // l'ouverture garde le statut provisoire et le DIT. Elle existe, elle est percée à sa largeur
    // mesurée — seule sa découpe verticale reste à établir.
    const heightKnown = item.height > 0;
    // LA HAUTEUR DE FAMILLE — seulement pour une BAIE documentée, jamais pour une porte : sur une
    // planche qui ne cote la hauteur que de certaines fiches, toutes les menuiseries vitrées du
    // même repérage qui la portent disent la même chose (mesuré : 3,00 m partout). Découper la
    // grande baie à cette hauteur la rend visible et rectifiable ; la laisser pleine rendrait la
    // façade méconnaissable — c'est le critère bloquant, pas un confort. La valeur reste marquée
    // par son avertissement : ce n'est pas une cote lue sur CETTE fiche.
    const familyHeights = item.kind === "porte" ? [] : (enrichments.find((entry) => entry.levelId === opening.levelId)?.items ?? [])
      .filter((candidate) => candidate.kind !== "porte" && candidate.height > 0)
      .map((candidate) => candidate.height)
      .sort((first, second) => first - second);
    const familyHeight = familyHeights.length > 0 ? familyHeights[Math.floor(familyHeights.length / 2)] : null;
    const derivedHeight = !heightKnown && familyHeight !== null ? familyHeight : null;
    const warnings = [...match.warnings, ...item.issues, ...(heightKnown ? [] : derivedHeight !== null
      ? [`Hauteur non lue sur la nomenclature pour ${item.reference} : découpe établie à ${derivedHeight.toFixed(2)} m, hauteur documentée des menuiseries vitrées du même repérage — à confirmer.`]
      : ["Hauteur non lue sur la nomenclature : découpe verticale non établie."])];
    const base: Opening = {
      ...opening,
      ...(match.method === 'reference-mark' ? { documentaryOpening: openingEvidenceFromSchedule(opening,item,{documentId:match.documentId,page:match.page,documentType:'plan',label:match.reference,confidence:match.confidence},plan.unit) } : {}),
      // La LARGEUR et la POSITION restent celles du plan : ce sont des mesures. Voir l'en-tête.
      ...(heightKnown ? { height: item.height, heightStatus: "known" as const } : derivedHeight !== null ? { height: derivedHeight } : {}),
      ...(item.sill !== null ? { elevationZ: item.sill } : {}),
      joinery: {
        reference: item.reference,
        kind: item.kind,
        ...(item.material ? { material: item.material } : {}),
        ...(item.operation ? { operation: item.operation } : {}),
        ...(item.leaves !== null ? { leaves: item.leaves } : {}),
        ...(item.lintel !== null ? { lintel: item.lintel } : {}),
        method: match.method,
        confidence: match.confidence,
        documentId: match.documentId,
        page: match.page,
        ...(warnings.length > 0 ? { warnings } : {}),
      },
      confidence: Math.min(opening.confidence, match.confidence, derivedHeight !== null ? 0.6 : 1),
      provenance: JOINERY_PROVENANCE,
    };
    if (item.kind === "porte") doors.push({ ...base, type: "door" });
    // Une baie et une fenêtre sont toutes deux vitrées : leur allège devient `sillHeight`, que la
    // scène et le panneau de propriétés savent déjà lire.
    else windows.push({ ...base, type: "window", ...(item.sill !== null ? { sillHeight: item.sill } : {}) });
  }
  return { ...plan, doors, windows, openings, ...(plan.facadeSpans ? { facadeSpans: confirmFacadeSpans(plan.facadeSpans, enrichments) } : {}) };
}

/** Marge admise avant de dire qu'une hauteur sous plafond dépasse la hauteur libre du niveau : 5 cm,
 *  l'épaisseur d'une ossature de faux plafond. */
export const CEILING_MARGIN_M = 0.05;

/** Traduit les HSP lues en zones de plafond LOCALES. Une HSP qui dépasse la hauteur du niveau n'est
 *  pas rejetée d'office : si elle tient dans ce niveau PLUS celui du dessus, c'est une double
 *  hauteur — un vide sur le rez-de-chaussée, que le dossier réel annonce d'ailleurs en toutes
 *  lettres. Au-delà, elle est écartée et dite. */
export function buildCeilingZones(levels: Level[], enrichments: LevelEnrichment[]): { zones: CeilingZone[]; rejected: Array<{ levelId: string; height: number; reason: string }> } {
  const zones: CeilingZone[] = [];
  const rejected: Array<{ levelId: string; height: number; reason: string }> = [];
  for (const enrichment of enrichments) {
    const index = levels.findIndex((level) => level.id === enrichment.levelId);
    const level = levels[index];
    if (!level) continue;
    const above = levels[index + 1];
    const throughAbove = above ? above.elevationZ + above.height - level.elevationZ : level.height;
    // Hauteur disponible en comptant DEPUIS LE BAS du bâtiment : un vide sur le rez-de-chaussée est
    // coté depuis le plancher du bas, et cette même cote est reportée sur le plan de l'étage qui
    // l'entoure. Vue de l'étage, elle dépasse largement le niveau — sans pour autant être une
    // lecture ratée.
    const fromGround = level.elevationZ + level.height - levels[0].elevationZ;
    enrichment.ceilings.forEach((mark, position) => {
      const kind = mark.height <= level.height + CEILING_MARGIN_M ? "false-ceiling" : "double-height";
      if (kind === "double-height" && mark.height > throughAbove + CEILING_MARGIN_M) {
        rejected.push({
          levelId: level.id,
          height: mark.height,
          reason: mark.height <= fromGround + CEILING_MARGIN_M
            ? `Hauteur sous plafond de ${mark.height.toFixed(2)} m cotée depuis un niveau inférieur — c'est le vide qui traverse ce niveau, pas sa hauteur sous plafond. Non appliquée ici.`
            : `Hauteur sous plafond de ${mark.height.toFixed(2)} m supérieure au niveau (${level.height.toFixed(2)} m) et au volume qui le surmonte (${throughAbove.toFixed(2)} m).`,
        });
        return;
      }
      zones.push({
        id: `${level.id}:hsp-${position}`,
        levelId: level.id,
        position: { x: mark.x, y: mark.y },
        height: mark.height,
        kind,
        provenance: { source: "imported", provider: "faux-plafond" },
      });
    });
  }
  return { zones, rejected };
}

// --- CONTRÔLE CROISÉ AVANT EXTRUSION (point 7) --------------------------------------------------

export interface ExtrusionIssue {
  code: "NO_WALLS" | "NO_OPENING" | "HEIGHT_UNKNOWN" | "OPENING_UNQUALIFIED" | "SLAB_INCONSISTENT" | "CEILING_ABOVE_STRUCTURE" | "JOINERY_WIDTH_CONFLICT" | "SCHEDULE_UNMATCHED";
  severity: "blocking" | "warning";
  levelId: string | null;
  message: string;
  /** LES DEUX SOURCES du conflit, telles qu'elles ont été lues. Le ticket l'exige : « afficher
   *  "Incohérence détectée" avec les deux sources. Ne pas résoudre silencieusement. » */
  sources: Array<{ label: string; value: string }>;
}

export interface LevelGate {
  levelId: string;
  levelName: string;
  walls: number;
  openings: number;
  qualifiedOpenings: number;
  height: number;
  heightKnown: boolean;
  slabThickness: number | null;
  ceilingZones: number;
  doubleHeights: number;
  /** Le plan écrit-il « Vide sur RDC » ? Une double hauteur mesurée que le dessin nomme est une
   *  double hauteur CONFIRMÉE ; sans cette mention, elle reste une déduction sur les seules cotes. */
  voidDeclared: boolean;
}

export interface ExtrusionReport {
  levels: LevelGate[];
  issues: ExtrusionIssue[];
  /** `false` dès qu'un constat bloquant subsiste : la scène ne doit alors pas être présentée comme
   *  une reconstruction fidèle du dossier. */
  ready: boolean;
}

/** Vérifie, niveau par niveau, tout ce que le point 7 énumère. `habitable` liste les niveaux qui
 *  abritent réellement des pièces : une terrasse de toiture n'a ni porte ni fenêtre et n'est cotée
 *  par aucune coupe — le lui reprocher bloquerait l'extrusion d'un bâtiment parfaitement lisible.
 *  Absent, tous les niveaux sont considérés comme habitables (comportement d'avant). */
export function checkBeforeExtrusion(plan: ProjectPlan, options: { unmatched?: Array<{ levelId: string; reference: string; reason: string }>; voids?: Array<{ levelId: string; declared: boolean }>; habitable?: string[] } = {}): ExtrusionReport {
  const issues: ExtrusionIssue[] = [];
  const zones = plan.ceilingZones ?? [];
  const allOpenings = [...plan.doors, ...plan.windows, ...plan.openings];

  const levels: LevelGate[] = plan.levels.map((level, index) => {
    const walls = plan.walls.filter((wall) => wall.levelId === level.id);
    const openings = allOpenings.filter((opening) => opening.levelId === level.id);
    const qualified = openings.filter((opening) => opening.joinery !== undefined);
    const levelZones = zones.filter((zone) => zone.levelId === level.id);

    const habitable = options.habitable === undefined || options.habitable.includes(level.id);
    if (walls.length === 0) issues.push({ code: "NO_WALLS", severity: "blocking", levelId: level.id, message: `${level.name} : aucun mur en plan. Rien à extruder.`, sources: [] });
    // Une terrasse de toiture n'a ni porte ni fenêtre : ce n'est pas un défaut du dossier.
    if (openings.length === 0 && habitable) issues.push({ code: "NO_OPENING", severity: "blocking", levelId: level.id, message: `${level.name} : aucune ouverture. Un niveau habitable sans porte ni fenêtre n'existe pas.`, sources: [] });
    if (level.heightStatus !== "known") {
      issues.push({ code: "HEIGHT_UNKNOWN", severity: habitable ? "blocking" : "warning", levelId: level.id, message: `${level.name} : hauteur non établie par le dossier — ni coupe, ni façade cotée.`, sources: [{ label: "Hauteur appliquée", value: `${level.height.toFixed(2)} m (valeur de prévisualisation)` }] });
    }
    if (openings.length > 0 && qualified.length < openings.length) {
      issues.push({
        code: "OPENING_UNQUALIFIED",
        severity: "warning",
        levelId: level.id,
        message: `${level.name} : ${openings.length - qualified.length} ouverture(s) sur ${openings.length} sans fiche menuiserie — hauteur et allège inconnues.`,
        sources: [{ label: "Ouvertures mesurées", value: String(openings.length) }, { label: "Qualifiées par le repérage", value: String(qualified.length) }],
      });
    }
    // COHÉRENCE DE LA DALLE : l'altitude du niveau suivant doit valoir celle-ci plus la hauteur
    // libre plus l'épaisseur du plancher. Un écart signifie que deux documents ne racontent pas le
    // même bâtiment.
    const above = plan.levels[index + 1];
    const slab = level.slabThickness ?? null;
    if (above && slab !== null) {
      const expected = level.elevationZ + level.height + slab;
      if (Math.abs(above.elevationZ - expected) > 0.02) {
        issues.push({
          code: "SLAB_INCONSISTENT",
          severity: "warning",
          levelId: level.id,
          message: `Incohérence détectée — ${level.name} : l'empilement ne retombe pas sur l'altitude du niveau suivant.`,
          sources: [{ label: `${level.name} + hauteur + dalle`, value: `${expected.toFixed(2)} m` }, { label: `Altitude lue de ${above.name}`, value: `${above.elevationZ.toFixed(2)} m` }],
        });
      }
    }
    for (const zone of levelZones) {
      if (zone.kind === "double-height") continue;
      if (zone.height > level.height + CEILING_MARGIN_M) {
        issues.push({
          code: "CEILING_ABOVE_STRUCTURE",
          severity: "warning",
          levelId: level.id,
          message: `Incohérence détectée — ${level.name} : une hauteur sous plafond dépasse la hauteur structurelle.`,
          sources: [{ label: "Plan de faux plafond", value: `${zone.height.toFixed(2)} m` }, { label: "Hauteur libre du niveau", value: `${level.height.toFixed(2)} m` }],
        });
      }
    }
    return {
      levelId: level.id,
      levelName: level.name,
      walls: walls.length,
      openings: openings.length,
      qualifiedOpenings: qualified.length,
      height: level.height,
      heightKnown: level.heightStatus === "known",
      slabThickness: slab,
      ceilingZones: levelZones.length,
      doubleHeights: levelZones.filter((zone) => zone.kind === "double-height").length,
      voidDeclared: options.voids?.some((entry) => entry.levelId === level.id && entry.declared) ?? false,
    };
  });

  // Une DOUBLE HAUTEUR déduite des seules cotes, qu'aucun plan ne nomme, mérite d'être dite : c'est
  // la seule différence entre « le dossier annonce un vide » et « une cote dépasse son niveau ».
  for (const gate of levels) {
    if (gate.doubleHeights === 0 || gate.voidDeclared) continue;
    issues.push({
      code: "CEILING_ABOVE_STRUCTURE",
      severity: "warning",
      levelId: gate.levelId,
      message: `${gate.levelName} : ${gate.doubleHeights} hauteur(s) sous plafond traversent le niveau, mais aucun plan n'écrit « vide sur… ». Double hauteur déduite des cotes seules.`,
      sources: [{ label: "Plan de faux plafond", value: `${gate.doubleHeights} zone(s) au-delà de ${gate.height.toFixed(2)} m` }, { label: "Mention sur le plan", value: "aucune" }],
    });
  }

  // Les écarts de largeur relevés au rapprochement remontent ici : c'est le seul endroit qui les
  // présente comme ce qu'ils sont — deux sources qui ne disent pas la même chose.
  for (const opening of allOpenings) {
    const warnings = opening.joinery?.warnings ?? [];
    for (const warning of warnings) {
      issues.push({
        code: "JOINERY_WIDTH_CONFLICT",
        severity: "warning",
        levelId: opening.levelId ?? null,
        message: `Incohérence détectée — menuiserie ${opening.joinery?.reference ?? opening.id} : ${warning}`,
        sources: [{ label: "Plan (mesuré)", value: `${(opening.width ?? 0).toFixed(2)} m` }, { label: "Repérage menuiserie", value: opening.joinery?.reference ?? "—" }],
      });
    }
  }
  for (const entry of options.unmatched ?? []) {
    issues.push({ code: "SCHEDULE_UNMATCHED", severity: "warning", levelId: entry.levelId, message: `Menuiserie ${entry.reference} non rapprochée : ${entry.reason}`, sources: [{ label: "Repérage menuiserie", value: entry.reference }] });
  }

  return { levels, issues, ready: issues.every((issue) => issue.severity !== "blocking") };
}
