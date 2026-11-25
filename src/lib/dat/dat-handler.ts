import { downloadFilename } from "../download-filename.ts";
// Routes du DAT : génération (POST), historique (GET) et téléchargement.
//
// Le PDF est produit à partir du VRAI projet — plan analysé, éditions du Studio, analyse croisée
// des documents, rendus réellement générés, identité du cabinet réellement configurée. Aucune
// donnée n'est fabriquée pour remplir une planche ; les informations que seul l'utilisateur peut
// fournir (maître d'ouvrage, adresse, destination) viennent du formulaire et sont historisées avec
// la version.
import { Buffer } from "node:buffer";
import { AuthError, ForbiddenError } from "../auth/errors.ts";
import type { AuthenticatedUser } from "../auth/users.ts";
import type { ProjectPlan } from "../../types";
import type { SceneEdits, SceneEditsDocument } from "../3d/types";
import { createSceneEdits } from "../3d/scene-edits.ts";
import type { ProjectDocument } from "../projects/project-document.ts";
import type { ArchitectureAnalysis } from "../architecture/architecture-analysis.ts";
import type { CabinetIdentity } from "../cabinet/cabinet-identity.ts";
import { EMPTY_DAT_META, datFilename, datReference, describePlates, renderDat, type DatImage, type DatMeta } from "./dat-document.ts";
import { toJpeg } from "./dat-assets.ts";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { DatVersionRecord } from "./dat-store.ts";

/** Nombre de rendus intégrés au maximum. Un DAT n'est pas une galerie : au-delà, le document
 *  devient lourd sans devenir plus utile. Les plus RÉCENTS sont retenus. */
export const MAX_DAT_RENDERS = 4;
export const MAX_DAT_SOURCE_DOCUMENTS = 6;

/** Emblème Real3DRender converti pour le PDF, mis en cache le temps du processus. Utilisé
 *  UNIQUEMENT comme repli quand le cabinet n'a pas son propre logo — jamais à la place. C'est la
 *  version TRANSPARENTE qui est lue, puis aplatie sur la couleur du bandeau de couverture — c'est
 *  là qu'elle s'affiche en grand. Un échec de lecture ne fait pas échouer le DAT : la planche est
 *  produite sans logo, comme avant. */
let brandLogoJpeg: Buffer | null | undefined;

async function readBrandLogoJpeg(): Promise<Buffer | null> {
  if (brandLogoJpeg !== undefined) return brandLogoJpeg;
  try {
    const bytes = await readFile(join(process.cwd(), "public", "brand", "real3drender-logo-v3-transparent.png"));
    // Aplati sur la couleur EXACTE du bandeau de couverture (voir coverPage, [0.11, 0.13, 0.16]) :
    // le PDF n'accepte que du JPEG, sans canal alpha, et c'est en couverture que l'emblème est
    // grand. Aplati sur du blanc, il y dessinait un rectangle blanc — vu sur la page produite.
    brandLogoJpeg = await toJpeg(bytes, "image/png", { maxWidth: 600, background: "#1c2129" });
  } catch {
    brandLogoJpeg = null;
  }
  return brandLogoJpeg;
}

export interface DatProject { id: string; name: string; updatedAt: string; plan: ProjectPlan | null; edits: SceneEditsDocument | null; documents: ProjectDocument[]; architecture: ArchitectureAnalysis | null }

export interface DatDeps {
  requireUser: () => Promise<AuthenticatedUser>;
  getProject: (id: string, userId: string) => Promise<DatProject | null>;
  getCabinet: (userId: string) => Promise<CabinetIdentity>;
  getCabinetLogo: (userId: string) => Promise<{ bytes: Buffer; mimeType: string } | null>;
  listRenders: (params: { userId: string; projectId: string }) => Promise<Array<{ id: string; createdAt: string }>>;
  getRenderFile: (params: { userId: string; projectId: string; renderId: string }) => Promise<{ bytes: Buffer; mimeType: string } | null>;
  getDocumentFile: (params: { userId: string; projectId: string; documentId: string }) => Promise<Buffer | null>;
  nextVersion: (params: { userId: string; projectId: string }) => Promise<number>;
  saveDat: (params: { userId: string; projectId: string; record: DatVersionRecord; pdf: Buffer }) => Promise<DatVersionRecord>;
  listDat: (params: { userId: string; projectId: string }) => Promise<DatVersionRecord[]>;
  readDat: (params: { userId: string; projectId: string; version: number }) => Promise<{ record: DatVersionRecord; bytes: Buffer } | null>;
  /** Nom lisible de l'auteur (l'e-mail du compte) — jamais une signature. */
  authorLabel: (user: AuthenticatedUser) => string;
}

function readMeta(body: unknown): DatMeta {
  const source = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  const text = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");
  return {
    client: text(source.client, 120),
    address: text(source.address, 200),
    description: text(source.description, 900),
    destination: text(source.destination, 120),
    revision: text(source.revision, 20),
  };
}

const failure = (error: unknown): Response | null => (error instanceof ForbiddenError ? Response.json({ error: "Cet espace est réservé aux architectes et cabinets d’architecture.", code: "FORBIDDEN" }, { status: 403 }) : error instanceof AuthError ? Response.json({ error: "Authentification requise.", code: "UNAUTHENTICATED" }, { status: 401 }) : null);

export function createDatGenerateHandler(deps: DatDeps) {
  return async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
    try {
      const user = await deps.requireUser();
      const { id } = await context.params;
      const project = await deps.getProject(id, user.userId);
      if (!project) return Response.json({ error: "Projet introuvable.", code: "PROJECT_NOT_FOUND" }, { status: 404 });
      if (!project.plan) {
        // Un DAT décrit un bâtiment : sans géométrie analysée, il n'y aurait rien à dessiner. On le
        // refuse explicitement plutôt que de produire un document vide portant le nom du projet.
        return Response.json({ error: "Ce projet n'a pas encore de plan analysé : le DAT décrit un bâtiment réel.", code: "DAT_NO_PLAN" }, { status: 409 });
      }
      const meta = { ...EMPTY_DAT_META, ...readMeta(await request.json().catch(() => null)) };
      const cabinet = await deps.getCabinet(user.userId);
      // Le logo du CABINET reste prioritaire, toujours : c'est son document. Ce n'est qu'en son
      // absence — cabinet non configuré — que l'emblème Real3DRender sert de repli discret, pour
      // qu'une planche ne parte jamais avec un cartouche vide (ticket « REMPLACER LE LOGO »).
      const storedLogo = await deps.getCabinetLogo(user.userId);
      const cabinetLogo = storedLogo ? await toJpeg(storedLogo.bytes, storedLogo.mimeType, { maxWidth: 600 }) : null;
      const logo = cabinetLogo ?? (await readBrandLogoJpeg());

      const renders: DatImage[] = [];
      const renderList = (await deps.listRenders({ userId: user.userId, projectId: id })).slice(-MAX_DAT_RENDERS).reverse();
      for (const entry of renderList) {
        const file = await deps.getRenderFile({ userId: user.userId, projectId: id, renderId: entry.id });
        if (!file) continue;
        const jpeg = await toJpeg(file.bytes, file.mimeType);
        if (jpeg) renders.push({ bytes: jpeg, label: `Rendu du ${new Date(entry.createdAt).toLocaleDateString("fr-FR", { dateStyle: "medium" })}` });
      }

      const sourceDocuments: Array<DatImage & { type: string }> = [];
      const eligible = project.documents.filter((document) => document.type === "site_plan" || document.type === "section" || document.type === "elevation").slice(0, MAX_DAT_SOURCE_DOCUMENTS);
      for (const document of eligible) {
        const bytes = await deps.getDocumentFile({ userId: user.userId, projectId: id, documentId: document.id });
        if (!bytes) continue;
        const jpeg = await toJpeg(bytes, document.mimeType);
        if (jpeg) sourceDocuments.push({ bytes: jpeg, label: document.filename, type: document.type });
      }

      const version = await deps.nextVersion({ userId: user.userId, projectId: id });
      const generatedAt = new Date().toISOString();
      const edits: SceneEdits = project.edits?.edits ?? createSceneEdits();
      const result = renderDat({
        project: { id: project.id, name: project.name, updatedAt: project.updatedAt },
        plan: project.plan,
        edits,
        architecture: project.architecture,
        cabinet,
        meta,
        version,
        generatedAt,
        author: deps.authorLabel(user),
        logo,
        renders,
        sourceDocuments,
      });

      const record: DatVersionRecord = {
        version,
        reference: datReference(project.id, version),
        filename: datFilename(project.name, version),
        createdAt: generatedAt,
        author: deps.authorLabel(user),
        projectId: project.id,
        projectName: project.name,
        pages: result.pages,
        plates: describePlates(result.plates),
        byteSize: result.pdf.byteLength,
      };
      await deps.saveDat({ userId: user.userId, projectId: id, record, pdf: result.pdf });
      return Response.json({ record, downloadUrl: `/api/projects/${id}/dat/${version}` }, { status: 201 });
    } catch (error) {
      return failure(error) ?? Response.json({ error: "La génération du DAT a échoué.", code: "DAT_GENERATE_FAILED" }, { status: 500 });
    }
  };
}

export function createDatListHandler(deps: Pick<DatDeps, "requireUser" | "getProject" | "listDat">) {
  return async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
    try {
      const user = await deps.requireUser();
      const { id } = await context.params;
      const project = await deps.getProject(id, user.userId);
      if (!project) return Response.json({ error: "Projet introuvable.", code: "PROJECT_NOT_FOUND" }, { status: 404 });
      const versions = await deps.listDat({ userId: user.userId, projectId: id });
      return Response.json({ versions: versions.map((record) => ({ ...record, downloadUrl: `/api/projects/${id}/dat/${record.version}` })) });
    } catch (error) {
      return failure(error) ?? Response.json({ error: "Lecture impossible.", code: "DAT_LIST_FAILED" }, { status: 500 });
    }
  };
}

export function createDatDownloadHandler(deps: Pick<DatDeps, "requireUser" | "readDat">) {
  return async function GET(_request: Request, context: { params: Promise<{ id: string; version: string }> }) {
    try {
      const user = await deps.requireUser();
      const { id, version } = await context.params;
      const file = await deps.readDat({ userId: user.userId, projectId: id, version: Number(version) });
      if (!file) return Response.json({ error: "Version introuvable.", code: "DAT_NOT_FOUND" }, { status: 404 });
      return new Response(new Uint8Array(file.bytes), {
        headers: {
          "Content-Type": "application/pdf",
          // `attachment` : un DAT se télécharge, il ne s'ouvre pas dans l'onglet — c'est un livrable.
          "Content-Disposition": `attachment; filename="${downloadFilename(file.record.filename)}"`,
          "Content-Length": String(file.bytes.byteLength),
          "Cache-Control": "private, no-store",
        },
      });
    } catch (error) {
      return failure(error) ?? Response.json({ error: "Téléchargement impossible.", code: "DAT_DOWNLOAD_FAILED" }, { status: 500 });
    }
  };
}
