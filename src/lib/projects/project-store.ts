import { createProjectAssetDuplicator } from "./duplicate-project-assets.ts";
import { projectDocumentFileStore } from "./project-document-store.ts";
import { projectIdeaStore } from "./project-idea-store.ts";
import { createLocalMediaStorage } from "../media/media-storage.ts";
import { preserveArchitecturalLayers } from '../architecture/persistence.ts';
import { reconstructBuilding } from "../building/reconstruct.ts";
import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ProjectPlan } from "../../types";
import type { SceneEdits, SceneEditsDocument } from "../3d/types";
import { createEditsDocument, loadEditsDocument } from "../3d/edit-persistence.ts";
import type { PhotoRedesignProposal, ProjectSourceType, ProjectSummary } from "./project-types.ts";
import { PROJECT_DOCUMENT_TYPES, type ProjectDocument } from "./project-document.ts";
import { PDF_PAGE_TYPES, type PdfPageType } from "./pdf-page-classification.ts";
import { readArchitectureAnalysis, type ArchitectureAnalysis } from "../architecture/architecture-analysis.ts";

export type { PhotoRedesignProposal, ProjectSourceType, ProjectSummary } from "./project-types.ts";
export { sourceTypeLabel } from "./project-types.ts";

// Nombre de propositions conservées par projet "photo" (voir appendPhotoProposal ci-dessous) : un
// historique utile pour comparer, jamais une croissance illimitée du fichier JSON du projet — la
// plus ANCIENNE est retirée au-delà de cette limite, jamais la plus récente.
export const MAX_PHOTO_PROPOSALS = 12;

// Enveloppe de persistance volontairement distincte du schemaVersion interne à ProjectPlan :
// `plan` reste aujourd'hui l'unique représentation de scène connue d'un projet sauvegardé. Un
// futur format générique (SceneDocument, couvrant aussi les imports gltf/ifc/...) pourra être
// ajouté comme un champ optionnel supplémentaire (ex. sceneDocument?: SceneDocument) sans jamais
// retirer ni retyper `plan` : les projets déjà sauvegardés restent valides tels quels.
//
// `edits` réutilise tel quel le document versionné déjà défini par edit-persistence.ts
// (SceneEditsDocument : format/version/planSchemaVersion/edits/savedAt) plutôt que de stocker un
// SceneEdits brut ou d'inventer un second format de sérialisation — c'est le même mécanisme que
// celui prévu pour un futur export/import de scène. Une édition ne modifie JAMAIS `plan` : le
// ProjectPlan analysé reste la donnée de référence, `edits` n'est qu'une couche de overrides
// appliquée dessus au rendu (voir applyFurnitureEdits/applyWallEdits/applyOpeningEdits).
// photo/photoProposals (étapes "Photo → Imagine" puis "Photo Studio V1") : un projet sourceType
// "photo" n'a et n'aura jamais de `plan` — voir ProjectSourceType (project-types.ts) pour pourquoi
// aucune géométrie n'est jamais fabriquée à partir d'une simple photo. `photo` est la photo
// ORIGINALE (data URI), fixée une seule fois (voir appendPhotoProposal : le premier appel réussi
// l'établit, plus jamais modifiée ensuite) — elle reste la seule référence affichée dans le volet
// "Original" du comparateur, quel que soit ce dont dérive chaque proposition de `photoProposals`
// (l'originale ou une version précédente, édition progressive non destructive, voir
// PhotoRedesignProposal.basedOn côté client). Contrairement aux rendus 3D (voir render-store.ts, volontairement séparés de
// SavedProject pour ne jamais alourdir CHAQUE lecture/écriture de projet), la photo et ses
// propositions vivent ICI, dans le fichier JSON propre à CE projet : un projet "photo" est de toute
// façon un fichier séparé des autres, et l'historique reste borné (voir MAX_PHOTO_PROPOSALS). `plan`
// et `photo` restent tous deux présents sur CHAQUE SavedProject (jamais un type union à la place) :
// un projet "plan-analysis" a simplement `photo: null`/`photoProposals: []` pour toujours, et
// réciproquement — la même forme de données pour tous, discriminée par sourceType à la lecture,
// jamais deux formes de SavedProject à gérer séparément.
export interface SavedProject {
  id: string;
  userId: string;
  name: string;
  sourceType: ProjectSourceType;
  createdAt: string;
  updatedAt: string;
  plan: ProjectPlan | null;
  edits: SceneEditsDocument | null;
  photo: string | null;
  photoProposals: PhotoRedesignProposal[];
  /** Le DOSSIER du projet (ticket « PATCH PRODUIT COMPLET », points 4 et 5) : RDC, étages, toiture,
   *  plan masse, façades, coupes, références. Absent des projets créés avant cette étape — lu comme
   *  un tableau vide, jamais migré : un projet mono-plan reste valide tel quel. Le contenu binaire
   *  des documents ne vit PAS ici (voir project-documents/ sur disque) : un dossier d'architecte
   *  pèse des dizaines de mégaoctets, les recopier dans le JSON du projet le rendrait illisible. */
  documents: ProjectDocument[];
  /** Ce que le croisement des documents (plans + coupes + façades) a produit — hauteurs retenues,
   *  origine de chaque valeur, incohérences détectées, contribution de chaque document (ticket
   *  « COUPES / FAÇADES »). `null` pour tout projet reconstruit avant ce ticket, ou dont le dossier
   *  ne contient ni coupe ni façade : aucune migration, le projet reste valide tel quel. */
  architecture: ArchitectureAnalysis | null;
}

// ProjectSummary est défini dans project-types.ts (sans dépendance serveur) : toProjectSummary
// reste ici puisqu'il consomme SavedProject (qui, lui, dépend de ProjectPlan/SceneEditsDocument).
export function toProjectSummary(project: SavedProject): ProjectSummary {
  return { id: project.id, name: project.name, sourceType: project.sourceType, updatedAt: project.updatedAt, hasScene: project.plan !== null || project.photo !== null };
}

export class ProjectPhotoConflictError extends Error {}

export class ProjectNotFoundError extends Error {
  constructor() {
    super("PROJECT_NOT_FOUND");
  }
}

// Interface minimale consommée par plan-analyze-handler.ts : ce module n'a besoin de rien d'autre
// que "sauvegarder le plan d'un projet qui m'appartient", jamais de create()/getForUser()/list().
export interface ProjectPlanSaver {
  savePlanIfOwned(id: string, userId: string, plan: ProjectPlan): Promise<SavedProject>;
}

// Interface minimale consommée par save-edits-handler.ts.
export interface ProjectEditsSaver {
  saveEditsIfOwned(id: string, userId: string, edits: SceneEdits): Promise<SavedProject>;
}

// Interface minimale consommée par photo-redesign-handler.ts (étape "Photo → Imagine") : établit
// la photo ORIGINALE au premier appel réussi pour ce projet (jamais modifiée ensuite, voir
// appendPhotoProposal) et ajoute une proposition à l'historique borné.
export interface ProjectPhotoSaver {
  appendPhotoProposal(id: string, userId: string, params: { photo: string; proposal: PhotoRedesignProposal }): Promise<SavedProject>;
}

// Contrat complet, indépendant de toute implémentation : c'est ce à quoi tout code appelant
// (handlers, pages serveur) est réellement couplé. FileProjectStore (ci-dessous) est UNE
// implémentation transitoire de ce contrat — mono-instance, un fichier JSON par projet, adaptée au
// déploiement PM2 actuel (voir CLAUDE.md "Déploiement"). Un futur PostgresProjectStore (ou tout
// autre backend) pourra implémenter exactement cette même interface et remplacer
// `projectStore` ci-dessous sans qu'aucun handler ni aucune page n'ait besoin de changer.
/** Écriture du dossier de documents d'un projet (points 4 à 7). Remplace TOUJOURS la liste
 *  entière : l'ordre, les types et les niveaux sont décidés ensemble par l'utilisateur, les
 *  enregistrer un par un ouvrirait la porte à un dossier à moitié corrigé. */
export interface ProjectDocumentSaver {
  saveDocumentsIfOwned(id: string, userId: string, documents: ProjectDocument[]): Promise<SavedProject>;
}

/** Écriture de l'analyse croisée. Séparée de savePlanIfOwned à dessein : le PLAN est la géométrie,
 *  l'ANALYSE est la traçabilité (d'où vient chaque hauteur, quel document a servi à quoi). L'une
 *  peut exister sans l'autre — un projet mono-plan n'a jamais d'analyse croisée. */
export interface ProjectArchitectureSaver {
  saveArchitectureIfOwned(id: string, userId: string, architecture: ArchitectureAnalysis): Promise<SavedProject>;
}

export interface ProjectStore extends ProjectPlanSaver, ProjectEditsSaver, ProjectPhotoSaver, ProjectDocumentSaver, ProjectArchitectureSaver {
  savePhotoSourceIfOwned(id: string, userId: string, photo: string): Promise<SavedProject>;
  create(params: { userId: string; name: string; sourceType: ProjectSourceType; plan?: ProjectPlan }): Promise<SavedProject>;
  getForUser(id: string, userId: string): Promise<SavedProject | null>;
  list(userId: string): Promise<SavedProject[]>;
  /** Lève ProjectNotFoundError si `id` n'existe pas ou n'appartient pas à `userId` — jamais de
   *  distinction entre les deux cas (même principe que getForUser). */
  renameIfOwned(id: string, userId: string, name: string): Promise<SavedProject>;
  /** Copie le modèle, les éditions et les propositions. L'instance serveur copie aussi les
   * documents sources et panoramas référencés avant publication ; l'historique de rendu/vidéo
   * indépendant reste attaché à son projet d'origine. */
  duplicateIfOwned(id: string, userId: string): Promise<SavedProject>;
  deleteIfOwned(id: string, userId: string): Promise<void>;
}

/** Lecture TOTALEMENT défensive du dossier : un projet écrit avant l'introduction des documents
 *  n'a pas ce champ, et un fichier corrompu ne doit pas rendre le projet illisible. Une entrée dont
 *  le type serait inconnu retombe sur "other" plutôt que d'être jetée : l'utilisateur voit son
 *  document et peut le reclasser, plutôt que de le voir disparaître. */
function readDocuments(value: unknown): ProjectDocument[] {
  if (!Array.isArray(value)) return [];
  const documents: ProjectDocument[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const entry = raw as Record<string, unknown>;
    if (typeof entry.id !== "string" || typeof entry.filename !== "string") continue;
    documents.push({
      id: entry.id,
      projectId: typeof entry.projectId === "string" ? entry.projectId : "",
      filename: entry.filename,
      mimeType: typeof entry.mimeType === "string" ? entry.mimeType : "application/octet-stream",
      byteSize: typeof entry.byteSize === "number" ? entry.byteSize : 0,
      type: PROJECT_DOCUMENT_TYPES.includes(entry.type as ProjectDocument["type"]) ? (entry.type as ProjectDocument["type"]) : "other",
      level: typeof entry.level === "number" || entry.level === "roof" || entry.level === "roof_terrace" ? (entry.level as ProjectDocument["level"]) : null,
      confirmedByUser: entry.confirmedByUser === true,
      confidence: typeof entry.confidence === "number" ? entry.confidence : 0,
      source: entry.source === "ai" || entry.source === "user" ? entry.source : "filename",
      order: typeof entry.order === "number" ? entry.order : documents.length,
      analysisStatus: typeof entry.analysisStatus === "string" ? (entry.analysisStatus as ProjectDocument["analysisStatus"]) : "pending",
      createdAt: typeof entry.createdAt === "string" ? entry.createdAt : "",
      // VUE d'une planche CAD (ticket « DÉTECTION DES VUES / CALQUES »). Ces champs DOIVENT
      // survivre à la relecture : sans eux, un document-vue perd le fichier dont il vient et n'a
      // plus rien à lire — c'est la lecture qui échoue, pas l'écriture.
      ...(typeof entry.sourceDocumentId === "string" ? { sourceDocumentId: entry.sourceDocumentId } : {}),
      ...(typeof entry.viewId === "string" ? { viewId: entry.viewId } : {}),
      ...(typeof entry.viewName === "string" ? { viewName: entry.viewName } : {}),
      ...(entry.viewProvenance && typeof entry.viewProvenance === "object" ? { viewProvenance: entry.viewProvenance as ProjectDocument["viewProvenance"] } : {}),
      ...(entry.isViewSource === true ? { isViewSource: true } : {}),
      // Le RÔLE de la page, décidé une fois pour toutes par la classification. Il doit survivre à la
      // relecture au même titre que `viewId` : un repérage menuiserie, un plan de faux plafond et un
      // détail constructif portent tous le type de document « other », et sans ce champ
      // l'enrichissement architectural ne sait plus à quelle page demander quoi — il ne lit alors
      // plus rien, en silence.
      ...(PDF_PAGE_TYPES.includes(entry.pageType as PdfPageType) ? { pageType: entry.pageType as PdfPageType } : {}),
      // Les pages ÉCARTÉES VOLONTAIREMENT d'une liasse. Même exigence : sans elles à la relecture,
      // la réconciliation rattacherait à chaque chargement une page que l'utilisateur a retirée.
      ...(Array.isArray(entry.excludedViewIds) ? { excludedViewIds: entry.excludedViewIds.filter((value): value is string => typeof value === "string") } : {}),
      // L'ÉCHELLE TRANCHÉE PAR L'UTILISATEUR sur une planche qui contredit son cartouche. Même
      // exigence que les champs ci-dessus : sans elle à la relecture, la décision est enregistrée
      // puis silencieusement oubliée, et la reconstruction suivante retombe sur le cartouche faux.
      ...(typeof entry.scaleDenominator === "number" && Number.isFinite(entry.scaleDenominator) ? { scaleDenominator: entry.scaleDenominator } : {}),
    });
  }
  return documents.sort((a, b) => a.order - b.order);
}

function isSavedProjectShape(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return typeof candidate.id === "string" && typeof candidate.userId === "string" && typeof candidate.name === "string" && typeof candidate.sourceType === "string" && typeof candidate.createdAt === "string" && typeof candidate.updatedAt === "string";
}

// Un projet écrit avant l'introduction de "photoProposals" n'en a jamais entendu parler : une
// entrée manquante/mal formée retombe sur un tableau vide plutôt que sur une exception qui ferait
// échouer la lecture de tout le projet — même principe total-safe que readEditsField ci-dessous.
// Bornée à MAX_PHOTO_PROPOSALS même à la LECTURE (pas seulement à l'écriture) : un fichier modifié
// hors de ce store ne pourrait pas contourner la limite en écrivant directement un tableau plus
// long.
function readPhotoProposals(raw: unknown): PhotoRedesignProposal[] {
  if (!Array.isArray(raw)) return [];
  const valid = raw.filter((item): item is PhotoRedesignProposal => {
    if (!item || typeof item !== "object") return false;
    const candidate = item as Record<string, unknown>;
    return typeof candidate.id === "string" && typeof candidate.prompt === "string" && typeof candidate.image === "string" && typeof candidate.createdAt === "string";
  });
  return valid.slice(-MAX_PHOTO_PROPOSALS);
}

// `edits` est optionnel/absent sur tout projet écrit avant l'introduction de ce champ : un JSON
// invalide ou d'un format inconnu retombe sûrement sur "pas d'édition connue", jamais sur une
// exception qui ferait échouer la lecture de tout le projet (voir loadEditsDocument, réutilisé tel
// quel plutôt que dupliqué).
function readEditsField(raw: unknown): SceneEditsDocument | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== "object") return null;
  let serialized: string;
  try { serialized = JSON.stringify(raw); } catch { return null; }
  const result = loadEditsDocument(serialized);
  return result.ok ? result.document : null;
}

// Store fichier minimal : un fichier JSON par projet (<dataDir>/<id>.json), écrit de façon
// atomique (fichier temporaire propre à l'écriture puis renommage, atomique sur un même système de
// fichiers POSIX). Aucune base de données n'est introduite ici : le déploiement est un unique
// processus PM2 sur un disque persistant (voir CLAUDE.md "Déploiement"), et le seul point de
// concurrence réel — deux sauvegardes simultanées du même projet — est déjà exclu par le quota
// d'analyse existant (PLAN_ANALYSIS_MAX_CONCURRENT = 1 par utilisateur, voir
// plan-analyze-handler.ts) : un verrou dédié serait une infrastructure inutile à ce stade.
export function createFileProjectStore(dataDir: string, duplicateAssets?: (source: SavedProject, duplicate: SavedProject) => Promise<() => Promise<void>>): ProjectStore {
  let dirReady: Promise<void> | null = null;
  function ensureDir(): Promise<void> {
    if (!dirReady) dirReady = mkdir(dataDir, { recursive: true }).then(() => undefined);
    return dirReady;
  }
  function filePath(id: string): string {
    return join(dataDir, `${id}.json`);
  }

  async function readProject(id: string): Promise<SavedProject | null> {
    try {
      const raw = await readFile(filePath(id), "utf8");
      const parsed: unknown = JSON.parse(raw);
      if (!isSavedProjectShape(parsed)) return null;
      return {
        id: parsed.id as string,
        userId: parsed.userId as string,
        name: parsed.name as string,
        sourceType: parsed.sourceType as ProjectSourceType,
        createdAt: parsed.createdAt as string,
        updatedAt: parsed.updatedAt as string,
        plan: (parsed.plan ?? null) as ProjectPlan | null,
        edits: readEditsField(parsed.edits),
        photo: typeof parsed.photo === "string" ? parsed.photo : null,
        photoProposals: readPhotoProposals(parsed.photoProposals),
        documents: readDocuments(parsed.documents),
        architecture: readArchitectureAnalysis(parsed.architecture),
      };
    } catch {
      // Fichier absent ou illisible/corrompu : traité comme "projet introuvable", jamais comme une
      // exception qui remonterait jusqu'à l'appelant (même principe total-safe que plan-analysis.ts).
      return null;
    }
  }

  async function writeProject(project: SavedProject): Promise<void> {
    await ensureDir();
    const target = filePath(project.id);
    const tmpPath = `${target}.${randomUUID()}.tmp`;
    await writeFile(tmpPath, JSON.stringify(project), "utf8");
    await rename(tmpPath, target);
  }

  return {
    async create({ userId, name, sourceType, plan }) {
      const now = new Date().toISOString();
      const project: SavedProject = { id: randomUUID(), userId, name, sourceType, createdAt: now, updatedAt: now, plan: plan ? reconstructBuilding(plan) : null, edits: null, photo: null, photoProposals: [], documents: [], architecture: null };
      await writeProject(project);
      return project;
    },
    async getForUser(id, userId) {
      const project = await readProject(id);
      // Un projet inexistant et un projet appartenant à un autre utilisateur produisent
      // exactement la même réponse (null) : ne jamais révéler l'existence d'un projet qui n'est
      // pas le sien (même principe que verifySessionToken pour un jeton invalide).
      if (!project || project.userId !== userId) return null;
      return project;
    },
    async list(userId) {
      await ensureDir();
      let entries: string[];
      try { entries = await readdir(dataDir); } catch { return []; }
      const owned: SavedProject[] = [];
      for (const entry of entries) {
        if (!entry.endsWith(".json")) continue;
        const project = await readProject(entry.slice(0, -".json".length));
        if (project && project.userId === userId) owned.push(project);
      }
      // Plus récemment modifié en premier, comme le reste de l'application (voir dashboard).
      return owned.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },
    async savePlanIfOwned(id, userId, plan) {
      const existing = await readProject(id);
      if (!existing || existing.userId !== userId) throw new ProjectNotFoundError();
      // TOUT PLAN ENREGISTRÉ EST UN BÂTIMENT RECONSTRUIT. PDF vectoriel, scan, image, DWG, IFC,
      // revue assistée : toutes les sources passent ici, et convergent donc vers la même
      // reconstruction (lib/building/reconstruct.ts) avant que la scène 3D ne les lise. Elle est
      // idempotente : réenregistrer un plan déjà reconstruit le laisse intact.
      const updated: SavedProject = { ...existing, plan: reconstructBuilding(preserveArchitecturalLayers(existing.plan, plan)), updatedAt: new Date().toISOString() };
      await writeProject(updated);
      return updated;
    },
    async saveArchitectureIfOwned(id, userId, architecture) {
      const existing = await readProject(id);
      if (!existing || existing.userId !== userId) throw new ProjectNotFoundError();
      const updated: SavedProject = { ...existing, architecture, updatedAt: new Date().toISOString() };
      await writeProject(updated);
      return updated;
    },
    async saveDocumentsIfOwned(id, userId, documents) {
      const existing = await readProject(id);
      if (!existing || existing.userId !== userId) throw new ProjectNotFoundError();
      // L'ordre affiché est la source de vérité : on le renumérote à l'écriture plutôt que de faire
      // confiance à un `order` venu du client, qui pourrait contenir des doublons.
      const ordered = documents.map((document, index) => ({ ...document, projectId: id, order: index }));
      const updated: SavedProject = { ...existing, documents: ordered, updatedAt: new Date().toISOString() };
      await writeProject(updated);
      return updated;
    },
    async saveEditsIfOwned(id, userId, edits) {
      const existing = await readProject(id);
      if (!existing || existing.userId !== userId) throw new ProjectNotFoundError();
      const now = new Date().toISOString();
      const updated: SavedProject = { ...existing, edits: createEditsDocument(edits, { savedAt: now }), updatedAt: now };
      await writeProject(updated);
      return updated;
    },
    async renameIfOwned(id, userId, name) {
      const existing = await readProject(id);
      if (!existing || existing.userId !== userId) throw new ProjectNotFoundError();
      const updated: SavedProject = { ...existing, name, updatedAt: new Date().toISOString() };
      await writeProject(updated);
      return updated;
    },
    async duplicateIfOwned(id, userId) {
      const existing = await readProject(id);
      if (!existing || existing.userId !== userId) throw new ProjectNotFoundError();
      const now = new Date().toISOString();
      const duplicate: SavedProject = { ...structuredClone(existing), id: randomUUID(), name: `${existing.name} (copie)`, createdAt: now, updatedAt: now };
      const cleanup = await duplicateAssets?.(existing, duplicate);
      try { await writeProject(duplicate); }
      catch (error) { await cleanup?.(); throw error; }
      return duplicate;
    },
    async deleteIfOwned(id, userId) {
      const existing = await readProject(id);
      if (!existing || existing.userId !== userId) throw new ProjectNotFoundError();
      await rm(filePath(id), { force: true });
    },
    async savePhotoSourceIfOwned(id, userId, photo) {
      const existing = await readProject(id);
      if (!existing || existing.userId !== userId) throw new ProjectNotFoundError();
      if (existing.sourceType !== "photo" || (existing.photo !== null && existing.photo !== photo)) throw new ProjectPhotoConflictError("Ce projet possède déjà une photo source. Créez un autre projet pour une autre photo.");
      if (existing.photo === photo) return existing;
      const saved = { ...existing, photo, updatedAt: new Date().toISOString() };
      await writeProject(saved);
      return saved;
    },
    async appendPhotoProposal(id, userId, { photo, proposal }) {
      const existing = await readProject(id);
      if (!existing || existing.userId !== userId) throw new ProjectNotFoundError();
      // La photo ORIGINALE n'est fixée qu'UNE SEULE FOIS : le premier appel réussi pour ce projet
      // l'établit, tout appel suivant l'ignore (même si un `photo` différent est retransmis) — voir
      // le commentaire sur SavedProject.photo. Chaque proposition reste ainsi comparable à la même
      // originale, quel que soit le nombre de générations demandées depuis.
      const resolvedPhoto = existing.photo ?? photo;
      const photoProposals = [...existing.photoProposals, proposal].slice(-MAX_PHOTO_PROPOSALS);
      const updated: SavedProject = { ...existing, photo: resolvedPhoto, photoProposals, updatedAt: new Date().toISOString() };
      await writeProject(updated);
      return updated;
    },
  };
}

function resolveDataDir(): string {
  return process.env.PROJECT_DATA_DIR || join(process.cwd(), "data", "projects");
}

// Instance réelle utilisée par les routes (voir src/app/api/projects/route.ts et
// src/app/api/plans/analyze/route.ts). Les tests construisent leur propre store via
// createFileProjectStore(tmpDir) pour rester isolés du disque de développement.
export const projectStore: ProjectStore = createFileProjectStore(resolveDataDir(), createProjectAssetDuplicator(
  createLocalMediaStorage({ root: process.env.RENDER_DATA_DIR || join(process.cwd(), "data", "renders") }),
  projectDocumentFileStore,
  projectIdeaStore,
));

// Lecture ADMIN UNIQUEMENT (étape "PASSE PRODUCT CREDIBILITY / PRO", /admin/projets) : TOUS les
// projets, tous utilisateurs confondus — jamais exposée via `ProjectStore` (l'interface que
// consomment les routes utilisateur, où seul `getForUser`/`list` scopés à l'appelant existent).
// L'appelant (admin-handler.ts) DOIT vérifier requireAdmin() avant d'appeler cette fonction : rien
// ici ne fait ce contrôle, exactement comme userStore.listAll().
export async function adminListAllProjects(dataDir: string = resolveDataDir()): Promise<SavedProject[]> {
  let entries: string[];
  try { entries = await readdir(dataDir); } catch { return []; }
  const projects: SavedProject[] = [];
  for (const entry of entries) {
    if (!entry.endsWith(".json")) continue;
    try {
      const raw = JSON.parse(await readFile(join(dataDir, entry), "utf8")) as Record<string, unknown>;
      if (isSavedProjectShape(raw)) projects.push(raw as unknown as SavedProject);
    } catch { /* entrée corrompue : ignorée, jamais une exception qui casserait toute la liste admin */ }
  }
  return projects.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
