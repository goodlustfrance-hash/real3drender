import { randomUUID } from "node:crypto";
import { mkdir, writeFile, readFile, readdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import type { VideoDuration, VideoFormat, VideoMode, VideoSource, VideoStyle } from "./types";

// Stockage des vidéos (étape "VIDEO STUDIO V1") : un fichier vidéo + une métadonnée JSON séparée
// par génération, sous data/videos/<userId>/<projectId>/<videoId>.*, exactement le même principe
// que render-store.ts (RenderStore) — à l'écart de data/projects/<id>.json (project-store.ts) :
// JAMAIS de vidéo (ni même un fragment base64) ajoutée à SavedProject, contrairement à
// PhotoRedesignProposal.image (embarquée, bornée à MAX_PHOTO_PROPOSALS) — une vidéo est bien plus
// volumineuse qu'une image, et SavedProject reste un fichier JSON lu/écrit à CHAQUE opération sur
// le projet (plan, edits, propositions photo) : l'alourdir d'un historique vidéo le ralentirait
// inutilement pour toute autre opération. `product` (FACULTATIF) : reporté depuis la version photo
// source quand elle en a un (voir video-handler.ts, resolveVideoSource) — jamais l'image du produit
// elle-même, seulement ses identifiants catalogue (même principe que
// PhotoRedesignProposal.product).
export interface VideoMetadata {
  id: string;
  projectId: string;
  userId: string;
  createdAt: string;
  source: VideoSource;
  mode: VideoMode;
  style: VideoStyle;
  duration: VideoDuration;
  format: VideoFormat;
  prompt: string;
  mimeType: string;
  providerName?: string;
  model?: string;
  costUsd?: number;
  product?: { brandId?: string; productId?: string; variantId?: string; sku?: string };
}

export interface VideoSaveParams {
  userId: string;
  projectId: string;
  video: string;
  source: VideoSource;
  mode: VideoMode;
  style: VideoStyle;
  duration: VideoDuration;
  format: VideoFormat;
  prompt: string;
  providerName?: string;
  model?: string;
  costUsd?: number;
  product?: VideoMetadata["product"];
}

// Interfaces minimales (même principe que RenderSaver/RenderReader, render-store.ts) :
// video-handler.ts dépend de VideoSaver (persistance) ET VideoReader (historique "Mes vidéos",
// GET /api/projects/[id]/videos) — jamais list()/create() d'un ProjectStore complet.
export interface VideoSaver { save(params: VideoSaveParams): Promise<VideoMetadata>; }
export interface VideoReader { list(params: { userId: string; projectId: string }): Promise<VideoMetadata[]>; }
// Même principe que RenderDeleter (render-store.ts) : supprime tout <dataDir>/<userId>/<projectId>.
export interface VideoDeleter { deleteForProject(params: { userId: string; projectId: string }): Promise<void>; }
// Lecture des octets bruts d'UNE vidéo (lecture/téléchargement, voir createVideoFileHandler dans
// video-handler.ts) — jamais un JSON base64 : servie directement en video/mp4, utilisable telle
// quelle comme <video src>. Même principe que RenderFileReader (render-store.ts).
export interface VideoFileReader { getFile(params: { userId: string; projectId: string; videoId: string }): Promise<{ metadata: VideoMetadata; bytes: Buffer } | null>; }
export interface VideoStore extends VideoSaver, VideoReader, VideoDeleter, VideoFileReader {}

// Seul format réellement produit/attendu ici (voir VideoGenerationResult.video, video/types.ts) :
// un MP4 encodé en base64 — même principe que DATA_URL_PATTERN (render-store.ts), restreint à
// image/png|jpeg là-bas, à video/mp4 ici (le seul conteneur que les providers vidéo audités
// produisent en sortie, voir le rapport d'étape).
const DATA_URL_PATTERN = /^data:(video\/mp4);base64,(.+)$/;

function decodeDataUrl(dataUrl: string): { mimeType: string; bytes: Buffer } {
  const match = DATA_URL_PATTERN.exec(dataUrl);
  if (!match) throw new Error("VIDEO_INVALID_RESULT");
  return { mimeType: match[1], bytes: Buffer.from(match[2], "base64") };
}

export function createFileVideoStore(dataDir: string): VideoStore {
  async function writeAtomic(path: string, data: Buffer | string): Promise<void> {
    const tmpPath = `${path}.${randomUUID()}.tmp`;
    await writeFile(tmpPath, data);
    await rename(tmpPath, path);
  }

  return {
    async save({ userId, projectId, video, source, mode, style, duration, format, prompt, providerName, model, costUsd, product }) {
      const { mimeType, bytes } = decodeDataUrl(video);
      const projectDir = join(dataDir, userId, projectId);
      await mkdir(projectDir, { recursive: true });
      const id = randomUUID();
      const metadata: VideoMetadata = { id, projectId, userId, createdAt: new Date().toISOString(), source, mode, style, duration, format, prompt, mimeType, ...(providerName ? { providerName } : {}), ...(model ? { model } : {}), ...(costUsd !== undefined ? { costUsd } : {}), ...(product ? { product } : {}) };
      await writeAtomic(join(projectDir, `${id}.mp4`), bytes);
      await writeAtomic(join(projectDir, `${id}.json`), JSON.stringify(metadata));
      return metadata;
    },
    // Isolation utilisateur : le chemin lu (dataDir/userId/projectId) inclut déjà userId — la
    // vidéo d'un autre utilisateur n'est structurellement jamais atteinte depuis un `userId`
    // différent, même principe que RenderStore.get() et project-store.ts (getForUser).
    async list({ userId, projectId }) {
      const projectDir = join(dataDir, userId, projectId);
      let entries: string[];
      try { entries = await readdir(projectDir); } catch { return []; }
      const metadataFiles = entries.filter((entry) => entry.endsWith(".json"));
      const parsed: VideoMetadata[] = [];
      for (const file of metadataFiles) {
        try { parsed.push(JSON.parse(await readFile(join(projectDir, file), "utf8")) as VideoMetadata); } catch { /* entrée corrompue ignorée, jamais une exception qui casserait toute la liste */ }
      }
      return parsed.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    async deleteForProject({ userId, projectId }) {
      await rm(join(dataDir, userId, projectId), { recursive: true, force: true });
    },
    async getFile({ userId, projectId, videoId }) {
      const projectDir = join(dataDir, userId, projectId);
      try {
        const metadata = JSON.parse(await readFile(join(projectDir, `${videoId}.json`), "utf8")) as VideoMetadata;
        const bytes = await readFile(join(projectDir, `${videoId}.mp4`));
        return { metadata, bytes };
      } catch {
        return null;
      }
    },
  };
}

function resolveVideosDataDir(): string {
  return process.env.VIDEO_DATA_DIR || join(process.cwd(), "data", "videos");
}

// Instance réelle utilisée par la route (voir src/app/api/projects/[id]/videos/route.ts). Les
// tests construisent leur propre store via createFileVideoStore(tmpDir) pour rester isolés du
// disque de développement (même principe que project-store.ts/render-store.ts).
export const videoStore: VideoStore = createFileVideoStore(resolveVideosDataDir());
