import { randomUUID } from "node:crypto";
import { join } from "node:path";
import sharp from "sharp";
import { STORAGE_QUOTA_BYTES } from "../quota/quota-store.ts";
import { AuthError } from "../auth/errors.ts";
import type { AuthenticatedUser } from "../auth/users.ts";
import { createLocalMediaStorage, type MediaStorage } from "../media/media-storage.ts";

interface Dependencies {
  requireUser: () => Promise<AuthenticatedUser>;
  projects: { getForUser(id: string, userId: string): Promise<unknown> };
  storage: MediaStorage;
  getStorageBytes?: (userId: string) => Promise<number>;
}
const safe = (id: string) => /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id);
// Under the existing render root: project/account deletion and storage accounting include these files.
export const tourPanoramaStorage = createLocalMediaStorage({ root: process.env.RENDER_DATA_DIR || join(process.cwd(), "data", "renders") });
export function createTourPanoramaHandlers(deps: Dependencies) {
  return {
    async POST(request: Request, context: { params: Promise<{ id: string }> }) {
      try {
        const user = await deps.requireUser(), { id } = await context.params;
        if (!safe(id) || !safe(user.userId) || !await deps.projects.getForUser(id, user.userId)) return Response.json({ error: "Projet introuvable." }, { status: 404 });
        const body = await request.json().catch(() => null);
        if (typeof body?.image !== "string" || body.image.length > 6_000_000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(body.image)) return Response.json({ error: "Panorama JPEG invalide ou trop volumineux." }, { status: 400 });
        const bytes = Buffer.from(body.image.split(",")[1], "base64");
        const meta = await sharp(bytes, { limitInputPixels: 8_388_608 }).metadata().catch(() => null);
        if (!meta?.width || !meta.height || meta.format !== "jpeg" || meta.width !== 2 * meta.height || meta.width < 1024) return Response.json({ error: "Le panorama doit être une image 360° au format 2:1 (1024 pixels minimum)." }, { status: 400 });
        if (deps.getStorageBytes && (await deps.getStorageBytes(user.userId)) + bytes.length > STORAGE_QUOTA_BYTES) return Response.json({ error: "Stockage plein. Supprimez des médias avant de recréer le panorama." }, { status: 413 });
        const file = `${randomUUID()}.jpg`;
        await deps.storage.put(`${user.userId}/${id}/panoramas/${file}`, { bytes, mimeType: "image/jpeg" });
        return Response.json({ panoramaUrl: `/api/projects/${id}/panoramas/${file}`, width: meta.width, height: meta.height, source: "studio-3d" }, { status: 201 });
      } catch (error) {
        return Response.json({ error: error instanceof AuthError ? "Connectez-vous pour enregistrer la visite." : "Le panorama n’a pas pu être sauvegardé. Réessayez." }, { status: error instanceof AuthError ? 401 : 500 });
      }
    },
    async GET(_request: Request, context: { params: Promise<{ id: string; file: string }> }) {
      try {
        const user = await deps.requireUser(), { id, file } = await context.params;
        if (!safe(id) || !safe(user.userId) || !/^[a-f0-9-]{36}\.jpg$/.test(file) || !await deps.projects.getForUser(id, user.userId)) return new Response(null, { status: 404 });
        const object = await deps.storage.read(`${user.userId}/${id}/panoramas/${file}`);
        return object ? new Response(new Uint8Array(object.bytes), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" } }) : new Response(null, { status: 404 });
      } catch (error) { return new Response(null, { status: error instanceof AuthError ? 401 : 500 }); }
    },
  };
}
