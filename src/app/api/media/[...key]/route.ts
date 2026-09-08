// Lecture des octets d'un média TÉLÉVERSÉ (ticket « MÉDIAS PERSISTANTS / MEDIA-ID UNIQUEMENT »).
//
// Ces fichiers ne vivent plus dans `public/` : leur identité est un mediaId, leurs octets sont dans
// le MediaStorage. C'est cette route qui les sert aujourd'hui — et c'est exactement elle qui
// disparaîtra du chemin critique le jour où un S3MediaStorage renverra une URL de CDN depuis
// `getUrl()`, sans qu'aucun composant ne change.
//
// Aucune authentification : ce sont des médias ÉDITORIAUX, destinés à la vitrine publique, au même
// titre que les fichiers de public/media. La garde réelle est la validation de la clé (aucune
// remontée de répertoire, aucun accès hors du répertoire de stockage) et le fait que seul un
// super_admin peut en déposer.
import { createLocalMediaStorage, isStorageKey } from "@/lib/media/media-storage";
import { join } from "node:path";

const storage = createLocalMediaStorage({ root: process.env.MEDIA_STORAGE_DIR || join(process.cwd(), "data", "media") });

export async function GET(_request: Request, context: { params: Promise<{ key: string[] }> }) {
  const storageKey = (await context.params).key.join("/");
  if (!isStorageKey(storageKey)) return new Response(null, { status: 404 });
  const object = await storage.read(storageKey);
  if (!object) return new Response(null, { status: 404 });
  // Les clés sont VERSIONNÉES (un remplacement écrit une nouvelle clé) : le contenu d'une clé ne
  // change jamais, elle peut donc être mise en cache sans réserve.
  return new Response(new Uint8Array(object.bytes), {
    headers: { "Content-Type": object.mimeType, "Cache-Control": "public, max-age=31536000, immutable" },
  });
}
