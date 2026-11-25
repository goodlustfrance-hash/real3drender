// LECTURE D'UNE PAGE DU DOSSIER POUR L'ENRICHISSEMENT (ticket « MENUISERIES + FAÇADES + COUPES +
// HSP »).
//
// Une seule ouverture du PDF par page, et tout ce que cette page peut apporter en ressort : le
// repérage menuiserie s'il y en a un, les altitudes d'une façade ou d'une coupe, les hauteurs sous
// plafond d'un plan de faux plafond, les repères écrits sur un plan de maçonnerie.
//
// C'est le RÔLE DÉJÀ ÉTABLI de la page qui décide de ce qu'on lui demande (`pageType`, décidé une
// fois pour toutes par la classification — le ticket interdit de reclasser les PDF). Une page ne se
// voit jamais demander ce qu'elle ne porte pas : une façade n'a pas de repérage à lire, un repérage
// n'a pas d'altitude à donner.
import { detectArchitecturalMentions, type ArchitecturalEvidence } from "./completeness.ts";
import { extractPdfVectorPage, type PdfVectorPage } from "../plan-import/pdf-vector-extract.ts";
import { extractPdfRasterPage, ocrRasterZone } from "../plan-import/pdf-raster-extract.ts";
import { buildVectorGeometry, metresPerPoint, parseScaleLabel } from "../plan-import/pdf-vector-walls.ts";
import type { PdfPageType } from "../projects/pdf-page-classification.ts";
import { readAltitudeMarks, readCeilingHeights, readVoidLabels, type AltitudeMark, type CeilingHeightMark } from "./document-marks.ts";
import { readMenuiserieSchedule, type MenuiserieScheduleReading } from "./menuiserie-schedule.ts";
import { readPlanMarks, type PlanMark } from "./joinery-matching.ts";
import { readFlatRoofLines, type FlatRoofLine } from './traced-roofs.ts';

export interface PageEnrichmentRead {
  flatRoofLines?: FlatRoofLine[];
  architecturalEvidence?: ArchitecturalEvidence[];
  /** Repères d'altitude d'une façade ou d'une coupe. */
  altitudes: AltitudeMark[];
  /** Hauteurs sous plafond, POSITIONS DÉJÀ EN MÈTRES quand la page porte son échelle. */
  ceilings: CeilingHeightMark[];
  /** Repères menuiserie écrits sur un plan, positions en mètres. */
  planMarks: PlanMark[];
  schedule: MenuiserieScheduleReading | null;
  /** Vides annoncés en toutes lettres (« Vide sur RDC »), avec le niveau qu'ils TRAVERSENT. */
  voids: Array<{ text: string; level: string | null }>;
  /** Échelle réellement lue dans le cartouche de CETTE page. `null` = illisible, et alors aucune
   *  position n'est convertie : mieux vaut pas de position qu'une position à la mauvaise échelle. */
  metresPerPoint: number | null;
  /** Emprise des murs de CETTE page, en mètres. Un plan de faux plafond est une planche séparée :
   *  son origine n'est pas celle du plan de maçonnerie, et une hauteur sous plafond posée telle
   *  quelle atterrirait à plusieurs mètres de la pièce qu'elle décrit. Cette emprise permet de
   *  recaler les deux dessins l'un sur l'autre — le même recalage que celui déjà appliqué entre
   *  deux niveaux (voir multi-level-plan.ts). */
  wallBounds: { minX: number; minY: number; maxX: number; maxY: number } | null;
}

const EMPTY: PageEnrichmentRead = { altitudes: [], ceilings: [], planMarks: [], schedule: null, voids: [], metresPerPoint: null, wallBounds: null };

/** La bande verticale d'un repérage scanné : de la première à la dernière rangée qui se désigne
 *  comme une fiche (mot « REF » ou repère collé « A10 »). `null` quand la page n'en porte aucune
 *  — on ne zoome pas sur une page qui n'a rien dit, ni sur une page vectorielle dont le texte n'a
 *  pas de boîte (son repérage se lit déjà exactement). */
function scheduleZoneOf(texts: Array<{ text: string; bounds?: { y0: number; y1: number } }>): { y0: number; y1: number } | null {
  const rows = texts.filter((item): item is { text: string; bounds: { y0: number; y1: number } } =>
    item.bounds !== undefined && (/^ref\b|:$/i.test(item.text.trim()) || /^([A-Z])\d{1,2}$/.test(item.text.trim())));
  if (rows.length < 2) return null;
  return { y0: Math.max(0, Math.min(...rows.map((row) => row.bounds.y0)) - 8), y1: Math.max(...rows.map((row) => row.bounds.y1)) + 8 };
}

const FACADE_OR_SECTION = new Set<PdfPageType>(["facade_front", "facade_rear", "facade_left", "facade_right", "section"]);
const FLOOR_PLAN = new Set<PdfPageType>(["plan_maconnerie", "plan_architectural"]);
/** Un repérage ALUMINIUM décrit les mêmes ouvrages qu'un repérage menuiserie (références,
 *  descriptions, dimensions) : il est lu comme lui. */
const SCHEDULE = new Set<PdfPageType>(["menuiserie_schedule", "menuiserie_aluminium"]);

export async function readPageEnrichment(input: {
  bytes: ArrayBuffer;
  pageNumber: number;
  documentId: string;
  documentName: string;
  pageType?: PdfPageType;
}): Promise<PageEnrichmentRead> {
  const role = input.pageType;
  if (!role) return EMPTY;
  // Les pages de DÉTAIL ne portent ni repérage ni altitude à leur place — mais leurs MENTIONS
  // (« DÉTAIL PISCINE », « GARDE-CORPS ») sont des preuves documentaires qui doivent ENRICHIR le
  // projet au lieu de rester des annotations inutilisées (moteur générique PDF → 3D).
  const wanted = FACADE_OR_SECTION.has(role) || FLOOR_PLAN.has(role) || SCHEDULE.has(role) || role === "plan_faux_plafond" || role === "structural_detail";
  if (!wanted) return EMPTY;

  // UNE PAGE RASTER NE PORTE AUCUN TEXTE VECTORIEL — mais son texte est imprimé dans l'image : l'OCR
  // local le relit, avec ses positions, dans le même repère que les traits (moteur générique PDF →
  // 3D : un dossier scanné est enrichi comme un dossier vectoriel, par les mêmes lecteurs).
  let page: PdfVectorPage = await extractPdfVectorPage(input.bytes, input.pageNumber);
  if (page.texts.length === 0) page = await extractPdfRasterPage(input.bytes, input.pageNumber);
  const empty = { ...EMPTY, architecturalEvidence: detectArchitecturalMentions(page.texts, input.documentId, input.pageNumber) };
  const denominator = parseScaleLabel(page.texts.map((entry) => entry.text).join(" "));
  const perPoint = denominator ? metresPerPoint(denominator) : null;
  const meta = { documentId: input.documentId, documentName: input.documentName, page: input.pageNumber };

  if (FACADE_OR_SECTION.has(role)) {
    return { ...empty, metresPerPoint: perPoint, altitudes: readAltitudeMarks({ texts: page.texts, ...meta }),
      ...(perPoint ? { flatRoofLines: readFlatRoofLines(page, perPoint, input.documentId, input.pageNumber) } : {}) };
  }
  if (SCHEDULE.has(role)) {
    const segments = page.segments;
    let texts = page.texts;
    // UNE PLANCHE SCANNÉE SE RELIT DEUX FOIS. La première passe couvre la page entière à l'échelle
    // de rendu ; les petits chiffres du tableau y restent illisibles. Si des rangées y sont
    // illisibles, la BANDE du tableau est relue seule et grossie (ocrRasterZone) : les mots des deux
    // passes se FUSIONNENT dans le même repère — une valeur lue par l'une complète l'autre, aucune
    // ne remplace une lecture plus sûre.
    let schedule = readMenuiserieSchedule({ segments, texts, ...meta });
    if (schedule && (schedule.unreadable.length > 0 || schedule.items.some(item => item.height === 0))) {
      const zone = scheduleZoneOf(texts);
      if (zone) {
        const zoomed = await ocrRasterZone(input.bytes, input.pageNumber, zone.y0, zone.y1, { tableRules: true }).catch(() => []);
        if (zoomed.length > 0) {
          // Les mots des deux passes se FUSIONNENT dans le même repère : chaque rognage d'un scan
          // dégrade se lit différemment par le moteur, et ce que l'un rate, l'autre le garde —
          // aucune lecture ne remplace une autre (mesuré : la fusion lit 6 fiches sur 9 là où chaque
          // passe seule en lit 5). Les doublons d'une même valeur dans une même colonne ne comptent
          // qu'une fois (dédupliqués dans le lecteur de rangées).
          texts = [...texts, ...zoomed];
          schedule = readMenuiserieSchedule({ segments, texts, ...meta });
        }
      }
    }
    return { ...empty, metresPerPoint: perPoint, schedule };
  }
  if (role === "plan_faux_plafond") {
    const ceilings = readCeilingHeights({ texts: page.texts, ...meta });
    // Les positions ne sont converties que si l'échelle de la page a été LUE. Sans elle, les
    // hauteurs restent exploitables (ce sont des cotes écrites) mais leur emplacement ne l'est pas.
    if (perPoint === null) return { ...empty, ceilings: ceilings.map((mark) => ({ ...mark, x: Number.NaN, y: Number.NaN })), voids: readVoidLabels(page.texts) };
    const geometry = buildVectorGeometry(page.segments, perPoint, "ceiling-plan");
    return {
      ...empty,
      metresPerPoint: perPoint,
      voids: readVoidLabels(page.texts),
      ceilings: ceilings.map((mark) => ({ ...mark, x: mark.x * perPoint, y: mark.y * perPoint })),
      wallBounds: geometry ? boundsOf(geometry.walls) : null,
    };
  }
  return { ...empty, metresPerPoint: perPoint, voids: readVoidLabels(page.texts), planMarks: perPoint === null ? [] : readPlanMarks(page.texts, perPoint) };
}


/** Emprise des murs mesurés, en mètres. `null` quand la page n'en porte aucun : on ne recale alors
 *  rien plutôt que de recaler sur du vide. */
function boundsOf(walls: Array<{ start: { x: number; y: number }; end: { x: number; y: number } }>): PageEnrichmentRead["wallBounds"] {
  if (walls.length === 0) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const wall of walls) {
    for (const point of [wall.start, wall.end]) {
      minX = Math.min(minX, point.x); minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x); maxY = Math.max(maxY, point.y);
    }
  }
  return { minX, minY, maxX, maxY };
}
