// Composition du DAT — Document Architecture Technique (ticket « COUPES / FAÇADES + DAT PDF »,
// points 5 à 10).
//
// Le DAT est produit à partir du VRAI projet Real3DRender : le plan analysé, les éditions du
// Studio, l'analyse croisée des documents, les rendus déjà générés, l'identité du cabinet
// réellement configurée. Rien n'est fabriqué pour remplir une page.
//
// Point 10 du ticket, appliqué structurellement : aucune signature, aucun tampon, aucun numéro
// officiel n'est produit nulle part dans ce fichier. La seule mention réglementaire possible est
// celle que l'utilisateur a lui-même saisie (CabinetIdentity.legalInfo), recopiée telle quelle. La
// dernière planche porte en outre une mention explicite du statut du document.
import { Buffer } from "node:buffer";
import type { ProjectPlan } from "../../types";
import type { SceneEdits } from "../3d/types";
import { findMaterialDefinition } from "../3d/material-catalog.ts";
import { findExteriorKind } from "../3d/exterior-catalog.ts";
import type { ArchitectureAnalysis } from "../architecture/architecture-analysis.ts";
import { cabinetContactLines, hasCabinetIdentity, type CabinetIdentity } from "../cabinet/cabinet-identity.ts";
import { PdfDocument, fitImage, measureText, wrapText, type EmbeddedImage, type PdfPage } from "./pdf-writer.ts";
import { buildDatBuilding, buildFacade, buildSection, chooseScale, FACADE_SIDES, type DatBuilding, type FacadeFigure, type SectionFigure } from "./dat-geometry.ts";
import { ACCENT, drawFacade, drawLevelPlan, drawSection, drawSitePlan, HAIRLINE, INK, LIGHT, createProjection, northArrow, scaleBar, type Box } from "./dat-draw.ts";

/** Informations que SEUL l'utilisateur peut fournir : elles ne sont dans aucune donnée du projet.
 *  Chacune est facultative, et une information absente est simplement absente du document — jamais
 *  remplacée par un texte générique qui aurait l'air d'une donnée. */
export interface DatMeta {
  client: string;
  address: string;
  description: string;
  destination: string;
  revision: string;
}

export const EMPTY_DAT_META: DatMeta = { client: "", address: "", description: "", destination: "", revision: "" };

export interface DatImage { bytes: Buffer; label: string }

export interface DatInput {
  project: { id: string; name: string; updatedAt: string };
  plan: ProjectPlan;
  edits: SceneEdits;
  architecture: ArchitectureAnalysis | null;
  cabinet: CabinetIdentity;
  meta: DatMeta;
  version: number;
  generatedAt: string;
  author: string;
  /** Logo du cabinet, DÉJÀ converti en JPEG (voir dat-assets.ts). Absent -> repli Real3DRender. */
  logo: Buffer | null;
  /** Rendus photoréalistes réellement produits dans le projet, convertis en JPEG. */
  renders: DatImage[];
  /** Documents source du dossier (plan de situation, coupes, façades importées), en JPEG. */
  sourceDocuments: Array<DatImage & { type: string }>;
}

export interface DatPlate { number: string; title: string; scale: string | null; page: number }
export interface DatResult { pdf: Buffer; plates: DatPlate[]; pages: number; reference: string }

const MARGIN = 30;
const CARTOUCHE_HEIGHT = 74;

export function datReference(projectId: string, version: number): string {
  return `R3D-${projectId.replace(/[^a-zA-Z0-9]/g, "").slice(0, 6).toUpperCase()}-DAT-v${version}`;
}

/** Nom de fichier : lisible, sans accent ni espace, et portant la version — deux DAT successifs ne
 *  peuvent donc jamais porter le même nom (point 9 : ne pas écraser silencieusement). */
export function datFilename(projectName: string, version: number): string {
  const slug = projectName.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "Projet";
  return `Projet-${slug}-DAT-v${version}.pdf`;
}

const frenchDate = (iso: string): string => new Date(iso).toLocaleDateString("fr-FR", { day: "2-digit", month: "long", year: "numeric" });

interface PlateContext {
  document: PdfDocument;
  input: DatInput;
  reference: string;
  logo: EmbeddedImage | null;
  plates: DatPlate[];
  totalPages: () => number;
}

/** Cartouche : l'identité du document sur CHAQUE planche — cabinet, projet, titre, numéro de
 *  planche, échelle, date, révision, pagination. C'est ce qui distingue un dossier technique d'une
 *  suite d'images. */
function cartouche(page: PdfPage, context: PlateContext, plate: { number: string; title: string; scale: string | null; page: number }): void {
  const { input } = context;
  const top = page.height - MARGIN - CARTOUCHE_HEIGHT;
  const width = page.width - MARGIN * 2;
  page.rect(MARGIN, top, width, CARTOUCHE_HEIGHT, { stroke: { color: INK, width: 0.8 } });

  const columnOne = MARGIN + 10;
  const columnTwo = MARGIN + width * 0.44;
  const columnThree = MARGIN + width * 0.72;
  page.line(columnTwo - 10, top, columnTwo - 10, top + CARTOUCHE_HEIGHT, { color: HAIRLINE, width: 0.5 });
  page.line(columnThree - 10, top, columnThree - 10, top + CARTOUCHE_HEIGHT, { color: HAIRLINE, width: 0.5 });

  const cabinetName = hasCabinetIdentity(input.cabinet) ? input.cabinet.name : "Real3DRender";
  let y = top + 15;
  if (context.logo) {
    const box = fitImage(context.logo, { x: columnOne, y: top + 8, width: 58, height: 26 });
    page.image(context.logo, box.x, box.y, box.width, box.height);
    y = top + 46;
  }
  page.text(columnOne, y, cabinetName, { size: 8.5, weight: "bold", color: INK });
  const lines = hasCabinetIdentity(input.cabinet) ? cabinetContactLines(input.cabinet) : ["Document produit avec Real3DRender"];
  lines.slice(0, 2).forEach((line, index) => { page.text(columnOne, y + 10 + index * 8, line.slice(0, 70), { size: 6, color: LIGHT }); });

  page.text(columnTwo, top + 14, input.project.name, { size: 9, weight: "bold", color: INK });
  page.text(columnTwo, top + 26, plate.title, { size: 7.5, color: INK });
  page.text(columnTwo, top + 40, `Maître d'ouvrage : ${input.meta.client || "non renseigné"}`, { size: 6, color: LIGHT });
  page.text(columnTwo, top + 50, input.meta.address || "Adresse non renseignée", { size: 6, color: LIGHT });
  page.text(columnTwo, top + 62, `Document Architecture Technique — ${context.reference}`, { size: 6, color: LIGHT });

  page.text(columnThree, top + 14, plate.number, { size: 13, weight: "bold", color: ACCENT });
  page.text(columnThree, top + 28, `Échelle ${plate.scale ?? "—"}`, { size: 6.5, color: INK });
  page.text(columnThree, top + 38, frenchDate(input.generatedAt), { size: 6.5, color: INK });
  page.text(columnThree, top + 48, `Version ${input.version}${input.meta.revision ? ` · Rév. ${input.meta.revision}` : ""}`, { size: 6.5, color: INK });
  page.text(page.width - MARGIN - 10, top + 62, `Page ${plate.page} / ${context.totalPages()}`, { size: 6.5, color: LIGHT, align: "right" });
}

function drawingBox(page: PdfPage, options: { title: string; subtitle?: string }): Box {
  page.text(MARGIN, MARGIN + 12, options.title, { size: 13, weight: "bold", color: INK });
  if (options.subtitle) page.text(MARGIN, MARGIN + 26, options.subtitle, { size: 7.5, color: LIGHT });
  const top = MARGIN + (options.subtitle ? 38 : 26);
  return { x: MARGIN + 44, y: top + 16, width: page.width - MARGIN * 2 - 70, height: page.height - top - MARGIN * 2 - CARTOUCHE_HEIGHT - 30 };
}

// --- Planches -----------------------------------------------------------------------------------

function coverPage(context: PlateContext): void {
  const { input } = context;
  const page = context.document.addPage("A4", "portrait");
  page.rect(0, 0, page.width, 190, { fill: [0.11, 0.13, 0.16] });
  if (context.logo) {
    const box = fitImage(context.logo, { x: MARGIN, y: 34, width: 150, height: 54 });
    page.image(context.logo, box.x, box.y, box.width, box.height);
  } else {
    page.text(MARGIN, 60, "Real3DRender", { size: 17, weight: "bold", color: [1, 1, 1], letterSpacing: 1.2 });
  }
  page.text(MARGIN, 120, hasCabinetIdentity(input.cabinet) ? input.cabinet.name : "Real3DRender", { size: 11, color: [0.78, 0.8, 0.84] });
  page.text(MARGIN, 150, "DOCUMENT ARCHITECTURE TECHNIQUE", { size: 9, color: [0.62, 0.68, 0.8], letterSpacing: 2 });

  page.text(MARGIN, 250, input.project.name, { size: 26, weight: "bold", color: INK });
  let y = 280;
  if (input.meta.description) y += page.paragraph(MARGIN, y, input.meta.description, { maxWidth: page.width - MARGIN * 2, size: 9.5, color: LIGHT }) + 12;

  const rows: Array<[string, string]> = [
    ["Référence", context.reference],
    ["Version", `v${input.version}${input.meta.revision ? ` — révision ${input.meta.revision}` : ""}`],
    ["Date d'édition", frenchDate(input.generatedAt)],
    ["Maître d'ouvrage", input.meta.client],
    ["Adresse du projet", input.meta.address],
    ["Destination", input.meta.destination],
    ["Cabinet / auteur", hasCabinetIdentity(input.cabinet) ? input.cabinet.name : input.author],
  ].filter((row): row is [string, string] => row[1].length > 0);
  for (const [label, value] of rows) {
    page.text(MARGIN, y, label.toUpperCase(), { size: 6.5, color: LIGHT, letterSpacing: 0.8 });
    page.text(MARGIN + 130, y, value, { size: 9, color: INK });
    page.line(MARGIN, y + 8, page.width - MARGIN, y + 8, { color: HAIRLINE, width: 0.4 });
    y += 22;
  }

  const cover = input.renders[0] ?? null;
  if (cover) {
    const embedded = context.document.embedJpeg(cover.bytes);
    if (embedded) {
      const box = fitImage(embedded, { x: MARGIN, y: y + 14, width: page.width - MARGIN * 2, height: page.height - y - 90 });
      page.image(embedded, box.x, box.y, box.width, box.height);
      page.text(MARGIN, box.y + box.height + 11, cover.label, { size: 6.5, color: LIGHT });
    }
  }
  page.text(MARGIN, page.height - 34, "Document technique produit par Real3DRender — ce n'est pas une pièce administrative officielle.", { size: 6.5, color: LIGHT });
  context.plates.push({ number: "—", title: "Page de garde", scale: null, page: context.document.pageCount() });
}

function contentsPage(context: PlateContext, entries: Array<{ number: string; title: string; page: number }>): void {
  const page = context.document.addPage("A4", "portrait");
  page.text(MARGIN, MARGIN + 14, "Sommaire", { size: 20, weight: "bold", color: INK });
  page.line(MARGIN, MARGIN + 26, page.width - MARGIN, MARGIN + 26, { color: INK, width: 0.8 });
  let y = MARGIN + 52;
  for (const entry of entries) {
    page.text(MARGIN, y, entry.number, { size: 8, weight: "bold", color: ACCENT });
    page.text(MARGIN + 52, y, entry.title, { size: 9, color: INK });
    const dots = page.width - MARGIN - 24 - (MARGIN + 52 + measureText(entry.title, 9)) - 6;
    if (dots > 12) page.line(MARGIN + 58 + measureText(entry.title, 9), y - 2.5, page.width - MARGIN - 22, y - 2.5, { color: HAIRLINE, width: 0.4, dash: [1, 2] });
    page.text(page.width - MARGIN, y, String(entry.page), { size: 9, color: INK, align: "right" });
    y += 20;
    if (y > page.height - MARGIN - 40) break;
  }
  page.text(MARGIN, page.height - MARGIN, "Sommaire généré automatiquement à partir des planches réellement produites.", { size: 6.5, color: LIGHT });
}

function presentationPage(context: PlateContext, building: DatBuilding, plateNumber: string, pageNumber: number): void {
  const { input } = context;
  const page = context.document.addPage("A4", "portrait");
  page.text(MARGIN, MARGIN + 14, "Présentation du projet", { size: 17, weight: "bold", color: INK });
  let y = MARGIN + 44;
  if (input.meta.description) y += page.paragraph(MARGIN, y, input.meta.description, { maxWidth: page.width - MARGIN * 2, size: 9 }) + 16;

  const habitable = building.levels.filter((level) => level.rooms.length > 0);
  const rows: Array<[string, string]> = [
    ["Nombre de niveaux", String(building.levels.length)],
    ["Niveaux avec pièces identifiées", String(habitable.length)],
    ["Surface totale des pièces", `${building.totalArea.toFixed(1)} m²`],
    ["Emprise au sol", building.bounds ? `${(building.bounds.maxX - building.bounds.minX).toFixed(2)} × ${(building.bounds.maxY - building.bounds.minY).toFixed(2)} m` : "—"],
    ["Hauteur totale modélisée", `${building.totalHeight.toFixed(2)} m`],
    ["Destination", input.meta.destination],
    ["Toiture", building.roof ? (building.roof.kind === "flat" ? "Toiture plate" : "Toiture deux pans") : "Non définie dans le projet"],
    ["Éléments extérieurs", building.exterior.length > 0 ? `${building.exterior.length} objet(s)` : "Aucun"],
  ].filter((row): row is [string, string] => row[1].length > 0 && row[1] !== "—");

  page.text(MARGIN, y, "DONNÉES PRINCIPALES", { size: 7, color: LIGHT, letterSpacing: 1 });
  y += 16;
  for (const [label, value] of rows) {
    page.text(MARGIN, y, label, { size: 8.5, color: INK });
    page.text(page.width - MARGIN, y, value, { size: 8.5, weight: "bold", color: INK, align: "right" });
    page.line(MARGIN, y + 6, page.width - MARGIN, y + 6, { color: HAIRLINE, width: 0.4 });
    y += 18;
  }

  const analysis = input.architecture;
  if (analysis) {
    y += 14;
    page.text(MARGIN, y, "ORIGINE DES DONNÉES VERTICALES", { size: 7, color: LIGHT, letterSpacing: 1 });
    y += 16;
    const heights = Object.entries(analysis.constraints.levelHeights);
    if (heights.length === 0) page.text(MARGIN, y, "Aucune coupe exploitée : les hauteurs proviennent des plans de niveau.", { size: 8, color: INK });
    for (const [level, measure] of heights) {
      page.text(MARGIN, y, `Niveau ${level}`, { size: 8, color: INK });
      page.text(MARGIN + 110, y, `${measure.value.toFixed(2)} m`, { size: 8, weight: "bold", color: INK });
      page.text(MARGIN + 180, y, `${measure.origin === "section" ? "coupe" : measure.origin === "elevation" ? "façade" : "plan"}${measure.documentName ? ` — ${measure.documentName}` : ""} (confiance ${(measure.confidence * 100).toFixed(0)} %)`, { size: 7, color: LIGHT });
      y += 14;
    }
    if (analysis.constraints.inconsistencies.length > 0) {
      y += 10;
      page.text(MARGIN, y, "INCOHÉRENCES DÉTECTÉES", { size: 7, color: [0.7, 0.35, 0.2], letterSpacing: 1 });
      y += 14;
      for (const issue of analysis.constraints.inconsistencies) {
        y += page.paragraph(MARGIN, y, `• ${issue.label} — ${issue.detail}`, { maxWidth: page.width - MARGIN * 2, size: 7.5, color: INK }) + 4;
      }
    }
  }
  cartouche(page, context, { number: plateNumber, title: "Présentation du projet", scale: null, page: pageNumber });
}

function levelPlate(context: PlateContext, building: DatBuilding, levelIndex: number, plateNumber: string, pageNumber: number): void {
  const level = building.levels[levelIndex];
  const page = context.document.addPage("A3", "landscape");
  const box = drawingBox(page, { title: `Plan — ${level.name}`, subtitle: `Altitude ${level.elevationZ >= 0 ? "+" : "−"}${Math.abs(level.elevationZ).toFixed(2)} m · hauteur ${level.height.toFixed(2)} m${level.heightKnown ? " (cotée)" : " (estimée)"}` });
  const bounds = level.bounds ?? building.bounds;
  let scaleLabel: string | null = null;
  if (bounds) {
    const scale = chooseScale({ width: (bounds.maxX - bounds.minX) * 1.12, height: (bounds.maxY - bounds.minY) * 1.12 }, box);
    const projection = createProjection(bounds, box, scale);
    page.clipped(box.x - 40, box.y - 24, box.width + 80, box.height + 40, () => { drawLevelPlan(page, level, projection); });
    scaleBar(page, box.x, box.y + box.height + 12, projection);
    northArrow(page, box.x + box.width - 16, box.y + 16);
    scaleLabel = `1:${scale}`;
  } else {
    page.text(box.x, box.y + 20, "Ce niveau ne contient aucun mur : rien à tracer.", { size: 9, color: LIGHT });
  }
  page.text(box.x + box.width - 4, box.y + box.height + 24, `${level.rooms.length} pièce(s) · ${level.area.toFixed(1)} m²`, { size: 7, color: LIGHT, align: "right" });
  cartouche(page, context, { number: plateNumber, title: `Plan de niveau — ${level.name}`, scale: scaleLabel, page: pageNumber });
}

function sitePlate(context: PlateContext, building: DatBuilding, plateNumber: string, pageNumber: number): void {
  const page = context.document.addPage("A3", "landscape");
  const box = drawingBox(page, { title: "Plan masse", subtitle: "Emprise du bâtiment et aménagements extérieurs réellement présents dans le projet." });
  const footprint = building.levels[0]?.walls ?? [];
  const exterior = building.exterior.map((object) => ({ kind: object.kind, name: object.name, x: object.position.x, y: object.position.y, width: object.dimensions.width, depth: object.dimensions.depth, rotation: object.rotationZ }));
  const bounds = building.bounds ? { ...building.bounds } : null;
  let scaleLabel: string | null = null;
  if (bounds) {
    for (const object of exterior) {
      bounds.minX = Math.min(bounds.minX, object.x - object.width / 2);
      bounds.maxX = Math.max(bounds.maxX, object.x + object.width / 2);
      bounds.minY = Math.min(bounds.minY, object.y - object.depth / 2);
      bounds.maxY = Math.max(bounds.maxY, object.y + object.depth / 2);
    }
    const scale = chooseScale({ width: (bounds.maxX - bounds.minX) * 1.15, height: (bounds.maxY - bounds.minY) * 1.15 }, box);
    const projection = createProjection(bounds, box, scale);
    page.clipped(box.x - 30, box.y - 20, box.width + 60, box.height + 36, () => { drawSitePlan(page, { footprint, exterior }, projection); });
    scaleBar(page, box.x, box.y + box.height + 12, projection);
    northArrow(page, box.x + box.width - 16, box.y + 16);
    scaleLabel = `1:${scale}`;
  }
  page.text(box.x, box.y + box.height + 30, "Aucune limite de propriété ni parcellaire n'est représentée : ces données ne figurent pas dans le projet.", { size: 6.5, color: LIGHT });
  cartouche(page, context, { number: plateNumber, title: "Plan masse", scale: scaleLabel, page: pageNumber });
}

function sectionPlate(context: PlateContext, section: SectionFigure, plateNumber: string, pageNumber: number, note: string): void {
  const page = context.document.addPage("A3", "landscape");
  const box = drawingBox(page, { title: section.label, subtitle: note });
  const height = Math.max(section.roof?.ridge ?? 0, ...section.levels.map((level) => level.elevation + level.height)) - Math.min(0, section.terrain);
  const scale = chooseScale({ width: (section.span.max - section.span.min) * 1.3, height: height * 1.35 }, box);
  page.clipped(box.x - 70, box.y - 20, box.width + 140, box.height + 40, () => { drawSection(page, section, box, scale); });
  page.text(box.x, box.y + box.height + 18, `Échelle 1:${scale} — hauteurs et altitudes issues du modèle du projet.`, { size: 6.5, color: LIGHT });
  cartouche(page, context, { number: plateNumber, title: section.label, scale: `1:${scale}`, page: pageNumber });
}

function facadePlate(context: PlateContext, facade: FacadeFigure, plateNumber: string, pageNumber: number): void {
  const page = context.document.addPage("A3", "landscape");
  const box = drawingBox(page, { title: facade.label, subtitle: `Dérivée du modèle : ${facade.wallCount} mur(s) de façade, ${facade.openings.length} ouverture(s).` });
  const height = Math.max(facade.roof?.ridge ?? 0, ...facade.levels.map((level) => level.elevation + level.height)) - Math.min(0, facade.terrain);
  const scale = chooseScale({ width: (facade.span.max - facade.span.min) * 1.25, height: height * 1.35 }, box);
  page.clipped(box.x - 60, box.y - 20, box.width + 120, box.height + 40, () => { drawFacade(page, facade, box, scale); });
  cartouche(page, context, { number: plateNumber, title: facade.label, scale: `1:${scale}`, page: pageNumber });
}

function surfacesPlate(context: PlateContext, building: DatBuilding, plateNumber: string, pageNumber: number): void {
  const page = context.document.addPage("A4", "portrait");
  page.text(MARGIN, MARGIN + 14, "Tableau des surfaces", { size: 17, weight: "bold", color: INK });
  let y = MARGIN + 48;
  page.text(MARGIN, y, "NIVEAU / PIÈCE", { size: 6.5, color: LIGHT, letterSpacing: 1 });
  page.text(page.width - MARGIN, y, "SURFACE", { size: 6.5, color: LIGHT, letterSpacing: 1, align: "right" });
  y += 12;
  page.line(MARGIN, y, page.width - MARGIN, y, { color: INK, width: 0.7 });
  y += 16;
  for (const level of building.levels) {
    page.text(MARGIN, y, level.name, { size: 9.5, weight: "bold", color: INK });
    page.text(page.width - MARGIN, y, `${level.area.toFixed(2)} m²`, { size: 9.5, weight: "bold", color: INK, align: "right" });
    y += 15;
    for (const room of level.rooms) {
      page.text(MARGIN + 16, y, room.name, { size: 8.5, color: INK });
      page.text(page.width - MARGIN, y, `${room.area.toFixed(2)} m²`, { size: 8.5, color: LIGHT, align: "right" });
      y += 13;
      if (y > page.height - MARGIN - CARTOUCHE_HEIGHT - 40) break;
    }
    if (level.rooms.length === 0) { page.text(MARGIN + 16, y, "Aucune pièce identifiée sur ce niveau.", { size: 8, color: LIGHT }); y += 13; }
    y += 8;
    if (y > page.height - MARGIN - CARTOUCHE_HEIGHT - 40) break;
  }
  page.line(MARGIN, y, page.width - MARGIN, y, { color: INK, width: 0.7 });
  y += 16;
  page.text(MARGIN, y, "TOTAL", { size: 10, weight: "bold", color: INK });
  page.text(page.width - MARGIN, y, `${building.totalArea.toFixed(2)} m²`, { size: 10, weight: "bold", color: INK, align: "right" });
  y += 20;
  page.paragraph(MARGIN, y, "Les surfaces sont calculées à partir des contours de pièces du modèle. Elles ne constituent ni une surface habitable au sens réglementaire, ni un mesurage certifié.", { maxWidth: page.width - MARGIN * 2, size: 7, color: LIGHT });
  cartouche(page, context, { number: plateNumber, title: "Tableau des surfaces", scale: null, page: pageNumber });
}

/** Matériaux RÉELLEMENT affectés dans le projet. Une surface sans matériau choisi n'apparaît pas :
 *  le DAT ne prescrit rien que le projet ne porte. */
export function collectMaterials(plan: ProjectPlan, edits: SceneEdits): Array<{ scope: string; name: string; count: number }> {
  const tally = new Map<string, { scope: string; name: string; count: number }>();
  const add = (scope: string, materialId: string) => {
    const definition = findMaterialDefinition(materialId);
    if (!definition) return;
    const key = `${scope}:${definition.id}`;
    const current = tally.get(key);
    tally.set(key, current ? { ...current, count: current.count + 1 } : { scope, name: `${definition.name} (${definition.category})`, count: 1 });
  };
  for (const materialId of Object.values(edits.wallMaterials)) add("Murs", materialId);
  for (const materialId of Object.values(edits.roomMaterials)) add("Sols", materialId);
  if (edits.roof?.materialId) add("Toiture", edits.roof.materialId);
  for (const object of edits.exterior) if (object.materialId) add("Extérieur", object.materialId);
  return [...tally.values()].sort((a, b) => a.scope.localeCompare(b.scope) || b.count - a.count);
}

// --- Données BIM (ticket « IMPORT IFC BIM RÉEL ») ------------------------------------------------
//
// Un projet issu d'une maquette IFC porte des informations qu'aucune analyse d'image ne donnera
// jamais : le nom des étages tel que l'architecte les a nommés, la surface calculée par le logiciel
// BIM, le matériau affecté à chaque mur, des propriétés normalisées (mur extérieur, porteur,
// classement au feu). Cette planche les restitue TELLES QUELLES. Elle n'apparaît que si le projet
// vient réellement d'un BIM, et n'affiche que ce qui a été lu — jamais une valeur reconstituée.
export interface BimFacts {
  levels: Array<{ name: string; elevation: number; storey?: string }>;
  rooms: Array<{ name: string; storey?: string; area?: number; reference?: string }>;
  materials: Array<{ name: string; count: number }>;
  properties: Array<{ label: string; value: string; count: number }>;
  ifcTypes: Array<{ type: string; count: number }>;
  total: number;
}

const BIM_PROPERTY_LABELS: Record<string, string> = {
  IsExternal: "Murs extérieurs déclarés", LoadBearing: "Éléments porteurs déclarés",
  FireRating: "Classement au feu", ThermalTransmittance: "Transmission thermique (U)",
  AcousticRating: "Classement acoustique",
};

export function collectBimFacts(plan: ProjectPlan): BimFacts | null {
  const entities = [...plan.walls, ...plan.rooms, ...plan.doors, ...plan.windows, ...plan.stairs, ...plan.detectedElements];
  const withBim = entities.filter((entity) => entity.provenance?.bim);
  if (withBim.length === 0) return null;

  const materials = new Map<string, number>();
  const types = new Map<string, number>();
  const properties = new Map<string, number>();
  for (const entity of withBim) {
    const bim = entity.provenance?.bim;
    if (!bim) continue;
    if (bim.material) materials.set(bim.material, (materials.get(bim.material) ?? 0) + 1);
    if (bim.ifcType) types.set(bim.ifcType, (types.get(bim.ifcType) ?? 0) + 1);
    for (const [key, value] of Object.entries(bim.properties ?? {})) {
      if (!(key in BIM_PROPERTY_LABELS)) continue;
      // Une propriété booléenne ne compte que lorsqu'elle est VRAIE ; une valeur texte est reprise
      // telle quelle. Aucune moyenne, aucune interprétation.
      if (typeof value === "number" || (typeof value === "string" && value !== "")) {
        const label = typeof value === "string" && /^(true|false)$/i.test(value) ? (value.toLowerCase() === "true" ? "oui" : "non") : String(value);
        if (label === "non") continue;
        const composite = `${key}||${label}`;
        properties.set(composite, (properties.get(composite) ?? 0) + 1);
      }
    }
  }
  return {
    levels: plan.levels.filter((level) => level.provenance?.bim).map((level) => ({ name: level.name, elevation: level.elevationZ, storey: level.provenance?.bim?.storey })),
    rooms: plan.rooms.filter((room) => room.provenance?.bim).map((room) => {
      // La surface DÉCLARÉE dans la maquette prime ici : c'est bien elle que la planche annonce.
      // Elle peut différer du contour dessiné (surface utile d'un comble, par exemple) ; la
      // conversion l'a signalé, et le DAT reste sur la valeur du fichier.
      const properties = room.provenance?.bim?.properties ?? {};
      const declared = ["NetFloorArea", "GSA BIM Area", "GrossFloorArea", "NetArea"].map((key) => properties[key]).find((value) => typeof value === "number") as number | undefined;
      return { name: room.name, storey: room.provenance?.bim?.storey, area: declared ?? room.estimatedArea, reference: room.provenance?.bim?.name };
    }),
    materials: [...materials.entries()].map(([name, count]) => ({ name, count })).sort((first, second) => second.count - first.count),
    properties: [...properties.entries()].map(([composite, count]) => {
      const [key, value] = composite.split("||");
      return { label: BIM_PROPERTY_LABELS[key] ?? key, value, count };
    }).sort((first, second) => second.count - first.count),
    ifcTypes: [...types.entries()].map(([type, count]) => ({ type, count })).sort((first, second) => second.count - first.count),
    total: withBim.length,
  };
}

function bimPlate(context: PlateContext, facts: BimFacts, plateNumber: string, pageNumber: number): void {
  const page = context.document.addPage("A4", "portrait");
  page.text(MARGIN, MARGIN + 14, "Données BIM du modèle source", { size: 17, weight: "bold", color: INK });
  let y = MARGIN + 44;
  page.paragraph(MARGIN, y, `${facts.total} objet(s) du projet portent leur provenance BIM (identifiant IFC, type, étage). Les informations ci-dessous sont reprises telles qu'elles figurent dans le fichier d'origine : aucune n'a été recalculée ni complétée.`, { maxWidth: page.width - MARGIN * 2, size: 8, color: LIGHT });
  y += 34;

  const heading = (title: string) => { page.text(MARGIN, y, title.toUpperCase(), { size: 6.5, color: LIGHT, letterSpacing: 1 }); y += 11; page.line(MARGIN, y, page.width - MARGIN, y, { color: INK, width: 0.6 }); y += 14; };
  const room = () => y < page.height - MARGIN - CARTOUCHE_HEIGHT - 28;

  if (facts.levels.length > 0) {
    heading("Niveaux déclarés");
    for (const level of facts.levels) {
      if (!room()) break;
      page.text(MARGIN, y, level.storey ?? level.name, { size: 9, color: INK });
      page.text(page.width - MARGIN, y, `${level.elevation.toFixed(2)} m`, { size: 8.5, color: LIGHT, align: "right" });
      y += 13;
    }
    y += 10;
  }
  if (facts.rooms.length > 0 && room()) {
    heading("Pièces et surfaces déclarées");
    for (const entry of facts.rooms) {
      if (!room()) break;
      page.text(MARGIN, y, entry.reference ? `${entry.name} (${entry.reference})` : entry.name, { size: 8.5, color: INK });
      if (entry.storey) page.text(MARGIN + 220, y, entry.storey, { size: 7.5, color: LIGHT });
      page.text(page.width - MARGIN, y, entry.area !== undefined ? `${entry.area.toFixed(2)} m²` : "surface non déclarée", { size: 8, color: LIGHT, align: "right" });
      y += 12;
    }
    y += 10;
  }
  if (facts.materials.length > 0 && room()) {
    heading("Matériaux déclarés dans la maquette");
    for (const material of facts.materials.slice(0, 14)) {
      if (!room()) break;
      page.text(MARGIN, y, material.name, { size: 8.5, color: INK });
      page.text(page.width - MARGIN, y, `${material.count} objet(s)`, { size: 8, color: LIGHT, align: "right" });
      y += 12;
    }
    y += 10;
  }
  if (facts.properties.length > 0 && room()) {
    heading("Propriétés lues");
    for (const property of facts.properties.slice(0, 10)) {
      if (!room()) break;
      page.text(MARGIN, y, `${property.label} : ${property.value}`, { size: 8.5, color: INK });
      page.text(page.width - MARGIN, y, `${property.count} objet(s)`, { size: 8, color: LIGHT, align: "right" });
      y += 12;
    }
  }
  cartouche(page, context, { number: plateNumber, title: "Données BIM du modèle source", scale: null, page: pageNumber });
}

function materialsPlate(context: PlateContext, materials: Array<{ scope: string; name: string; count: number }>, building: DatBuilding, plateNumber: string, pageNumber: number): void {
  const page = context.document.addPage("A4", "portrait");
  page.text(MARGIN, MARGIN + 14, "Matériaux principaux", { size: 17, weight: "bold", color: INK });
  let y = MARGIN + 48;
  for (const material of materials) {
    page.text(MARGIN, y, material.scope, { size: 7, color: LIGHT, letterSpacing: 0.6 });
    page.text(MARGIN + 90, y, material.name, { size: 9, color: INK });
    page.text(page.width - MARGIN, y, `${material.count} surface(s)`, { size: 8, color: LIGHT, align: "right" });
    page.line(MARGIN, y + 6, page.width - MARGIN, y + 6, { color: HAIRLINE, width: 0.4 });
    y += 18;
  }
  const exteriorKinds = new Map<string, number>();
  for (const object of building.exterior) exteriorKinds.set(object.kind, (exteriorKinds.get(object.kind) ?? 0) + 1);
  if (exteriorKinds.size > 0) {
    y += 14;
    page.text(MARGIN, y, "AMÉNAGEMENTS EXTÉRIEURS", { size: 7, color: LIGHT, letterSpacing: 1 });
    y += 16;
    for (const [kind, count] of exteriorKinds) {
      page.text(MARGIN, y, findExteriorKind(kind)?.label ?? kind, { size: 8.5, color: INK });
      page.text(page.width - MARGIN, y, `× ${count}`, { size: 8.5, color: LIGHT, align: "right" });
      y += 15;
    }
  }
  cartouche(page, context, { number: plateNumber, title: "Matériaux principaux", scale: null, page: pageNumber });
}

function imagePlate(context: PlateContext, image: DatImage, title: string, plateNumber: string, pageNumber: number, caption: string): void {
  const page = context.document.addPage("A4", "landscape");
  const embedded = context.document.embedJpeg(image.bytes);
  page.text(MARGIN, MARGIN + 12, title, { size: 13, weight: "bold", color: INK });
  const box: Box = { x: MARGIN, y: MARGIN + 28, width: page.width - MARGIN * 2, height: page.height - MARGIN * 2 - CARTOUCHE_HEIGHT - 50 };
  if (embedded) {
    const fitted = fitImage(embedded, box);
    page.image(embedded, fitted.x, fitted.y, fitted.width, fitted.height);
    page.rect(fitted.x, fitted.y, fitted.width, fitted.height, { stroke: { color: HAIRLINE, width: 0.5 } });
  } else {
    page.text(box.x, box.y + 20, "Image illisible : elle n'a pas été intégrée plutôt que d'insérer une page vide.", { size: 9, color: LIGHT });
  }
  page.text(MARGIN, box.y + box.height + 14, caption, { size: 7, color: LIGHT });
  cartouche(page, context, { number: plateNumber, title, scale: null, page: pageNumber });
}

function notesPlate(context: PlateContext, building: DatBuilding, plateNumber: string, pageNumber: number): void {
  const { input } = context;
  const page = context.document.addPage("A4", "portrait");
  page.text(MARGIN, MARGIN + 14, "Notes techniques", { size: 17, weight: "bold", color: INK });
  let y = MARGIN + 46;
  const notes: string[] = [];
  notes.push(`Le modèle comporte ${building.levels.length} niveau(x) et ${building.levels.reduce((total, level) => total + level.walls.length, 0)} murs.`);
  if (input.architecture) {
    const { sections, elevations, constraints } = input.architecture;
    notes.push(`${sections.length} coupe(s) et ${elevations.length} façade(s) ont été lues et croisées avec les plans de niveau le ${frenchDate(input.architecture.generatedAt)}.`);
    if (constraints.stairsVisible) notes.push("Un escalier est visible sur une coupe du dossier ; il n'est pas modélisé automatiquement.");
    for (const ignored of constraints.ignored) notes.push(`${ignored.documentName} : ${ignored.reason}`);
    for (const issue of constraints.inconsistencies) notes.push(`${issue.label} — ${issue.detail}`);
  } else {
    notes.push("Aucune analyse croisée de coupes ou de façades n'est enregistrée pour ce projet : les hauteurs proviennent des plans de niveau ou des valeurs par défaut du modeleur.");
  }
  const unknownHeights = building.levels.filter((level) => !level.heightKnown).map((level) => level.name);
  if (unknownHeights.length > 0) notes.push(`Hauteur non cotée, valeur par défaut appliquée : ${unknownHeights.join(", ")}.`);
  if (!building.roof) notes.push("Aucune toiture n'est définie dans le projet : les planches de coupe et de façade s'arrêtent au dernier plancher.");
  if (input.cabinet.legalInfo) notes.push(`Informations professionnelles renseignées par le cabinet : ${input.cabinet.legalInfo}`);

  for (const note of notes) {
    y += page.paragraph(MARGIN, y, `• ${note}`, { maxWidth: page.width - MARGIN * 2, size: 8.5, color: INK }) + 7;
    if (y > page.height - MARGIN - CARTOUCHE_HEIGHT - 90) break;
  }

  y = page.height - MARGIN - CARTOUCHE_HEIGHT - 74;
  page.rect(MARGIN, y, page.width - MARGIN * 2, 58, { fill: [0.96, 0.955, 0.94], stroke: { color: HAIRLINE, width: 0.5 } });
  page.text(MARGIN + 12, y + 16, "STATUT DU DOCUMENT", { size: 6.5, color: LIGHT, letterSpacing: 1 });
  page.paragraph(MARGIN + 12, y + 30, "Ce Document Architecture Technique est produit automatiquement par Real3DRender à partir des données du projet. Il ne porte ni signature d'architecte, ni tampon administratif, ni numéro d'enregistrement, et n'atteste d'aucune autorisation d'urbanisme. Les seules mentions professionnelles qu'il contient sont celles saisies par le titulaire du compte.", { maxWidth: page.width - MARGIN * 2 - 24, size: 7, color: INK });
  cartouche(page, context, { number: plateNumber, title: "Notes techniques", scale: null, page: pageNumber });
}

// --- Assemblage ---------------------------------------------------------------------------------

interface PlannedPlate { number: string; title: string; render: (context: PlateContext, plateNumber: string, pageNumber: number) => void }

/** Produit le PDF complet. Deux passes : la LISTE des planches est établie d'abord (elle dépend de
 *  ce que le projet contient réellement), ce qui permet au sommaire de porter les bons numéros de
 *  page sans jamais annoncer une planche qui n'existerait pas. */
export function renderDat(input: DatInput): DatResult {
  const building = buildDatBuilding(input.plan, input.edits, { terrainOffset: input.architecture?.constraints.terrainOffset?.value });
  const slabByLevel: Record<string, number> = {};
  for (const [levelKey, measure] of Object.entries(input.architecture?.constraints.slabThickness ?? {})) {
    const level = building.levels[Number(levelKey)] ?? building.levels.find((entry) => entry.id.endsWith(levelKey));
    if (level) slabByLevel[level.id] = measure.value;
  }
  const materials = collectMaterials(input.plan, input.edits);
  const sections = (["AA", "BB"] as const).map((axis) => buildSection(building, axis, slabByLevel)).filter((section): section is SectionFigure => section !== null);
  const facades = FACADE_SIDES.map((side) => buildFacade(building, side)).filter((facade): facade is FacadeFigure => facade !== null);
  const sitePlanDocuments = input.sourceDocuments.filter((document) => document.type === "site_plan");
  const sourceSections = input.sourceDocuments.filter((document) => document.type === "section");
  const sourceElevations = input.sourceDocuments.filter((document) => document.type === "elevation");

  const planned: PlannedPlate[] = [];
  planned.push({ number: "P.01", title: "Présentation du projet", render: (context, number, page) => presentationPage(context, building, number, page) });
  sitePlanDocuments.forEach((document, index) => {
    planned.push({ number: `PS.${String(index + 1).padStart(2, "0")}`, title: `Plan de situation — ${document.label}`, render: (context, number, page) => imagePlate(context, document, "Plan de situation", number, page, `Document fourni : ${document.label}`) });
  });
  planned.push({ number: "PM.01", title: "Plan masse", render: (context, number, page) => sitePlate(context, building, number, page) });
  building.levels.forEach((level, index) => {
    planned.push({ number: `PL.${String(index + 1).padStart(2, "0")}`, title: `Plan de niveau — ${level.name}`, render: (context, number, page) => levelPlate(context, building, index, number, page) });
  });
  sections.forEach((section, index) => {
    planned.push({ number: `CP.${String(index + 1).padStart(2, "0")}`, title: section.label, render: (context, number, page) => sectionPlate(context, section, number, page, "Coupe générée à partir du modèle du projet : niveaux, dalles, ouvertures, toiture et terrain.") });
  });
  sourceSections.forEach((document, index) => {
    planned.push({ number: `CS.${String(index + 1).padStart(2, "0")}`, title: `Coupe fournie — ${document.label}`, render: (context, number, page) => imagePlate(context, document, "Coupe du dossier", number, page, `Document fourni : ${document.label}`) });
  });
  facades.forEach((facade, index) => {
    planned.push({ number: `FA.${String(index + 1).padStart(2, "0")}`, title: facade.label, render: (context, number, page) => facadePlate(context, facade, number, page) });
  });
  sourceElevations.forEach((document, index) => {
    planned.push({ number: `FS.${String(index + 1).padStart(2, "0")}`, title: `Façade fournie — ${document.label}`, render: (context, number, page) => imagePlate(context, document, "Façade du dossier", number, page, `Document fourni : ${document.label}`) });
  });
  planned.push({ number: "SU.01", title: "Tableau des surfaces", render: (context, number, page) => surfacesPlate(context, building, number, page) });
  const bimFacts = collectBimFacts(input.plan);
  if (bimFacts) {
    planned.push({ number: "BI.01", title: "Données BIM du modèle source", render: (context, number, page) => bimPlate(context, bimFacts, number, page) });
  }
  if (materials.length > 0 || building.exterior.length > 0) {
    planned.push({ number: "MA.01", title: "Matériaux principaux", render: (context, number, page) => materialsPlate(context, materials, building, number, page) });
  }
  input.renders.forEach((image, index) => {
    planned.push({ number: `IN.${String(index + 1).padStart(2, "0")}`, title: `Insertion / rendu — ${image.label}`, render: (context, number, page) => imagePlate(context, image, "Insertion — vue photoréaliste", number, page, `${image.label} — rendu produit dans ce projet.`) });
  });
  planned.push({ number: "NT.01", title: "Notes techniques", render: (context, number, page) => notesPlate(context, building, number, page) });

  const totalPages = 2 + planned.length; // couverture + sommaire + planches
  const document = new PdfDocument({ title: `${input.project.name} — DAT v${input.version}`, author: input.cabinet.name || input.author });
  const context: PlateContext = {
    document,
    input,
    reference: datReference(input.project.id, input.version),
    logo: input.logo ? document.embedJpeg(input.logo) : null,
    plates: [],
    totalPages: () => totalPages,
  };

  coverPage(context);
  contentsPage(context, planned.map((plate, index) => ({ number: plate.number, title: plate.title, page: index + 3 })));
  planned.forEach((plate, index) => {
    const pageNumber = index + 3;
    plate.render(context, plate.number, pageNumber);
    context.plates.push({ number: plate.number, title: plate.title, scale: null, page: pageNumber });
  });

  return { pdf: document.toBuffer(), plates: context.plates, pages: document.pageCount(), reference: context.reference };
}

/** Résumé lisible des planches, historisé avec la version (point 8 : « pages générées »). */
export function describePlates(plates: DatPlate[]): string[] {
  return plates.map((plate) => `${plate.number} — ${plate.title} (p. ${plate.page})`);
}

export { wrapText };
