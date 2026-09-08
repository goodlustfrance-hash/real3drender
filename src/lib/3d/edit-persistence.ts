import type { SceneEdits, SceneEditsDocument, SceneEditsLoadResult } from "./types";
import { createSceneEdits, isSceneEdits } from "./scene-edits.ts";

export const EDITS_DOCUMENT_FORMAT = "real3drender.scene-edits";
export const EDITS_DOCUMENT_VERSION = 9;
export const PLAN_SCHEMA_VERSION = "1.0";

/** Migrations d'un document d'édition d'une version vers la suivante. La migration 1 -> 2 ajoute
 *  addedFurniture/deletedFurniture/wallMaterials (étape "fondation Materials + Asset Catalog") :
 *  un document v1 n'en avait jamais entendu parler, ils sont donc réputés vides. La migration
 *  2 -> 3 ajoute de la même façon environmentId/lightingId/cameraViews/activeCameraViewId (étape
 *  "Lighting / Environment / Camera") : un document v2 n'en avait jamais entendu parler non plus.
 *  La migration 3 -> 4 ajoute roomMaterials/furnitureVariants (étape "Asset & Material Foundation",
 *  Phase 4), même principe. La migration 4 -> 5 ajoute furnitureAssets (étape "Smart Placement +
 *  Duplication + Replace"), même principe. La migration 5 -> 6 ajoute la structure éditable
 *  (addedWalls/deletedWalls/addedOpenings/deletedOpenings) ainsi que roof/exterior (étape
 *  "AUTHORING 3D + BIBLIOTHÈQUE PRO") : un projet antérieur n'a ni mur ajouté, ni toit, ni extérieur.
 *  La migration 7 -> 8 ajoute les niveaux éditables
 *  (levels/addedLevels/deletedLevels), même principe : un projet antérieur n'a jamais touché à ses
 *  niveaux. La migration 6 -> 7 ajoute `seasonId` (étape "PASSE CIBLÉE STUDIO 3D", point 3), même principe :
 *  aucun projet antérieur n'avait de saison. Le format extérieur (format/planSchemaVersion/savedAt) ne change pas,
 *  seul `edits` est réécrit ; `migrate()` (plus bas) enchaîne ces étapes automatiquement, un
 *  document v1 traverse donc les trois migrations à la suite jusqu'à EDITS_DOCUMENT_VERSION. */
export const EDITS_MIGRATIONS: Record<number, (document: Record<string, unknown>) => Record<string, unknown>> = {
  1: (document) => {
    const rawEdits = document.edits;
    if (!rawEdits || typeof rawEdits !== "object" || Array.isArray(rawEdits)) return { ...document, version: 2 };
    const edits = rawEdits as Record<string, unknown>;
    return {
      ...document,
      version: 2,
      edits: {
        ...edits,
        version: "2",
        addedFurniture: Array.isArray(edits.addedFurniture) ? edits.addedFurniture : [],
        deletedFurniture: Array.isArray(edits.deletedFurniture) ? edits.deletedFurniture : [],
        wallMaterials: edits.wallMaterials && typeof edits.wallMaterials === "object" && !Array.isArray(edits.wallMaterials) ? edits.wallMaterials : {},
      },
    };
  },
  2: (document) => {
    const rawEdits = document.edits;
    if (!rawEdits || typeof rawEdits !== "object" || Array.isArray(rawEdits)) return { ...document, version: 3 };
    const edits = rawEdits as Record<string, unknown>;
    return {
      ...document,
      version: 3,
      edits: {
        ...edits,
        version: "3",
        environmentId: typeof edits.environmentId === "string" ? edits.environmentId : null,
        lightingId: typeof edits.lightingId === "string" ? edits.lightingId : null,
        cameraViews: Array.isArray(edits.cameraViews) ? edits.cameraViews : [],
        activeCameraViewId: typeof edits.activeCameraViewId === "string" ? edits.activeCameraViewId : null,
      },
    };
  },
  3: (document) => {
    const rawEdits = document.edits;
    if (!rawEdits || typeof rawEdits !== "object" || Array.isArray(rawEdits)) return { ...document, version: 4 };
    const edits = rawEdits as Record<string, unknown>;
    return {
      ...document,
      version: 4,
      edits: {
        ...edits,
        version: "4",
        roomMaterials: edits.roomMaterials && typeof edits.roomMaterials === "object" && !Array.isArray(edits.roomMaterials) ? edits.roomMaterials : {},
        furnitureVariants: edits.furnitureVariants && typeof edits.furnitureVariants === "object" && !Array.isArray(edits.furnitureVariants) ? edits.furnitureVariants : {},
      },
    };
  },
  4: (document) => {
    const rawEdits = document.edits;
    if (!rawEdits || typeof rawEdits !== "object" || Array.isArray(rawEdits)) return { ...document, version: 5 };
    const edits = rawEdits as Record<string, unknown>;
    return {
      ...document,
      version: 5,
      edits: {
        ...edits,
        version: "5",
        furnitureAssets: edits.furnitureAssets && typeof edits.furnitureAssets === "object" && !Array.isArray(edits.furnitureAssets) ? edits.furnitureAssets : {},
      },
    };
  },
  5: (document) => {
    const rawEdits = document.edits;
    if (!rawEdits || typeof rawEdits !== "object" || Array.isArray(rawEdits)) return { ...document, version: 6 };
    const edits = rawEdits as Record<string, unknown>;
    return {
      ...document,
      version: 6,
      edits: {
        ...edits,
        version: "6",
        addedWalls: Array.isArray(edits.addedWalls) ? edits.addedWalls : [],
        deletedWalls: Array.isArray(edits.deletedWalls) ? edits.deletedWalls : [],
        addedOpenings: Array.isArray(edits.addedOpenings) ? edits.addedOpenings : [],
        deletedOpenings: Array.isArray(edits.deletedOpenings) ? edits.deletedOpenings : [],
        // `roof` doit exister et valoir explicitement `null` : un projet antérieur n'a jamais eu de
        // toit, ce n'est pas une information manquante mais une absence réelle.
        roof: edits.roof && typeof edits.roof === "object" && !Array.isArray(edits.roof) ? edits.roof : null,
        exterior: Array.isArray(edits.exterior) ? edits.exterior : [],
      },
    };
  },
  6: (document) => {
    const rawEdits = document.edits;
    if (!rawEdits || typeof rawEdits !== "object" || Array.isArray(rawEdits)) return { ...document, version: 7 };
    const edits = rawEdits as Record<string, unknown>;
    return {
      ...document,
      version: 7,
      edits: {
        ...edits,
        version: "7",
        // `seasonId` explicitement `null` : un projet antérieur n'avait aucune saison, et l'absence
        // de saison EST l'état neutre (palette de végétation par défaut, ambiance inchangée) — pas
        // une information manquante qu'il faudrait deviner.
        seasonId: typeof edits.seasonId === "string" ? edits.seasonId : null,
      },
    };
  },
  7: (document) => {
    const rawEdits = document.edits;
    if (!rawEdits || typeof rawEdits !== "object" || Array.isArray(rawEdits)) return { ...document, version: 8 };
    const edits = rawEdits as Record<string, unknown>;
    return {
      ...document,
      version: 8,
      edits: {
        ...edits,
        version: "8",
        // Niveaux éditables (ticket « NIVEAUX + TOITURE/TERRASSE ») : un projet antérieur n'a jamais
        // renommé, ajouté ni masqué de niveau — ses niveaux sont exactement ceux du ProjectPlan.
        levels: edits.levels && typeof edits.levels === "object" && !Array.isArray(edits.levels) ? edits.levels : {},
        addedLevels: Array.isArray(edits.addedLevels) ? edits.addedLevels : [],
        deletedLevels: Array.isArray(edits.deletedLevels) ? edits.deletedLevels : [],
      },
    };
  },
  8: (document) => {
    const rawEdits = document.edits;
    if (!rawEdits || typeof rawEdits !== "object" || Array.isArray(rawEdits)) return { ...document, version: 9 };
    const edits = rawEdits as Record<string, unknown>;
    // v8 -> v9 : `tour` (visite virtuelle 360°). Aucun projet antérieur n'a de points de visite ;
    // un tableau vide signifie simplement « aucune visite créée », et la scène se comporte
    // exactement comme avant.
    return { ...document, version: 9, edits: { ...edits, version: "9", tour: Array.isArray(edits.tour) ? edits.tour : [] } };
  },
};

export function createEditsDocument(edits: SceneEdits, options: { savedAt?: string } = {}): SceneEditsDocument { return { format: EDITS_DOCUMENT_FORMAT, version: EDITS_DOCUMENT_VERSION, planSchemaVersion: PLAN_SCHEMA_VERSION, edits, ...(options.savedAt ? { savedAt: options.savedAt } : {}) }; }

export function serializeEditsDocument(document: SceneEditsDocument): string { return JSON.stringify(document); }

function migrate(document: Record<string, unknown>): { ok: true; document: Record<string, unknown>; from: number | null } | { ok: false; reason: string } {
  const version = document.version;
  if (typeof version !== "number" || !Number.isInteger(version) || version <= 0) return { ok: false, reason: "version d'édition inconnue" };
  if (version > EDITS_DOCUMENT_VERSION) return { ok: false, reason: "version d'édition inconnue" };
  if (version === EDITS_DOCUMENT_VERSION) return { ok: true, document, from: null };
  let current = document;
  for (let step = version; step < EDITS_DOCUMENT_VERSION; step += 1) { const migration = EDITS_MIGRATIONS[step]; if (!migration) return { ok: false, reason: `aucune migration disponible depuis la version ${step}` }; current = migration(current); }
  return { ok: true, document: current, from: version };
}

export function loadEditsDocument(json: string): SceneEditsLoadResult {
  let parsed: unknown;
  try { parsed = JSON.parse(json); } catch { return { ok: false, reason: "JSON invalide" }; }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { ok: false, reason: "document d'édition invalide" };
  const candidate = parsed as Record<string, unknown>;
  if (candidate.format !== EDITS_DOCUMENT_FORMAT) return { ok: false, reason: "format de document inconnu" };
  const migrated = migrate(candidate);
  if (!migrated.ok) return { ok: false, reason: migrated.reason };
  const value = migrated.document;
  if (value.planSchemaVersion !== PLAN_SCHEMA_VERSION) return { ok: false, reason: "version de ProjectPlan incompatible" };
  if (!isSceneEdits(value.edits)) return { ok: false, reason: "contenu d'édition invalide" };
  return { ok: true, document: { format: EDITS_DOCUMENT_FORMAT, version: EDITS_DOCUMENT_VERSION, planSchemaVersion: PLAN_SCHEMA_VERSION, edits: value.edits, ...(typeof value.savedAt === "string" ? { savedAt: value.savedAt } : {}) }, migratedFrom: migrated.from };
}

/** Point d'entrée du rechargement : ne rend jamais la scène incohérente, un document
 *  illisible retombe simplement sur un état sans modification. */
export function restoreSceneEdits(json: string | null | undefined): SceneEdits { if (!json) return createSceneEdits(); const result = loadEditsDocument(json); return result.ok ? result.document.edits : createSceneEdits(); }

export function normalizeInitialEdits(edits: SceneEdits | null | undefined): SceneEdits { return edits && isSceneEdits(edits) ? edits : createSceneEdits(); }
