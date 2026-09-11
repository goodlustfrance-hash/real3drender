import { randomUUID } from "node:crypto";
import { AuthError, EmailNotVerifiedError } from "../auth/errors.ts";
import type { AuthenticatedUser } from "../auth/users.ts";
import { isProjectAssetRejection, validateProjectAsset, type ValidatedProjectAsset } from "./project-asset-validation.ts";
import { projectAssetUrl, type ProjectAssetStore } from "./project-asset-store.ts";
import { MAX_ASSET_MODEL_BYTES } from "./project-asset-limits.ts";

// IMPORT DEPUIS L'APPAREIL — la route, en logique pure et injectable (ticket « IMPORT LOCAL »).
//
// Elle fait exactement trois choses, dans cet ordre, et refuse à la première qui échoue :
//   1. l'utilisateur est authentifié ET le projet lui appartient — jamais le projet d'un autre ;
//   2. les OCTETS décrivent réellement une image ou un modèle exploitable (point 5H) ;
//   3. le fichier est écrit côté serveur et rendu par une URL stable (point 5G).
//
// Ce qu'elle ne fait PAS : créer une fiche produit. « Utiliser une fois » ne doit obliger personne
// à remplir un formulaire (point 5C) ; « Ajouter à ma bibliothèque » passe, lui, par la route
// catalogue déjà en place, avec la même validation de modèle.

export interface ProjectAssetOwnerReader { getForUser(id: string, userId: string): Promise<unknown | null> }

export interface ProjectAssetRouteDependencies {
  requireUser: () => Promise<AuthenticatedUser>;
  projects: ProjectAssetOwnerReader;
  assets: ProjectAssetStore;
}

export interface ImportedProjectAsset extends ValidatedProjectAsset { assetId: string; url: string; name: string }

const MAX_NAME_LENGTH = 120;

/** Un nom d'affichage sûr. Le nom du fichier vient du client : on en garde la lisibilité, jamais sa
 *  capacité à traverser un chemin ou à injecter du balisage dans l'interface. */
export function displayNameFor(filename: unknown): string {
  const raw = typeof filename === "string" ? filename : "";
  const base = raw.split(/[\\/]/).pop() ?? "";
  const cleaned = base.replace(/\.[a-z0-9]+$/i, "").replace(/[^\p{L}\p{N}\s._-]/gu, " ").trim();
  return cleaned.length > 0 ? cleaned.slice(0, MAX_NAME_LENGTH) : "Fichier importé";
}

export function createProjectAssetUploadHandler(deps: ProjectAssetRouteDependencies) {
  return async function POST(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
    try {
      const user = await deps.requireUser();
      const { id } = await context.params;
      // Propriété vérifiée AVANT de lire le corps : un fichier de 40 Mo ne doit pas être transféré
      // pour finir sur un 404.
      if (!(await deps.projects.getForUser(id, user.userId))) {
        return Response.json({ error: "Projet introuvable.", code: "PROJECT_NOT_FOUND" }, { status: 404 });
      }

      const form = await request.formData().catch(() => null);
      const file = form?.get("file");
      if (!(file instanceof File)) return Response.json({ error: "Aucun fichier reçu.", code: "ASSET_MISSING" }, { status: 400 });
      if (file.size > MAX_ASSET_MODEL_BYTES) {
        return Response.json({ error: `Ce fichier pèse ${(file.size / 1024 / 1024).toFixed(1)} Mo ; la limite est de ${Math.round(MAX_ASSET_MODEL_BYTES / 1024 / 1024)} Mo.`, code: "ASSET_TOO_LARGE" }, { status: 413 });
      }

      const bytes = Buffer.from(await file.arrayBuffer());
      // Le type déclaré par le navigateur n'est JAMAIS consulté : seuls les octets décident.
      const validated = validateProjectAsset(file.name, bytes);
      if (isProjectAssetRejection(validated)) {
        return Response.json({ error: validated.error, code: `ASSET_${validated.code}` }, { status: validated.code === "TOO_LARGE" ? 413 : 400 });
      }

      const assetId = randomUUID().replace(/-/g, "");
      try {
        await deps.assets.put({ userId: user.userId, projectId: id, assetId, extension: validated.extension, mimeType: validated.mimeType, bytes });
      } catch (error) {
        if (error instanceof Error && error.message === "ASSET_LIMIT_REACHED") {
          return Response.json({ error: "Ce projet a atteint son nombre maximum de fichiers importés. Supprimez-en un avant d'en ajouter un autre.", code: "ASSET_LIMIT_REACHED" }, { status: 409 });
        }
        throw error;
      }

      const imported: ImportedProjectAsset = { ...validated, assetId, url: projectAssetUrl(id, assetId), name: displayNameFor(file.name) };
      return Response.json({ asset: imported }, { status: 201 });
    } catch (error) {
      if (error instanceof EmailNotVerifiedError) return Response.json({ error: "Adresse email non vérifiée.", code: "EMAIL_NOT_VERIFIED" }, { status: 403 });
      if (error instanceof AuthError) return Response.json({ error: "Authentification requise.", code: "UNAUTHENTICATED" }, { status: 401 });
      return Response.json({ error: "L'import a échoué.", code: "ASSET_UPLOAD_FAILED" }, { status: 500 });
    }
  };
}

/** Relecture d'un fichier importé. Sert le modèle 3D au chargeur de la scène et la photo à
 *  l'aperçu ; l'isolation par utilisateur est celle du magasin, pas une vérification à part. */
export function createProjectAssetReadHandler(deps: ProjectAssetRouteDependencies) {
  return async function GET(_request: Request, context: { params: Promise<{ id: string; assetId: string }> }): Promise<Response> {
    try {
      const user = await deps.requireUser();
      const { id, assetId } = await context.params;
      if (!(await deps.projects.getForUser(id, user.userId))) return new Response("Not found", { status: 404 });
      const stored = await deps.assets.get({ userId: user.userId, projectId: id, assetId });
      if (!stored) return new Response("Not found", { status: 404 });
      return new Response(new Uint8Array(stored.bytes), {
        headers: {
          "Content-Type": stored.mimeType,
          "Content-Length": String(stored.bytes.byteLength),
          // Privé : un import appartient à un projet, il ne doit pas se retrouver dans un cache
          // partagé. Immuable : l'identifiant change à chaque import, le contenu jamais.
          "Cache-Control": "private, max-age=31536000, immutable",
        },
      });
    } catch (error) {
      return new Response(error instanceof AuthError ? "Unauthorized" : "Error", { status: error instanceof AuthError ? 401 : 500 });
    }
  };
}
