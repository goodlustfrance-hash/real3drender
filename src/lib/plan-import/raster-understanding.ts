// COMPRÉHENSION SÉMANTIQUE D'UNE PAGE DE PLAN SCANNÉ (mission « PIPELINE RASTER PROFESSIONNEL »).
//
// Le CV local reste seul responsable des MESURES (deskew, traits, contours, échelle, candidats
// géométriques) ; cette couche ne fait que COMPRENDRE la page : quelles zones sont du bâtiment, du
// mobilier, de l'eau, des baies, et quels repères y sont écrits. Elle produit un JSON STRICT de
// CANDIDATS en coordonnées normalisées (0-1) — jamais une dimension métrique inventée. Chaque
// candidat ne devient canonique que s'il est MESURÉ dans l'image par le CV (voir la réconciliation
// dans pdf-vector-plan.ts) : c'est la garde anti-hallucination structurelle du pipeline.
//
// ÉCONOMIE : aucun appel n'est fait tant qu'aucun fournisseur multimodal n'est configuré
// (requestVisionJson refuse) ; chaque page comprise est cachée par SHA256 (octets + page + version
// du prompt + modèle) — une page déjà comprise n'est jamais refacturée.
import { createHash } from "node:crypto";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { renderPdfPage } from "../projects/pdf-pages.ts";
import { requestVisionJson, describeConfiguredProvider } from "../plan-analysis-provider.ts";

export const UNDERSTANDING_PROMPT_VERSION = "understanding-v1";

/** Un candidat sémantique : polygone en coordonnées normalisées de la PAGE (0-1), type libre mais
 *  listé, repère écrit éventuel (texte copié tel quel, jamais interprété en dimension), confiance
 *  du modèle. Aucune dimension : la géométrie métrique vient du CV. */
export interface UnderstandingCandidate {
  polygon: Array<{ x: number; y: number }>;
  type: string;
  text?: string;
  confidence: number;
}

export interface RasterUnderstanding {
  promptVersion: string;
  page: number;
  pageRole: string;
  buildingRegion?: Array<{ x: number; y: number }>;
  walls: UnderstandingCandidate[];
  openings: UnderstandingCandidate[];
  dimensions: UnderstandingCandidate[];
  stairs: UnderstandingCandidate[];
  terraces: UnderstandingCandidate[];
  pools: UnderstandingCandidate[];
  roofs: UnderstandingCandidate[];
  railings: UnderstandingCandidate[];
  vegetationZones: UnderstandingCandidate[];
  annotations: UnderstandingCandidate[];
  ignoredRegions: UnderstandingCandidate[];
}

const INSTRUCTION = `Tu es un lecteur de planches d'architecture scannées. Analyse cette page et réponds UNIQUEMENT par un objet JSON valide, sans aucun texte hors JSON.
Schéma (toutes les coordonnées sont NORMALISÉES 0-1 relatives à la page : x vers la droite, y vers le bas) :
{
 "pageRole": "plan_rdc" | "plan_etage" | "plan_toiture" | "facade" | "coupe" | "nomenclature" | "detail" | "site" | "autre",
 "buildingRegion": [{x,y}] | null,
 "walls": [{"polygon":[{x,y}],"type":"mur|cloison|refend","text":"repère écrit éventuel","confidence":0-1}],
 "openings": [{"polygon":[{x,y}],"type":"baie|fenetre|porte|portail","text":"repère écrit éventuel (ex. A10)","confidence":0-1}],
 "dimensions": [{"polygon":[{x,y}],"type":"cote","text":"valeur imprimée éventuelle","confidence":0-1}],
 "stairs": [{"polygon":[{x,y}],"type":"escalier","confidence":0-1}],
 "terraces": [{"polygon":[{x,y}],"type":"terrasse","confidence":0-1}],
 "pools": [{"polygon":[{x,y}],"type":"piscine|bassin","confidence":0-1}],
 "roofs": [{"polygon":[{x,y}],"type":"toiture","confidence":0-1}],
 "railings": [{"polygon":[{x,y}],"type":"garde-corps","confidence":0-1}],
 "vegetationZones": [{"polygon":[{x,y}],"type":"vegetation","confidence":0-1}],
 "annotations": [{"polygon":[{x,y}],"type":"texte|cartouche|logo","text":"contenu","confidence":0-1}],
 "ignoredRegions": [{"polygon":[{x,y}],"type":"mobilier|symbole|cote|cartouche|marge","confidence":0-1}]
}
Règles STRICTES :
- Entoure chaque zone par un polygone SIMPLE (4-8 sommets) collé à ce qui est dessiné.
- Le mobilier (lits, canapés, comptoirs, sanitaires, tables) va dans ignoredRegions, JAMAIS dans walls.
- N'invente AUCUNE dimension métrique : ne recopie que des repères/textes réellement imprimés.
- ignoredRegions couvre aussi cartouches, logos, tableaux de texte et zones de marge hors dessin.
- Si la page n'est pas un dessin d'architecture, mets pageRole correct et des tableaux vides.`;

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/** Un candidat n'est gardé que s'il est PLAUSIBLE : polygone fermé de 3-12 sommets à coordonnées
 *  finies, confiance déclarée. Le modèle peut se tromper de forme — la réconciliation CV le
 *  rappellera à l'ordre ; il ne peut pas se permettre d'être illisible. */
function candidateOf(raw: unknown): UnderstandingCandidate | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  const polygonRaw = record.polygon;
  if (!Array.isArray(polygonRaw) || polygonRaw.length < 3 || polygonRaw.length > 12) return null;
  const polygon: Array<{ x: number; y: number }> = [];
  for (const point of polygonRaw) {
    if (!point || typeof point !== "object") return null;
    const { x, y } = point as Record<string, unknown>;
    if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y)) return null;
    polygon.push({ x: clamp01(x), y: clamp01(y) });
  }
  const type = typeof record.type === "string" && record.type.trim() ? record.type.trim().slice(0, 40) : "region";
  const confidence = typeof record.confidence === "number" && Number.isFinite(record.confidence) ? clamp01(record.confidence) : 0.5;
  const text = typeof record.text === "string" && record.text.trim() ? record.text.trim().slice(0, 80) : undefined;
  return { polygon, type, ...(text !== undefined ? { text } : {}), confidence };
}

function candidatesOf(raw: unknown): UnderstandingCandidate[] {
  return Array.isArray(raw) ? raw.map(candidateOf).filter((entry): entry is UnderstandingCandidate => entry !== null) : [];
}

function regionOf(raw: unknown): Array<{ x: number; y: number }> | undefined {
  const candidate = candidateOf(raw === null || !Array.isArray(raw) ? { polygon: raw } : { polygon: raw });
  return candidate?.polygon;
}

/** Valide et normalise la réponse brute du modèle : champ hors schéma ignoré, coordonnée serrée
 *  sur [0,1], candidat illisible rejeté. Le résultat est TOUJOURS un objet complet — un modèle
 *  bavard ne peut pas faire planter le pipeline. */
export function normalizeUnderstanding(raw: unknown, page: number): RasterUnderstanding {
  const record = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const pageRole = typeof record.pageRole === "string" && record.pageRole.trim() ? record.pageRole.trim().slice(0, 40) : "autre";
  return {
    promptVersion: UNDERSTANDING_PROMPT_VERSION,
    page,
    pageRole,
    buildingRegion: regionOf(record.buildingRegion),
    walls: candidatesOf(record.walls),
    openings: candidatesOf(record.openings),
    dimensions: candidatesOf(record.dimensions),
    stairs: candidatesOf(record.stairs),
    terraces: candidatesOf(record.terraces),
    pools: candidatesOf(record.pools),
    roofs: candidatesOf(record.roofs),
    railings: candidatesOf(record.railings),
    vegetationZones: candidatesOf(record.vegetationZones),
    annotations: candidatesOf(record.annotations),
    ignoredRegions: candidatesOf(record.ignoredRegions),
  };
}

/** Comprend une page d'un PDF scanné : rendu, appel vision, validation, cache. `null` quand aucun
 *  fournisseur multimodal n'est configuré — le pipeline retombe alors exactement sur son chemin
 *  CV seul, sans erreur nouvelle (fallback économique). */
export async function understandRasterPage(input: { bytes: ArrayBuffer; pageNumber: number }): Promise<RasterUnderstanding | null> {
  if (!describeConfiguredProvider()) return null;
  const configured = describeConfiguredProvider()!;
  const key = createHash("sha256").update(new Uint8Array(input.bytes)).update(`:${UNDERSTANDING_PROMPT_VERSION}:${configured.provider}:${configured.model}:${input.pageNumber}`).digest("hex");
  const dir = process.env.PDF_PRIMITIVES_CACHE_DIR ?? join(process.cwd(), "data", "vision-understanding");
  const file = join(dir, `${key}.json`);
  try { return JSON.parse(await readFile(file, "utf8")) as RasterUnderstanding; } catch { /* pas encore comprise */ }
  const rendered = await renderPdfPage(input.bytes, input.pageNumber, 2);
  const raw = await requestVisionJson({ image: { bytes: new Uint8Array(rendered.bytes), mimeType: "image/png" }, instruction: INSTRUCTION });
  const understanding = normalizeUnderstanding(raw, input.pageNumber);
  await mkdir(dir, { recursive: true });
  await writeFile(file, JSON.stringify(understanding));
  return understanding;
}
