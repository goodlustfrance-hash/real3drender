import type { RenderReview } from "./render-review.ts";
import type { ArchitectureValidation } from "./shadow-validation.ts";
type ValidationSummary = Omit<ArchitectureValidation, "comparison">;
import { createRenderEvidenceStore } from "./render-evidence-store.ts";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile, readFile, readdir, rename, rm, unlink } from "node:fs/promises";
import { join } from "node:path";
import type { RenderQuality } from "./types";

// Stockage des rendus (étape "ImageRenderProvider", point 10) : un fichier image + une métadonnée
// JSON séparée par rendu, sous data/renders/<userId>/<projectId>/<renderId>.*, à l'écart de
// data/projects/<id>.json (project-store.ts) — jamais de gros base64 ajouté à SavedProject, pour
// ne pas alourdir chaque lecture/écriture du projet avec un historique d'images. Même principe
// d'écriture atomique (fichier temporaire puis renommage) que project-store.ts.
/** `basedOn` (ticket « PATCH PRODUIT COMPLET », points 18 et 19) : identifiant du rendu à partir
 *  duquel CELUI-CI a été produit, ou absent s'il vient directement de la scène 3D. C'est ce champ
 *  qui rend l'édition NON DESTRUCTIVE : chaque modification crée une version de plus, l'originale
 *  reste ouvrable et téléchargeable. Absent des rendus produits avant cette étape — lus comme des
 *  racines de lignage, jamais migrés. */
export interface RenderMetadata { review?: RenderReview; reviewHistory?: RenderReview[]; id: string; projectId: string; userId: string; createdAt: string; quality: RenderQuality; mimeType: string; providerName?: string; model?: string; basedOn?: string; renderJobId?: string; sourceHash?: string; architectureValidation?: ValidationSummary; }

// Interfaces minimales (même principe que ProjectPlanSaver/ProjectEditsSaver/ProjectPhotoSaver,
// project-store.ts) : render-handler.ts ne dépend que de RenderSaver (jamais get(), inchangé) ;
// video-handler.ts (étape "VIDEO STUDIO V1") ne dépend que de RenderReader — un rendu déjà généré
// est une des sources vidéo RÉELLEMENT supportées (voir video/types.ts, VideoRenderSource),
// video-handler.ts a besoin de relire l'image exacte d'un rendu passé pour la transmettre au
// provider vidéo. get() est un ajout PUREMENT additif : save() et son usage existant
// (render-handler.ts) restent inchangés.
export interface RenderSaver {
  save(params: { userId: string; projectId: string; image: string; quality: RenderQuality; providerName?: string; model?: string; basedOn?: string; renderJobId?: string; sourceHash?: string; architectureValidation?: ValidationSummary }): Promise<RenderMetadata>;
}
export interface RenderReader {
  get(params: { userId: string; projectId: string; renderId: string }): Promise<{ metadata: RenderMetadata; image: string } | null>;
}
// Étape "PASSE FONCTIONNELLE UX" (suppression de projet) : supprime TOUT le sous-dossier
// <dataDir>/<userId>/<projectId>, jamais un fichier isolé — userId/projectId font déjà partie du
// chemin (même isolation que get() ci-dessus), donc structurellement incapable d'affecter un autre
// projet/utilisateur. `force: true` : absence déjà silencieuse (projet sans aucun rendu), jamais
// une exception qui ferait échouer la suppression du projet lui-même.
export interface RenderDeleter {
  deleteForProject(params: { userId: string; projectId: string }): Promise<void>;
}
// Historique des rendus (étape "FINITION DU WORKFLOW CORE", point 2) : liste les métadonnées de
// TOUS les rendus d'un projet, jamais l'image encodée (voir RenderMetadata, aucun champ image) —
// le panneau historique récupère chaque miniature séparément via getFile() (route dédiée, servie en
// octets bruts, jamais en JSON base64) exactement comme le ferait un <img src> classique.
export interface RenderLister { list(params: { userId: string; projectId: string }): Promise<RenderMetadata[]>; }
// Lecture des octets bruts d'UN rendu (miniature/ouverture/téléchargement) — distinct de get() (qui
// reste réservé à la résolution interne d'une source vidéo, en data URL) pour ne jamais réencoder
// inutilement en base64 une image qui va être servie telle quelle par une route HTTP.
export interface RenderFileReader { getFile(params: { userId: string; projectId: string; renderId: string }): Promise<{ metadata: RenderMetadata; bytes: Buffer } | null>; }
// Suppression d'UN rendu (jamais tout le projet, voir RenderDeleter ci-dessus) : renvoie `false` si
// le rendu n'existait pas pour cet utilisateur/projet plutôt qu'une exception — userId/projectId
// font déjà partie du chemin, même isolation que get()/deleteForProject.
export interface RenderSingleDeleter { deleteOne(params: { userId: string; projectId: string; renderId: string }): Promise<boolean>; }
export interface RenderReviewWriter { setReview(params:{userId:string;projectId:string;renderId:string;review:RenderReview}):Promise<RenderMetadata|null>; }
export interface RenderStore extends RenderReviewWriter, RenderSaver, RenderReader, RenderDeleter, RenderLister, RenderFileReader, RenderSingleDeleter {}

const DATA_URL_PATTERN = /^data:(image\/(?:png|jpeg));base64,(.+)$/;

function decodeDataUrl(dataUrl: string): { mimeType: string; bytes: Buffer } {
  const match = DATA_URL_PATTERN.exec(dataUrl);
  if (!match) throw new Error("RENDER_INVALID_RESULT");
  return { mimeType: match[1], bytes: Buffer.from(match[2], "base64") };
}

const EXTENSION_BY_MIME: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg" };

export function createFileRenderStore(dataDir: string): RenderStore {
  async function writeAtomic(path: string, data: Buffer | string): Promise<void> {
    const tmpPath = `${path}.${randomUUID()}.tmp`;
    await writeFile(tmpPath, data);
    await rename(tmpPath, path);
  }

  return {
    async save({ userId, projectId, image, quality, providerName, model, basedOn, renderJobId, sourceHash, architectureValidation }) {
      const { mimeType, bytes } = decodeDataUrl(image);
      const projectDir = join(dataDir, userId, projectId);
      await mkdir(projectDir, { recursive: true });
      const id = randomUUID();
      const extension = EXTENSION_BY_MIME[mimeType] ?? "png";
      const metadata: RenderMetadata = { review:{status:architectureValidation?.potentialVerdict === "REJECTED"?"rejected":"pending"}, id, projectId, userId, createdAt: new Date().toISOString(), quality, mimeType, ...(providerName ? { providerName } : {}), ...(model ? { model } : {}), ...(basedOn ? { basedOn } : {}), ...(renderJobId ? { renderJobId, sourceHash } : {}), ...(architectureValidation ? { architectureValidation } : {}) };
      await writeAtomic(join(projectDir, `${id}.${extension}`), bytes);
      await writeAtomic(join(projectDir, `${id}.json`), JSON.stringify(metadata));
      return metadata;
    },
    async setReview({userId,projectId,renderId,review}) {
      if(![userId,projectId,renderId].every(s=>/^[a-zA-Z0-9_-]{1,100}$/.test(s)))return null;
      const path=join(dataDir,userId,projectId,`${renderId}.json`);
      try {
        const metadata=JSON.parse(await readFile(path,"utf8")) as RenderMetadata;
        if(review.status==="accepted"&&(metadata.architectureValidation?.potentialVerdict==="REJECTED"||metadata.architectureValidation?.status==="unavailable"))return null;
        const updated={...metadata,review,reviewHistory:[...(metadata.reviewHistory??[]),review]};
        await writeAtomic(path,JSON.stringify(updated));return updated;
      } catch{return null;}
    },
    async get({ userId, projectId, renderId }) {
      const projectDir = join(dataDir, userId, projectId);
      try {
        const raw = await readFile(join(projectDir, `${renderId}.json`), "utf8");
        const metadata = JSON.parse(raw) as RenderMetadata;
        // userId/projectId font déjà partie du CHEMIN lu : un renderId d'un autre utilisateur ou
        // d'un autre projet ne peut structurellement pas être atteint depuis ce chemin (même
        // principe d'isolation que project-store.ts, getForUser).
        const extension = EXTENSION_BY_MIME[metadata.mimeType] ?? "png";
        const bytes = await readFile(join(projectDir, `${renderId}.${extension}`));
        return { metadata, image: `data:${metadata.mimeType};base64,${bytes.toString("base64")}` };
      } catch {
        return null;
      }
    },
    async deleteForProject({ userId, projectId }) {
      await rm(join(dataDir, userId, projectId), { recursive: true, force: true });
    },
    async list({ userId, projectId }) {
      const projectDir = join(dataDir, userId, projectId);
      let entries: string[];
      try { entries = await readdir(projectDir); } catch { return []; }
      const metadataFiles = entries.filter((entry) => entry.endsWith(".json") && !entry.includes(".tmp"));
      const parsed: RenderMetadata[] = [];
      for (const file of metadataFiles) {
        try { parsed.push(JSON.parse(await readFile(join(projectDir, file), "utf8")) as RenderMetadata); } catch { /* entrée corrompue ignorée, jamais une exception qui casserait toute la liste */ }
      }
      return parsed.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    async getFile({ userId, projectId, renderId }) {
      const projectDir = join(dataDir, userId, projectId);
      try {
        const metadata = JSON.parse(await readFile(join(projectDir, `${renderId}.json`), "utf8")) as RenderMetadata;
        const extension = EXTENSION_BY_MIME[metadata.mimeType] ?? "png";
        const bytes = await readFile(join(projectDir, `${renderId}.${extension}`));
        return { metadata, bytes };
      } catch {
        return null;
      }
    },
    async deleteOne({ userId, projectId, renderId }) {
      const projectDir = join(dataDir, userId, projectId);
      try {
        const raw = await readFile(join(projectDir, `${renderId}.json`), "utf8");
        const metadata = JSON.parse(raw) as RenderMetadata;
        const extension = EXTENSION_BY_MIME[metadata.mimeType] ?? "png";
        await unlink(join(projectDir, `${renderId}.${extension}`)).catch(() => {});
        await unlink(join(projectDir, `${renderId}.json`)).catch(() => {});
        return true;
      } catch {
        return false;
      }
    },
  };
}

function resolveRendersDataDir(): string {
  return process.env.RENDER_DATA_DIR || join(process.cwd(), "data", "renders");
}

// Instance réelle utilisée par la route (voir src/app/api/projects/[id]/renders/route.ts). Les
// tests construisent leur propre store via createFileRenderStore(tmpDir) pour rester isolés du
// disque de développement (même principe que project-store.ts).
export const renderStore: RenderStore = createFileRenderStore(resolveRendersDataDir());

export const renderEvidenceStore = createRenderEvidenceStore(resolveRendersDataDir());
