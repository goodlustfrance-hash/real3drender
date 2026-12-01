import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { SavedProject } from '../projects/project-store.ts';
import type { ProjectPlan } from '../../types/index.ts';
import type { SceneEdits } from '../3d/types.ts';
import { createSceneEdits } from '../3d/scene-edits.ts';
import { effectivePlan } from '../3d/effective-plan.ts';
import { defaultRoofForLevel } from '../3d/roof.ts';
import { pageNumberOf } from '../projects/pdf-pages.ts';
import { isCADFile } from '../cad/cad-registry.ts';
import { validateAndNormalizePlan } from '../plan-analysis.ts';
import { emptyTrace, validTitleBlock, roomsForTrace, furnitureFromPlacements, placementsFromTrace, planFromTrace, traceFromPlan, validateTrace, withPositiveOrigin, type TraceDocument } from './trace-model.ts';
import { validEnvelope } from './facade-materials.ts';
import { applyFacadeMaterials } from './facade-3d.ts';

/** LE TRACÉ D'UN PROJET, CÔTÉ SERVEUR : le lire, l'enregistrer, en faire le bâtiment.
 *
 *  Le tracé est gardé à part du bâtiment (un fichier par projet) : il porte ce que le bâtiment ne
 *  sait pas — quel plan est posé en fond de chaque niveau, et à quelle échelle. À la première
 *  ouverture d'un projet déjà lu automatiquement, il est déduit du bâtiment existant. */
const SAFE = /^[a-zA-Z0-9_-]{1,80}$/;
export interface TraceStore { get(userId: string, projectId: string): Promise<TraceDocument | null>; put(userId: string, projectId: string, trace: TraceDocument): Promise<void> }
export function createFileTraceStore(root: string): TraceStore {
  const path = (userId: string, projectId: string) => { if (!SAFE.test(userId) || !SAFE.test(projectId)) throw new Error('TRACE_INVALID_ID'); return join(root, userId, `${projectId}.json`); };
  return {
    async get(userId, projectId) { try { return validateTrace(JSON.parse(await readFile(path(userId, projectId), 'utf8'))); } catch { return null; } },
    async put(userId, projectId, trace) { const file = path(userId, projectId); await mkdir(join(root, userId), { recursive: true }); await writeFile(`${file}.tmp`, JSON.stringify(trace)); await rename(`${file}.tmp`, file); },
  };
}
export const traceStore = createFileTraceStore(process.env.PLAN_TRACE_DATA_DIR || join(process.cwd(), 'data', 'plan-traces'));

export interface TraceBackgroundChoice { documentId: string; page?: number; cad?: boolean; label: string }
/** Les documents du dossier qui peuvent servir de fond : une image, ou une page de PDF. */
export function traceBackgrounds(project: Pick<SavedProject, 'documents'>): TraceBackgroundChoice[] {
  const choices: TraceBackgroundChoice[] = [];
  for (const document of project.documents) {
    const origin = project.documents.find((item) => item.id === (document.sourceDocumentId ?? document.id));
    const mimeType = origin?.mimeType ?? document.mimeType, page = pageNumberOf(document.viewId);
    // Une planche CAO (DWG, DXF) est dessinée en image, vue par vue : son échelle est celle du fichier.
    if (isCADFile({ filename: origin?.filename ?? document.filename, mimeType: mimeType ?? '' })) {
      if (document.isViewSource || (document.viewId && origin?.excludedViewIds?.includes(document.viewId))) continue;
      choices.push({ documentId: document.id, cad: true, label: document.viewName ? `${document.filename} — ${document.viewName}` : document.filename });
      continue;
    }
    if (mimeType === 'application/pdf') {
      // Une liasse découpée en pages : chaque page est un fond ; le fichier d'origine seul vaut sa page 1.
      if (document.isViewSource) continue;
      choices.push({ documentId: document.id, page: page ?? 1, label: document.viewName ?? `${document.filename}${page ? ` — page ${page}` : ''}` });
    } else if (/^image\/(png|jpe?g|webp)$/.test(mimeType ?? '') && !document.sourceDocumentId) choices.push({ documentId: document.id, label: document.filename });
  }
  return choices.slice(0, 200);
}

/** Le tracé ne touche au mobilier que dans le repère où il dessine : mètres, y vers le bas. */
const furnitureEditable = (project: Pick<SavedProject, 'plan'>) => !project.plan || (project.plan.unit === 'm' && project.plan.coordinateSystem?.positiveY !== 'up');

/** LE BÂTIMENT TEL QUE LE STUDIO LE MONTRE : le plan enregistré, plus les murs, ouvertures et niveaux
 *  modifiés dans la vue 3D. Le tracé part de là — un mur déplacé dans le Studio est déplacé ici. */
const buildingOf = (project: Pick<SavedProject, 'plan' | 'edits'>): ProjectPlan | null => {
  if (!project.plan) return null;
  try { return project.edits ? effectivePlan(project.plan, project.edits.edits) : project.plan; } catch { return project.plan; }
};

interface Deps {
  requireUser(): Promise<{ userId: string }>;
  getProject(id: string, userId: string): Promise<SavedProject | null>;
  savePlan(id: string, userId: string, plan: ProjectPlan): Promise<unknown>;
  saveEdits?(id: string, userId: string, edits: SceneEdits): Promise<unknown>;
  traces: TraceStore;
  /** Nombre de pages d'un PDF du dossier, pour proposer chacune en fond quand la liasse n'est pas découpée. */
  countPages?(userId: string, projectId: string, documentId: string): Promise<number>;
}
const json = (body: unknown, status = 200) => Response.json(body, { status });

export function createTraceHandlers(deps: Deps) {
  const open = async (context: { params: Promise<{ id: string }> }): Promise<{ error: Response } | { error?: undefined; user: { userId: string }; project: SavedProject }> => {
    const user = await deps.requireUser().catch(() => null);
    if (!user) return { error: json({ error: 'Authentification requise.', code: 'UNAUTHENTICATED' }, 401) };
    const { id } = await context.params;
    const project = await deps.getProject(id, user.userId);
    if (!project || project.sourceType === 'photo') return { error: json({ error: 'Projet introuvable.', code: 'PROJECT_NOT_FOUND' }, 404) };
    return { user, project };
  };
  return {
    async GET(_request: Request, context: { params: Promise<{ id: string }> }) {
      const opened = await open(context);
      if (opened.error) return opened.error;
      const { user, project } = opened;
      const stored = await deps.traces.get(user.userId, project.id);
      // Un tracé enregistré AVANT une nouvelle lecture automatique ne décrit plus le bâtiment : le
      // bâtiment fait foi dès qu'il a été modifié après lui (les fonds choisis sont conservés).
      const building = buildingOf(project), fromPlan = building ? traceFromPlan(building) : null;
      const trace = stored && fromPlan ? { ...fromPlan, ...(stored.titleBlock ? { titleBlock: stored.titleBlock } : {}), ...(stored.envelope ? { envelope: stored.envelope } : {}), levels: fromPlan.levels.map((level) => { const kept = stored.levels.find((item) => item.id === level.id);
        // Les revêtements propres à un mur n'existent que dans le tracé : repris par identifiant de mur.
        const finishes = new Map((kept?.walls ?? []).filter((wall) => wall.finish).map((wall) => [wall.id, wall.finish!]));
        // Le bâtiment ne garde que le départ et l'arrivée d'un escalier : son tracé complet (les angles) vient du tracé enregistré.
        return { ...level, walls: level.walls.map((wall) => (finishes.has(wall.id) ? { ...wall, finish: finishes.get(wall.id) } : wall)), background: kept?.background, ...(level.stairs ? { stairs: level.stairs.map((stair) => kept?.stairs?.find((item) => item.id === stair.id) ?? stair) } : {}),
        // Textes et cotes n'existent que dans le tracé : ils sont repris tels qu'enregistrés.
        ...(kept?.labels?.length ? { labels: kept.labels } : {}), ...(kept?.dims?.length ? { dims: kept.dims } : {}) }; }) } : stored ?? fromPlan ?? emptyTrace();
      // Le mobilier est relu dans la couche mobilier du projet : Studio et tracé montrent les mêmes meubles.
      const placements = furnitureEditable(project) ? project.edits?.edits.addedFurniture ?? [] : [];
      const furnished = { ...trace, levels: trace.levels.map((level) => ({ ...level, furniture: furnitureFromPlacements(placements, level.id, trace.levels.length === 1) })) };
      // Une liasse PDF non découpée en pages : chacune de ses pages peut servir de fond.
      const backgrounds: TraceBackgroundChoice[] = [];
      for (const choice of traceBackgrounds(project)) {
        const document = project.documents.find((item) => item.id === choice.documentId);
        const whole = choice.page === 1 && document && !document.viewId && !document.sourceDocumentId;
        const pages = whole && deps.countPages ? await deps.countPages(user.userId, project.id, choice.documentId).catch(() => 1) : 1;
        if (pages > 1) for (let page = 1; page <= Math.min(pages, 60); page += 1) backgrounds.push({ ...choice, page, label: `${document!.filename} — page ${page}` });
        else backgrounds.push(choice);
      }
      // Le toit du projet (couche de modifications) se choisit aussi dans le tracé.
      const roof = project.edits?.edits.roof;
      if (roof && (roof.kind === 'flat' || roof.kind === 'gable') && !roof.sections?.length) (furnished as TraceDocument).roof = { kind: roof.kind, ...(roof.kind === 'gable' && roof.ridgeHeight >= .2 && roof.ridgeHeight <= 15 ? { ridgeHeight: roof.ridgeHeight } : {}) };
      return json({ trace: validateTrace(furnished) ?? validateTrace(trace) ?? emptyTrace(), furnitureEditable: furnitureEditable(project), rooms: building ? roomsForTrace(building) : [], backgrounds: backgrounds.slice(0, 200), hasBuilding: Boolean(project.plan), name: project.name });
    },
    /** LE CARTOUCHE SEUL, enregistré avec le projet sans reconstruire la maquette : l'agence, le logo
     *  ou la flèche du nord d'un plan exporté se retrouvent à la prochaine ouverture. */
    async PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
      const opened = await open(context);
      if (opened.error) return opened.error;
      const { user, project } = opened;
      const body = await request.json().catch(() => null) as { titleBlock?: unknown; envelope?: unknown } | null;
      // Le cartouche, et les matériaux des façades choisis dans la même fenêtre d'export.
      if (!body || (body.titleBlock === undefined && body.envelope === undefined) || (body.titleBlock !== undefined && !validTitleBlock(body.titleBlock)) || (body.envelope !== undefined && !validEnvelope(body.envelope))) return json({ error: 'Ce cartouche est illisible.', code: 'TITLE_BLOCK_INVALID' }, 400);
      const stored = await deps.traces.get(user.userId, project.id), building = buildingOf(project);
      const base = stored ?? (building ? traceFromPlan(building) : emptyTrace());
      const next = validateTrace({ ...base, ...(body.titleBlock !== undefined ? { titleBlock: body.titleBlock } : {}), ...(body.envelope !== undefined ? { envelope: body.envelope } : {}) });
      if (!next) return json({ error: 'Ce cartouche est illisible.', code: 'TITLE_BLOCK_INVALID' }, 400);
      await deps.traces.put(user.userId, project.id, next);
      // Les matériaux des façades habillent aussi la maquette 3D du Studio (voir facade-3d.ts).
      if (body.envelope !== undefined && building && deps.saveEdits) {
        const edits = project.edits?.edits ?? createSceneEdits(), dressed = applyFacadeMaterials(edits, building, next, stored ?? base);
        if (dressed !== edits) await deps.saveEdits(project.id, user.userId, dressed);
      }
      return json({ ok: true });
    },
    async PUT(request: Request, context: { params: Promise<{ id: string }> }) {
      const opened = await open(context);
      if (opened.error) return opened.error;
      const { user, project } = opened;
      const body = await request.json().catch(() => null) as { trace?: unknown } | null;
      const received = validateTrace(body?.trace);
      // Un tracé neuf est ramené en coordonnées positives ; un bâtiment existant garde son repère.
      const trace = received && !project.plan ? withPositiveOrigin(received) : received;
      if (!trace) return json({ error: 'Ce tracé est illisible. Rechargez la page et réessayez.', code: 'TRACE_INVALID' }, 400);
      const walls = trace.levels.reduce((sum, level) => sum + level.walls.length, 0);
      if (walls < 1) return json({ error: 'Tracez au moins un mur avant de créer la maquette.', code: 'TRACE_EMPTY' }, 400);
      if (trace.levels.some((level) => level.walls.length > 0 && level.background && !level.background.calibrated)) return json({ error: 'Mettez le plan à l’échelle avant de créer la maquette : cliquez deux points dont vous connaissez la distance.', code: 'TRACE_NOT_CALIBRATED' }, 400);
      let plan: ProjectPlan;
      try { plan = validateAndNormalizePlan(planFromTrace(trace, buildingOf(project))); }
      catch { return json({ error: 'Ce tracé ne forme pas un bâtiment valide. Vérifiez les murs et les ouvertures signalés.', code: 'TRACE_NOT_BUILDABLE' }, 422); }
      // Le cartouche et les matériaux sont enregistrés à part (PATCH) : un tracé envoyé sans eux ne les efface pas.
      const previous = await deps.traces.get(user.userId, project.id);
      if (!trace.titleBlock && previous?.titleBlock) trace.titleBlock = previous.titleBlock;
      if (!trace.envelope && previous?.envelope) trace.envelope = previous.envelope;
      await deps.traces.put(user.userId, project.id, trace);
      await deps.savePlan(project.id, user.userId, plan);
      if (deps.saveEdits) {
        // Les modifications de structure faites dans le Studio sont maintenant DANS le bâtiment
        // enregistré : elles sont retirées de la couche de modifications, sinon elles s'appliqueraient
        // une seconde fois. Matières, mobilier, caméras et le reste sont conservés.
        const edits = project.edits?.edits ?? createSceneEdits(), blank = createSceneEdits();
        const structural = Boolean(project.plan) && (Object.keys(edits.walls).length || Object.keys(edits.openings).length || edits.addedWalls.length || edits.deletedWalls.length || edits.addedOpenings.length || edits.deletedOpenings.length || Object.keys(edits.levels).length || edits.addedLevels.length || edits.deletedLevels.length || edits.drawingCalibration);
        const furniture = furnitureEditable(project) ? placementsFromTrace(trace, edits.addedFurniture) : edits.addedFurniture;
        // Le toit choisi dans le tracé : posé sur les murs du dernier niveau, à leur emprise.
        let roof = edits.roof;
        if (trace.roof?.kind === 'none') roof = null;
        else if (trace.roof) {
          const top = [...plan.levels].sort((a, b) => b.elevationZ - a.elevationZ)[0];
          const built = top ? defaultRoofForLevel(plan.walls, top.id, trace.roof.kind, top.elevationZ) : null;
          // La couverture choisie dans le Studio suit le toit reconstruit.
          if (built) roof = { ...built, ...(trace.roof.kind === 'gable' && trace.roof.ridgeHeight ? { ridgeHeight: trace.roof.ridgeHeight } : {}), ...(edits.roof?.materialId ? { materialId: edits.roof.materialId } : {}) };
        }
        const next = { ...edits, roof, addedFurniture: furniture,
          ...(structural ? { walls: blank.walls, openings: blank.openings, addedWalls: [], deletedWalls: [], addedOpenings: [], deletedOpenings: [], levels: blank.levels, addedLevels: [], deletedLevels: [], drawingCalibration: undefined } : {}) };
        // Les matériaux des façades (enveloppe, revêtement propre à un mur) habillent la maquette 3D du Studio.
        const dressed = applyFacadeMaterials(next, plan, trace, previous);
        if (structural || roof !== edits.roof || furniture.length || edits.addedFurniture.length || dressed !== next) await deps.saveEdits(project.id, user.userId, dressed);
      }
      return json({ ok: true, walls, openings: plan.doors.length + plan.windows.length });
    },
  };
}
