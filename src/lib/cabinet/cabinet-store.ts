// Stockage de l'identité de cabinet, UN DOSSIER PAR UTILISATEUR.
//
// Le chemin contient TOUJOURS le userId, comme project-document-store.ts : il n'existe aucun chemin
// de code où l'identifiant vienne d'ailleurs que de la session. C'est ce qui rend structurellement
// impossible qu'un utilisateur lise ou réutilise le logo et l'identité d'un autre cabinet —
// exigence explicite du ticket.
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Buffer } from "node:buffer";
import { CABINET_LOGO_MAX_BYTES, EMPTY_CABINET_IDENTITY, readCabinetIdentity, type CabinetIdentity } from "./cabinet-identity.ts";

export interface CabinetStore {
  get(userId: string): Promise<CabinetIdentity>;
  save(userId: string, identity: CabinetIdentity): Promise<CabinetIdentity>;
  putLogo(userId: string, params: { bytes: Buffer; mimeType: string; filename: string }): Promise<CabinetIdentity>;
  getLogo(userId: string): Promise<{ bytes: Buffer; mimeType: string } | null>;
  deleteLogo(userId: string): Promise<CabinetIdentity>;
}

const EXTENSIONS: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

export function createFileCabinetStore(rootDir: string): CabinetStore {
  const safe = (value: string) => /^[a-zA-Z0-9_-]+$/.test(value);
  const dirFor = (userId: string) => join(rootDir, userId);
  const identityPath = (userId: string) => join(dirFor(userId), "identity.json");
  const logoPath = (userId: string, mimeType: string) => join(dirFor(userId), `logo.${EXTENSIONS[mimeType] ?? "bin"}`);

  async function read(userId: string): Promise<CabinetIdentity> {
    try { return readCabinetIdentity(JSON.parse(await readFile(identityPath(userId), "utf8"))); }
    catch { return EMPTY_CABINET_IDENTITY; }
  }
  async function write(userId: string, identity: CabinetIdentity): Promise<CabinetIdentity> {
    await mkdir(dirFor(userId), { recursive: true });
    await writeFile(identityPath(userId), JSON.stringify(identity), "utf8");
    return identity;
  }

  return {
    async get(userId) { return safe(userId) ? read(userId) : EMPTY_CABINET_IDENTITY; },
    async save(userId, identity) {
      if (!safe(userId)) throw new Error("CABINET_USER_INVALID");
      return write(userId, identity);
    },
    async putLogo(userId, { bytes, mimeType, filename }) {
      if (!safe(userId)) throw new Error("CABINET_USER_INVALID");
      if (!EXTENSIONS[mimeType]) throw new Error("CABINET_LOGO_TYPE");
      if (bytes.byteLength === 0 || bytes.byteLength > CABINET_LOGO_MAX_BYTES) throw new Error("CABINET_LOGO_SIZE");
      const existing = await read(userId);
      // Un changement de format laisserait sinon l'ancien fichier derrière lui, et deux logos
      // coexisteraient sur disque pour un seul cabinet.
      if (existing.logo) await rm(logoPath(userId, existing.logo.mimeType), { force: true });
      await mkdir(dirFor(userId), { recursive: true });
      await writeFile(logoPath(userId, mimeType), bytes);
      return write(userId, { ...existing, logo: { mimeType, byteSize: bytes.byteLength, updatedAt: new Date().toISOString(), filename } });
    },
    async getLogo(userId) {
      if (!safe(userId)) return null;
      const identity = await read(userId);
      if (!identity.logo) return null;
      try { return { bytes: await readFile(logoPath(userId, identity.logo.mimeType)), mimeType: identity.logo.mimeType }; }
      catch { return null; }
    },
    async deleteLogo(userId) {
      if (!safe(userId)) throw new Error("CABINET_USER_INVALID");
      const identity = await read(userId);
      if (identity.logo) await rm(logoPath(userId, identity.logo.mimeType), { force: true });
      return write(userId, { ...identity, logo: null });
    },
  };
}

export const cabinetStore: CabinetStore = createFileCabinetStore(process.env.CABINET_DATA_DIR || join(process.cwd(), "data", "cabinet"));
