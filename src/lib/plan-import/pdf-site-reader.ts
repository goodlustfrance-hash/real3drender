// Lecture d'une page « plan de masse / aménagement » et fabrication du SitePlan.
//
// Ce fichier est le seul à toucher au PDF ; toute la géométrie vit dans pdf-site-plan.ts, qui est
// pur et testable sans fichier. Aucun appel payant : la page est vectorielle, ses traits sont
// mesurables, et un modèle de vision n'y apporterait rien qu'une approximation.
import type { Coordinate, SiteBoundaryOpening, SiteBoundaryWall, SiteLandscapeZone, SiteParcel, SitePergola, SitePlan, SitePool, SiteSurface, SiteSurfaceKind } from "../../types";
import { extractPdfVectorPage } from "./pdf-vector-extract.ts";
import { metresPerPoint as metresPerPointOf, parseScaleLabel } from "./pdf-vector-walls.ts";
import {
  calibrateSiteScale, deckBands, enclosingBoxes, greenClusters, hatchCluster, looksLikeTree, boundaryRuns, masonryOutline, parcelOutline, registerOnBuilding,
  type SiteSegment, type SiteTextItem,
} from "./pdf-site-plan.ts";

/** Couleur de la végétation sur cette planche. Une couleur DÉDIÉE est une preuve : le dessinateur a
 *  mis les plantations sur leur propre calque, on ne devine pas ce qui est vert. */
const GREEN = "#58ba48";
/** Le platelage de terrasse est tracé au trait fin ; la maçonnerie et les contours d'aménagement
 *  sont plus épais. */
const DECK_MAX_WIDTH_PT = 0.2;
/** Une surface d'aménagement plausible : en dessous c'est un détail de cotation, au-dessus c'est la
 *  parcelle entière. */
const MIN_SURFACE_M2 = 2;
/** Épaisseur retenue quand la clôture n'est pas tracée en double ligne : celle d'un mur d'agglo
 *  courant. Elle n'est utilisée QUE pour poser un volume, jamais présentée comme mesurée. */
const DEFAULT_BOUNDARY_M = 0.2;
/** Hauteur d'APERÇU d'une clôture dont le dossier ne dit rien. Provisoire, et signalée comme telle
 *  partout où elle est affichée (voir SiteBoundaryWall.heightStatus). */
const PREVIEW_BOUNDARY_HEIGHT_M = 2;
/** Écart admis entre une cote imprimée et la largeur mesurée d'une interruption. */
const COTE_MATCH_M = 0.06;
/** Une cote est écrite À CÔTÉ de ce qu'elle mesure. */
const COTE_REACH_M = 2;
/** Ce qui, dans un dossier, nomme une clôture. Sur cette planche : rien. */
const BOUNDARY_LABEL = /cl[oô]ture|enceinte|mur\s+de\s+cl/i;
const MAX_SURFACE_M2 = 900;
/** Un bassin : entre une baignoire et un bassin olympique. */
const MIN_POOL_M2 = 4;
const MAX_POOL_M2 = 400;

const POOL_LABEL = /^piscine$/i;
/** « L.T piscine + bâche a eau » parle du local technique, pas du bassin : ce n'est pas une piscine. */
const POOL_EXCLUDE = /l\.?\s*t|local|technique|b[âa]che/i;
const TERRACE_LABEL = /^terrasse$/i;
const PERGOLA_LABEL = /pergola/i;
const PARKING_LABEL = /^parking$/i;
const DEPTH_MARK = /^[-−]\s*(\d{1,3})\s*cm$/i;
const LEVEL_MARK = /^\+\s*(\d{1,3})\s*cm$|^\+(\d)[.,](\d{1,2})\s*m$/i;

const round = (value: number): number => Math.round(value * 1000) / 1000;

interface Box { x0: number; y0: number; x1: number; y1: number }
const areaOf = (box: Box, metres: number) => (box.x1 - box.x0) * (box.y1 - box.y0) * metres * metres;

export interface SiteReadInput {
  bytes: ArrayBuffer;
  pageNumber: number;
  documentId: string;
  documentName: string;
  /** Les murs du RDC DÉJÀ reconstruits, en mètres. Ce module ne les modifie jamais : ils sont la
   *  règle qui mesure la page et le repère qui la pose. */
  buildingWalls: Array<{ ax: number; ay: number; bx: number; by: number }>;
  /** Format de la page, en points. Sert à reconnaître le CADRE DE PAGE, qui est tracé aussi net
   *  qu'une limite de parcelle. À défaut, l'emprise de tous les traits en tient lieu — le cadre
   *  étant précisément tracé au bord de la feuille. */
  pageSize?: { width: number; height: number };
}

export type SiteReadResult = { ok: true; site: SitePlan } | { ok: false; reason: string };

/** Extraction du PDF, puis lecture. Séparé de buildSitePlan pour que TOUTE la décision reste
 *  testable sans fichier — la même règle que pour pdf-vector-walls.ts. */
export async function readSitePlanPage(input: SiteReadInput): Promise<SiteReadResult> {
  const page = await extractPdfVectorPage(input.bytes, input.pageNumber);
  return buildSitePlan({ ...input, segments: page.segments, texts: page.texts, pageSize: { width: page.width, height: page.height } });
}

export function buildSitePlan(input: Omit<SiteReadInput, "bytes"> & { segments: SiteSegment[]; texts: SiteTextItem[] }): SiteReadResult {
  const { segments, texts } = input;
  if (segments.length < 400) return { ok: false, reason: `Page essentiellement raster (${segments.length} traits) : un plan de masse doit être vectoriel pour être mesuré.` };

  // --- 1. L'échelle réelle -------------------------------------------------------------------
  const denominator = parseScaleLabel(texts.map((t) => t.text).join(" "));
  const nominal = denominator ? metresPerPointOf(denominator) : null;
  const scale = calibrateSiteScale(segments, texts, nominal);
  if (!scale) return { ok: false, reason: "Impossible de mesurer l'échelle de cette page : trop peu de cotes imprimées appariables à un trait tracé." };
  const M = scale.metresPerPoint;

  // --- 2. Le recalage sur le bâtiment ---------------------------------------------------------
  // L'emprise du bâtiment déjà reconstruit sert à RECONNAÎTRE son contour sur la planche, parmi le
  // cadre de page et le cartouche qui sont tracés aussi épais que lui.
  let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
  for (const wall of input.buildingWalls) {
    bx0 = Math.min(bx0, wall.ax, wall.bx); bx1 = Math.max(bx1, wall.ax, wall.bx);
    by0 = Math.min(by0, wall.ay, wall.by); by1 = Math.max(by1, wall.ay, wall.by);
  }
  const target = input.buildingWalls.length > 0 ? { width: bx1 - bx0, height: by1 - by0 } : undefined;
  const outline = masonryOutline(segments, M, target);
  const registration = registerOnBuilding(outline, input.buildingWalls);
  if ("refused" in registration) return { ok: false, reason: registration.refused };
  const place = (x: number, y: number): Coordinate => ({ x: round(x * M + registration.offset.x), y: round(y * M + registration.offset.y) });
  const rect = (box: Box): Coordinate[] => [place(box.x0, box.y0), place(box.x1, box.y0), place(box.x1, box.y1), place(box.x0, box.y1)];

  // --- 3. Le NIVEAU FINI de la villa, écrit sur la page ---------------------------------------
  // Les altitudes du plan de masse sont comptées depuis le terrain ; celles du bâtiment depuis son
  // plancher. Sans ce décalage, une terrasse « +0.10m » se poserait 10 cm AU-DESSUS du sol du
  // salon au lieu de 10 cm en dessous. Le repère est écrit à l'intérieur du contour maçonné.
  const inOutline = (t: SiteTextItem) => {
    const xs = outline.flatMap((s) => [s.ax, s.bx]), ys = outline.flatMap((s) => [s.ay, s.by]);
    return t.x * M >= Math.min(...xs) && t.x * M <= Math.max(...xs) && t.y * M >= Math.min(...ys) && t.y * M <= Math.max(...ys);
  };
  const levelMarks = texts.flatMap((t) => {
    const match = LEVEL_MARK.exec(t.text.trim());
    if (!match) return [];
    const metres = match[1] !== undefined ? Number(match[1]) / 100 : Number(`${match[2]}.${match[3]}`);
    return [{ metres, text: t }];
  });
  const datumOffset = levelMarks.filter((m) => inOutline(m.text)).sort((a, b) => b.metres - a.metres)[0]?.metres ?? 0;
  /** Une altitude imprimée sur le plan de masse, ramenée au plancher fini de la villa. */
  const relative = (printed: number) => round(printed - datumOffset);

  const refused: SitePlan["refused"] = [];
  const pools: SitePool[] = [];
  const surfaces: SiteSurface[] = [];
  const landscape: SiteLandscapeZone[] = [];
  const pergolas: SitePergola[] = [];

  // --- 4. LA PISCINE ---------------------------------------------------------------------------
  const thin = segments.filter((s) => s.width <= DECK_MAX_WIDTH_PT && s.colour !== GREEN);
  // Les contours d'aménagement ne sont PAS sur une seule épaisseur : le bord haut de la plage de
  // piscine est tracé aussi épais que la maçonnerie. On cherche donc les boîtes dans tout le
  // dessin, et c'est la couverture des côtés — pas l'épaisseur du trait — qui fait la preuve.
  const drawn = segments.filter((s) => s.colour !== GREEN);
  const asPoints = (squareMetres: number) => squareMetres / (M * M);
  // Les cotes imprimées à moins de 12 m du repère : c'est ce qui départage le contour du bassin de
  // la hachure qui le remplit. Même exigence que pour les baies de façade — une longueur mesurée ne
  // vaut que confirmée par un nombre écrit sur le plan.
  const printedNear = (x: number, y: number, reach = 12) => texts
    .filter((t) => /^\d{1,2}[.,]\d{2}$/.test(t.text.trim()) && Math.hypot((t.x - x) * M, (t.y - y) * M) <= reach)
    .map((t) => Number(t.text.replace(",", ".")));
  const confirmedBy = (values: number[], metres: number) => values.some((v) => Math.abs(v - metres) <= 0.06);

  for (const label of texts.filter((t) => POOL_LABEL.test(t.text.trim()) && !POOL_EXCLUDE.test(t.text))) {
    const cotes = printedNear(label.x, label.y);
    const boxes = enclosingBoxes(drawn, label.x, label.y, {
      minArea: asPoints(MIN_POOL_M2), minSide: 1 / M,
      // Seuls les écartements RÉELLEMENT cotés à côté du bassin sont examinés.
      sideLengths: cotes.map((value) => value / M),
    });
    // Contours dont les DEUX dimensions sont cotées sur le dessin.
    const confirmed = boxes.filter((box) => {
      const area = areaOf(box, M);
      if (area < MIN_POOL_M2 || area > MAX_POOL_M2) return false;
      return confirmedBy(cotes, (box.x1 - box.x0) * M) && confirmedBy(cotes, (box.y1 - box.y0) * M);
    });
    // LES COTES DE PROFONDEUR TRANCHENT. Un bassin porte des lignes intérieures — marches, ligne
    // d'eau — qui forment elles aussi des contours cotés, et la parcelle qui l'entoure en forme un
    // plus grand : ni le plus petit ni le plus grand ne sont le bassin. Le bassin est le plus petit
    // contour coté qui contienne TOUTES les profondeurs écrites (« -30cm » … « -160cm »), puisque
    // ces cotes décrivent son fond et rien d'autre.
    const inLargest = confirmed[confirmed.length - 1];
    const marksAround = inLargest
      ? texts.filter((t) => DEPTH_MARK.test(t.text.trim()) && t.x >= inLargest.x0 && t.x <= inLargest.x1 && t.y >= inLargest.y0 && t.y <= inLargest.y1)
      : [];
    const holdsAllMarks = (box: { x0: number; y0: number; x1: number; y1: number }) =>
      marksAround.every((t) => t.x >= box.x0 && t.x <= box.x1 && t.y >= box.y0 && t.y <= box.y1);
    const basin = marksAround.length > 0 ? confirmed.find(holdsAllMarks) : confirmed[0];
    if (!basin) {
      refused.push({ label: label.text, reason: boxes.length === 0
        ? "Aucun contour fermé autour de ce repère : le bassin n'est pas délimité sur le dessin."
        : "Aucun des contours fermés autour de ce repère n'a ses deux dimensions confirmées par une cote imprimée : le bassin ne serait qu'une supposition." });
      continue;
    }
    const area = areaOf(basin, M);
    // Les profondeurs sont ÉCRITES dans le bassin (« -160cm »). Sans elles, aucune profondeur n'est
    // affirmée : le ticket interdit d'en inventer une comme certaine.
    const depthMarks = texts
      .filter((t) => t.x >= basin.x0 && t.x <= basin.x1 && t.y >= basin.y0 && t.y <= basin.y1)
      .flatMap((t) => { const m = DEPTH_MARK.exec(t.text.trim()); return m ? [Number(m[1]) / 100] : []; })
      .sort((a, b) => a - b);
    const width = round(Math.abs(basin.x1 - basin.x0) * M);
    const length = round(Math.abs(basin.y1 - basin.y0) * M);
    pools.push({
      id: `site-pool-${pools.length}`,
      polygon: rect(basin),
      length: Math.max(width, length),
      width: Math.min(width, length),
      depth: depthMarks.length > 0 ? depthMarks[depthMarks.length - 1] : null,
      depthStatus: depthMarks.length > 0 ? "measured" : "undocumented",
      depthMarks,
      waterElevationZ: relative(0),
      label: label.text.trim(),
      confidence: depthMarks.length > 0 ? 0.9 : 0.75,
    });
    // La plage : le contour d'aménagement qui entoure le bassin. Le bassin y est un TROU, jamais
    // une dalle posée par-dessus l'eau.
    // La plage entoure le bassin : la plus petite boîte strictement plus grande, dont au moins une
    // dimension est elle aussi cotée sur le dessin.
    // Une plage entoure le bassin de part et d'autre, sans devenir la parcelle : on retient la plus
    // grande de celles qui restent à portée du bassin (au plus deux fois sa surface).
    // La plage : le plus petit contour coté qui entoure le bassin des deux côtés. Sa longueur n'est
    // cotée nulle part sur cette planche (seule sa largeur l'est : « 0.65 + 3.87 + 0.65 »), une
    // seule dimension confirmée suffit donc — mais elle doit entourer le bassin, pas le prolonger.
    const deck = boxes.find((box) => box.x0 < basin.x0 && box.x1 > basin.x1 && box.y0 <= basin.y0 && box.y1 >= basin.y1
      && areaOf(box, M) <= area * 2.2
      && (confirmedBy(cotes, (box.x1 - box.x0) * M) || confirmedBy(cotes, (box.y1 - box.y0) * M)));
    if (deck) {
      surfaces.push({
        id: `site-surface-${surfaces.length}`,
        kind: "pool_deck",
        polygon: rect(deck),
        holes: [rect(basin)],
        elevationZ: relative(0),
        label: "Plage de piscine",
        confidence: 0.85,
      });
    }
  }

  // --- 5. LES TERRASSES ------------------------------------------------------------------------
  // Une bande de platelage n'est une terrasse que si le dessin l'appelle ainsi. Une bande anonyme
  // reste refusée : ce serait une hachure prise pour un sol.
  const terraceLabels = texts.filter((t) => TERRACE_LABEL.test(t.text.trim()));
  const usedLabels = new Set<SiteTextItem>();
  for (const band of deckBands(thin, M, drawn)) {
    const box: Box = { x0: band.x0, y0: band.y0, x1: band.x1, y1: band.y1 };
    const inside = terraceLabels.filter((t) => t.x >= box.x0 - 12 && t.x <= box.x1 + 12 && t.y >= box.y0 - 14 && t.y <= box.y1 + 14);
    const area = areaOf(box, M);
    if (inside.length === 0) { refused.push({ label: `Bande de platelage ${(box.x1 - box.x0) * M >= 1 ? `${((box.x1 - box.x0) * M).toFixed(2)} m` : ""}`.trim(), reason: "Aucun repère « Terrasse » dans cette bande : elle n'est pas nommée sur le dessin." }); continue; }
    if (area < MIN_SURFACE_M2 || area > MAX_SURFACE_M2) { refused.push({ label: "Terrasse", reason: `Bande de ${area.toFixed(0)} m² : hors de ce qu'une terrasse peut être.` }); continue; }
    for (const label of inside) usedLabels.add(label);
    // L'altitude est écrite juste sous le mot : « Terrasse » / « +0.10m ».
    const printed = levelMarks
      .filter((m) => m.text.x >= box.x0 - 12 && m.text.x <= box.x1 + 12 && m.text.y >= box.y0 - 14 && m.text.y <= box.y1 + 14)
      .sort((a, b) => a.metres - b.metres)[0]?.metres ?? 0;
    surfaces.push({
      id: `site-surface-${surfaces.length}`,
      kind: "terrace",
      polygon: band.polygon?.map(p=>place(p.x,p.y)) ?? rect(box),
      elevationZ: relative(printed),
      label: "Terrasse",
      confidence: 0.85,
    });
  }

  // --- 6. LE PARKING ---------------------------------------------------------------------------
  for (const label of texts.filter((t) => PARKING_LABEL.test(t.text.trim()))) {
    // Une aire de stationnement est REMPLIE d'un croisillon, pas seulement bordée : c'est la
    // hachure qui en donne l'emprise, et les voitures dessinées dedans ne peuvent pas la usurper.
    const box = hatchCluster(segments.filter((s) => s.colour !== GREEN), label.x, label.y, M, { minAngle: 25, maxAngle: 65 })
      ?? enclosingBoxes(drawn, label.x, label.y, { minArea: asPoints(MIN_SURFACE_M2), minSide: 1 / M })[0];
    if (!box) { refused.push({ label: label.text, reason: "Aucune emprise fermée ni hachurée autour de ce repère." }); continue; }
    const area = areaOf(box, M);
    if (area < MIN_SURFACE_M2 || area > MAX_SURFACE_M2) { refused.push({ label: label.text, reason: `Contour de ${area.toFixed(0)} m² : hors de ce qu'une aire de stationnement peut être.` }); continue; }
    surfaces.push({ id: `site-surface-${surfaces.length}`, kind: "parking" as SiteSurfaceKind, polygon: rect(box), elevationZ: relative(0), label: label.text.trim(), confidence: 0.8 });
  }

  // --- 7. LA PERGOLA ---------------------------------------------------------------------------
  // Le ticket est explicite : ne pas en inventer une là où il n'y a qu'une zone plantée. Sur cette
  // planche, le mot n'apparaît nulle part — il n'y a donc pas de pergola, et c'est dit.
  for (const label of texts.filter((t) => PERGOLA_LABEL.test(t.text))) {
    const box = enclosingBoxes(drawn, label.x, label.y, { minArea: asPoints(MIN_SURFACE_M2), minSide: 1 / M })[0];
    if (!box) { refused.push({ label: label.text.trim(), reason: "Repère « pergola » présent mais aucun contour fermé autour : rien à construire." }); continue; }
    pergolas.push({ id: `site-pergola-${pergolas.length}`, polygon: rect(box), height: null, label: label.text.trim(), confidence: 0.7 });
  }

  // --- 8. LES PLANTATIONS ----------------------------------------------------------------------
  for (const cluster of greenClusters(segments, M, GREEN)) {
    const box: Box = { x0: cluster.x0, y0: cluster.y0, x1: cluster.x1, y1: cluster.y1 };
    const tree = looksLikeTree(cluster, M);
    landscape.push({
      id: `site-green-${landscape.length}`,
      kind: tree ? "tree" : "planting",
      polygon: rect(box),
      position: place((box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2),
      spread: round(Math.max(box.x1 - box.x0, box.y1 - box.y0) * M),
      confidence: tree ? 0.8 : 0.7,
    });
  }

  // --- 9. CE QUE LE DESSIN DIT NE PAS SAVOIR ---------------------------------------------------
  const undetermined = texts.filter((t) => /à\s*d[ée]terminer/i.test(t.text));
  if (undetermined.length > 0) {
    const subject = texts.find((t) => POOL_EXCLUDE.test(t.text) && /piscine/i.test(t.text));
    refused.push({
      label: subject ? subject.text.trim() : "Ouvrage annoté « à déterminer »",
      reason: "Le plan écrit lui-même que ses dimensions restent à déterminer par le BET : rien n'est construit à sa place.",
    });
  }

  // --- 8. LA PARCELLE : le terrain sur lequel tout repose -------------------------------------
  // Elle est cherchée EN DERNIER, parce que c'est le contour maçonné recalé qui permet de la
  // reconnaître : la parcelle est la plus petite enceinte dessinée qui enferme le bâtiment avec du
  // jeu. Sans enceinte tracée, il n'y a pas de terrain — et surtout pas un rectangle fabriqué.
  const outlineXs = outline.flatMap((s) => [s.ax, s.bx]), outlineYs = outline.flatMap((s) => [s.ay, s.by]);
  const box = { x0: Math.min(...outlineXs), y0: Math.min(...outlineYs), x1: Math.max(...outlineXs), y1: Math.max(...outlineYs) };
  const pageMetres = input.pageSize
    ? { width: input.pageSize.width * M, height: input.pageSize.height * M }
    : { width: Math.max(...segments.flatMap((s) => [s.ax, s.bx])) * M, height: Math.max(...segments.flatMap((s) => [s.ay, s.by])) * M };
  const enclosure = parcelOutline(segments, M, [{ x: box.x0, y: box.y0 }, { x: box.x1, y: box.y0 }, { x: box.x1, y: box.y1 }, { x: box.x0, y: box.y1 }], pageMetres);
  /** Les contours de parcelle sont déjà en MÈTRES page : seul le recalage reste à appliquer. */
  const placeMetres = (x: number, y: number): Coordinate => ({ x: round(x + registration.offset.x), y: round(y + registration.offset.y) });
  let parcel: SiteParcel | undefined;
  let enclosureStroke = -1;
  if ("refused" in enclosure) {
    refused.push({ label: "Parcelle", reason: enclosure.refused });
  } else {
    enclosureStroke = enclosure.strokeWidth;
    parcel = {
      polygon: enclosure.polygon.map((point) => placeMetres(point.x, point.y)),
      // Le bassin n'est pas remblayé : c'est ce trou qui fait qu'il est CREUSÉ dans le terrain et
      // non posé dessus.
      holes: pools.map((pool) => pool.polygon),
      areaM2: enclosure.areaM2,
      elevationZ: relative(0),
      // La villa est posée sur sa plateforme SEULEMENT si la page cote son niveau fini au-dessus du
      // terrain. Sans cette cote, on ne surélève rien : le bâtiment reste au niveau du sol.
      platform: datumOffset > 0
        ? { polygon: [placeMetres(box.x0, box.y0), placeMetres(box.x1, box.y0), placeMetres(box.x1, box.y1), placeMetres(box.x0, box.y1)], elevationZ: relative(datumOffset) }
        : null,
      boundaryThickness: enclosure.thickness,
      sourceDocument: input.documentName,
      page: input.pageNumber,
      // Une limite tracée en double ligne dont l'épaisseur se MESURE est une clôture dessinée, pas
      // un trait de construction : la lecture est plus sûre.
      confidence: enclosure.thickness !== null ? 0.85 : 0.7,
    };
  }

  // --- 9. LE MUR DE CLÔTURE ET SES ACCÈS ------------------------------------------------------
  // La limite est mesurée ; reste à savoir ce qui y est BÂTI. Les tronçons tracés donnent le mur,
  // les vides entre eux donnent les accès — et la page cote ces vides.
  let boundary: SiteBoundaryWall | undefined;
  if (parcel) {
    const layer = segments.filter((segment) => Math.abs(segment.width - enclosureStroke) < 0.005);
    const built = boundaryRuns(("refused" in enclosure ? [] : enclosure.polygon), parcel.boundaryThickness ?? DEFAULT_BOUNDARY_M, layer, M);
    if (built.runs.length > 0) {
      const openings: SiteBoundaryOpening[] = built.openings.map((gap, index) => {
        const cx = (gap.start.x + gap.end.x) / 2, cy = (gap.start.y + gap.end.y) / 2;
        // Une cote IMPRIMÉE à côté du vide confirme sa largeur. Sans elle, la largeur reste celle
        // du dessin — mesurée, mais pas contresignée par le dessinateur.
        const printed = texts.some((item) => {
          const value = Number(item.text.trim().replace(",", "."));
          return Number.isFinite(value) && Math.abs(value - gap.width) <= COTE_MATCH_M
            && Math.hypot(item.x * M - cx, item.y * M - cy) <= COTE_REACH_M;
        });
        return {
          id: `site-boundary-opening-${index}`,
          start: placeMetres(gap.start.x, gap.start.y),
          end: placeMetres(gap.end.x, gap.end.y),
          center: placeMetres(cx, cy),
          width: gap.width,
          widthStatus: printed ? "measured" : "drawn",
          // Le mot « portail » n'apparaît nulle part sur cette planche : rien ne permet de dire ce
          // qui ferme ce vide, et le supposer d'après sa largeur serait une invention.
          nature: null,
          confidence: printed ? 0.9 : 0.7,
        };
      });
      // Une hauteur de clôture, si le dossier en donne une : un repère nommé, et un nombre
      // plausible écrit à côté. Sinon rien — surtout pas une valeur d'usage présentée comme lue.
      const named = texts.find((item) => BOUNDARY_LABEL.test(item.text));
      const documented = named
        ? texts.map((item) => ({ item, value: Number(item.text.trim().replace(",", ".").replace(/^h\s*=\s*/i, "")) }))
          .filter((entry) => Number.isFinite(entry.value) && entry.value >= 0.5 && entry.value <= 4
            && Math.hypot(entry.item.x * M - named.x * M, entry.item.y * M - named.y * M) <= COTE_REACH_M)[0]
        : undefined;
      boundary = {
        runs: built.runs.map((run) => ({ start: placeMetres(run.start.x, run.start.y), end: placeMetres(run.end.x, run.end.y) })),
        openings,
        thickness: parcel.boundaryThickness ?? DEFAULT_BOUNDARY_M,
        height: documented ? round(documented.value) : null,
        heightStatus: documented ? "documented" : "undocumented",
        heightSource: documented && named ? `${input.documentName} p.${input.pageNumber} — « ${named.text.trim()} »` : null,
        previewHeight: PREVIEW_BOUNDARY_HEIGHT_M,
        elevationZ: parcel.elevationZ,
        totalLength: round(built.runs.reduce((sum, run) => sum + Math.hypot(run.end.x - run.start.x, run.end.y - run.start.y), 0)),
        sourceDocument: input.documentName,
        page: input.pageNumber,
        confidence: parcel.confidence,
      };
    }
  }

  return {
    ok: true,
    site: {
      documentId: input.documentId,
      documentName: input.documentName,
      page: input.pageNumber,
      metresPerPoint: scale.metresPerPoint,
      scaleMatches: scale.matches,
      nominalMetresPerPoint: scale.nominal,
      nominalDeviation: scale.nominalDeviation,
      registration,
      datumOffset: round(datumOffset),
      ...(parcel ? { parcel } : {}),
      ...(boundary ? { boundary } : {}),
      pools,
      surfaces,
      landscape,
      pergolas,
      refused,
    },
  };
}
