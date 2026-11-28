// PAGE PDF VECTORIELLE → ProjectPlan (ticket « PDF VECTORIEL → GÉOMÉTRIE XY MÉTRIQUE RÉELLE »).
//
// Le raccord entre la lecture des traits (pdf-vector-extract) et le modèle de bâtiment du produit.
// Il n'ajoute aucune géométrie : il traduit ce qui a été MESURÉ, et refuse quand la mesure n'est pas
// vérifiable.
//
// PARCOURS EN QUATRE TEMPS, ET UN REFUS À CHAQUE ÉTAPE :
//   1. la page contient-elle assez de vectoriel pour qu'on ne la devine pas ?  sinon -> raster
//   2. l'échelle est-elle lisible dans le cartouche ?                          sinon -> refus
//   3. cette échelle est-elle confirmée par les cotes imprimées ?              sinon -> refus
//   4. la géométrie produite est-elle architecturalement plausible ?           sinon -> refus
//
// Un refus n'est jamais silencieux : il porte sa raison et ce qui a été mesuré. Et il ne se rattrape
// jamais en « forçant » une échelle pour faire entrer le dessin — c'est explicitement interdit par
// le ticket, et c'est ce qui produirait un bâtiment faux mais crédible.
import { cadStairs } from "../cad/cad-stairs.ts";
import { ASSUMED_WALL_THICKNESS_M, dominantStrokePixels, estimateScaleFromWallThickness, type WallScaleEstimate } from "./raster-scale-estimate.ts";
import type { PlausibilityFinding, ProjectPlan, SitePool, Stair, Wall } from "../../types";
import { applyDimensionedJoinery } from './dimensioned-joinery.ts';
import { readPlanRoofTrace } from './roof-traces.ts';
import { applyDocumentedRecesses } from './documented-recesses.ts';
import { recoverDocumentedWallFragments } from './documented-wall-fragments.ts';
import { geometryFindings, reliabilityOf } from "../projects/plan-plausibility.ts";
// La hauteur sous plafond se lit là où le dossier la lit déjà : un seul lecteur, une seule règle.
import { plateCeilingHeight, readSillMarks, type PlateCeilingHeight, type SillMark } from "../architecture/document-marks.ts";
import { extractPdfPageTexts, extractPdfVectorPage, type PdfVectorPage } from "./pdf-vector-extract.ts";
import { extractImageRasterPage, extractPdfRasterPage, extractPdfColourJoinery, loadPlanImage, type PlanImage, type RasterPage } from "./pdf-raster-extract.ts";
import { applyRasterColourJoinery, type RasterColourJoinery } from './raster-colour-joinery.ts';
import { readPdfFilledMasonry } from './pdf-filled-masonry.ts';
import { withRasterOpeningPreview } from './raster-opening-preview.ts';
import { CrowdedDrawingError, inkMask, readWallMass, WALL_INK_LUMINANCE, type OpeningEvidenceKind, type RasterEvidence, type WallMassReading } from "./raster-wall-mass.ts";
import { assessSourceFidelity, withSourceFidelity } from "./source-fidelity.ts";
import { drawingPixels, drawingTexts } from "./raster-sheet-layout.ts";
import { stripJoineryRuns } from "./raster-vectorize.ts";
import { classifyPlanPrimitives, type PrimitiveClassification } from "./primitive-classification.ts";
import { roomsFromWalls } from "./rooms-from-walls.ts";
import { diagnoseDocumentedSpaces, looksLikeSpaceLabel, recoverPartitions } from "./partition-recovery.ts";
import { renderPdfPage } from "../projects/pdf-pages.ts";
import { repairOcrRoomName } from "./ocr-room-names.ts";
import { imageFurniture } from "./raster-round-tables.ts";
import type { RasterUnderstanding } from "./raster-understanding.ts";
import { strokesOutsideEnvelope } from "./outside-envelope.ts";
import { isVoidName, nameRoomsFromLabels, readPergolaBeams, readTubs, terraceEdges, voidLabels, withoutVoidOutlines, type PlanWorks } from "./terrace-works.ts";
import { extractStairs, type ExtractedStair } from "./pdf-vector-stairs.ts";
import {
  buildVectorGeometry, metresPerPoint, parseScaleLabel, structuralWalls, verifyScale, largestEnclosedRoom, enclosedRoomsFromWalls, VECTOR_CLOSURE,
  scaleContradiction, scaleFromPrintedCotes, scaleFromDimensionChains, ENCLOSED_ROOM_MIN_M2,
  type CoteScale, type ExtractedOpening, type ExtractedWall, type ScaleCheck, type ScaleContradiction, type VectorPlanGeometry,
} from "./pdf-vector-walls.ts";

/** Ce que la page est, du point de vue de la lecture. `pdf_vector` = les traits sont là et on les
 *  lit ; `raster` = il n'y a rien à lire, il faudra une analyse d'image ; `hybrid` = du vectoriel
 *  mais noyé dans des images, la lecture reste possible mais mérite d'être signalée. */
export type PageSourceKind = "pdf_vector" | "hybrid" | "raster";

/** En dessous de ce nombre de traits, une page n'est pas un dessin vectoriel : c'est un scan, ou une
 *  page de texte. Mesuré : les pages de maçonnerie du dossier réel en portent 15 000 à 27 000. */
export const MIN_VECTOR_SEGMENTS = 400;
/** Au-delà de ce nombre d'images, le dessin est probablement une capture collée dans un PDF : le
 *  vectoriel présent n'est alors que le cadre et le cartouche. */
export const MAX_IMAGES_FOR_VECTOR = 3;
/** Lacune d'encre pontée entre deux traits d'un même mur sur un SCAN : la compression d'une image
 *  interrompt les lignes fines (mesuré sur le dossier Oasis raster) ; une vraie baie fait au
 *  minimum 55 cm, bien au-delà. */
export const SCAN_GAP_M = 0.12;
/** Un repère de menuiserie imprimé sur un plan : « P-3 », « B-12 ». Même forme que celle lue par le
 *  rapprochement des fiches — c'est le même repérage, lu au même endroit. */
const PLAN_MARK = /^([A-Z])\s*-\s*(\d{1,2})$/;

export interface VectorPlanReading {
  sourceKind: PageSourceKind;
  plan: ProjectPlan;
  geometry: VectorPlanGeometry;
  scale: ScaleCheck;
  /** Échelle lue dans le cartouche, telle quelle (« 1/100 »). */
  scaleLabel: string;
  /** L'échelle du cartouche est-elle géométriquement impossible sur cette planche ? Présent
   *  uniquement dans ce cas, avec de quoi le dire à l'utilisateur et lui demander la vraie valeur
   *  (voir `scaleContradiction`). La lecture n'est PAS interrompue : ce qui a été mesuré reste
   *  mesuré, mais il est dit que sa taille n'est pas confirmée. */
  scaleContradiction?: ScaleContradiction;
  findings: PlausibilityFinding[];
  page: { width: number; height: number; number: number };
}

export class VectorPlanError extends Error {
  readonly code: "NOT_VECTOR" | "NO_SCALE" | "SCALE_UNVERIFIED" | "NO_GEOMETRY" | "IMPLAUSIBLE";
  readonly detail: string;
  readonly sourceKind: PageSourceKind;
  constructor(code: VectorPlanError["code"], detail: string, sourceKind: PageSourceKind = "raster") {
    super(code);
    this.name = "VectorPlanError";
    this.code = code;
    this.detail = detail;
    this.sourceKind = sourceKind;
  }
}

/** Les pièces d'un réseau de murs : parcours de faces exact d'abord, inondation de grille ensuite.
 *  L'ordre porte la garantie de non-régression — le repli ne s'exécute que si le premier n'a RIEN
 *  trouvé, jamais pour « améliorer » une lecture qui fonctionnait. */
/** DISTANCE ADMISE ENTRE UNE NOTE ET L'OUVERTURE QU'ELLE DÉCRIT. Une note d'allège est écrite à
 *  côté de sa menuiserie, jamais à l'autre bout de la planche : au-delà d'un mètre, rien ne dit
 *  qu'elles parlent du même ouvrage. Mesuré sur un dossier réel : 11 notes sur 14 tombent à moins
 *  de 70 cm de leur baie, et les trois autres décrivent des ouvertures que la lecture n'a pas
 *  relevées — elles restent donc sans emploi, ce qui est le comportement voulu. */
export const SILL_NOTE_RADIUS_M = 1;

/** La note d'allège la plus proche d'une ouverture, chacune ne servant qu'UNE FOIS : deux baies
 *  voisines ne partagent pas une note, et une note ne se duplique pas sur toute une façade. */
function nearestSill(position: { x: number; y: number }, sills: SillMark[], claimed: Set<SillMark>): SillMark | null {
  let best: SillMark | null = null;
  let distance = SILL_NOTE_RADIUS_M;
  for (const sill of sills) {
    if (claimed.has(sill)) continue;
    const measured = Math.hypot(sill.x - position.x, sill.y - position.y);
    if (measured > distance) continue;
    best = sill; distance = measured;
  }
  if (best) claimed.add(best);
  return best;
}

function exactOrFloodedRooms(walls: VectorPlanGeometry["walls"], levelId: string): ProjectPlan["rooms"] {
  const exact = roomsFromWalls(walls.map((wall) => ({ id: wall.id, start: wall.start, end: wall.end, thickness: wall.thickness })) as Wall[]);
  // LA FERMETURE D'UN DESSIN VECTORIEL N'EST PAS CELLE D'UN SCAN. Les rayons par défaut rebouchent
  // les jours de plume que la compression d'une image laisse entre deux traits ; sur un dessin
  // vectoriel il n'y en a aucun, et dilater la maçonnerie de 60 cm coûte 1,20 m sur la largeur de
  // chaque pièce — un dégagement, une salle d'eau ou un placard disparaissent. Mesuré : Villa
  // Mimoun passe de 7 à 14 pièces, et la pièce à vivre d'un plan au 1/75 tombe à 36,8 m² contre
  // 36,87 m² imprimés sur la planche.
  return exact.length > 0 ? exact : enclosedRoomsFromWalls(walls, levelId, "m", VECTOR_CLOSURE) as unknown as ProjectPlan["rooms"];
}

export function classifySource(segments: number, images: number): PageSourceKind {
  if (segments < MIN_VECTOR_SEGMENTS) return "raster";
  return images > MAX_IMAGES_FOR_VECTOR ? "hybrid" : "pdf_vector";
}

/** Une lecture d'image qui n'est pas celle d'un niveau de bâtiment (voir planFromRasterMass). */
export const CROWDED_IMAGE = { doors: 40, doorsPerWall: 0.2, rooms: 80 } as const;
export const isCrowdedImageReading = (counts: { walls: number; doors: number; rooms: number }): boolean =>
  (counts.doors >= CROWDED_IMAGE.doors && counts.doors >= counts.walls * CROWDED_IMAGE.doorsPerWall) || counts.rooms >= CROWDED_IMAGE.rooms;

/** Lit la géométrie XY d'UNE page de plan. `levelId` vient du niveau déjà décidé par la
 *  classification des pages — ce module ne décide d'aucun niveau. */
export async function readVectorPlanPage(input: {
  bytes: ArrayBuffer;
  pageNumber: number;
  levelId: string;
  /** Échelle imposée par l'utilisateur, quand le cartouche est illisible. Jamais devinée. */
  scaleDenominator?: number;
  /** Local reconstruction candidate. Do not enable in the import runner until the recovered
   * hosts pass the complete facade/occlusion check, not merely the wall-cut counter. */
  recoverColourJoinery?: boolean;
  /** Local candidate only until facade coverage, section heights and the scale are verified. */
  recoverFilledMasonry?: boolean;
  /** Companion plans from this PDF only. A calibrated scale is required before recovery. */
  masonryPageNumbers?: number[];
  /** Compréhension sémantique de la page (couche vision, candidates uniquement), en CLOSURE
   *  paresseuse : elle n'est appelée que si la page s'avère RASTER — un dossier vectoriel ne
   *  paie jamais pour une compréhension qu'il n'utilise pas. `null`/absent : chemin CV seul,
   *  inchangé — le fallback économique du pipeline hybride. */
  understand?: () => Promise<RasterUnderstanding | null>;
  /** Quand la page ne se lit pas comme un PDF (pas d'échelle au cartouche, scan sans traits
   *  mesurables), la lire COMME UNE IMAGE plutôt que la refuser (voir readPdfPageAsImage). */
  imageFallback?: boolean;
  /** Pour la lecture comme image seulement : facteur d'accord entre niveaux (voir readRasterImagePlan). */
  estimate?: { factor: number; note: string };
}): Promise<VectorPlanReading> {
  if (!input.imageFallback) return readPdfPage(input);
  let reading: VectorPlanReading;
  try {
    reading = await readPdfPage(input);
  } catch (error) {
    if (!(error instanceof VectorPlanError)) throw error;
    // Le refus d'origine reste la raison rendue si l'image ne se lit pas non plus.
    return readPdfPageAsImage(input).catch(() => { throw error; });
  }
  // UNE LECTURE PAUVRE EST CONFRONTÉE À CELLE DE L'IMAGE. Une page pauvre en traits vectoriels (un
  // plan dont les murs sont des aplats, un export « image » dans un PDF) est mesurée sur son encre
  // rendue. Quand il n'en sort ni porte, ni fenêtre, ou une seule pièce, ce n'est pas un plan
  // utilisable (mesuré : un appartement de sept pièces rendu en une seule, ses meubles pris pour
  // des murs). La même page est alors lue comme une image, À L'ÉCHELLE DU PDF ; cette seconde
  // lecture n'est retenue que si elle est jugée fidèle au dessin ET plus complète.
  if (reading.sourceKind !== "raster" || !poorReading(reading.plan)) return reading;
  const perPoint = reading.plan.pdfEvidence?.metresPerPoint;
  const denominator = input.scaleDenominator ?? (perPoint ? Math.round(perPoint / metresPerPoint(1)) : undefined);
  const asImage = await readPdfPageAsImage({ ...input, ...(denominator ? { scaleDenominator: denominator } : {}) }).catch(() => null);
  if (!asImage) return reading;
  const openings = (plan: ProjectPlan) => plan.doors.length + plan.windows.length;
  const better = asImage.plan.sourceFidelity?.status === "faithful" && asImage.plan.rooms.length > reading.plan.rooms.length && openings(asImage.plan) > openings(reading.plan);
  return better ? asImage : reading;
}

/** Une lecture dont on ne peut rien faire : des murs, mais ni porte ni fenêtre, ou une seule pièce. */
const poorReading = (plan: ProjectPlan): boolean => plan.doors.length + plan.windows.length === 0 || plan.rooms.length <= 1;

/** UNE PAGE PDF LUE COMME UNE IMAGE. Un plan scanné sans cartouche, un PDF qui n'est qu'une photo
 *  collée sur une page, une planche vectorielle sans échelle écrite : la lecture PDF les refusait
 *  (« aucune échelle lisible ») alors que la MÊME image, envoyée en PNG, était lue. La page est
 *  rendue en image et suit exactement le chemin d'un plan image : échelle estimée sur ses murs et
 *  ses portes, annoncée « à confirmer », et corrigée d'une seule dimension.
 *
 *  LES ÉCHELLES RESTENT CELLES DU PDF. Une image n'a pas de taille physique et se mesure sur une
 *  page virtuelle ; une page PDF en a une. Les dénominateurs échangés avec l'appelant — celui que
 *  l'utilisateur confirme, celui que le constat affiche — sont ceux de la page PDF réelle, pour que
 *  la confirmation serve ensuite à la lecture PDF elle-même. */
async function readPdfPageAsImage(input: { bytes: ArrayBuffer; pageNumber: number; levelId: string; scaleDenominator?: number; estimate?: { factor: number; note: string } }): Promise<VectorPlanReading> {
  const probe = await renderPdfPage(input.bytes, input.pageNumber, PDF_PROBE_SCALE);
  const longEdgePoints = Math.max(probe.width, probe.height) / PDF_PROBE_SCALE;
  const renderScale = Math.min(5, Math.max(1, PDF_IMAGE_LONG_EDGE_PX / longEdgePoints));
  const rendered = await renderPdfPage(input.bytes, input.pageNumber, renderScale);
  const loaded = await loadPlanImage(rendered.bytes);
  // Points de la page virtuelle par point de la page PDF : l'image a pu être agrandie, et redressée
  // (une rotation élargit son cadre sans changer son échelle).
  const tilt = (Math.abs(loaded.deskewDegrees) * Math.PI) / 180;
  const pixelsPerPdfPoint = renderScale * (loaded.width / (rendered.width * Math.cos(tilt) + rendered.height * Math.sin(tilt)));
  const virtualPerPdfPoint = pixelsPerPdfPoint / loaded.scale;
  // L'ÉCHELLE ÉCRITE SUR LA PAGE VAUT TOUJOURS MIEUX QU'UNE ESTIMATION. Une page refusée pour une
  // autre raison que son échelle (des murs en aplats qui ne « ferment aucune pièce ») porte souvent
  // un cartouche lisible : c'est lui qui donne l'échelle, dans la couche de texte du PDF ou, pour un
  // scan, dans le texte lu sur l'image. Si le dessin la contredit (murs absurdes), la page retombe
  // sur l'estimation plutôt que d'être refusée.
  const declared = input.scaleDenominator ?? await declaredPdfScale(input.bytes, input.pageNumber, rendered.bytes, loaded);
  const read = (denominator: number | null) => readRasterImagePlan({
    bytes: rendered.bytes, levelId: input.levelId, loaded,
    ...(denominator ? { scaleDenominator: denominator / virtualPerPdfPoint } : {}),
    ...(input.estimate && !denominator ? { estimate: input.estimate } : {}),
  });
  let used = declared;
  let reading: ImagePlanReading;
  try {
    reading = await read(declared);
  } catch (error) {
    if (!declared || input.scaleDenominator) throw error;
    // L'ÉCHELLE EST ÉCRITE, ET LA LECTURE N'EST PAS CELLE D'UN BÂTIMENT : deviner une autre échelle
    // ne la rendra pas juste. Mesuré sur une planche composée (plan, photos d'isolant, détails,
    // mobilier) : à son 1/150 écrit, 64 « portes » pour 142 murs ; la lecture se rabattait sur un
    // 1/118 estimé où elle n'en trouvait « que » 34, et bâtissait un restaurant faux de 25 %.
    if (error instanceof VectorPlanError && error.code === "IMPLAUSIBLE") throw error;
    used = null;
    reading = await read(null);
  }
  const fromCartouche = used !== null && !input.scaleDenominator;
  let pdfDenominator = used;
  for (const element of reading.plan.detectedElements) {
    if (element.metadata?.kind !== "page-scale" || typeof element.metadata.statedDenominator !== "number") continue;
    const stated = used ?? Math.max(1, Math.round(element.metadata.statedDenominator * virtualPerPdfPoint));
    pdfDenominator = stated;
    element.metadata = { ...element.metadata, page: input.pageNumber, statedDenominator: stated };
    if (element.metadata.status === "confirmed") element.name = fromCartouche ? `Échelle du cartouche : 1/${stated}.` : `Échelle confirmée : 1/${stated}.`;
  }
  // Le libellé d'échelle parle lui aussi de la page PDF, pas de la page virtuelle de l'image.
  const scaleLabel = pdfDenominator === null ? reading.scaleLabel : reading.scaleLabel.replace(/1\/[\d.]+/, `1/${pdfDenominator}`);
  return { ...reading, scaleLabel, page: { ...reading.page, number: input.pageNumber } };
}

/** L'échelle écrite sur une page PDF : dans sa couche de texte, sinon dans le texte lu sur son image. */
async function declaredPdfScale(bytes: ArrayBuffer, pageNumber: number, imageBytes: ArrayBuffer, loaded: PlanImage): Promise<number | null> {
  const layer = await extractPdfPageTexts(bytes, pageNumber).catch(() => []);
  const written = parseScaleLabel(layer.map((entry) => entry.text).join(" "));
  if (written) return written;
  const read = await extractImageRasterPage(imageBytes, loaded).catch(() => null);
  return read ? parseScaleLabel(read.texts.map((entry) => entry.text).join(" ")) ?? null : null;
}

async function readPdfPage(input: Parameters<typeof readVectorPlanPage>[0]): Promise<VectorPlanReading> {
  const page = await extractPdfVectorPage(input.bytes, input.pageNumber);
  const classified = classifySource(page.segments.length, page.images);
  // UNE PAGE RASTER N'EST PLUS UN REFUS (ticket « MOTEUR GÉNÉRIQUE PDF → 3D »). Son encre devient
  // des traits et son texte de l'OCR positionné (voir pdf-raster-extract.ts), dans le MÊME repère
  // que les traits vectoriels — puis elle traverse LE MÊME pipeline canonique : aucune lecture
  // spécialisée, aucun deuxième renderer. Un scan d'exécution se mesure comme un tracé d'exécution.
  const source: PdfVectorPage = classified === "raster" ? await extractPdfRasterPage(input.bytes, input.pageNumber) : page;
  const sourceKind: PageSourceKind = classified;
  if (source.segments.length === 0) {
    throw new VectorPlanError("NOT_VECTOR", `Page essentiellement raster : ${page.segments.length} traits vectoriels, ${page.images} image(s), aucune encre mesurable.`, sourceKind);
  }
  try {
    const calibrated = sourceKind === 'raster' && input.recoverFilledMasonry
      ? imageScale(source as RasterPage, input.scaleDenominator) : null;
    if (calibrated && input.masonryPageNumbers?.length) {
      const perPoint = calibrated.perPoint;
      const recovered = await readPdfFilledMasonry({ bytes: input.bytes, pageNumber: input.pageNumber, page: source as RasterPage,
        metresPerPoint: perPoint, companionPageNumbers: input.masonryPageNumbers });
      if (recovered) {
        const result = planFromRasterMass({ levelId: input.levelId }, source as RasterPage,
          calibrated, recovered.fill.reading);
        result.plan = withRasterOpeningPreview(result.plan);
        result.plan.provenance = { source: 'imported', provider: 'pdf-raster' };
        result.plan.pdfEvidence = { page: input.pageNumber, metresPerPoint: perPoint, segments: source.segments, geometry: result.geometry,
          filledMasonry: { page: recovered.pageNumber, registration: recovered.registration, faceSupport: recovered.faceSupport } };
        return { ...result, page: { ...result.page, number: input.pageNumber } };
      }
    }
    const understanding = sourceKind === "raster" && input.understand ? await input.understand().catch(() => null) : null;
    const colourJoinery = sourceKind === 'raster' && input.recoverColourJoinery ? await extractPdfColourJoinery(input.bytes, input.pageNumber, source as RasterPage) : [];
    return await measurePlanPage(source, sourceKind, { ...input, understanding, colourJoinery });
  } catch (error) {
    // Sur une page raster, un refus de lecture (géométrie, échelle, invraisemblance) signifie que
    // l'encre détectée n'était pas un dessin de plan mesurable — couverture, photo, tableau. Le refus
    // reste NOT_VECTOR, contrat du handler, avec la RAISON réelle conservée.
    if (error instanceof VectorPlanError && sourceKind === "raster" && error.code !== "NO_SCALE") {
      throw new VectorPlanError("NOT_VECTOR", error.detail, sourceKind);
    }
    throw error;
  }
}

// UN PLAN IMAGE (PNG, JPEG, WEBP) SE MESURE, IL NE SE FAIT PAS REDESSINER (ticket « FIDÉLITÉ AU
// PLAN SOURCE »). Jusqu'ici une image partait directement vers un modèle de vision qui produisait
// les coordonnées des murs : mesuré sur un vrai RDC, une grille rectangulaire plausible, 29 murs,
// aucune fenêtre de façade — déclarée cohérente. Désormais la géométrie vient du dessin, et le
// modèle n'intervient plus qu'en aval pour nommer et classer ce qui a été mesuré.
//
// L'ÉCHELLE : une image ne porte aucune taille physique, et l'échelle écrite au cartouche décrit
// une feuille inconnue. Elle est MESURÉE sur les chaînes de cotes (scaleFromDimensionChains) —
// plusieurs valeurs indépendantes qui s'accordent. Sans cet accord, la lecture est refusée
// (NO_SCALE) : l'utilisateur donne l'échelle, rien n'est deviné.
export interface ImagePlanReading extends VectorPlanReading {
  raster: RasterPage;
  /** Ce que l'image montre, indépendamment de la lecture : la base du contrôle de fidélité. */
  evidence: RasterEvidence;
  metresPerPixel: number;
  measuredScale: CoteScale | null;
}

/** Mètres par point de la page virtuelle : imposés par l'utilisateur, sinon MESURÉS sur les cotes. */
function imageScale(page: RasterPage, scaleDenominator?: number): { perPoint: number; denominator: number; measured: CoteScale | null } | null {
  if (scaleDenominator) return { perPoint: metresPerPoint(scaleDenominator), denominator: scaleDenominator, measured: null };
  const measured = scaleFromDimensionChains(page.texts, page.segments);
  return measured ? { perPoint: measured.metresPerPoint, denominator: measured.denominator, measured } : null;
}

/** `basis` : sur quoi repose une échelle ESTIMÉE — l'épaisseur des murs, la largeur des portes, ou
 *  l'accord avec les autres niveaux du bâtiment. `factor` : ce qu'elle vaut par rapport à
 *  l'estimation sur les murs seuls. */
type ImageScale = { perPoint: number; denominator: number; measured: CoteScale | null; estimated?: WallScaleEstimate; basis?: "walls" | "doors" | "harmonised"; factor?: number; doors?: { median: number; count: number }; note?: string;
  /** Rapport entre l'échelle du plan rendu et celle où le dessin a été LU, quand elles diffèrent. */
  readingFactor?: number;
  /** Échelle CONFIRMÉE par l'utilisateur : ce qu'elle vaut par rapport à l'estimation sur les murs.
   *  C'est la référence sur laquelle s'accordent les autres niveaux du bâtiment. */
  confirmedFactor?: number };

/** UNE PORTE EST PLUS STANDARD QU'UN MUR. Un mur courant fait de 15 à 40 cm selon le bâtiment :
 *  l'échelle qu'on en tire peut être fausse de moitié (mesuré : 34 % sur un restaurant aux murs de
 *  30 cm). Un vantail de porte fait 73, 83 ou 93 cm, presque partout : dès que le dessin montre au
 *  moins trois portes nettes — vide entre deux jambages, battant et arc dessinés —, leur largeur
 *  médiane cale l'échelle à une dizaine de pour cent près. Elle reste ESTIMÉE et à confirmer. */
export const ASSUMED_DOOR_LEAF_M = 0.85;
/** Trait de dessin qui, à l'échelle du plan, aurait l'épaisseur d'une cloison fine. */
const COARSE_PEN_M = 0.045;
const MIN_CALIBRATION_DOORS = 3;
export function doorCalibration(mass: Pick<WallMassReading, "openings">): { factor: number; median: number; count: number } | null {
  const widths = mass.openings.filter((opening) => opening.evidence === "swing").map((opening) => opening.width).sort((first, second) => first - second);
  if (widths.length < MIN_CALIBRATION_DOORS) return null;
  const median = widths[widths.length >> 1];
  const factor = ASSUMED_DOOR_LEAF_M / median;
  return factor >= 0.6 && factor <= 2 ? { factor, median, count: widths.length } : null;
}

/** Un escalier dont toutes les longueurs EN PLAN sont multipliées par `factor`. Les hauteurs
 *  (contremarches, hauteur franchie) ne dépendent pas de l'échelle du plan : elles sont gardées. */
export function scaledStair(stair: Stair, factor: number): Stair {
  const round = (value: number) => Math.round(value * 1000) / 1000;
  const at = <T extends { x: number; y: number }>(point: T): T => ({ ...point, x: round(point.x * factor), y: round(point.y * factor) });
  return {
    ...stair,
    position: at(stair.position),
    ...(stair.dimensions ? { dimensions: { ...stair.dimensions, width: round(stair.dimensions.width * factor), height: round(stair.dimensions.height * factor) } } : {}),
    ...(stair.footprint ? { footprint: stair.footprint.map(at) } : {}),
    ...(stair.width !== undefined ? { width: round(stair.width * factor) } : {}),
    ...(stair.tread !== undefined ? { tread: round(stair.tread * factor) } : {}),
    ...(stair.flights ? { flights: stair.flights.map((flight) => ({ ...flight, width: round(flight.width * factor), tread: round(flight.tread * factor) })) } : {}),
    ...(stair.landings ? { landings: stair.landings.map((landing) => ({ ...landing, polygon: landing.polygon.map(at) })) } : {}),
    ...(stair.steps ? { steps: stair.steps.map((step) => ({ ...step, polygon: step.polygon.map(at) })) } : {}),
    ...(stair.ascent ? { ascent: { from: at(stair.ascent.from), to: at(stair.ascent.to) } } : {}),
    // Le giron cité dans l'avertissement suit le giron.
    ...(stair.warnings ? { warnings: stair.warnings.map((warning) => warning.replace(/giron (\d+) cm/g, (_match: string, centimetres: string) => `giron ${Math.round(Number(centimetres) * factor)} cm`)) } : {}),
  };
}

/** Une lecture de masses dont toutes les longueurs sont multipliées par `factor` : mêmes murs,
 *  mêmes baies, mêmes preuves, à une autre échelle. Rien n'est relu. */
function scaledMass(mass: WallMassReading, factor: number): WallMassReading {
  const round = (value: number) => Math.round(value * 1000) / 1000;
  const at = <T extends { x: number; y: number }>(point: T): T => ({ ...point, x: round(point.x * factor), y: round(point.y * factor) });
  return {
    ...mass,
    metresPerPixel: mass.metresPerPixel * factor,
    walls: mass.walls.map((wall) => ({ ...wall, start: at(wall.start), end: at(wall.end), thickness: round(wall.thickness * factor) })),
    openings: mass.openings.map((opening) => ({ ...opening, position: at(opening.position), width: round(opening.width * factor) })),
    ...(mass.obliqueStrokes ? { obliqueStrokes: mass.obliqueStrokes.map((stroke) => ({ start: at(stroke.start), end: at(stroke.end) })) } : {}),
    ...(mass.roundTables ? { roundTables: mass.roundTables.map((table) => ({ position: at(table.position), diameter: round(table.diameter * factor) })) } : {}),
    ...(mass.seatCells ? { seatCells: mass.seatCells.map((cell) => ({ position: at(cell.position), size: round(cell.size * factor) })) } : {}),
    evidence: { ...mass.evidence, cellM: mass.evidence.cellM * factor, openings: mass.evidence.openings.map((opening) => ({ ...opening, position: at(opening.position), width: round(opening.width * factor), ...(opening.thickness !== undefined ? { thickness: round(opening.thickness * factor) } : {}) })) },
  };
}

const rescaled = (scale: ImageScale, factor: number, extra: Partial<ImageScale>): ImageScale => {
  const perPoint = scale.perPoint * factor;
  return { ...scale, ...extra, perPoint, denominator: Math.max(1, Math.round(perPoint / metresPerPoint(1))), factor: (scale.factor ?? 1) * factor };
};

/** À DÉFAUT DE COTES, l'échelle est ESTIMÉE sur l'épaisseur des murs pleins de l'image (voir
 *  raster-scale-estimate.ts). Elle permet de lire toute la géométrie du dessin plutôt que de la
 *  faire proposer par un modèle ; le plan porte alors un constat « échelle à confirmer ». */
function estimatedImageScale(image: PlanImage): ImageScale | null {
  const estimated = estimateScaleFromWallThickness(image.pixels, image.width, image.height);
  if (!estimated) return null;
  const perPoint = estimated.metresPerPixel * image.scale;
  return { perPoint, denominator: Math.max(1, Math.round(perPoint / metresPerPoint(1))), measured: null, estimated };
}

/** Les boîtes des mots lus, ramenées aux pixels de l'image de travail. */
const textBoxesOf = (page: RasterPage, pixelsPerPoint: number) => page.texts.map(({ bounds }) => ({ x0: bounds.x0 * pixelsPerPoint, y0: bounds.y0 * pixelsPerPoint, x1: bounds.x1 * pixelsPerPoint, y1: bounds.y1 * pixelsPerPoint }));

/** Les boîtes des MOTS lus avec assurance (trois lettres au moins), dans les deux sens d'écriture :
 *  ce qu'elles recouvrent est du texte, pas de la maçonnerie. */
const WORD_CONFIDENCE = 0.6;
const wordBoxesOf = (page: RasterPage, pixelsPerPoint: number) => [...page.texts, ...(page.verticalWords ?? [])]
  .filter((word) => word.confidence >= WORD_CONFIDENCE && /\p{L}{3,}/u.test(word.text))
  .map(({ bounds }) => ({ x0: bounds.x0 * pixelsPerPoint, y0: bounds.y0 * pixelsPerPoint, x1: bounds.x1 * pixelsPerPoint, y1: bounds.y1 * pixelsPerPoint }));

/** Une marche lue comme un mur est un trait : jamais plus épaisse qu'une cloison fine. */
const STAIR_TREAD_MAX_THICKNESS_M = 0.12;
/** Rendu d'une page PDF lue comme une image : un premier rendu minuscule en donne la taille, le
 *  second vise ce grand côté — assez pour des traits nets, sans dépasser ce que la lecture traite. */
const PDF_PROBE_SCALE = 0.25, PDF_IMAGE_LONG_EDGE_PX = 3200;
const NO_IMAGE_SCALE ="Échelle non mesurable : l'image ne porte pas assez de cotes lisibles qui s'accordent. Indiquez l'échelle pour la lire.";

/** Les PREUVES d'une image seules — pour juger une géométrie venue d'ailleurs (un modèle de vision)
 *  sur ce que le dessin montre. `null` quand l'échelle n'est pas mesurable : sans elle, aucune
 *  épaisseur ni longueur de mur ne peut être reconnue, et rien ne peut être vérifié. */
export async function readRasterImageEvidence(input: { bytes: ArrayBuffer; scaleDenominator?: number }): Promise<{ evidence: RasterEvidence; metresPerPixel: number } | null> {
  const image = await loadPlanImage(input.bytes);
  const page = await extractImageRasterPage(input.bytes, image);
  const scale = imageScale(page, input.scaleDenominator) ?? estimatedImageScale(image);
  if (!scale) return null;
  const metresPerPixel = scale.perPoint / image.scale;
  const pixels = drawingPixels(image.pixels, image.width, image.height, image.scale, page.drawingBounds);
  return { evidence: readWallMass(pixels, image.width, image.height, metresPerPixel, { textBoxes: textBoxesOf(page, image.scale), wordBoxes: wordBoxesOf(page, image.scale) }).evidence, metresPerPixel };
}

const OPENING_EVIDENCE_NOTE: Record<OpeningEvidenceKind, string> = {
  swing: "battant de porte dessiné",
  "double-swing": "double battant de porte dessiné",
  glazing: "vitrage dessiné dans la baie",
  gap: "passage sans menuiserie dessinée",
  "swing-ambiguous": "symbole de battant réel, rattachement au mur à confirmer",
};

/** Plus large qu'une fenêtre courante, une baie vitrée sans allège écrite descend au sol. */
const LARGE_OPENING_M = 1.8;
/** Une enclave que le plan NOMME est une pièce dès 1 m² : un WC en fait 1,5. */
const NAMED_ROOM_MIN_M2 = 1;
/** Pas de la grille d'inondation des pièces d'un plan image. */
const RASTER_ROOM_CELL_M = 0.075;

/** DE QUEL CÔTÉ DONNE UNE OUVERTURE. Un point est pris de chaque côté du mur hôte, à 40 cm de son
 *  nu : est-il entouré de murs dans les quatre directions ? Un côté qui voit le dehors fait de
 *  l'ouverture une baie de façade — un porche en retrait voit le dehors par son côté ouvert. */
function exposureOf(position: { x: number; y: number }, host: ExtractedWall, walls: ExtractedWall[]): "interior" | "exterior" {
  const dx = host.end.x - host.start.x, dy = host.end.y - host.start.y, length = Math.hypot(dx, dy) || 1;
  const normal = { x: -dy / length, y: dx / length }, offset = host.thickness / 2 + 0.4;
  const enclosed = (point: { x: number; y: number }) => ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).every(([rx, ry]) => walls.some((wall) => {
    const sx = wall.end.x - wall.start.x, sy = wall.end.y - wall.start.y;
    const denominator = rx * sy - ry * sx;
    if (Math.abs(denominator) < 1e-9) return false;
    const wx = wall.start.x - point.x, wy = wall.start.y - point.y;
    const along = (wx * sy - wy * sx) / denominator, onWall = (wx * ry - wy * rx) / denominator;
    return along > 0 && onWall >= 0 && onWall <= 1;
  }));
  return [1, -1].every((sign) => enclosed({ x: position.x + normal.x * offset * sign, y: position.y + normal.y * offset * sign })) ? "interior" : "exterior";
}

/** LA NATURE D'UNE OUVERTURE D'UN PLAN IMAGE SE LIT SUR PLUSIEURS PREUVES — son symbole, le côté où
 *  elle donne, son allège écrite —, jamais sur une seule :
 *   - un battant, simple ou double, est une porte ;
 *   - un vitrage tendu dans un mur de façade est une fenêtre ; à allège nulle, ou plus large
 *     qu'une fenêtre, c'est une BAIE : porte-fenêtre, baie coulissante ou porte de garage ;
 *   - un vitrage dans un mur intérieur contredit sa position : à confirmer ;
 *   - un vide nu entre deux pièces est un passage ; en façade, son allège écrite le qualifie.
 *  C'est dessiné, donc documenté ; ce qui se contredit est à confirmer. Le symbole et le côté sont
 *  gardés sur l'ouverture : l'enrichissement IA ne peut plus les contredire en silence. */
export function typeRasterOpenings(openings: ProjectPlan["openings"], evidenceById: ReadonlyMap<string, OpeningEvidenceKind>, walls: ExtractedWall[]): Pick<ProjectPlan, "doors" | "windows" | "openings"> {
  const wallById = new Map(walls.map((wall) => [wall.id, wall] as const));
  const doors: ProjectPlan["doors"] = [], windows: ProjectPlan["windows"] = [], generic: ProjectPlan["openings"] = [];
  for (const source of openings) {
    const evidence = evidenceById.get(source.id) ?? "gap";
    const host = source.hostWallId ? wallById.get(source.hostWallId) : undefined;
    const exposure = host ? exposureOf(source.position, host, walls) : "exterior";
    const opening = { ...source, drawnSymbol: evidence, exposure, reconstructionStatus: "documented" as const, reconstructionNote: OPENING_EVIDENCE_NOTE[evidence] };
    const sill = opening.elevationZ, floorLevel = sill !== undefined && sill <= 0.05;
    if (evidence === "swing" || evidence === "double-swing") doors.push({ ...opening, type: "door", ...(evidence === "double-swing" ? { swing: "double" as const } : {}) });
    else if (evidence === "swing-ambiguous") doors.push({ ...opening, type: "door", reconstructionStatus: "needs_confirmation", reconstructionNote: "battant dessiné dont le rattachement aux murs n'est pas prouvé : porte à confirmer" });
    else if (evidence === "glazing" && exposure === "interior") windows.push({ ...opening, type: "window", reconstructionStatus: "needs_confirmation", reconstructionNote: "vitrage dessiné dans un mur intérieur : fenêtre ou passage à confirmer" });
    else if (evidence === "glazing" && (floorLevel || (sill === undefined && (opening.width ?? 0) >= LARGE_OPENING_M))) doors.push({ ...opening, type: "door", reconstructionNote: `${floorLevel ? "baie vitrée à allège nulle" : "grande baie vitrée"} : porte-fenêtre, baie coulissante ou porte de garage` });
    else if (evidence === "glazing") windows.push({ ...opening, type: "window" });
    else if (exposure === "exterior" && sill !== undefined && sill > 0.3) windows.push({ ...opening, type: "window", reconstructionNote: "baie sans vitrage dessiné, allège écrite sur le plan" });
    else if (exposure === "exterior" && floorLevel) doors.push({ ...opening, type: "door", reconstructionNote: "passage à allège nulle en façade" });
    else generic.push(opening);
  }
  return { doors, windows, openings: generic };
}

/** Les mots OCR recousus en LIGNES (positions en points, au centre de la ligne) : « All » et
 *  « 0.00 » sont deux mots pour l'OCR, une seule mention d'allège pour le dessinateur. */
function textLines(texts: RasterPage["texts"]): Array<{ text: string; x: number; y: number }> {
  const words = [...texts].sort((a, b) => a.bounds.y0 - b.bounds.y0 || a.bounds.x0 - b.bounds.x0);
  const lines: Array<{ words: RasterPage["texts"] }> = [];
  for (const word of words) {
    const height = word.bounds.y1 - word.bounds.y0;
    const line = lines.find((candidate) => {
      const last = candidate.words[candidate.words.length - 1];
      return Math.abs((last.bounds.y0 + last.bounds.y1) / 2 - (word.bounds.y0 + word.bounds.y1) / 2) <= height * 0.6
        && word.bounds.x0 - last.bounds.x1 >= -1 && word.bounds.x0 - last.bounds.x1 <= height * 1.2;
    });
    if (line) line.words.push(word); else lines.push({ words: [word] });
  }
  return lines.map(({ words: members }) => {
    const text = members.map((word) => word.text).join(" ");
    const x0 = Math.min(...members.map((word) => word.bounds.x0)), x1 = Math.max(...members.map((word) => word.bounds.x1));
    const y0 = Math.min(...members.map((word) => word.bounds.y0)), y1 = Math.max(...members.map((word) => word.bounds.y1));
    return { text, x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
  });
}

/** Les noms de pièces écrits sur le plan : les lignes qui ont la forme d'un nom de pièce (voir
 *  looksLikeSpaceLabel — aucune liste de pièces). Positions en points. */
const spaceLabelLines = (texts: RasterPage["texts"]) => textLines(texts).filter((line) => looksLikeSpaceLabel(line.text));

/** LECTURE D'UN PLAN IMAGE : la géométrie vient des MURS DESSINÉS (raster-wall-mass.ts), l'échelle
 *  des cotes imprimées, les natures d'ouvertures des symboles (battant, vitrage), les noms de pièces
 *  du texte écrit. Aucun modèle n'intervient ici. */
export async function readRasterImagePlan(input: {
  bytes: ArrayBuffer;
  levelId: string;
  /** Échelle imposée par l'utilisateur, en dénominateur sur la page virtuelle. Jamais devinée. */
  scaleDenominator?: number;
  /** Pour une échelle ESTIMÉE seulement : le facteur à appliquer à l'estimation sur les murs, décidé
   *  pour tout le bâtiment (voir image-scale-harmony.ts). Sans lui, le niveau se cale seul sur ses
   *  portes s'il en montre assez. N'a aucun effet sur une échelle mesurée ou imposée. */
  estimate?: { factor: number; note: string };
  /** L'image de travail déjà préparée par l'appelant, pour ne pas la décoder deux fois. */
  loaded?: PlanImage;
}): Promise<ImagePlanReading> {
  const loaded = input.loaded ?? await loadPlanImage(input.bytes);
  const page = await extractImageRasterPage(input.bytes, loaded);
  try {
    return readImageOnce(input, loaded, page);
  } catch (error) {
    // DES MURS TRÈS CLAIRS. Un plan d'annonce remplit volontiers ses murs en gris pâle ou en beige :
    // pour le lecteur, qui tient pour du fond tout ce qui est plus clair qu'un filigrane, ce plan
    // n'avait AUCUN mur. La lecture normale ayant échoué faute de murs, l'image est relue en tenant
    // pour de l'encre tout ce qui n'est pas le blanc du papier. Si cela ne donne rien non plus,
    // c'est le premier refus qui est rendu.
    if (!(error instanceof VectorPlanError) || (error.code !== "NO_SCALE" && error.code !== "NO_GEOMETRY")) throw error;
    const pale = paleInkPromoted(loaded.pixels);
    if (!pale) throw error;
    try { return readImageOnce(input, { ...loaded, pixels: pale }, page); } catch { throw error; }
  }
}

/** Tout ce qui est nettement plus sombre que le blanc du papier devient du noir. `null` si l'image
 *  n'a presque rien de tel : il n'y a pas de murs clairs à y chercher. */
const PALE_INK_LUMINANCE = 232;
export function paleInkPromoted(pixels: Uint8ClampedArray): Uint8ClampedArray | null {
  const promoted = pixels.slice();
  let pale = 0;
  for (let k = 0; k < promoted.length; k += 4) {
    const luminance = 0.299 * promoted[k] + 0.587 * promoted[k + 1] + 0.114 * promoted[k + 2];
    if (luminance >= PALE_INK_LUMINANCE) continue;
    if (luminance >= WALL_INK_LUMINANCE) pale += 1;
    promoted[k] = promoted[k + 1] = promoted[k + 2] = 0;
  }
  return pale >= promoted.length / 4 / 500 ? promoted : null;
}

function readImageOnce(input: { levelId: string; scaleDenominator?: number; estimate?: { factor: number; note: string } }, image: PlanImage, page: RasterPage): ImagePlanReading {
  const firstScale: ImageScale | null = imageScale(page, input.scaleDenominator) ?? estimatedImageScale(image);
  if (!firstScale) throw new VectorPlanError("NO_SCALE", NO_IMAGE_SCALE, "raster");
  const pixels = drawingPixels(image.pixels, image.width, image.height, image.scale, page.drawingBounds);
  const read = (scale: ImageScale) => {
    try {
      return readWallMass(pixels, image.width, image.height, scale.perPoint / image.scale, { textBoxes: textBoxesOf(page, image.scale), wordBoxes: wordBoxesOf(page, image.scale) });
    } catch (error) {
      if (error instanceof CrowdedDrawingError) throw new VectorPlanError("IMPLAUSIBLE", `Cette image est trop chargée ou trop petite pour être mesurée : ${error.bands} traits y ressemblent à des murs — ses cotes et ses textes en font partie. Déposez le PDF ou le DWG d'origine, ou une image nette du plan seul, sans ses cotes.`, "raster");
      throw error;
    }
  };
  // LA LECTURE ET LA MESURE SONT DEUX CHOSES. L'échelle estimée sur les murs fait du mur courant
  // un mur de 20 cm : c'est une échelle fausse en absolu, mais c'est la bonne pour LIRE — tous les
  // seuils (épaisseur d'un mur, d'un trait, largeur d'une baie) y sont proportionnés au dessin
  // lui-même. Relire à l'échelle recalée dégradait tout sur une image peu définie : ses traits,
  // épais de quelques pixels, y prenaient l'épaisseur d'une cloison (mesuré : 234 « murs » au lieu
  // de 83, et plus aucun escalier). Le dessin est donc lu une fois, à l'échelle des murs ; seules
  // ses DIMENSIONS sont ensuite recalées, sur ses portes ou sur le reste du bâtiment.
  let measuredScale: ImageScale = firstScale.estimated ? { ...firstScale, basis: "walls", factor: 1 } : firstScale;
  // L'ÉCHELLE CONFIRMÉE PAR L'UTILISATEUR SUR UNE IMAGE PEU DÉFINIE. C'est la vraie échelle, et
  // c'est elle que le plan porte. Mais si le trait du dessin y prend l'épaisseur d'une cloison
  // (4,5 cm et plus), l'image n'a pas la définition qu'il faut pour être lue à cette échelle :
  // confirmer l'échelle dégradait alors la lecture qu'on venait d'obtenir. Le dessin est lu à
  // l'échelle de ses murs, comme avant la confirmation, et seules ses dimensions suivent l'échelle.
  const wallsScale = input.scaleDenominator ? estimatedImageScale(image) : null;
  const confirmedFactor = wallsScale ? firstScale.perPoint / wallsScale.perPoint : 1;
  const pen = wallsScale?.estimated ? dominantStrokePixels(inkMask(pixels, image.width, image.height, 4), image.width, image.height, wallsScale.estimated.wallPixels * 0.66) : null;
  const coarse = pen !== null && pen * (firstScale.perPoint / image.scale) >= COARSE_PEN_M;
  const readAtWalls = wallsScale !== null && coarse && confirmedFactor >= 0.6 && confirmedFactor <= 2 && Math.abs(confirmedFactor - 1) > 0.05;
  let mass = read(readAtWalls ? wallsScale : measuredScale);
  if (readAtWalls) { mass = scaledMass(mass, confirmedFactor); measuredScale = { ...measuredScale, readingFactor: confirmedFactor }; }
  if (wallsScale) measuredScale = { ...measuredScale, confirmedFactor };
  if (measuredScale.estimated) {
    const doors = doorCalibration(mass);
    const imposed = input.estimate && Number.isFinite(input.estimate.factor) && input.estimate.factor > 0 ? input.estimate : null;
    const factor = imposed ? imposed.factor : doors ? doors.factor : 1;
    const extra: Partial<ImageScale> = imposed ? { basis: "harmonised", note: imposed.note, ...(doors ? { doors } : {}) } : doors ? { basis: "doors", doors } : {};
    measuredScale = { ...rescaled(measuredScale, factor, extra), readingFactor: factor };
    if (Math.abs(factor - 1) > 1e-6) mass = scaledMass(mass, factor);
  }
  return planFromRasterMass({ levelId: input.levelId }, page, measuredScale, mass);
}

/** UNE SURFACE N'EST PAS UNE COTE. Sur un plan d'annonce, chaque pièce porte sa surface — « 20,4 m² »
 *  — que l'OCR rend en deux mots, « 20,4 » et « m² » (souvent lu « m° » ou « m2 »). Le nombre seul
 *  avait tout d'une cote hors-tout : la vérification d'échelle lui comparait l'emprise du bâtiment
 *  et refusait la lecture. Un nombre suivi, sur sa ligne, d'une unité de surface n'est pas rendu. */
const AREA_UNIT = /^m\s*[²2°º?]\.?$|^m[²2]$|^sqm$|^sq\.?$/i;
export function lengthTexts(texts: Array<{ text: string; x?: number; y?: number; width?: number; height?: number; bounds?: { x0: number; y0: number; x1: number; y1: number } }>): string[] {
  // Un mot d'OCR porte sa boîte ; un texte de PDF vectoriel, son coin, sa largeur et sa hauteur.
  const boxOf = (entry: (typeof texts)[number]) => {
    if (entry.bounds) return entry.bounds;
    const height = Math.max(1, entry.height ?? 8), x0 = entry.x ?? 0, y1 = entry.y ?? 0;
    return { x0, y0: y1 - height, x1: x0 + (entry.width ?? entry.text.length * height * 0.5), y1 };
  };
  return texts.filter((entry) => {
    const text = entry.text.trim();
    // Écrite d'un seul tenant (« 20,4m² ») : ce n'est pas un nombre nu, la vérification l'ignore déjà.
    if (!/^\d{1,3}[.,]\d{1,2}$/.test(text)) return true;
    const box = boxOf(entry), height = Math.max(1, box.y1 - box.y0);
    return !texts.some((other) => {
      if (other === entry || !AREA_UNIT.test(other.text.trim())) return false;
      const unit = boxOf(other);
      return unit.x0 >= box.x1 - 1 && unit.x0 - box.x1 <= height * 1.5 && Math.min(unit.y1, box.y1) - Math.max(unit.y0, box.y0) >= height * 0.4;
    });
  }).map((entry) => entry.text);
}

/** Sur quoi repose une échelle estimée, dit en clair. */
function estimateBasisLabel(scale: ImageScale): string {
  if (scale.basis === "doors" && scale.doors) return `sur la largeur des portes (${scale.doors.count} portes, supposées de ${Math.round(ASSUMED_DOOR_LEAF_M * 100)} cm)`;
  if (scale.basis === "harmonised") return `en accord avec les autres niveaux du bâtiment${scale.note ? ` (${scale.note})` : ""}`;
  return `sur l'épaisseur des murs (supposés de ${Math.round(ASSUMED_WALL_THICKNESS_M * 100)} cm)`;
}

/** Same metric conversion for image and PDF rasters; symbol pixels and masonry evidence stay
 * separate upstream. A companion sheet never changes the main drawing's coordinate frame. */
export function planFromRasterMass(
  input: { levelId: string }, page: RasterPage,
  measuredScale: ImageScale,
  mass: WallMassReading,
): ImagePlanReading {
  const perPoint = measuredScale.perPoint, metresPerPixel = mass.metresPerPixel;
  const geometryTexts = drawingTexts(page.texts, page.drawingBounds);
  if (mass.walls.length < 3) throw new VectorPlanError("NO_GEOMETRY", `Aucune masse de murs mesurable dans l'image (${mass.walls.length} mur(s) dessiné(s) retrouvé(s)).`, "raster");
  const round = (value: number) => Math.round(value * 1000) / 1000;
  // LES ESCALIERS DESSINÉS SANS ÊTRE NOMMÉS (voir cad/cad-stairs.ts). Une image de plan écrit
  // rarement « Escalier » : ses marches — une nappe de traits fins parallèles — étaient lues comme
  // autant de petits murs. Reconnues ici à leur géométrie, elles deviennent un escalier, et les
  // « murs » qu'elles faisaient naître sont retirés. Quand le mot est écrit, c'est le lecteur
  // d'origine qui garde la main, plus bas.
  const stairInk = page.segments.map((segment) => ({ ax: segment.ax * perPoint, ay: segment.ay * perPoint, bx: segment.bx * perPoint, by: segment.by * perPoint }));
  const stairTexts = geometryTexts.map((entry) => ({ text: entry.text, x: entry.x * perPoint, y: entry.y * perPoint }));
  const writtenStairs = extractStairs(stairInk, stairTexts, input.levelId);
  // LES MARCHES OBLIQUES. Les traits vectorisés d'une image sont horizontaux ou verticaux : les
  // marches rayonnantes d'un escalier tournant n'y sont pas. Ce sont les traits fins obliques, lus
  // à part dans les pixels, qui les portent.
  const obliqueInk = (mass.obliqueStrokes ?? []).map((stroke) => ({ ax: stroke.start.x, ay: stroke.start.y, bx: stroke.end.x, by: stroke.end.y }));
  let drawnStairs = writtenStairs.length === 0 ? cadStairs([...stairInk, ...obliqueInk], input.levelId) : [];
  // À L'ÉCHELLE DE LECTURE AUSSI. Les tolérances de la lecture des escaliers sont en mètres, réglées
  // pour la précision d'un dessin ; le bruit d'une image, lui, est en pixels. Quand les dimensions
  // ont été recalées (voir readRasterImagePlan), l'escalier est cherché aussi à l'échelle où le
  // dessin a été lu, puis mis aux dimensions du plan : sans cela, un recalage de 50 % faisait
  // disparaître les deux escaliers d'un rez-de-chaussée.
  const readingFactor = measuredScale.readingFactor ?? 1;
  if (writtenStairs.length === 0 && Math.abs(readingFactor - 1) > 0.02) {
    const shrink = (segment: { ax: number; ay: number; bx: number; by: number }) => ({ ax: segment.ax / readingFactor, ay: segment.ay / readingFactor, bx: segment.bx / readingFactor, by: segment.by / readingFactor });
    const atReading = cadStairs([...stairInk, ...obliqueInk].map(shrink), input.levelId).map((stair) => scaledStair(stair, readingFactor));
    const apart = (first: { position: { x: number; y: number } }, second: { position: { x: number; y: number } }) => Math.hypot(first.position.x - second.position.x, first.position.y - second.position.y) > 1.5;
    drawnStairs = [...atReading, ...drawnStairs.filter((stair) => atReading.every((other) => apart(stair, other))).map((stair) => ({ ...stair, id: `${stair.id}-direct` }))];
  }
  const stairBoxes = drawnStairs.flatMap((stair) => {
    const points = stair.footprint ?? [];
    if (points.length === 0) return [];
    const boxXs = points.map((point) => point.x), boxYs = points.map((point) => point.y);
    return [{ minX: Math.min(...boxXs), maxX: Math.max(...boxXs), minY: Math.min(...boxYs), maxY: Math.max(...boxYs), reach: (stair.width ?? 1) * 2 + 0.3 }];
  });
  // Une marche lue comme un mur : mince, pas plus longue que l'emmarchement, et STRICTEMENT dans
  // l'emprise de l'escalier — les murs de la cage, eux, sont sur son pourtour.
  const isTread = (wall: { start: { x: number; y: number }; end: { x: number; y: number }; thickness: number }) => stairBoxes.some((box) => {
    const midX = (wall.start.x + wall.end.x) / 2, midY = (wall.start.y + wall.end.y) / 2;
    return wall.thickness <= STAIR_TREAD_MAX_THICKNESS_M && Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y) <= box.reach
      && midX > box.minX + 0.1 && midX < box.maxX - 0.1 && midY > box.minY + 0.1 && midY < box.maxY - 0.1;
  });
  const massWalls: Array<ExtractedWall | null> = mass.walls.map((wall, index) => (isTread(wall) ? null : {
    id: `${input.levelId}-w${index}`, start: wall.start, end: wall.end, thickness: wall.thickness,
    axis: Math.abs(wall.end.x - wall.start.x) >= Math.abs(wall.end.y - wall.start.y) ? "h" : "v",
  }));
  const walls: ExtractedWall[] = massWalls.filter((wall): wall is ExtractedWall => wall !== null);
  if (walls.length < 3) throw new VectorPlanError("NO_GEOMETRY", `Aucune masse de murs mesurable dans l'image (${walls.length} mur(s) dessiné(s) retrouvé(s)).`, "raster");
  const evidenceById = new Map<string, OpeningEvidenceKind>();
  const openings: ExtractedOpening[] = mass.openings.flatMap((opening, index) => {
    const host = massWalls[opening.hostIndex];
    if (!host) return [];
    const dx = host.end.x - host.start.x, dy = host.end.y - host.start.y, lengthSq = dx * dx + dy * dy;
    const t = lengthSq === 0 ? 0.5 : Math.max(0, Math.min(1, ((opening.position.x - host.start.x) * dx + (opening.position.y - host.start.y) * dy) / lengthSq));
    const id = `${input.levelId}-o${index}`;
    evidenceById.set(id, opening.evidence);
    return [{ id, hostWallId: host.id, positionOnWall: round(t), position: { x: round(host.start.x + dx * t), y: round(host.start.y + dy * t) }, width: opening.width }];
  });
  const xs = walls.flatMap((wall) => [wall.start.x, wall.end.x]), ys = walls.flatMap((wall) => [wall.start.y, wall.end.y]);
  const geometry: VectorPlanGeometry = {
    walls, facadeSpans: [], openings, refusedOpenings: [],
    extent: { width: round(Math.max(...xs) - Math.min(...xs)), height: round(Math.max(...ys) - Math.min(...ys)) },
    totalWallLength: round(walls.reduce((total, wall) => total + Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y), 0)),
    strokeWidth: null,
    layerLabel: "murs dessinés lus dans l'image (bandes pleines, hachurées ou colorées)",
    dropped: { nonOrthogonal: 0, unpaired: 0, thinStrokes: mass.dropped.isolated },
  };
  const scale = verifyScale({
    metresPerPoint: perPoint,
    extent: geometry.extent,
    thicknesses: walls.map((wall) => wall.thickness),
    // UNE ÉCHELLE ESTIMÉE NE SE RÉFUTE PAS SUR UN NOMBRE LU : elle est déjà dite incertaine, et
    // une seule dimension la corrige. Lui opposer la plus grande valeur imprimée faisait refuser la
    // lecture entière. Pour une échelle mesurée ou confirmée, les SURFACES sont écartées d'abord.
    texts: measuredScale.estimated ? [] : lengthTexts(page.texts),
    measured: measuredScale.measured,
    minimumChecks: 1,
  });
  if (!scale.ok) throw new VectorPlanError("SCALE_UNVERIFIED", scale.reason ?? "Échelle non confirmée.", "raster");

  const stairs = writtenStairs;
  const ceiling = plateCeilingHeight(page.texts);
  const sills = readSillMarks(textLines(geometryTexts)).map((mark) => ({ ...mark, x: mark.x * perPoint, y: mark.y * perPoint }));
  const plan = toProjectPlan(geometry, input.levelId, perPoint, page, stairs, "image-raster", ceiling, sills, true);
  if (drawnStairs.length > 0) plan.stairs = [...plan.stairs, ...drawnStairs.map((stair) => ({ ...stair, levelId: input.levelId }))];

  const typed = typeRasterOpenings(plan.openings, evidenceById, walls);
  plan.doors = typed.doors;
  plan.windows = typed.windows;
  plan.openings = typed.openings;

  // LE MOBILIER DESSINÉ : les tables rondes et leurs sièges, comme depuis un DWG — dans l'emprise
  // des murs seulement (un symbole du cartouche ou de la légende n'est pas un meuble).
  {
    const inside = (point: { x: number; y: number }) => point.x >= Math.min(...xs) && point.x <= Math.max(...xs) && point.y >= Math.min(...ys) && point.y <= Math.max(...ys);
    const furniture = imageFurniture((mass.roundTables ?? []).filter((table) => inside(table.position)), mass.seatCells ?? []);
    if (furniture.length > 0) plan.drawnFurniture = furniture.map((item, index) => ({ id: `${input.levelId}-drawn-${item.kind}-${index}`, ...item }));
  }

  // LE NOM D'UNE PIÈCE EST CELUI QUI EST ÉCRIT DEDANS. Deux noms dans le même espace clos (un séjour
  // ouvert sur sa cuisine) restent tous deux, rien n'est choisi à la place du dessin.
  // Ces noms viennent de l'OCR : un mot abîmé par un trait est réparé, rien d'autre n'est touché.
  const labels = spaceLabelLines(geometryTexts).map((label) => ({ text: repairOcrRoomName(label.text), point: { x: label.x * perPoint, y: label.y * perPoint } }));
  plan.rooms = rasterRoomsFromWalls(walls, input.levelId, labels);
  // CHAQUE NOM ÉCRIT A SA FICHE. Un WC, un dégagement que les murs lus ne referment pas n'est pas
  // tu : sa fiche dit qu'il n'a pas d'espace à lui, et pourquoi — c'est une question posée.
  // Seuls les noms écrits DANS l'emprise des murs sont des pièces : le cartouche, le filigrane et
  // les mentions de l'agence ne le sont pas.
  const extent = { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
  const drawnLabels = labels.filter(({ point }) => point.x >= extent.minX && point.x <= extent.maxX && point.y >= extent.minY && point.y <= extent.maxY);
  if (drawnLabels.length > 0) plan.documentedSpaces = diagnoseDocumentedSpaces(drawnLabels, plan.rooms, [], extent);
  plan.provenance = { source: "imported", provider: "image-raster" };

  // UNE IMAGE SURCHARGÉE NE SE CONSTRUIT PAS. MESURÉ sur la capture d'écran (1 176 × 743 px) d'un
  // plan d'exécution entièrement coté : 852 « murs », 390 « portes », 176 « pièces » et un bâtiment
  // de 78 m pour 33 m réels — les lignes de cote, les axes et les chiffres avaient été lus comme de
  // la maçonnerie et des battants, et la lecture se jugeait pourtant « fidèle » puisqu'elle
  // recouvrait bien l'encre. Aucun niveau ne porte une porte pour quatre murs, ni quatre-vingts
  // pièces : ce résultat n'est pas un bâtiment, et le bâtir ferait croire le contraire. La lecture
  // est refusée, avec ce qu'il faut déposer à la place.
  if (isCrowdedImageReading({ walls: plan.walls.length, doors: plan.doors.length, rooms: plan.rooms.length })) {
    throw new VectorPlanError("IMPLAUSIBLE", `Cette image est trop chargée ou trop petite pour être mesurée : ${plan.doors.length} portes et ${plan.rooms.length} pièces trouvées pour ${plan.walls.length} murs — les cotes et les textes ont été pris pour des murs. Déposez le PDF ou le DWG d'origine, ou une image nette du plan seul, sans ses cotes.`, "raster");
  }
  const findings = geometryFindings(plan, { levelId: input.levelId, habitable: true });
  // Missing joinery is an incompleteness question, not proof that measured walls are invalid.
  // Return the blocking finding intact so the review can add/confirm openings locally.
  if (!reliabilityOf(findings.filter(f => f.code !== "NO_OPENING")).trustworthy) {
    throw new VectorPlanError("IMPLAUSIBLE", findings.map((finding) => `${finding.message} (${finding.measured})`).join(" "), "raster");
  }
  // LA RECONSTRUCTION EST REPROJETÉE SUR L'IMAGE : même repère, aucun recalage.
  const checked = withSourceFidelity(plan, assessSourceFidelity(plan, mass.evidence, { registration: "identity", labels }), "lecture de l'image à confirmer : la reconstruction ne couvre pas assez le dessin");
  // UNE ÉCHELLE ESTIMÉE EST DITE, ET SE CORRIGE D'UNE SEULE DIMENSION. Le constat porte la plus
  // grande dimension du bâtiment telle qu'elle sort à l'échelle estimée : il suffit à l'utilisateur
  // d'en donner la vraie valeur pour que tout le plan soit remis à l'échelle.
  if (measuredScale.estimated && walls.length > 0) {
    const xs = walls.flatMap((wall) => [wall.start.x, wall.end.x]), ys = walls.flatMap((wall) => [wall.start.y, wall.end.y]);
    const extent = Math.round(Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * 100) / 100;
    checked.detectedElements.push({
      id: `${input.levelId}-scale-estimated`, type: "other",
      name: `Échelle estimée ${estimateBasisLabel(measuredScale)} : la plus grande dimension du bâtiment sortirait à ${extent.toFixed(2)} m.`,
      position: { x: (page.width * perPoint) / 2, y: (page.height * perPoint) / 2 }, confidence: 1,
      metadata: {
        status: "requires_user_resolution", kind: "page-scale", page: 1, estimated: 1,
        statedDenominator: measuredScale.denominator, minimumDenominator: 1, estimatedExtentM: extent,
        scaleBasis: measuredScale.basis ?? "walls", scaleFactor: Math.round((measuredScale.factor ?? 1) * 1000) / 1000,
        ...(measuredScale.doors ? { doorLeafCount: measuredScale.doors.count } : {}),
        action: "Indiquer la vraie longueur de la plus grande dimension du bâtiment : les dimensions lues sont provisoires tant qu'elle n'est pas confirmée.",
      },
    });
  }
  // UNE ÉCHELLE CONFIRMÉE LE DIT AUSSI : ce n'est plus un point à résoudre, mais c'est la référence
  // sur laquelle les autres niveaux du bâtiment, encore estimés, viennent s'accorder.
  if (!measuredScale.estimated && measuredScale.confirmedFactor !== undefined) {
    checked.detectedElements.push({
      id: `${input.levelId}-scale-confirmed`, type: "other", name: `Échelle confirmée : 1/${measuredScale.denominator}.`,
      position: { x: (page.width * perPoint) / 2, y: (page.height * perPoint) / 2 }, confidence: 1,
      metadata: { status: "confirmed", kind: "page-scale", page: 1, statedDenominator: measuredScale.denominator, scaleBasis: "confirmed", scaleFactor: Math.round(measuredScale.confirmedFactor * 1000) / 1000 },
    });
  }
  return {
    sourceKind: "raster", plan: checked, geometry, scale,
    scaleLabel: measuredScale.measured ? `mesurée sur ${measuredScale.measured.cotes.length} cotes imprimées` : measuredScale.estimated ? `estimée ${estimateBasisLabel(measuredScale)} (1/${measuredScale.denominator}), à confirmer` : `1/${measuredScale.denominator}`,
    findings, page: { width: page.width, height: page.height, number: 1 },
    raster: page, evidence: mass.evidence, metresPerPixel, measuredScale: measuredScale.measured,
  };
}

/** Point dans un polygone (ray-casting) — en POINTS DE PAGE pour les zones désignées par la
 *  compréhension, en MÈTRES pour la géométrie mesurée : l'un et l'autre ne se mélangent jamais. */
function pointInPolygon(point: { x: number; y: number }, polygon: Array<{ x: number; y: number }>): boolean {
  let inside = false;
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index++) {
    const a = polygon[previous], b = polygon[index];
    if ((b.y > point.y) !== (a.y > point.y) && point.x < ((a.x - b.x) * (point.y - b.y)) / (a.y - b.y) + b.x) inside = !inside;
  }
  return inside;
}

/** Largeur d'une enclave : le DIAMÈTRE du plus grand cercle qui y tient — la vraie question
 *  (« peut-on y tenir ? »), pas un rapport d'aire qui confond un couloir de 90 cm avec un
 *  placard de 50. Échantillonné sur grille, au demi-décimètre près : c'est un seuil, pas une
 *  cote. */
function narrowWidthOf(polygon: Array<{ x: number; y: number }> | undefined): number {
  if (!polygon || polygon.length < 3) return 0;
  const xs = polygon.map((point) => point.x), ys = polygon.map((point) => point.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const step = 0.05;
  const distanceToBoundary = (point: { x: number; y: number }) => Math.min(...polygon.map((vertex, index) => {
    const other = polygon[(index + 1) % polygon.length];
    const dx = other.x - vertex.x, dy = other.y - vertex.y, lengthSq = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((point.x - vertex.x) * dx + (point.y - vertex.y) * dy) / lengthSq));
    return Math.hypot(point.x - (vertex.x + dx * t), point.y - (vertex.y + dy * t));
  }));
  let widest = 0;
  for (let x = minX + step / 2; x < maxX; x += step) for (let y = minY + step / 2; y < maxY; y += step) {
    const point = { x, y };
    if (!pointInPolygon(point, polygon)) continue;
    widest = Math.max(widest, distanceToBoundary(point));
  }
  return 2 * widest;
}

/** LA GÉOMÉTRIE CRÉE LA PIÈCE, L'OCR NE LA NOMME. Les pièces d'un plan image viennent de ses
 *  enclaves fermées — murs et murs supports recousus à travers leurs portes — jamais de leurs
 *  textes : un WC ou un dégagement dont l'OCR n'a pas lu le nom existe quand même, sous
 *  `needs_confirmation` tant que rien n'est écrit. Sous 4 m², l'enclave doit encore mériter ce
 *  nom d'espace du bâtiment : assez LARGE pour y tenir. Le seuil porte sur la largeur du CONTOUR
 *  D'INONDATION, qui rogne l'épaisseur de murs, le rayon de rasterisation et les marches de son
 *  contour (~10-15 cm) : 60 cm y décrivent un dégagement de 75-80 cm au nu des murs, et
 *  rejettent un placard de 50 comme une gaine ou un jour d'épaisseur de mur. */
const SMALL_ROOM_MIN_WIDTH_M = 0.6;

/** Les pièces d'un plan image, depuis ses murs lus et ses étiquettes écrites. Testable hors
 *  ligne : c'est la géométrie qui décide de l'existence, le texte qui porte le nom. */
export function rasterRoomsFromWalls(walls: ExtractedWall[], levelId: string, labels: Array<{ text: string; point: { x: number; y: number } }>): ProjectPlan["rooms"] {
  const enclaves = enclosedRoomsFromWalls(walls, levelId, "m", { ...VECTOR_CLOSURE, cell: RASTER_ROOM_CELL_M }, NAMED_ROOM_MIN_M2) as unknown as Array<{ id: string; name: string; type: string; estimatedArea: number; position: { x: number; y: number }; polygon: Array<{ x: number; y: number }>; levelId: string; confidence: number }>;
  return enclaves.flatMap((room) => {
    const area = room.estimatedArea ?? 0;
    const named = labels.filter((label) => room.polygon && room.polygon.length >= 3 && pointInPolygon(label.point, room.polygon));
    if (area < ENCLOSED_ROOM_MIN_M2 && named.length === 0) {
      if (area < NAMED_ROOM_MIN_M2 || narrowWidthOf(room.polygon) < SMALL_ROOM_MIN_WIDTH_M) return [];
      return [{ ...room, reconstructionStatus: "needs_confirmation" as const, reconstructionNote: "petite pièce fermée par la géométrie, sans nom lu sur le plan" }];
    }
    return [room];
  }).map((room) => {
    if (!room.polygon || room.polygon.length < 3) return room;
    const inside = labels.filter((label) => pointInPolygon(label.point, room.polygon!));
    if (inside.length === 0) return room;
    const names = [...new Set(inside.map((label) => label.text.replace(/^[^\p{L}\d]+|[^\p{L}\d]+$/gu, "").trim()))].filter((name) => /\p{L}{3,}/u.test(name));
    if (names.length === 0) return room;
    return { ...room, name: names.join(" / "), reconstructionStatus: "documented" as const, reconstructionNote: "nom écrit sur le plan", provenance: { source: "imported" as const, provider: "image-raster:label" } };
  }) as ProjectPlan["rooms"];
}

/** Le pipeline canonique lui-même, IDENTIQUE pour une page vectorielle et une page raster : seul le
 *  moyen d'obtenir traits et textes change en amont. */
async function measurePlanPage(page: PdfVectorPage, sourceKind: PageSourceKind, input: {
  bytes: ArrayBuffer;
  pageNumber: number;
  levelId: string;
  scaleDenominator?: number;
  understanding?: RasterUnderstanding | null;
  colourJoinery?: RasterColourJoinery[];
}): Promise<VectorPlanReading> {
  // L'échelle vient du CARTOUCHE, jamais d'une estimation à partir du dessin.
  const cartouche = page.texts.map((entry) => entry.text).join(" ");
  const denominator = input.scaleDenominator ?? parseScaleLabel(cartouche);
  if (!denominator) {
    throw new VectorPlanError("NO_SCALE", "Aucune échelle lisible dans le cartouche : indiquez-la avant de lire cette page.", sourceKind);
  }
  const perPoint = metresPerPoint(denominator);
  const geometryTexts = sourceKind === "raster" ? drawingTexts(page.texts, (page as RasterPage).drawingBounds) : page.texts;

  // Les repères de menuiserie imprimés sur la page. Ils ne fabriquent aucune géométrie : ils servent
  // uniquement de preuve écrite lorsqu'une baie prolonge un mur jusqu'à son jambage réel.
  const marks = geometryTexts.flatMap((entry) => {
    const match = PLAN_MARK.exec(entry.text.trim());
    return match ? [{ reference: `${match[1]}-${Number(match[2])}`, position: { x: entry.x * perPoint, y: entry.y * perPoint } }] : [];
  });
  // Les repères écrits désignés par la compréhension ne sont PAS injectés ici : un repère vu par
  // un modèle est positionnellement APPROXIMATIF, et influencer la preuve de jambage avec une
  // position décalée détruit la baie qu'il désigne (mesuré : A-7 perdue par marque décalée de
  // 0,5 m). Un repère sémantique ne deviendra une preuve qu'accroché à une ouverture MESURÉE
  // dans son polygone — la réconciliation le validera le moment venu, pas l'amont.
  const understanding = input.understanding && sourceKind === "raster" ? input.understanding : null;
  // Les COTES imprimées : elles confirment la largeur d'une travée de façade, qui n'a pas de mur
  // pour la mesurer. Une cote porte des décimales — les entiers nus d'un plan sont des numéros.
  const dimensions = geometryTexts.flatMap((entry) => {
    const match = /^(\d{1,2})[.,](\d{1,2})$/.exec(entry.text.trim());
    return match ? [{ value: Number(`${match[1]}.${match[2]}`), position: { x: entry.x * perPoint, y: entry.y * perPoint } }] : [];
  });
  // LES ESCALIERS SE LISENT SUR LES MÊMES TRAITS QUE LES MURS, avec une autre grille de lecture :
  // pas des paires de faces parallèles, mais des nez de marche à pas constant sous le mot
  // « Escalier ». Aucun mur, aucune ouverture, aucune travée n'est touché — c'est une couche de
  // plus, lue à côté, jamais à la place.
  // Sur une page RASTER, la MENUISERIE est d'abord retirée de la maçonnerie : les paires de
  // lignes fines (4-12 cm) qui courent le long d'un mur sont des dormants dessinés DANS leurs
  // baies — les laisser ferme la baie en mur plein (le coulissant de 7 m du dossier scanné
  // réel). Retirées, chaque baie redevient l'intervalle que ses jambages délimitent.
  const rasterJoinery = sourceKind === "raster" ? stripJoineryRuns(page.segments, perPoint) : null;
  const segments = rasterJoinery?.masonry ?? page.segments;
  const stairs = extractStairs(
    segments.map((segment) => ({ ax: segment.ax * perPoint, ay: segment.ay * perPoint, bx: segment.bx * perPoint, by: segment.by * perPoint })),
    geometryTexts.map((entry) => ({ text: entry.text, x: entry.x * perPoint, y: entry.y * perPoint })),
    input.levelId,
  );
  // Les cotes HORS-TOUT imprimées de la planche : les plus grandes valeurs décimales qu'elle porte.
  // Même famille que celle dont `verifyScale` se sert pour contrôler l'emprise — c'est le même
  // relevé, lu au même endroit, et il sert ici à départager les lectures de maçonnerie possibles.
  const overall = [...new Set(geometryTexts
    .filter((entry) => /^\d{1,3}[.,]\d{1,2}$/.test(entry.text.trim()))
    .map((entry) => Number(entry.text.trim().replace(",", ".")))
    .filter((value) => Number.isFinite(value) && value >= 5 && value <= 200))]
    .sort((first, second) => second - first)
    .slice(0, 6);
  const geometry = buildVectorGeometry(segments, perPoint, input.levelId, { marks, dimensions, overall, ...(sourceKind === "raster" ? { gap: SCAN_GAP_M } : {}) });
  /** Bassins lus sur la page raster (hachuris d'eau) — deviennent `plan.site` plus bas. */
  let waterSite: SitePool[] | null = null;
  /** Bassins DÉSIGNÉS par la compréhension mais non mesurables dans l'image (ni hachuris, ni
   *  aplat) : ils ne deviennent jamais une géométrie — ils rejoignent la résolution utilisateur,
   *  visibles et honnêtes, au lieu de disparaître. */
  const unmeasuredPools: Array<{ id: string; position: { x: number; y: number }; confidence: number }> = [];
  if (!geometry || geometry.walls.length === 0) {
    throw new VectorPlanError("NO_GEOMETRY", "Aucun mur n'a pu être mesuré : aucun trait de maçonnerie apparié sur cette page.", sourceKind);
  }

  // RÉCUPÉRATION DES CLOISONS ÉCARTÉES PAR LEUR ENCRE (partition-recovery.ts).
  //
  // La passe ci-dessus ne regarde que les encres NEUTRES : un rouge « #c50000 » n'est jamais
  // examiné, et sur une planche qui y met une partie de sa distribution intérieure, ces cloisons ne
  // sont pas « ambiguës » — elles n'existent nulle part, donc aucun parcours de confirmation ne peut
  // les rattraper. Cette passe est strictement ADDITIVE : elle travaille sur ce que la première n'a
  // pas consommé, DANS LE MÊME REPÈRE, et n'altère rien de ce qu'elle a produit.
  //
  // Elle juge sur la fonction, jamais sur la couleur : raccordement au gros œuvre, séparation de
  // deux espaces que le dossier nomme séparément, épaisseur de cloison. Chaque cloison retenue
  // porte la raison qui l'a fait retenir.
  const recovery = recoverPartitions({ segments, walls: geometry.walls, texts: geometryTexts, metresPerPoint: perPoint });
  geometry.walls.push(...recovery.recovered.map((partition, index) => ({
    id: `partition-recovered-${index}`,
    start: partition.start,
    end: partition.end,
    thickness: partition.thickness,
    axis: (Math.abs(partition.end.x - partition.start.x) >= Math.abs(partition.end.y - partition.start.y) ? "h" : "v") as "h" | "v",
    recoveryReasons: partition.reasons,
  })));
  if (recovery.unresolvedLabelPairs.length > 0) geometry.documentedSpaceGaps = recovery.unresolvedLabelPairs;
  if (recovery.suggestions.length > 0) geometry.partitionSuggestions = recovery.suggestions;

  // QUAND LA PLUME NE TRIE PLUS, IL FAUT TRIER AUTREMENT. Sur une page RASTER il n'y a pas de plume
  // du tout : le mobilier s'apparie en « murs » comme la maçonnerie, et seuls restent les murs qui
  // PORTENT — ceux qui relient quelque chose (voir structuralWalls).
  //
  // Une page VECTORIELLE est dans le même cas dès que sa maçonnerie a dû être reconnue autrement
  // que par une plume unique : la couche retenue réunit alors plusieurs couleurs, et rien ne
  // garantit qu'elle ne charrie pas le mobilier ni le calepinage d'une terrasse (mesuré sur NIGHTY
  // NINE : la couche qui porte les cloisons porte aussi les meubles). Là où une plume unique
  // suffit — Villa Mimoun, plume 0,96 —, rien ne change : le tri reste celui du dessinateur.
  const sortedByPen = sourceKind !== "raster" && geometry.strokeWidth !== null;
  /** La classification sémantique des primitives, quand elle a eu lieu — conservée en preuve. */
  let classification: PrimitiveClassification | null = null;
  let unresolvedShort: ExtractedWall[] = [];
  if (!sortedByPen) {
    // LA CLASSIFICATION DES PRIMITIVES REMPLACE UNE PLUME ABSENTE, elle ne corrige pas une plume
    // présente. Sur une planche VECTORIELLE, même lue en plusieurs encres, chaque trait porte
    // encore son épaisseur : la menuiserie y est tracée plus fin que la maçonnerie, et c'est cette
    // distinction qui perce les baies. Classer sur TOUS les traits d'une telle planche fond la
    // face d'un mur avec la ligne de cote qui la longe, et remplit de menuiserie la cavité qui
    // devait être vide — mesuré : NIGHTY NINE (57 murs, 5 pièces) et Villa Mimoun étage (111
    // murs, 12 pièces) tombaient tous deux au refus « ne ferment aucune pièce ». Sur un SCAN, il
    // n'y a aucune plume à respecter : tous les traits sortent à la même épaisseur (voir
    // rasterSegments), et c'est là, et seulement là, que la classification a quelque chose à
    // remplacer. Les planches vectorielles multi-encres gardent donc leur tri topologique.
    const classifiable = sourceKind === "raster";
    if (classifiable) {
    // LA CLASSIFICATION VIENT AVANT L'APPARIEMENT, et c'est tout l'objet de cette couche
    // (voir primitive-classification.ts). Ce qui n'est pas de la maçonnerie candidate — mobilier,
    // sanitaire, cuisine, chaînes de cotes, lignes d'axe, calepinage, cartouche — ne participe
    // PAS à l'appariement des faces de murs. Puis la planche est relue, sur ses seuls traits
    // structurels : la géométrie mesurée plus haut ne servait qu'à savoir si la plume triait.
    //
    // Mesuré sur Villa Oasis (scan 1/119, mobilier et équipements partout) : 3 190 m de faces
    // appariées deviennent 779 m, l'histogramme d'épaisseurs PLAT (7 à 62 cm) redevient une
    // gamme de modes (23, 24, 21 cm de maçonnerie ; 11, 9, 8 cm de cloison), l'emprise tombe de
    // 48,5 × 29,9 m à 35,4 × 20,2 m, et 6 pièces deviennent 16.
    classification = classifyPlanPrimitives({
      segments,
      metresPerPoint: perPoint,
      ...(sourceKind === "raster" ? { gap: SCAN_GAP_M } : {}),
      texts: geometryTexts.map((entry) => ({ text: entry.text, x: entry.x * perPoint, y: entry.y * perPoint })),
    });
    const reread = buildVectorGeometry(classification.structural, perPoint, input.levelId, { marks, dimensions, overall, ...(sourceKind === "raster" ? { gap: SCAN_GAP_M } : {}) });
    // Une relecture qui ne relève PLUS RIEN n'est pas une lecture : la classification a écarté
    // trop, et ce qui avait été mesuré reste la mesure. Rien n'est jamais remplacé par du vide.
    if (reread && reread.walls.length > 0) Object.assign(geometry, reread);
    }
    // LA CHASSE TOPOLOGIQUE NE PASSE PLUS APRÈS LA CLASSIFICATION : elle punirait deux fois
    // (voir structuralWalls, `semanticallyClassified`). Ne restent que ses règles d'hygiène.
    // Sans classification, elle reste ce qu'elle était — le tri d'une planche multi-encres.
    const structural = structuralWalls(geometry.walls, 0.25, {
      semanticallyClassified: classification !== null,
      // Les cloisons récupérées ont déjà prouvé leur fonction (deux faces, épaisseur, raccordement) :
      // elles ne repassent pas devant un juge qui ne regarde que leur direction.
      provenIds: new Set(geometry.walls.filter((wall) => wall.recoveryReasons && wall.recoveryReasons.length > 0).map((wall) => wall.id)),
    });
    unresolvedShort = structural.unresolvedShort;
    const keptIds = new Set(structural.kept.map((wall) => wall.id));
    let walls = structural.kept;
    if (walls.length === 0) {
      throw new VectorPlanError("NO_GEOMETRY", "Aucun mur relié à une structure : les traits appariés ne forment pas de maçonnerie.", sourceKind);
    }
    // LA RÉSERVE PISCINE : une région désignée « piscine » ne porte JAMAIS de mur bâtiment —
    // ses traits sont le plan d'eau, pas de la maçonnerie. La réserve s'applique au cœur du
    // polygone (bord rogné d'un cinquième) : les murs qui BORDENT le bassin à sa limite sont son
    // enclosure, celle qui le traverse est enlevée. Le bassin non mesuré reste un candidat en
    // résolution utilisateur : la zone est spatialement réservée, jamais interprétée comme bâtiment.
    if (understanding) {
      for (const region of understanding.pools) {
        const xs = region.polygon.map((point) => point.x * page.width);
        const ys = region.polygon.map((point) => point.y * page.height);
        const inset = 0.1;
        const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
        const mx0 = x0 + (x1 - x0) * inset, mx1 = x1 - (x1 - x0) * inset, my0 = y0 + (y1 - y0) * inset, my1 = y1 - (y1 - y0) * inset;
        const reserved = walls.filter((wall) => {
          const px = (wall.start.x + wall.end.x) / 2 / perPoint, py = (wall.start.y + wall.end.y) / 2 / perPoint;
          return px > mx0 && px < mx1 && py > my0 && py < my1;
        });
        if (reserved.length > 0 && reserved.length < walls.length) {
          const reservedIds = new Set(reserved.map((wall) => wall.id));
          walls = walls.filter((wall) => !reservedIds.has(wall.id));
        }
      }
    }
    // LE VETO SÉMANTIQUE : la compréhension de la page désigne les zones de MOBILIER, de symboles
    // et de marge — ce que la topologie seule ne peut pas savoir (un lit apparié en « mur » épais
    // Jonché de jonctions en T boucle comme une pièce). Un mur dont le milieu tombe dans une zone
    // ignorée n'est pas de la maçonnerie : il part. La décision reste MESURÉE — on ne retire que
    // des murs que le CV a effectivement extraits dans la zone désignée, on n'en crée jamais.
    if (understanding) {
      const ignored = understanding.ignoredRegions.map((region) => region.polygon.map((point) => ({ x: point.x * page.width, y: point.y * page.height })));
      const semanticPoolPolygons = understanding.pools.map((region) => region.polygon.map((point) => ({ x: point.x * page.width, y: point.y * page.height })));
      // ... et ÉCHELLE MOBILIER seulement : court (< 2,2 m) et fin (< 35 cm). Une désignation
      // approximative peut recouvrir un vrai mur — un mur porteur qui traverse une zone dite
      // « mobilier » survit toujours (mesuré : le polygone d'une table recouvrait 1 m de l'hôte
      // d'une baie documentée).
      const vetoed = walls.filter((wall) => {
        const length = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
        if (length >= 2.2 || (wall.thickness ?? 0) >= 0.35) return false;
        return ignored.some((polygon) => pointInPolygon({ x: (wall.start.x + wall.end.x) / 2 / perPoint, y: (wall.start.y + wall.end.y) / 2 / perPoint }, polygon));
      });
      if (vetoed.length > 0 && vetoed.length < walls.length) {
        const vetoedIds = new Set(vetoed.map((wall) => wall.id));
        walls = walls.filter((wall) => !vetoedIds.has(wall.id));
      }
      (understanding as RasterUnderstanding & { semanticPoolPolygonsPt?: Array<Array<{ x: number; y: number }>> }).semanticPoolPolygonsPt = semanticPoolPolygons;
    }
    // LA PLUS GRANDE PIÈCE FERMÉE — la topologie avant extrusion : une maçonnerie ferme des
    // pièces. Des lettres océrisées en traits s'apparient en « murs » et relient leurs extrémités,
    // mais ne ferment que des alvéoles de glyphe (mesuré : 92 murs pour un mot de cartouche, plus
    // grande alvéole 2,5 m²). Aucun CanonicalWall n'en sort : la page est refusée pour ce qu'elle
    // est — pas un plan.
    const roomArea = largestEnclosedRoom(walls);
    if (roomArea < 4) {
      throw new VectorPlanError("NO_GEOMETRY", `Les traits retenus ne ferment aucune pièce (${roomArea.toFixed(1)} m² au plus grand) : ce ne sont pas des murs de plan.`, sourceKind);
    }
    // LA PROFONDEUR DU PLAN : une maçonnerie s'étend dans deux dimensions. Une BANDE unique de
    // traits — une rangée de texte océrisé, une ligne de rappel de cotes — s'apparie en murs,
    // ferme son propre couloir (mesuré : 2 × 14 m pour un mot de cartouche) et mime un plan en
    // couloir. Un vrai plan a de la profondeur : au moins 4 m, ou plusieurs rangées.
    const spanX = Math.max(...walls.flatMap((wall) => [wall.start.x, wall.end.x])) - Math.min(...walls.flatMap((wall) => [wall.start.x, wall.end.x]));
    const spanY = Math.max(...walls.flatMap((wall) => [wall.start.y, wall.end.y])) - Math.min(...walls.flatMap((wall) => [wall.start.y, wall.end.y]));
    const [depth, length] = [Math.min(spanX, spanY), Math.max(spanX, spanY)];
    if (depth < 4 && length / Math.max(depth, 0.01) > 5) {
      throw new VectorPlanError("NO_GEOMETRY", `Les traits retenus forment une bande de ${depth.toFixed(1)} m sur ${length.toFixed(1)} m : une rangée, pas un plan.`, sourceKind);
    }
    // LES ZONES D'EAU d'un plan scanné (hachuris oblique) : une piscine est un SITE, pas un mur.
    // Ne deviennent bassin que les zones d'au moins 6 m² dont le centre est HORS du bâtiment —
    // le pochè de maçonnerie partage la signature du hachuris mais vit dans ses murs. Les murs
    // tombant DANS le bassin sont les lignes du plan d'eau, pas de la maçonnerie : ils partent.
    const semanticPoolPolygons: Array<Array<{ x: number; y: number }>> = understanding ? understanding.pools.map((region) => region.polygon.map((point) => ({ x: point.x * page.width, y: point.y * page.height }))) : [];
    const waterZones = ((page as RasterPage).waterZones ?? [])
      .map((zone) => ({ ...zone, polygon: zone.polygon.map((point) => ({ x: point.x * perPoint, y: point.y * perPoint })) }))
      .filter((zone) => zone.areaPt2 * perPoint * perPoint >= 6);
    const xs0 = walls.flatMap((wall) => [wall.start.x, wall.end.x]);
    const ys0 = walls.flatMap((wall) => [wall.start.y, wall.end.y]);
    const envelope = { minX: Math.min(...xs0), maxX: Math.max(...xs0), minY: Math.min(...ys0), maxY: Math.max(...ys0) };
    const insidePolygon = (point: { x: number; y: number }, polygon: Array<{ x: number; y: number }>): boolean => {
      let inside = false;
      for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index++) {
        const a = polygon[previous], b = polygon[index];
        if ((b.y > point.y) !== (a.y > point.y) && point.x < ((a.x - b.x) * (point.y - b.y)) / (a.y - b.y) + b.x) inside = !inside;
      }
      return inside;
    };
    const pools = waterZones
      .map((zone) => {
        const centre = { x: zone.polygon.reduce((total, point) => total + point.x, 0) / zone.polygon.length, y: zone.polygon.reduce((total, point) => total + point.y, 0) / zone.polygon.length };
        return { zone, centre };
      })
      .filter(({ centre, zone }) => {
        const outsideEnvelope = centre.x < envelope.minX || centre.x > envelope.maxX || centre.y < envelope.minY || centre.y > envelope.maxY;
        if (outsideEnvelope) return true;
        // DÉSIGNÉ piscine par la compréhension : un bassin dessiné DANS l'emprise du bâtiment
        // (patio water) reste un bassin. La texture d'eau reste MESURÉE par le CV — la
        // désignation ne crée rien, elle qualifie une zone d'eau déjà lue.
        const pt = { x: centre.x / perPoint, y: centre.y / perPoint };
        return semanticPoolPolygons.some((polygon) => pointInPolygon(pt, polygon));
      })
      .map(({ zone }, index) => {
        const zoneXs = zone.polygon.map((point) => point.x), zoneYs = zone.polygon.map((point) => point.y);
        const length = Math.max(Math.max(...zoneXs) - Math.min(...zoneXs), Math.max(...zoneYs) - Math.min(...zoneYs));
        const width = Math.min(Math.max(...zoneXs) - Math.min(...zoneXs), Math.max(...zoneYs) - Math.min(...zoneYs));
        return {
          id: `${input.levelId}-pool${index}`,
          polygon: zone.polygon,
          length: Math.round(length * 1000) / 1000,
          width: Math.round(width * 1000) / 1000,
          depth: null,
          depthStatus: "undocumented" as const,
          depthMarks: [],
          waterElevationZ: 0,
          label: null,
          confidence: zone.confidence,
        };
      });
    if (pools.length > 0) walls = walls.filter((wall) => !pools.some((pool) => insidePolygon({ x: (wall.start.x + wall.end.x) / 2, y: (wall.start.y + wall.end.y) / 2 }, pool.polygon)));
    const xs = walls.flatMap((wall) => [wall.start.x, wall.end.x]);
    const ys = walls.flatMap((wall) => [wall.start.y, wall.end.y]);
    const round = (value: number) => Math.round(value * 1000) / 1000;
    Object.assign(geometry, {
      walls,
      openings: geometry.openings.filter((opening) => keptIds.has(opening.hostWallId)),
      refusedOpenings: geometry.refusedOpenings.filter((opening) => keptIds.has(opening.hostWallId)),
      extent: { width: round(Math.max(...xs) - Math.min(...xs)), height: round(Math.max(...ys) - Math.min(...ys)) },
      totalWallLength: round(walls.reduce((total, wall) => total + Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y), 0)),
    });
    if (understanding) {
      understanding.pools.forEach((region, index) => {
        const polygonPt = region.polygon.map((point) => ({ x: point.x * page.width, y: point.y * page.height }));
        const centroid = { x: polygonPt.reduce((total, point) => total + point.x, 0) / polygonPt.length, y: polygonPt.reduce((total, point) => total + point.y, 0) / polygonPt.length };
        const measured = waterZones.some((zone) => pointInPolygon(centroid, zone.polygon));
        if (measured) return;
        // BASSIN DÉSIGNÉ, CONSTRUIT : la région désignée par la lecture visuelle porte une
        // position et une emprise MESURABLES (le polygone, à l'échelle de la planche) — le bassin
        // existe en 3D avec ces dimensions-là. Seule la PROFONDEUR n'est pas prouvée : elle reste
        // à confirmer, la 3D l'affiche comme telle, et la piscine ne reste jamais une ligne de
        // liste sans objet (mission « MAQUETTE 3D »).
        const polygonM = polygonPt.map((point) => ({ x: Math.round(point.x * perPoint * 1000) / 1000, y: Math.round(point.y * perPoint * 1000) / 1000 }));
        const pxs = polygonM.map((point) => point.x), pys = polygonM.map((point) => point.y);
        const length = Math.max(Math.max(...pxs) - Math.min(...pxs), Math.max(...pys) - Math.min(...pys));
        const width = Math.min(Math.max(...pxs) - Math.min(...pxs), Math.max(...pys) - Math.min(...pys));
        if (length < 1.5 || width < 0.8) { unmeasuredPools.push({ id: `${input.levelId}-poolcandidate${index}`, position: { x: centroid.x * perPoint, y: centroid.y * perPoint }, confidence: region.confidence }); return; }
        pools.push({
          id: `${input.levelId}-pool${pools.length}`,
          polygon: polygonM,
          length: Math.round(length * 1000) / 1000,
          width: Math.round(width * 1000) / 1000,
          depth: null,
          depthStatus: "undocumented" as const,
          depthMarks: [],
          waterElevationZ: 0,
          label: null,
          confidence: Math.round(region.confidence * 0.6 * 100) / 100,
        });
        unmeasuredPools.push({ id: `${input.levelId}-poolcandidate${index}`, position: { x: centroid.x * perPoint, y: centroid.y * perPoint }, confidence: region.confidence });
      });
    }
    waterSite = pools.length > 0 ? pools : null;
  }

  // RIVES DE TERRASSE ET PLAGE DE PISCINE : des traits fins dessinés hors de l'enveloppe bâtie ne
  // sont pas des cloisons (voir outside-envelope.ts). Écartés AVANT le contrôle de l'échelle et
  // l'emprise : c'est l'emprise du bâtiment, pas celle du jardin, qui se compare aux cotes hors-tout
  // et sur laquelle le plan de masse se recale. Une page raster a sa propre lecture des extérieurs.
  if (sourceKind !== "raster") {
    const outside = new Set(strokesOutsideEnvelope(geometry.walls, exactOrFloodedRooms(geometry.walls, input.levelId)).map((wall) => wall.id));
    if (outside.size > 0 && outside.size < geometry.walls.length) {
      geometry.walls = geometry.walls.filter((wall) => !outside.has(wall.id));
      const xs = geometry.walls.flatMap((wall) => [wall.start.x, wall.end.x]);
      const ys = geometry.walls.flatMap((wall) => [wall.start.y, wall.end.y]);
      const centimetres = (value: number) => Math.round(value * 100) / 100;
      geometry.extent = { width: centimetres(Math.max(...xs) - Math.min(...xs)), height: centimetres(Math.max(...ys) - Math.min(...ys)) };
    }
  }

  const scale = verifyScale({
    metresPerPoint: perPoint,
    extent: geometry.extent,
    thicknesses: geometry.walls.map((wall) => wall.thickness),
    // Les SURFACES écrites dans les pièces ne sont pas des cotes hors-tout (voir lengthTexts).
    texts: lengthTexts(page.texts),
    // L'ÉCHELLE MESURÉE sur les cotes de CETTE page, quand elle en porte assez (voir
    // scaleFromPrintedCotes). Elle ne remplace pas le cartouche : elle le confronte.
    measured: sourceKind === "raster" ? null : scaleFromPrintedCotes(page.texts, page.segments),
    // Sur une page RASTER, l'échelle vient du cartouche LU par OCR (une information imprimée) et
    // l'OCR des cotes décimales échoue souvent sur la petite police de cotation d'un scan : la
    // contre-épreuve PHYSIQUE des épaisseurs suffit alors — une cote lisible qui contredirait
    // l'emprise reste un refus, elle n'est jamais ignorée.
    ...(sourceKind === "raster" ? { minimumChecks: 1 } : {}),
  });
  if (!scale.ok) throw new VectorPlanError("SCALE_UNVERIFIED", `${scale.reason ?? "Échelle non confirmée."} ${scale.checks.filter(check => !check.ok).map(check => `${check.label} : ${check.measured} mesuré, ${check.expected} attendu`).join(" ; ")}`, sourceKind);

  // L'ÉCHELLE ANNONCÉE EST-ELLE SEULEMENT POSSIBLE ? Une planche ne contient pas un plancher plus
  // grand qu'elle. Ce contrôle ne mesure aucun mur : il compare la surface de niveau IMPRIMÉE par
  // l'architecte à la surface de la page à l'échelle du cartouche. Il ne refuse pas la page — la
  // vraie échelle n'est pas déductible de cette seule inégalité — mais il refuse de laisser passer
  // le bâtiment comme s'il était à sa taille : la contradiction devient un point de résolution
  // utilisateur explicite, et rien n'est redimensionné de force.
  const contradiction = scaleContradiction({
    metresPerPoint: perPoint,
    statedDenominator: denominator,
    page: { width: page.width, height: page.height },
    texts: page.texts.map((entry) => entry.text),
  });

  // LA HAUTEUR SOUS PLAFOND et LES ALLÈGES, si la planche les écrit : deux mesures de plus, prises
  // sur le document. Les positions passent en mètres, comme les murs, pour pouvoir être rapprochées
  // des ouvertures mesurées.
  const ceiling = plateCeilingHeight(page.texts);
  const sills = readSillMarks(geometryTexts).map((mark) => ({ ...mark, x: mark.x * perPoint, y: mark.y * perPoint }));
  const measuredPlan = toProjectPlan(geometry, input.levelId, perPoint, page, stairs, sourceKind === "raster" ? "pdf-raster" : "pdf-vector", ceiling, sills, classification !== null);
  const plan = sourceKind === 'raster' ? applyRasterColourJoinery(measuredPlan, input.colourJoinery ?? [], perPoint, input.levelId) : recoverDocumentedWallFragments(
    applyDocumentedRecesses(applyDimensionedJoinery(measuredPlan, page, perPoint, input.pageNumber).plan, page, perPoint, input.pageNumber),
    page, perPoint, input.pageNumber,
  );

  // §9 — CE QUE LE DOSSIER NOMME, ET CE QUE LA RECONSTRUCTION EN MONTRE.
  //
  // Posé ICI et pas dans la récupération des cloisons : entre les deux, la chaîne écarte encore des
  // traits non porteurs et referme les espaces autrement. Diagnostiquée trop tôt, une pièce
  // correctement reconstruite ressortait « espace extérieur » — un diagnostic faux coûte plus cher
  // que pas de diagnostic du tout.
  if (recovery.spaceLabels.length > 0) {
    const xs = plan.walls.flatMap((wall) => [wall.start.x, wall.end.x]);
    const ys = plan.walls.flatMap((wall) => [wall.start.y, wall.end.y]);
    plan.documentedSpaces = diagnoseDocumentedSpaces(recovery.spaceLabels, plan.rooms, recovery.journeys,
      xs.length > 0 ? { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) } : undefined);
  }
  // CE QUE LE PLAN ÉCRIT ET QUI N'EST PAS UN MUR (voir terrace-works.ts) : les pièces prennent leur
  // nom, et — sur un niveau haut — les rives de terrasse deviennent des garde-corps, le mobilier vu
  // à travers un vide disparaît, le bassin et la pergola sont relevés. Une page raster a sa lecture.
  let works: PlanWorks | null = null;
  if (sourceKind !== "raster") {
    const metres = (entry: { x: number; y: number; width?: number; height?: number; text: string }) => ({ text: entry.text, x: entry.x * perPoint, y: entry.y * perPoint, width: (entry.width ?? 0) * perPoint, height: (entry.height ?? 0) * perPoint });
    const pageTexts = page.texts.map(metres);
    const tubLabels = pageTexts.filter((entry) => /^(jacuzzi|spa|bain [àa] remous)\b/i.test(entry.text.trim())).map((entry) => ({ text: entry.text.trim(), point: { x: entry.x + entry.width / 2, y: entry.y + entry.height / 2 } }));
    plan.rooms = nameRoomsFromLabels(plan.rooms, [...recovery.spaceLabels, ...tubLabels, ...voidLabels(pageTexts)]);
    if (/^level-roof/.test(input.levelId)) {
      const kept = new Set(withoutVoidOutlines(plan.walls, plan.rooms).map((wall) => wall.id));
      plan.walls = plan.walls.filter((wall) => kept.has(wall.id));
      plan.openings = plan.openings.filter((opening) => !opening.hostWallId || kept.has(opening.hostWallId));
    }
    // Un ÉTAGE seulement : au rez-de-chaussée une terrasse est au sol, et un plan de toiture montre
    // d'en haut les terrasses des niveaux inférieurs (« Vide sur terrasse ») — ce ne sont pas les siennes.
    if (/^level-[1-9]\d*$/.test(input.levelId)) {
      const strokes = page.segments.map((segment) => ({ ax: segment.ax * perPoint, ay: segment.ay * perPoint, bx: segment.bx * perPoint, by: segment.by * perPoint }));
      const edges = terraceEdges(plan.walls, plan.rooms);
      const kept = new Set(edges.walls.map((wall) => wall.id));
      plan.walls = edges.walls;
      plan.doors = plan.doors.filter((door) => !door.hostWallId || kept.has(door.hostWallId));
      plan.windows = plan.windows.filter((window) => !window.hostWallId || kept.has(window.hostWallId));
      plan.openings = plan.openings.filter((opening) => !opening.hostWallId || kept.has(opening.hostWallId));
      // Un bassin dessiné dans un vide est celui du niveau du dessous, vu d'en haut.
      const voids = plan.rooms.filter((room) => isVoidName(room.name) && (room.polygon?.length ?? 0) >= 3);
      const inVoid = (x: number, y: number) => voids.some((room) => { const xs = room.polygon!.map((point) => point.x), ys = room.polygon!.map((point) => point.y); return x > Math.min(...xs) && x < Math.max(...xs) && y > Math.min(...ys) && y < Math.max(...ys); });
      const tubs = readTubs(pageTexts, strokes).filter((tub) => !inVoid((tub.minX + tub.maxX) / 2, (tub.minY + tub.maxY) / 2));
      const beams = readPergolaBeams(pageTexts, strokes, perPoint);
      if (edges.guardrails.length + tubs.length + beams.length > 0) works = { guardrails: edges.guardrails, beams, tubs };
    }
  }
  plan.detectedElements.push(...unresolvedShort.map(w => ({id:`${w.id}:short-source`,type:'other' as const,name:'Tracé isolé court à interpréter',position:{x:(w.start.x+w.end.x)/2,y:(w.start.y+w.end.y)/2},confidence:.4,provenance:{source:'imported' as const,provider:sourceKind},metadata:{geometryStatus:'needs_confirmation',levelId:input.levelId,sourceId:w.id,reason:'Petit tracé détaché sans continuité de mur : annotation, mobilier ou poteau à préciser',sourceGeometry:JSON.stringify({start:w.start,end:w.end,thickness:w.thickness,unit:'m'})}})));
  if (contradiction) {
    plan.detectedElements.push({
      id: `${input.levelId}-scale-unresolved-p${input.pageNumber}`,
      type: "other",
      name: `Échelle à confirmer : le cartouche annonce 1/${contradiction.statedDenominator}, mais la planche ne mesurerait que ${contradiction.sheetSurfaceM2} m² alors que le plan porte « ${contradiction.printedSurfaceM2} m² ».`,
      position: { x: (page.width * perPoint) / 2, y: (page.height * perPoint) / 2 },
      confidence: 1,
      metadata: {
        status: "requires_user_resolution",
        kind: "page-scale",
        page: input.pageNumber,
        statedDenominator: contradiction.statedDenominator,
        minimumDenominator: contradiction.minimumDenominator,
        printedSurfaceM2: contradiction.printedSurfaceM2,
        sheetSurfaceM2: contradiction.sheetSurfaceM2,
        action: `Indiquer l'échelle réelle de cette planche (au moins 1/${contradiction.minimumDenominator}) : les dimensions lues sont provisoires tant qu'elle n'est pas confirmée.`,
      },
    });
  }
  if (unmeasuredPools.length > 0) {
    plan.detectedElements.push(...unmeasuredPools.map((candidate) => ({
      id: candidate.id,
      type: "other" as const,
      name: "Piscine construite d'après la région désignée — confirmer la profondeur",
      position: candidate.position,
      confidence: candidate.confidence,
      metadata: { status: "requires_user_resolution", page: input.pageNumber },
    })));
  }
  // LE SITE LU SUR LA PAGE RASTER : une piscine hachurée au plan est un élément de site. Le
  // recalage sur le bâtiment est ici l'IDENTITÉ — le bassin est dessiné dans le repère du plan qui
  // vient d'être lu ; l'assemblage des niveaux appliquera son propre décalage, comme à tout le reste.
  if (waterSite) {
    plan.site = {
      documentId: "",
      documentName: `page ${input.pageNumber}`,
      page: input.pageNumber,
      metresPerPoint: perPoint,
      scaleMatches: 0,
      nominalMetresPerPoint: null,
      nominalDeviation: null,
      registration: { offset: { x: 0, y: 0 }, matchRatio: 0, margin: 0, drawn: { width: page.width * perPoint, height: page.height * perPoint }, built: { width: geometry.extent.width, height: geometry.extent.height } },
      datumOffset: 0,
      pools: waterSite,
      surfaces: [],
      landscape: [],
      pergolas: [],
      refused: [],
    };
  }
  const roofTrace = sourceKind === 'raster' ? null : readPlanRoofTrace(page, perPoint, input.pageNumber);
  plan.pdfEvidence = { ...(roofTrace ? { roofTrace } : {}), ...(works ? { works } : {}), page: input.pageNumber, metresPerPoint: perPoint, segments: page.segments, geometry, marks,
    ...(rasterJoinery ? { rasterJoineryDecisions: rasterJoinery.decisions } : {}),
    // CE QUI A ÉTÉ ÉCARTÉ DE L'APPARIEMENT SE DIT. Une lecture qui retire 400 m de lignes d'axe
    // et 245 m de mobilier doit pouvoir le montrer : c'est la preuve de la décision, et c'est ce
    // qui permet de la contester. Les primitives ne sont pas recopiées — `segments` les porte.
    ...(classification ? { primitiveClassification: {
      primitives: classification.primitives.length,
      structuralSegments: classification.structural.length,
      excluded: classification.excluded,
      thicknessModes: classification.thicknessModes.slice(0, 8),
      requiresUserResolution: classification.requiresUserResolution,
    } } : {}) };
  // HABITABLE ? Une planche de TOITURE ne porte ni portes ni fenêtres : ses espaces sont des
  // terrasses. Le rôle de page LU par la compréhension décide — jamais le nom du projet.
  const findings = geometryFindings(plan, { levelId: input.levelId, habitable: understanding?.pageRole !== "plan_toiture" });
  // Missing joinery is an incompleteness question, not proof that measured walls are invalid.
  // Return the blocking finding intact so the review can add/confirm openings locally.
  if (!reliabilityOf(findings.filter(f => f.code !== "NO_OPENING")).trustworthy) {
    throw new VectorPlanError("IMPLAUSIBLE", findings.map((finding) => `${finding.message} (${finding.measured})`).join(" "), sourceKind);
  }

  return { sourceKind, plan, geometry, scale, scaleLabel: `1/${denominator}`, ...(contradiction ? { scaleContradiction: contradiction } : {}), findings, page: { width: page.width, height: page.height, number: input.pageNumber } };
}

/** Traduction en ProjectPlan. Les murs portent leur épaisseur MESURÉE (`thicknessStatus: "known"`).
 *  Leur HAUTEUR est celle que la planche IMPRIME quand elle l'imprime — beaucoup de plans notent
 *  « HSP 2.50 » dans les pièces — et, à défaut, la valeur de prévisualisation, marquée comme telle :
 *  un plan est une coupe horizontale et ne porte pas toujours sa hauteur. Les ouvertures restent des
 *  ouvertures GÉNÉRIQUES : ni porte, ni fenêtre, ni hauteur, ni allège — le repérage menuiserie les
 *  qualifiera. */
export const PREVIEW_WALL_HEIGHT_M = 2.5;

/** Une lecture d'ENCRE — page scannée ou plan image — ne porte ni plume ni couche : ses pièces se
 *  ferment par inondation et sa certitude n'est pas celle d'un trait vectoriel. */
const scannedProvider = (provider: string) => provider === "pdf-raster" || provider === "image-raster";

function toProjectPlan(geometry: VectorPlanGeometry, levelId: string, perPoint: number, page: { width: number; height: number }, stairs: ExtractedStair[] = [], provider = "pdf-vector", ceiling: PlateCeilingHeight | null = null, sills: SillMark[] = [], classifiedPrimitives = false): ProjectPlan {
  const provenance = { source: "imported" as const, provider };
  const claimed = new Set<SillMark>();
  return {
    schemaVersion: "1.0",
    ...(geometry.documentedSpaceGaps ? { documentedSpaceGaps: geometry.documentedSpaceGaps } : {}),
    ...(geometry.partitionSuggestions ? { partitionSuggestions: geometry.partitionSuggestions } : {}),

    unit: "m",
    dimensions: { width: geometry.extent.width, height: geometry.extent.height },
    coordinateSystem: {
      unit: "m",
      origin: { x: 0, y: 0 },
      axisX: { x: 1, y: 0 },
      axisY: { x: 0, y: 1 },
      positiveX: "right",
      positiveY: "down",
      documentOrientation: page.width >= page.height ? "landscape" : "portrait",
      sourceDimensions: { width: page.width, height: page.height },
      // La transformation RÉELLEMENT appliquée, conservée pour pouvoir superposer la géométrie au
      // dessin d'origine sans la recalculer (voir le viewer de contrôle 2D).
      imageToPlan: { scaleX: perPoint, scaleY: perPoint, offsetX: 0, offsetY: 0, rotationDegrees: 0 },
    },
    levels: [{ id: levelId, name: levelId, index: 0, elevationZ: 0, height: ceiling?.metres ?? PREVIEW_WALL_HEIGHT_M, heightStatus: ceiling ? "known" : "preview-default", unit: "m", provenance }],
    // LES PIÈCES D'UN PLAN SCANNÉ : le parcours de faces exact exige un graphe fermé, un scan
    // porte ses portes et ses baies comme des interruptions — l'inondation de grille les
    // rebouche et livre les espaces réellement fermés (voir enclosedRoomsFromWalls).
    //
    // ET CELLES D'UN PLAN VECTORIEL MESURÉ. Le parcours de faces attend des murs dont les
    // EXTRÉMITÉS coïncident : c'est vrai d'un export CAO, faux de murs mesurés sur l'encre, dont
    // chaque bande s'arrête là où le trait s'arrête. Mesuré sur un plan RDC réel : 65 murs
    // corrects, 187 m de maçonnerie, 20,3 × 12,1 m d'emprise — et ZÉRO pièce, donc aucun sol dans
    // le Studio. L'inondation de grille, elle, ne demande pas cette coïncidence.
    // On garde le parcours exact en premier : il est plus fidèle quand la topologie est propre, et
    // toutes les planches qui lisaient déjà leurs pièces continuent de les lire à l'identique. Le
    // repli ne sert que là où il n'y avait rien.
    // LA FERMETURE SUIT L'ÉTAT DE LA LECTURE, PAS L'ORIGINE DU DOCUMENT. Les rayons généreux de
    // SCAN_CLOSURE rebouchent les jours de plume d'une encre compressée ; ils coûtent en échange
    // 1,20 m sur la largeur de CHAQUE pièce, et effacent donc exactement les petites — salles
    // d'eau, W.C, dressings, dégagements. Une planche dont les primitives ont été CLASSÉES a déjà
    // été recousue en amont (fusion colinéaire au pas du scan, puis restauration des maçonneries
    // interrompues) : il n'y a plus de jour de 60 cm à ponter, et la fermeture serrée suffit.
    // Mesuré sur Villa Oasis classée : 6 pièces pour 128 m² avec les rayons de scan, 16 pièces
    // pour 270 m² avec les rayons serrés — contre 376 m² imprimés sur la planche.
    rooms: scannedProvider(provider)
      ? enclosedRoomsFromWalls(geometry.walls, levelId, "m", classifiedPrimitives ? VECTOR_CLOSURE : undefined)
      : exactOrFloodedRooms(geometry.walls, levelId),
    walls: geometry.walls.map((wall) => ({
      id: wall.id,
      start: wall.start,
      end: wall.end,
      thickness: wall.thickness,
      thicknessStatus: "known" as const,
      // La hauteur du mur est celle que la planche IMPRIME quand elle l'imprime (« HSP 2.50 ») ;
      // sinon, la hauteur d'aperçu, et le statut le dit.
      height: ceiling?.metres ?? PREVIEW_WALL_HEIGHT_M,
      heightStatus: (ceiling ? "known" : "preview-default") as "known" | "preview-default",
      baseElevationZ: 0,
      levelId,
      // Un mur lu sur l'ENCRE d'un scan est mesuré, mais l'encre ne porte ni plume ni couche : la
      // certitude affichée n'est pas celle d'un trait vectoriel, et le panneau ne doit pas la
      // présenter comme telle.
      confidence: scannedProvider(provider) ? 0.85 : 1,
      // LE MOTIF SURVIT AU MUR. Une cloison récupérée porte la raison qui l'a fait retenir
      // (raccordement au gros œuvre, séparation d'espaces nommés, épaisseur de cloison) ; sans ce
      // report, seule la forme de son identifiant permettait encore de la reconnaître dans le plan
      // enregistré, et la raison était perdue à la première sauvegarde.
      ...(wall.recoveryReasons && wall.recoveryReasons.length > 0 ? { recoveryReasons: wall.recoveryReasons } : {}),
      provenance,
    })),
    doors: [],
    windows: [],
    openings: geometry.openings.map((opening) => {
      const sill = nearestSill(opening.position, sills, claimed);
      return {
        id: opening.id,
        type: "opening" as const,
        hostWallId: opening.hostWallId,
        levelId,
        position: opening.position,
        positionStatus: "known" as const,
        positionOnWall: opening.positionOnWall,
        width: opening.width,
        // L'ALLÈGE EST LUE, PAS SUPPOSÉE : « All 0.90 » écrit à côté de cette baie dit où elle
        // commence. Les cotes largeur × hauteur et les arcs sont lus par applyDimensionedJoinery ;
        // le linteau de façade complète seulement les hauteurs que le plan ne fournit pas.
        ...(sill ? { elevationZ: sill.sill } : {}),
        confidence: scannedProvider(provider) ? 0.85 : 1,
        provenance,
      };
    }),
    // L'ESCALIER SORT D'ICI SANS AUCUNE ALTITUDE : le plan donne l'emprise, l'emmarchement, le
    // giron et les 25 marches numérotées, jamais la hauteur d'une marche. Elle est ajoutée par
    // resolveStairs (architecture/stairs.ts) une fois les niveaux empilés, et marquée « déduite ».
    stairs: stairs.map((stair) => ({
      id: stair.id,
      levelId,
      name: stair.name,
      position: stair.centre,
      dimensions: { width: Math.round((stair.bounds.maxX - stair.bounds.minX) * 1000) / 1000, height: Math.round((stair.bounds.maxY - stair.bounds.minY) * 1000) / 1000 },
      footprint: stair.footprint,
      width: stair.width,
      widthStatus: "measured" as const,
      ...(stair.printedWidth !== undefined ? { printedWidth: stair.printedWidth } : {}),
      tread: stair.tread,
      treadStatus: "measured" as const,
      flights: stair.flights,
      landings: stair.landings,
      steps: stair.treads.map((tread, index) => ({
        index: index + 1,
        kind: tread.kind,
        polygon: tread.polygon,
        treadElevationZ: 0,
        ...(tread.printedNumber !== undefined ? { printedNumber: tread.printedNumber } : {}),
      })),
      stepCount: stair.treads.length,
      // Le nombre de CONTREMARCHES est compté sur le dessin — un nez de marche, une contremarche.
      // Il doit valoir une de plus que le nombre de marches : la dernière dépose sur le plancher
      // d'arrivée. Si le compte ne tombe pas juste, on le dit plutôt que de l'arrondir.
      riserCount: stair.nosings,
      ascent: stair.ascent,
      incomplete: stair.warnings.length > 0 || stair.nosings !== stair.treads.length + 1,
      warnings: [
        ...stair.warnings,
        ...(stair.nosings !== stair.treads.length + 1
          ? [`Nombre exact de marches à confirmer : ${stair.treads.length} marche(s) construite(s) pour ${stair.nosings} nez de marche comptés.`]
          : []),
      ],
      confidence: stair.warnings.length === 0 && stair.nosings === stair.treads.length + 1 ? 1 : 0.6,
      provenance,
    })),
    // Les TRAVÉES DE FAÇADE sortent d'ici SANS hauteur : elles sont encore des candidates. Leur
    // cinquième preuve — la fiche du repérage — est vérifiée par confirmFacadeSpans, et c'est elle
    // qui apporte la hauteur. Sans hauteur, rien ne peut être dessiné : aucun vitrage n'apparaîtra
    // donc jamais sans sa fiche, quel que soit le chemin par lequel ce plan arrive à la scène.
    facadeSpans: geometry.facadeSpans.map((span) => ({
      id: span.id,
      levelId,
      start: span.start,
      end: span.end,
      thickness: span.thickness,
      reference: span.reference,
      printedWidth: span.printedWidth,
      confidence: 0.5,
      provenance,
    })),
    detectedElements: [],
    // La CONFIANCE D'EXTRACTION d'une page scannée : l'encre est mesurée, mais sans plume ni
    // couche vectorielle — jamais présentée comme la certitude d'un dossier vectoriel.
    confidence: scannedProvider(provider) ? 0.8 : 1,
    provenance,
  };
}
