// Lecture d'une COUPE ou d'une FAÇADE par le fournisseur vision déjà configuré (ticket
// « COUPES / FAÇADES + DAT PDF », points 1 et 2).
//
// Volontairement SÉPARÉ de plan-analysis-provider.ts : lire une coupe n'est pas lire un plan. Un
// plan donne des pièces, des murs et des ouvertures en XY ; une coupe donne des HAUTEURS, et rien
// d'autre. Le schéma structuré ci-dessous rend cette séparation impossible à contourner — il n'a
// aucun champ pour un mur, une pièce ou un niveau nouveau : une coupe ne peut donc pas, même par
// accident, créer de la géométrie (règle 1 du ticket).
//
// La capacité utilisée est "plan-analysis" : c'est la même compétence (lire un document
// d'architecture), la même clé, le même quota. Aucune capacité ni aucun fournisseur n'est inventé.
import { prepareDocumentPage } from "../document-renderer.ts";
import { describeConfiguredProvider } from "../plan-analysis-provider.ts";
import { currentUserId } from "../auth/request-context.ts";
import { resolvePlanAnalysis } from "../plan-analysis-provider.ts";
import type { ElevationReading, LevelKey, SectionReading } from "./vertical-constraints.ts";

export interface DocumentReadingInput {
  bytes: ArrayBuffer; mimeType: string; filename: string; documentId: string; documentName: string;
  levels: Array<{ key: LevelKey; name: string }>;
  /** Page de la liasse PDF où se trouve RÉELLEMENT cette coupe ou cette façade (ticket « PDF
   *  MULTIPAGE »). Absente = page 1, comme avant. */
  page?: number;
  /** Propriétaire du projet : c'est SA configuration « plan-analysis » (clé personnelle, sinon
   *  plateforme) qui paie la lecture — passé explicitement, jamais deviné du contexte. */
  userId?: string;
}

export interface DocumentReadingProvider {
  readSection(input: DocumentReadingInput): Promise<SectionReading>;
  readElevation(input: DocumentReadingInput): Promise<ElevationReading>;
  readonly providerName?: string;
  readonly model?: string;
}

const levelList = (levels: DocumentReadingInput["levels"]): string => levels.map((level) => `"${level.key}" (${level.name})`).join(", ") || "aucun";

export function buildSectionInstruction(levels: DocumentReadingInput["levels"]): string {
  return `Tu lis une COUPE architecturale (coupe verticale d'un bâtiment). Cette lecture porte UNIQUEMENT sur les hauteurs et les altitudes. Ne décris aucune pièce, aucun mur en plan, aucune surface : ce n'est pas un plan d'étage.

Les niveaux du projet, déjà établis par les plans d'étage, sont : ${levelList(levels)}. N'utilise QUE ces identifiants dans "level". Si la coupe montre un niveau qui n'est pas dans cette liste, ignore-le : une coupe ne crée jamais un niveau.

Toutes les longueurs sont en MÈTRES, jamais en centimètres ni en millimètres, quelle que soit l'unité écrite sur le document.

Ne renseigne un champ que si tu peux réellement le lire : soit une cote écrite sur le document, soit une mesure déduite d'une cote écrite et de l'échelle. Omets tout champ que tu devrais deviner — une valeur absente est toujours préférable à une valeur inventée.

- ceilingHeight : hauteur sous plafond du niveau (dessus de dalle -> sous-face du plafond) ;
- slabThickness : épaisseur du plancher AU-DESSUS de ce niveau ;
- floorElevation : altitude du plancher fini par rapport au 0.00 du projet ;
- terrainOffset : altitude du terrain naturel par rapport au 0.00 (négatif si le terrain est plus bas) ;
- totalHeight : hauteur totale du bâtiment, du terrain au point le plus haut ;
- roofPitchDegrees : pente de toiture en degrés ; ridgeHeight : hauteur du faîtage au-dessus du dernier plancher ;
- acroteriumHeight : hauteur d'acrotère si la toiture est terrasse ; roofTerrace : true seulement si la coupe montre une toiture-terrasse accessible ou un acrotère ;
- openings : position verticale des baies par niveau (sillHeight = allège, height = hauteur de la baie) ;
- stairsVisible : true si un escalier est visible en coupe ;
- confidence : 0 à 1, ta confiance réelle dans la lisibilité des cotes de ce document.`;
}

export function buildElevationInstruction(levels: DocumentReadingInput["levels"]): string {
  return `Tu lis une FAÇADE (élévation) d'un bâtiment. Cette lecture sert à VÉRIFIER un modèle déjà construit à partir des plans, jamais à le construire : ne décris aucune pièce et aucun mur intérieur.

Les niveaux du projet sont : ${levelList(levels)}. N'utilise QUE ces identifiants dans "level".

Toutes les longueurs sont en MÈTRES. Ne renseigne un champ que si tu peux réellement le lire ou le déduire d'une cote écrite ; omets-le sinon.

- orientation : "nord", "sud", "est", "ouest", ou "inconnue" si le document ne le dit pas ;
- floorCount : nombre de niveaux HABITABLES visibles (ne compte ni les combles non aménagés ni la toiture) ;
- levels : pour CHAQUE niveau dont une cote d'altitude est réellement écrite sur le dessin (repères du type « Niveau dalle +4.65m », « +0.20m », « ±0.00 »), renseigne floorElevation (altitude du plancher fini de ce niveau, par rapport au 0.00 du projet) et, si deux repères successifs permettent de la calculer sans ambiguïté, ceilingHeight (hauteur libre de ce niveau). N'invente jamais une altitude : si la cote n'est pas écrite, omets le niveau. Une façade ne crée aucun niveau — n'utilise que les identifiants listés ci-dessus ;
- openings : par niveau, allège (sillHeight), hauteur de baie (height) et nombre d'ouvertures visibles (count) ;
- ridgeHeight : hauteur du faîtage au-dessus du dernier plancher ; roofPitchDegrees : pente visible en degrés ;
- totalHeight : hauteur totale visible, du terrain au point le plus haut ;
- confidence : 0 à 1, ta confiance réelle dans la lisibilité de ce document.`;
}

// Schémas STRICTS : OpenRouter refuse la requête si le fournisseur choisi ne sait pas les honorer
// (require_parameters), donc soit la réponse a exactement cette forme, soit l'appel échoue — jamais
// un texte libre réinterprété à la main.
export const sectionReadingSchema = {
  type: "object",
  additionalProperties: false,
  required: ["levels", "openings", "confidence"],
  properties: {
    levels: { type: "array", items: { type: "object", additionalProperties: false, required: ["level"], properties: { level: { type: "string" }, ceilingHeight: { type: ["number", "null"] }, slabThickness: { type: ["number", "null"] }, floorElevation: { type: ["number", "null"] } } } },
    terrainOffset: { type: ["number", "null"] },
    totalHeight: { type: ["number", "null"] },
    roofPitchDegrees: { type: ["number", "null"] },
    ridgeHeight: { type: ["number", "null"] },
    acroteriumHeight: { type: ["number", "null"] },
    roofTerrace: { type: ["boolean", "null"] },
    openings: { type: "array", items: { type: "object", additionalProperties: false, required: ["level"], properties: { level: { type: "string" }, sillHeight: { type: ["number", "null"] }, height: { type: ["number", "null"] } } } },
    stairsVisible: { type: ["boolean", "null"] },
    confidence: { type: "number" },
  },
} as const;

export const elevationReadingSchema = {
  type: "object",
  additionalProperties: false,
  required: ["openings", "confidence"],
  properties: {
    orientation: { type: ["string", "null"], enum: ["nord", "sud", "est", "ouest", "inconnue", null] },
    floorCount: { type: ["number", "null"] },
    levels: { type: "array", items: { type: "object", additionalProperties: false, required: ["level"], properties: { level: { type: "string" }, ceilingHeight: { type: ["number", "null"] }, floorElevation: { type: ["number", "null"] } } } },
    openings: { type: "array", items: { type: "object", additionalProperties: false, required: ["level"], properties: { level: { type: "string" }, sillHeight: { type: ["number", "null"] }, height: { type: ["number", "null"] }, count: { type: ["number", "null"] } } } },
    ridgeHeight: { type: ["number", "null"] },
    roofPitchDegrees: { type: ["number", "null"] },
    totalHeight: { type: ["number", "null"] },
    confidence: { type: "number" },
  },
} as const;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const optionalNumber = (value: unknown): number | undefined => (typeof value === "number" && Number.isFinite(value) ? value : undefined);
const clampConfidence = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0);
const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** Convertit la réponse BRUTE du fournisseur en lecture exploitable. Tout ce qui n'est pas un
 *  nombre exploitable disparaît ici : les bornes de vraisemblance, elles, sont appliquées plus loin
 *  (voir vertical-constraints.ts) — un seul endroit décide de ce qui est plausible. */
export function parseSectionReading(raw: unknown, meta: { documentId: string; documentName: string; allowedLevels: Set<LevelKey> }): SectionReading {
  const source = isRecord(raw) ? raw : {};
  const levels = asArray(source.levels).flatMap((entry) => {
    if (!isRecord(entry) || typeof entry.level !== "string" || !meta.allowedLevels.has(entry.level)) return [];
    return [{ level: entry.level, ceilingHeight: optionalNumber(entry.ceilingHeight), slabThickness: optionalNumber(entry.slabThickness), floorElevation: optionalNumber(entry.floorElevation) }];
  });
  const openings = asArray(source.openings).flatMap((entry) => {
    if (!isRecord(entry) || typeof entry.level !== "string" || !meta.allowedLevels.has(entry.level)) return [];
    return [{ level: entry.level, sillHeight: optionalNumber(entry.sillHeight), height: optionalNumber(entry.height) }];
  });
  return {
    documentId: meta.documentId,
    documentName: meta.documentName,
    levels,
    openings,
    terrainOffset: optionalNumber(source.terrainOffset),
    totalHeight: optionalNumber(source.totalHeight),
    roofPitchDegrees: optionalNumber(source.roofPitchDegrees),
    ridgeHeight: optionalNumber(source.ridgeHeight),
    acroteriumHeight: optionalNumber(source.acroteriumHeight),
    ...(typeof source.roofTerrace === "boolean" ? { roofTerrace: source.roofTerrace } : {}),
    ...(typeof source.stairsVisible === "boolean" ? { stairsVisible: source.stairsVisible } : {}),
    confidence: clampConfidence(source.confidence),
  };
}

const ORIENTATIONS = new Set(["nord", "sud", "est", "ouest"]);

export function parseElevationReading(raw: unknown, meta: { documentId: string; documentName: string; allowedLevels: Set<LevelKey> }): ElevationReading {
  const source = isRecord(raw) ? raw : {};
  // Les cotes d'altitude LUES sur la façade (« Niveau dalle +4.65m »). Filtrées sur les niveaux
  // réellement présents dans le dossier, exactement comme pour une coupe : une façade ne crée
  // jamais un niveau, elle ne peut que coter ceux qui existent déjà.
  const levels = asArray(source.levels).flatMap((entry) => {
    if (!isRecord(entry) || typeof entry.level !== "string" || !meta.allowedLevels.has(entry.level)) return [];
    return [{ level: entry.level, ceilingHeight: optionalNumber(entry.ceilingHeight), floorElevation: optionalNumber(entry.floorElevation) }];
  });
  const openings = asArray(source.openings).flatMap((entry) => {
    if (!isRecord(entry) || typeof entry.level !== "string" || !meta.allowedLevels.has(entry.level)) return [];
    return [{ level: entry.level, sillHeight: optionalNumber(entry.sillHeight), height: optionalNumber(entry.height), count: optionalNumber(entry.count) }];
  });
  return {
    documentId: meta.documentId,
    documentName: meta.documentName,
    orientation: typeof source.orientation === "string" && ORIENTATIONS.has(source.orientation) ? (source.orientation as ElevationReading["orientation"]) : "inconnue",
    floorCount: optionalNumber(source.floorCount),
    levels,
    openings,
    ridgeHeight: optionalNumber(source.ridgeHeight),
    roofPitchDegrees: optionalNumber(source.roofPitchDegrees),
    totalHeight: optionalNumber(source.totalHeight),
    confidence: clampConfidence(source.confidence),
  };
}

interface OpenRouterChatResult { choices?: Array<{ message?: { content?: string } }> }

/** Même endpoint, mêmes en-têtes et même mécanique de sortie structurée que
 *  OpenRouterPlanAnalysisProvider — seule l'instruction et le schéma changent. */
export class OpenRouterDocumentReadingProvider implements DocumentReadingProvider {
  readonly providerName = "openrouter";
  readonly model = describeConfiguredProvider()?.model;

  private async call(input: DocumentReadingInput, instruction: string, schemaName: string, schema: Record<string, unknown>): Promise<unknown> {
    // Même résolution que l'analyse de plan, pour le propriétaire du projet (voir resolvePlanAnalysis).
    const resolution = resolvePlanAnalysis(input.userId ?? currentUserId());
    const configured = resolution.configured;
    if (!configured || configured.provider !== "openrouter") throw new Error("DOCUMENT_READING_PROVIDER_NOT_CONFIGURED");
    const apiKey = resolution.apiKey;
    if (!apiKey) throw new Error("DOCUMENT_READING_PROVIDER_NOT_CONFIGURED");
    const document = await prepareDocumentPage({ bytes: input.bytes, mimeType: input.mimeType, filename: input.filename, ...(input.page ? { page: input.page } : {}) });
    const encoded = Buffer.from(document.bytes).toString("base64");
    const configuredTimeout = Number(process.env.PLAN_ANALYSIS_TIMEOUT_MS || 45_000);
    const timeout = Number.isFinite(configuredTimeout) && configuredTimeout > 0 ? configuredTimeout : 45_000;
    const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(timeout),
      body: JSON.stringify({
        model: configured.model,
        temperature: 0,
        provider: { require_parameters: true },
        response_format: { type: "json_schema", json_schema: { name: schemaName, strict: true, schema } },
        messages: [{ role: "user", content: [
          { type: "text", text: instruction },
          { type: "image_url", image_url: { url: `data:${document.mimeType};base64,${encoded}` } },
        ] }],
      }),
    });
    if (!response.ok) throw new Error(`DOCUMENT_READING_FAILED_${response.status}`);
    const result = await response.json() as OpenRouterChatResult;
    const text = result.choices?.[0]?.message?.content;
    if (!text) throw new Error("DOCUMENT_READING_EMPTY_RESULT");
    try { return JSON.parse(text); } catch { throw new Error("DOCUMENT_READING_INVALID_JSON"); }
  }

  async readSection(input: DocumentReadingInput): Promise<SectionReading> {
    const raw = await this.call(input, buildSectionInstruction(input.levels), "architecture_section_reading", sectionReadingSchema as unknown as Record<string, unknown>);
    return parseSectionReading(raw, { documentId: input.documentId, documentName: input.documentName, allowedLevels: new Set(input.levels.map((level) => level.key)) });
  }

  async readElevation(input: DocumentReadingInput): Promise<ElevationReading> {
    const raw = await this.call(input, buildElevationInstruction(input.levels), "architecture_elevation_reading", elevationReadingSchema as unknown as Record<string, unknown>);
    return parseElevationReading(raw, { documentId: input.documentId, documentName: input.documentName, allowedLevels: new Set(input.levels.map((level) => level.key)) });
  }
}

/** `null` tant qu'aucun fournisseur vision n'est configuré : la reconstruction continue alors
 *  exactement comme avant ce ticket (plans de niveau seuls), sans jamais fabriquer de hauteurs. */
export function getDocumentReadingProvider(userId: string | undefined = currentUserId()): DocumentReadingProvider | null {
  const configured = describeConfiguredProvider(process.env, userId);
  if (!configured || configured.provider !== "openrouter") return null;
  return new OpenRouterDocumentReadingProvider();
}
