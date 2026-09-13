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

export const UNDERSTANDING_PROMPT_VERSION = "understanding-v2";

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

const INSTRUCTION = `Tu es un lecteur de planches d'architecture scannées. Réponds UNIQUEMENT par un JSON COMPACT (sans espaces superflus), aucun texte hors JSON.
Coordonnées NORMALISÉES 0-1 (x droite, y bas), chaque point en paire [x,y].
Schéma :
{"pageRole":"plan_rdc|plan_etage|plan_toiture|facade|coupe|nomenclature|detail|site|autre",
 "buildingRegion":[[x,y],...] | null,
 "walls":[],
 "openings":[{"polygon":[[x,y],...],"type":"baie|fenetre|porte","text":"repère imprimé éventuel (ex. A10)","confidence":0-1}] (max 15, uniquement les baies/portes vitrées avec leur repère),
 "dimensions":[],
 "stairs":[{"polygon":[[x,y],...],"type":"escalier","confidence":0-1}] (max 4),
 "terraces":[{"polygon":[[x,y],...],"type":"terrasse","confidence":0-1}] (max 6),
 "pools":[{"polygon":[[x,y],...],"type":"piscine","confidence":0-1}] (max 4),
 "roofs":[], "railings":[], "vegetationZones":[],
 "annotations":[{"polygon":[[x,y],...],"type":"cartouche|texte","text":"contenu","confidence":0-1}] (max 6),
 "ignoredRegions":[{"polygon":[[x,y],...],"type":"mobilier|symbole|cartouche|marge","confidence":0-1}] (max 15)}
Règles : "walls" reste VIDE (la géométrie des murs est mesurée ailleurs). Le MOBILIER (lits, canapés, comptoirs, sanitaires, tables) va dans ignoredRegions, jamais ailleurs. Polygones simples de 4 sommets. N'invente AUCUNE dimension : ne recopie que des repères/textes réellement imprimés. Chaque tableau reste présent même vide.`;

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
    // Deux formats admis, tels qu'un modèle les rend : la paire compacte [x,y], ou l'objet {x,y}.
    if (Array.isArray(point) && point.length === 2 && typeof point[0] === "number" && typeof point[1] === "number" && Number.isFinite(point[0]) && Number.isFinite(point[1])) {
      polygon.push({ x: clamp01(point[0]), y: clamp01(point[1]) });
      continue;
    }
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
export async function understandRasterPage(input: { bytes: ArrayBuffer; pageNumber: number; userId?: string }): Promise<RasterUnderstanding | null> {
  const configured = describeConfiguredProvider(process.env, input.userId);
  if (!configured) return null;
  const key = createHash("sha256").update(new Uint8Array(input.bytes)).update(`:${UNDERSTANDING_PROMPT_VERSION}:${configured.provider}:${configured.model}:${input.pageNumber}`).digest("hex");
  const dir = process.env.PDF_PRIMITIVES_CACHE_DIR ?? join(process.cwd(), "data", "vision-understanding");
  const file = join(dir, `${key}.json`);
  try { return JSON.parse(await readFile(file, "utf8")) as RasterUnderstanding; } catch { /* pas encore comprise */ }
  // Rendu à l'échelle 1 : la compréhension n'a pas besoin de pixels fins (le CV mesure), et un
  // payload d'image léger répond en secondes là où une pleine résolution fait pendre l'appel
  // (mesuré : 313 Ko → 1,9 s ; pleine échelle → abandon après 180 s).
  const rendered = await renderPdfPage(input.bytes, input.pageNumber, 1);
  const raw = await requestVisionJson({ image: { bytes: new Uint8Array(rendered.bytes), mimeType: "image/png" }, instruction: INSTRUCTION, ...(input.userId ? { userId: input.userId } : {}) });
  const understanding = normalizeUnderstanding(raw, input.pageNumber);
  await mkdir(dir, { recursive: true });
  await writeFile(file, JSON.stringify(understanding));
  return understanding;
}
