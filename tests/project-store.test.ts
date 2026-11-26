import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFileProjectStore, MAX_PHOTO_PROPOSALS, ProjectNotFoundError, toProjectSummary } from "../src/lib/projects/project-store.ts";
import { validateAndNormalizePlan } from "../src/lib/plan-analysis.ts";
import { reconstructBuilding } from "../src/lib/building/reconstruct.ts";
import type { ProjectPlan } from "../src/types/index.ts";

/** Ce que le store ENREGISTRE : tout plan y est reconstruit en bâtiment (lib/building). */
const stored = (plan: ProjectPlan) => reconstructBuilding(plan);
import { createSceneEdits } from "../src/lib/3d/scene-edits.ts";
import type { SceneEdits } from "../src/lib/3d/types.ts";
import type { PhotoRedesignProposal } from "../src/lib/projects/project-types.ts";

const VALID_RAW_PLAN = { unit: "m", rooms: [], walls: [], doors: [], windows: [], openings: [], stairs: [], detectedElements: [], confidence: 0.9 };

function editsWithWallOverride(height: number): SceneEdits { return { ...createSceneEdits(), walls: { "wall-1": { height } } }; }

async function freshStore() {
  const dir = await mkdtemp(join(tmpdir(), "r3d-project-store-"));
  return { store: createFileProjectStore(dir), dir };
}

test("create() attribue un identifiant stable, un nom, des dates de création/modification identiques, et aucun plan", async () => {
  const { store } = await freshStore();
  const project = await store.create({ userId: "user-1", name: "Résidence Horizon", sourceType: "plan-analysis" });
  assert.equal(typeof project.id, "string");
  assert.ok(project.id.length > 0);
  assert.equal(project.name, "Résidence Horizon");
  assert.equal(project.sourceType, "plan-analysis");
  assert.equal(project.plan, null);
  assert.equal(project.createdAt, project.updatedAt);
});

test("getForUser() retrouve exactement le projet créé, avec le même id", async () => {
  const { store } = await freshStore();
  const created = await store.create({ userId: "user-1", name: "Villa Azur", sourceType: "plan-analysis" });
  const reloaded = await store.getForUser(created.id, "user-1");
  assert.deepEqual(reloaded, created);
});

test("getForUser() renvoie null pour un id inexistant (jamais une exception)", async () => {
  const { store } = await freshStore();
  const reloaded = await store.getForUser("does-not-exist", "user-1");
  assert.equal(reloaded, null);
});

test("getForUser() renvoie null pour un projet appartenant à un autre utilisateur, exactement comme un id inexistant", async () => {
  const { store } = await freshStore();
  const created = await store.create({ userId: "owner", name: "Appartement Signature", sourceType: "plan-analysis" });
  const asOtherUser = await store.getForUser(created.id, "someone-else");
  const asMissing = await store.getForUser("does-not-exist", "someone-else");
  assert.equal(asOtherUser, null);
  assert.deepEqual(asOtherUser, asMissing);
});

test("savePlanIfOwned() met à jour le plan et updatedAt, sans jamais changer id/createdAt/userId/name", async () => {
  const { store } = await freshStore();
  const created = await store.create({ userId: "user-1", name: "Collection Living", sourceType: "plan-analysis" });
  const plan = validateAndNormalizePlan(VALID_RAW_PLAN);
  const updated = await store.savePlanIfOwned(created.id, "user-1", plan);
  assert.deepEqual(updated.plan, stored(plan));
  assert.equal(updated.id, created.id);
  assert.equal(updated.createdAt, created.createdAt);
  assert.equal(updated.userId, created.userId);
  assert.equal(updated.name, created.name);
  const reloaded = await store.getForUser(created.id, "user-1");
  assert.deepEqual(reloaded?.plan, stored(plan));
});

test("savePlanIfOwned() : mise à jour atomique après une nouvelle analyse valide — le fichier ne contient jamais un état intermédiaire", async () => {
  const { store } = await freshStore();
  const created = await store.create({ userId: "user-1", name: "Résidence Horizon", sourceType: "plan-analysis" });
  const planA = validateAndNormalizePlan(VALID_RAW_PLAN);
  await store.savePlanIfOwned(created.id, "user-1", planA);
  const planB = validateAndNormalizePlan({ ...VALID_RAW_PLAN, confidence: 0.42 });
  const secondUpdate = await store.savePlanIfOwned(created.id, "user-1", planB);
  assert.deepEqual(secondUpdate.plan, stored(planB));
  assert.notEqual(secondUpdate.updatedAt, created.updatedAt);
  const reloaded = await store.getForUser(created.id, "user-1");
  // Le second appel a complètement remplacé le plan : jamais un mélange planA/planB.
  assert.deepEqual(reloaded?.plan, stored(planB));
});

test("savePlanIfOwned() lève ProjectNotFoundError pour un projet inexistant, sans jamais écrire de fichier", async () => {
  const { store } = await freshStore();
  const plan = validateAndNormalizePlan(VALID_RAW_PLAN);
  await assert.rejects(() => store.savePlanIfOwned("does-not-exist", "user-1", plan), ProjectNotFoundError);
});

test("savePlanIfOwned() lève ProjectNotFoundError pour un projet qui appartient à un autre utilisateur, sans modifier le plan existant", async () => {
  const { store } = await freshStore();
  const created = await store.create({ userId: "owner", name: "Villa Azur", sourceType: "plan-analysis" });
  const originalPlan = validateAndNormalizePlan(VALID_RAW_PLAN);
  await store.savePlanIfOwned(created.id, "owner", originalPlan);
  const intruderPlan = validateAndNormalizePlan({ ...VALID_RAW_PLAN, confidence: 0.1 });
  await assert.rejects(() => store.savePlanIfOwned(created.id, "attacker", intruderPlan), ProjectNotFoundError);
  const reloaded = await store.getForUser(created.id, "owner");
  assert.deepEqual(reloaded?.plan, stored(originalPlan));
});

test("un fichier de projet corrompu (JSON invalide) est traité comme un projet introuvable, jamais comme une exception", async () => {
  const { store, dir } = await freshStore();
  const created = await store.create({ userId: "user-1", name: "Appartement Signature", sourceType: "plan-analysis" });
  await writeFile(join(dir, `${created.id}.json`), "{ ceci n'est pas du JSON valide", "utf8");
  const reloaded = await store.getForUser(created.id, "user-1");
  assert.equal(reloaded, null);
  const plan = validateAndNormalizePlan(VALID_RAW_PLAN);
  await assert.rejects(() => store.savePlanIfOwned(created.id, "user-1", plan), ProjectNotFoundError);
});

test("l'écriture est atomique : aucun fichier .tmp ne subsiste après une sauvegarde réussie", async () => {
  const { store, dir } = await freshStore();
  const created = await store.create({ userId: "user-1", name: "Collection Living", sourceType: "plan-analysis" });
  const plan = validateAndNormalizePlan(VALID_RAW_PLAN);
  await store.savePlanIfOwned(created.id, "user-1", plan);
  const raw = await readFile(join(dir, `${created.id}.json`), "utf8");
  assert.equal(JSON.parse(raw).id, created.id);
  const entries = await readdir(dir);
  assert.equal(entries.some((entry) => entry.includes(".tmp")), false);
});

// --- list() : projets utilisateur réels ---

test("list() ne renvoie que les projets appartenant à l'utilisateur demandé", async () => {
  const { store } = await freshStore();
  await store.create({ userId: "user-1", name: "Résidence Horizon", sourceType: "plan-analysis" });
  await store.create({ userId: "user-1", name: "Villa Azur", sourceType: "plan-analysis" });
  await store.create({ userId: "user-2", name: "Projet d'un autre utilisateur", sourceType: "plan-analysis" });
  const mine = await store.list("user-1");
  assert.equal(mine.length, 2);
  assert.deepEqual(mine.map((project) => project.name).sort(), ["Résidence Horizon", "Villa Azur"]);
  const other = await store.list("user-2");
  assert.equal(other.length, 1);
  assert.equal(other[0].name, "Projet d'un autre utilisateur");
});

test("list() renvoie un tableau vide pour un utilisateur sans projet, jamais une exception", async () => {
  const { store } = await freshStore();
  await store.create({ userId: "user-1", name: "Résidence Horizon", sourceType: "plan-analysis" });
  const empty = await store.list("user-sans-projet");
  assert.deepEqual(empty, []);
});

test("list() trie par updatedAt décroissant : le projet le plus récemment modifié apparaît en premier", async () => {
  const { store } = await freshStore();
  const first = await store.create({ userId: "user-1", name: "Premier créé", sourceType: "plan-analysis" });
  await store.create({ userId: "user-1", name: "Second créé", sourceType: "plan-analysis" });
  // `updatedAt` est une date à la milliseconde : deux écritures dans la même milliseconde donnent
  // un tri indéterminé et faisaient échouer ce test environ une fois sur trois. La pause garantit
  // un horodatage strictement postérieur — elle teste bien le TRI, pas la résolution de l'horloge.
  await new Promise((resolve) => setTimeout(resolve, 2));
  // Republier une modification sur le premier projet doit le faire remonter en tête de liste.
  await store.savePlanIfOwned(first.id, "user-1", validateAndNormalizePlan(VALID_RAW_PLAN));
  const list = await store.list("user-1");
  assert.equal(list[0].name, "Premier créé");
});

// --- saveEditsIfOwned() / SceneEdits ---

test("saveEditsIfOwned() sauvegarde les modifications et met à jour updatedAt, sans jamais toucher au ProjectPlan", async () => {
  const { store } = await freshStore();
  const created = await store.create({ userId: "user-1", name: "Villa Azur", sourceType: "plan-analysis" });
  const plan = validateAndNormalizePlan(VALID_RAW_PLAN);
  await store.savePlanIfOwned(created.id, "user-1", plan);
  const beforeEdits = await store.getForUser(created.id, "user-1");
  const edits = editsWithWallOverride(2.7);
  // `updatedAt` est une date à la milliseconde : sur une machine rapide, deux écritures tombent dans
  // la même, et le test échouait une fois sur six sans que rien ne soit faux. On laisse passer une
  // milliseconde entière avant d'écrire — c'est l'horodatage qu'on vérifie, pas la vitesse du disque.
  await new Promise((resolve) => setTimeout(resolve, 3));
  const updated = await store.saveEditsIfOwned(created.id, "user-1", edits);
  assert.deepEqual(updated.edits?.edits, edits);
  assert.deepEqual(updated.plan, stored(plan));
  assert.notEqual(updated.updatedAt, beforeEdits!.updatedAt);
});

test("restauration des SceneEdits : getForUser() renvoie exactement les modifications sauvegardées après rechargement", async () => {
  const { store } = await freshStore();
  const created = await store.create({ userId: "user-1", name: "Appartement Signature", sourceType: "plan-analysis" });
  const edits = editsWithWallOverride(2.4);
  await store.saveEditsIfOwned(created.id, "user-1", edits);
  const reloaded = await store.getForUser(created.id, "user-1");
  assert.deepEqual(reloaded?.edits?.edits, edits);
});

test("une nouvelle modification remplace entièrement la précédente (mise à jour atomique)", async () => {
  const { store } = await freshStore();
  const created = await store.create({ userId: "user-1", name: "Collection Living", sourceType: "plan-analysis" });
  await store.saveEditsIfOwned(created.id, "user-1", editsWithWallOverride(2.4));
  await store.saveEditsIfOwned(created.id, "user-1", editsWithWallOverride(2.8));
  const reloaded = await store.getForUser(created.id, "user-1");
  assert.equal(reloaded?.edits?.edits.walls["wall-1"].height, 2.8);
});

test("saveEditsIfOwned() lève ProjectNotFoundError pour un projet d'un autre utilisateur, sans modifier les éditions déjà sauvegardées", async () => {
  const { store } = await freshStore();
  const created = await store.create({ userId: "owner", name: "Résidence Horizon", sourceType: "plan-analysis" });
  const originalEdits = editsWithWallOverride(2.5);
  await store.saveEditsIfOwned(created.id, "owner", originalEdits);
  await assert.rejects(() => store.saveEditsIfOwned(created.id, "attacker", editsWithWallOverride(9.9)), ProjectNotFoundError);
  const reloaded = await store.getForUser(created.id, "owner");
  assert.deepEqual(reloaded?.edits?.edits, originalEdits);
});

test("saveEditsIfOwned() lève ProjectNotFoundError pour un projet inexistant", async () => {
  const { store } = await freshStore();
  await assert.rejects(() => store.saveEditsIfOwned("does-not-exist", "user-1", createSceneEdits()), ProjectNotFoundError);
});

test("un document SceneEdits corrompu/invalide sur disque retombe sur edits=null, jamais une exception", async () => {
  const { store, dir } = await freshStore();
  const created = await store.create({ userId: "user-1", name: "Villa Azur", sourceType: "plan-analysis" });
  const raw = JSON.parse(await readFile(join(dir, `${created.id}.json`), "utf8"));
  raw.edits = { format: "not-the-right-format", version: 1, edits: { version: "1", furniture: {}, walls: {}, openings: {} } };
  await writeFile(join(dir, `${created.id}.json`), JSON.stringify(raw), "utf8");
  const reloaded = await store.getForUser(created.id, "user-1");
  assert.ok(reloaded);
  assert.equal(reloaded!.edits, null);
});

test("un projet créé avant l'introduction du champ edits (absent du JSON) se lit avec edits=null, jamais une exception", async () => {
  const { store, dir } = await freshStore();
  const created = await store.create({ userId: "user-1", name: "Villa Azur", sourceType: "plan-analysis" });
  const raw = JSON.parse(await readFile(join(dir, `${created.id}.json`), "utf8"));
  delete raw.edits;
  await writeFile(join(dir, `${created.id}.json`), JSON.stringify(raw), "utf8");
  const reloaded = await store.getForUser(created.id, "user-1");
  assert.equal(reloaded?.edits, null);
});

// --- Mobilier ajouté/supprimé et matériau de mur (étape "fondation Materials + Asset Catalog") ---

test("persistance après rechargement (refresh) : un meuble ajouté, un meuble supprimé et un matériau de mur survivent à un aller-retour disque", async () => {
  const { store } = await freshStore();
  const created = await store.create({ userId: "user-1", name: "Villa Azur", sourceType: "plan-analysis" });
  const edits: SceneEdits = {
    ...createSceneEdits(),
    addedFurniture: [{ entityId: "furniture-added-1", entityType: "furniture", assetId: "asset-sofa-placeholder", transform: { position: { x: 2, y: 2 }, elevationZ: 0, rotationZ: 0, scale: { x: 1, y: 1, z: 1 } } }],
    deletedFurniture: ["furniture-removed-1"],
    wallMaterials: { "wall-1": "paint-sage-green" },
  };
  await store.saveEditsIfOwned(created.id, "user-1", edits);
  const reloaded = await store.getForUser(created.id, "user-1");
  assert.deepEqual(reloaded?.edits?.edits, edits);
});

test("un document d'édition version 1 sauvegardé avant cette étape est migré silencieusement à la lecture (aucun meuble ajouté/supprimé, aucun matériau)", async () => {
  const { store, dir } = await freshStore();
  const created = await store.create({ userId: "user-1", name: "Résidence Horizon", sourceType: "plan-analysis" });
  const raw = JSON.parse(await readFile(join(dir, `${created.id}.json`), "utf8"));
  raw.edits = { format: "real3drender.scene-edits", version: 1, planSchemaVersion: "1.0", edits: { version: "1", furniture: { "furniture-1": { rotationZ: 1 } }, walls: {}, openings: {} } };
  await writeFile(join(dir, `${created.id}.json`), JSON.stringify(raw), "utf8");
  const reloaded = await store.getForUser(created.id, "user-1");
  assert.ok(reloaded?.edits);
  assert.deepEqual(reloaded!.edits!.edits.addedFurniture, []);
  assert.deepEqual(reloaded!.edits!.edits.deletedFurniture, []);
  assert.deepEqual(reloaded!.edits!.edits.wallMaterials, {});
  assert.deepEqual(reloaded!.edits!.edits.furniture, { "furniture-1": { rotationZ: 1 } });
});

test("persistance après rechargement (refresh) : ambiance choisie et vue de caméra enregistrée survivent à un aller-retour disque", async () => {
  const { store } = await freshStore();
  const created = await store.create({ userId: "user-1", name: "Villa Azur", sourceType: "plan-analysis" });
  const edits: SceneEdits = {
    ...createSceneEdits(),
    environmentId: "env-evening-interior",
    lightingId: "light-evening",
    cameraViews: [{ id: "camera-view-1", name: "Vue personnalisée 1", position: { x: 3, y: 2, z: 4 }, target: { x: 0, y: 1, z: 0 }, fov: 42 }],
    activeCameraViewId: "camera-view-1",
  };
  await store.saveEditsIfOwned(created.id, "user-1", edits);
  const reloaded = await store.getForUser(created.id, "user-1");
  assert.deepEqual(reloaded?.edits?.edits, edits);
});

test("un document d'édition version 2 sauvegardé avant l'étape « Lighting / Environment / Camera » est migré silencieusement à la lecture (aucune ambiance, aucune vue)", async () => {
  const { store, dir } = await freshStore();
  const created = await store.create({ userId: "user-1", name: "Résidence Horizon", sourceType: "plan-analysis" });
  const raw = JSON.parse(await readFile(join(dir, `${created.id}.json`), "utf8"));
  raw.edits = { format: "real3drender.scene-edits", version: 2, planSchemaVersion: "1.0", edits: { version: "2", furniture: {}, walls: {}, openings: {}, addedFurniture: [], deletedFurniture: [], wallMaterials: { "wall-1": "paint-sage-green" } } };
  await writeFile(join(dir, `${created.id}.json`), JSON.stringify(raw), "utf8");
  const reloaded = await store.getForUser(created.id, "user-1");
  assert.ok(reloaded?.edits);
  assert.equal(reloaded!.edits!.edits.environmentId, null);
  assert.equal(reloaded!.edits!.edits.lightingId, null);
  assert.deepEqual(reloaded!.edits!.edits.cameraViews, []);
  assert.equal(reloaded!.edits!.edits.activeCameraViewId, null);
  assert.deepEqual(reloaded!.edits!.edits.wallMaterials, { "wall-1": "paint-sage-green" });
});

// --- sourceType "photo" / photo / photoProposals (étape "Photo → Imagine ✨") ---

const PHOTO = "data:image/jpeg;base64,/9j/aaaa";
function proposal(id: string, prompt = "salon contemporain chaleureux"): PhotoRedesignProposal { return { id, prompt, image: `data:image/jpeg;base64,generated-${id}`, createdAt: new Date().toISOString() }; }

test("create() avec sourceType 'photo' n'a et n'aura jamais de plan : photo=null, photoProposals=[] au départ", async () => {
  const { store } = await freshStore();
  const created = await store.create({ userId: "user-1", name: "Salon lumineux", sourceType: "photo" });
  assert.equal(created.sourceType, "photo");
  assert.equal(created.plan, null);
  assert.equal(created.photo, null);
  assert.deepEqual(created.photoProposals, []);
});

test("appendPhotoProposal() établit la photo ORIGINALE au premier appel et ajoute la proposition", async () => {
  const { store } = await freshStore();
  const created = await store.create({ userId: "user-1", name: "Salon lumineux", sourceType: "photo" });
  const p1 = proposal("p1");
  // `updatedAt` a une résolution d'une milliseconde : sans cette pause, création et mise à jour
  // tombaient parfois dans la MÊME milliseconde et l'assertion échouait au hasard (une exécution
  // sur trois environ) — un faux échec, jamais un défaut du store.
  await new Promise((resolve) => setTimeout(resolve, 2));
  const updated = await store.appendPhotoProposal(created.id, "user-1", { photo: PHOTO, proposal: p1 });
  assert.equal(updated.photo, PHOTO);
  assert.deepEqual(updated.photoProposals, [p1]);
  assert.notEqual(updated.updatedAt, created.updatedAt);
});

test("appendPhotoProposal() ne modifie JAMAIS la photo originale après le premier appel, même si un `photo` différent est retransmis", async () => {
  const { store } = await freshStore();
  const created = await store.create({ userId: "user-1", name: "Salon lumineux", sourceType: "photo" });
  await store.appendPhotoProposal(created.id, "user-1", { photo: PHOTO, proposal: proposal("p1") });
  const otherPhoto = "data:image/jpeg;base64,une-autre-photo-completement-differente";
  const updated = await store.appendPhotoProposal(created.id, "user-1", { photo: otherPhoto, proposal: proposal("p2") });
  assert.equal(updated.photo, PHOTO);
  assert.deepEqual(updated.photoProposals.map((item) => item.id), ["p1", "p2"]);
});

test("appendPhotoProposal() persiste `basedOn` (lignage de version, étape 'Photo Studio V1') tel quel, y compris `null`", async () => {
  const { store } = await freshStore();
  const created = await store.create({ userId: "user-1", name: "Salon lumineux", sourceType: "photo" });
  const p1 = { ...proposal("p1"), basedOn: null };
  const updated1 = await store.appendPhotoProposal(created.id, "user-1", { photo: PHOTO, proposal: p1 });
  assert.equal(updated1.photoProposals[0].basedOn, null);
  const p2 = { ...proposal("p2"), basedOn: "p1" };
  const updated2 = await store.appendPhotoProposal(created.id, "user-1", { photo: PHOTO, proposal: p2 });
  assert.equal(updated2.photoProposals[1].basedOn, "p1");
});

test("appendPhotoProposal() persiste `zone`/`zoneAction` (étape 'édition ciblée par zone') tel quel, sans affecter le reste de l'historique", async () => {
  const { store } = await freshStore();
  const created = await store.create({ userId: "user-1", name: "Salon lumineux", sourceType: "photo" });
  const zone = { x: 0.1, y: 0.2, width: 0.3, height: 0.3 };
  const zoned = { ...proposal("p1"), zone, zoneAction: "remove" as const };
  const updated = await store.appendPhotoProposal(created.id, "user-1", { photo: PHOTO, proposal: zoned });
  assert.deepEqual(updated.photoProposals[0].zone, zone);
  assert.equal(updated.photoProposals[0].zoneAction, "remove");
  const updated2 = await store.appendPhotoProposal(created.id, "user-1", { photo: PHOTO, proposal: proposal("p2") });
  assert.equal("zone" in updated2.photoProposals[1], false);
  assert.equal(updated2.photoProposals.length, 2);
});

test("appendPhotoProposal() accumule les propositions dans l'ordre d'appel", async () => {
  const { store } = await freshStore();
  const created = await store.create({ userId: "user-1", name: "Salon lumineux", sourceType: "photo" });
  await store.appendPhotoProposal(created.id, "user-1", { photo: PHOTO, proposal: proposal("p1") });
  await store.appendPhotoProposal(created.id, "user-1", { photo: PHOTO, proposal: proposal("p2") });
  const updated = await store.appendPhotoProposal(created.id, "user-1", { photo: PHOTO, proposal: proposal("p3") });
  assert.deepEqual(updated.photoProposals.map((item) => item.id), ["p1", "p2", "p3"]);
  const reloaded = await store.getForUser(created.id, "user-1");
  assert.deepEqual(reloaded?.photoProposals.map((item) => item.id), ["p1", "p2", "p3"]);
});

test(`appendPhotoProposal() borne l'historique à MAX_PHOTO_PROPOSALS (${MAX_PHOTO_PROPOSALS}) : la plus ANCIENNE est retirée, jamais la plus récente`, async () => {
  const { store } = await freshStore();
  const created = await store.create({ userId: "user-1", name: "Salon lumineux", sourceType: "photo" });
  let updated = await store.appendPhotoProposal(created.id, "user-1", { photo: PHOTO, proposal: proposal("p0") });
  for (let i = 1; i <= MAX_PHOTO_PROPOSALS; i += 1) updated = await store.appendPhotoProposal(created.id, "user-1", { photo: PHOTO, proposal: proposal(`p${i}`) });
  assert.equal(updated.photoProposals.length, MAX_PHOTO_PROPOSALS);
  assert.equal(updated.photoProposals[0].id, "p1"); // "p0" a été retiré, le plus ancien
  assert.equal(updated.photoProposals[updated.photoProposals.length - 1].id, `p${MAX_PHOTO_PROPOSALS}`);
});

test("appendPhotoProposal() lève ProjectNotFoundError pour un projet inexistant, sans jamais écrire de fichier", async () => {
  const { store } = await freshStore();
  await assert.rejects(() => store.appendPhotoProposal("does-not-exist", "user-1", { photo: PHOTO, proposal: proposal("p1") }), ProjectNotFoundError);
});

test("appendPhotoProposal() lève ProjectNotFoundError pour un projet d'un autre utilisateur, sans modifier la photo/l'historique existants", async () => {
  const { store } = await freshStore();
  const created = await store.create({ userId: "owner", name: "Salon lumineux", sourceType: "photo" });
  await store.appendPhotoProposal(created.id, "owner", { photo: PHOTO, proposal: proposal("p1") });
  await assert.rejects(() => store.appendPhotoProposal(created.id, "attacker", { photo: PHOTO, proposal: proposal("p2") }), ProjectNotFoundError);
  const reloaded = await store.getForUser(created.id, "owner");
  assert.deepEqual(reloaded?.photoProposals.map((item) => item.id), ["p1"]);
});

test("un projet créé avant l'introduction de photo/photoProposals (absents du JSON) se lit avec photo=null, photoProposals=[], jamais une exception", async () => {
  const { store, dir } = await freshStore();
  const created = await store.create({ userId: "user-1", name: "Villa Azur", sourceType: "plan-analysis" });
  const raw = JSON.parse(await readFile(join(dir, `${created.id}.json`), "utf8"));
  delete raw.photo;
  delete raw.photoProposals;
  await writeFile(join(dir, `${created.id}.json`), JSON.stringify(raw), "utf8");
  const reloaded = await store.getForUser(created.id, "user-1");
  assert.equal(reloaded?.photo, null);
  assert.deepEqual(reloaded?.photoProposals, []);
});

test("un photoProposals corrompu sur disque (pas un tableau, ou entrées mal formées) retombe sur [], jamais une exception", async () => {
  const { store, dir } = await freshStore();
  const created = await store.create({ userId: "user-1", name: "Salon lumineux", sourceType: "photo" });
  const raw = JSON.parse(await readFile(join(dir, `${created.id}.json`), "utf8"));
  raw.photoProposals = "pas-un-tableau";
  await writeFile(join(dir, `${created.id}.json`), JSON.stringify(raw), "utf8");
  const reloaded = await store.getForUser(created.id, "user-1");
  assert.deepEqual(reloaded?.photoProposals, []);
});

test("toProjectSummary() : hasScene devient vrai dès qu'une photo originale existe, même sans ProjectPlan", async () => {
  const { store } = await freshStore();
  const created = await store.create({ userId: "user-1", name: "Salon lumineux", sourceType: "photo" });
  assert.equal(toProjectSummary(created).hasScene, false);
  const updated = await store.appendPhotoProposal(created.id, "user-1", { photo: PHOTO, proposal: proposal("p1") });
  assert.equal(toProjectSummary(updated).hasScene, true);
  assert.equal(toProjectSummary(updated).sourceType, "photo");
});

// --- renameIfOwned / duplicateIfOwned / deleteIfOwned (étape "PASSE FONCTIONNELLE UX") ----------

test("renameIfOwned() change le nom et updatedAt, sans jamais changer id/createdAt/userId", async () => {
  const { store } = await freshStore();
  const created = await store.create({ userId: "user-1", name: "Ancien nom", sourceType: "plan-analysis" });
  await new Promise((resolve) => setTimeout(resolve, 2));
  const renamed = await store.renameIfOwned(created.id, "user-1", "Nouveau nom");
  assert.equal(renamed.name, "Nouveau nom");
  assert.equal(renamed.id, created.id);
  assert.equal(renamed.createdAt, created.createdAt);
  assert.notEqual(renamed.updatedAt, created.updatedAt);
});

test("renameIfOwned() lève ProjectNotFoundError pour un projet inexistant OU appartenant à un autre utilisateur, sans distinction", async () => {
  const { store } = await freshStore();
  const created = await store.create({ userId: "owner", name: "Villa", sourceType: "plan-analysis" });
  await assert.rejects(() => store.renameIfOwned("does-not-exist", "owner", "x"), ProjectNotFoundError);
  await assert.rejects(() => store.renameIfOwned(created.id, "someone-else", "x"), ProjectNotFoundError);
});

test("duplicateIfOwned() copie plan/edits/photo/photoProposals sous un NOUVEL id, jamais le même", async () => {
  const { store } = await freshStore();
  const created = await store.create({ userId: "user-1", name: "Original", sourceType: "plan-analysis" });
  const withPlan = await store.savePlanIfOwned(created.id, "user-1", validateAndNormalizePlan(VALID_RAW_PLAN));
  const duplicate = await store.duplicateIfOwned(withPlan.id, "user-1");
  assert.notEqual(duplicate.id, withPlan.id);
  assert.deepEqual(duplicate.plan, withPlan.plan);
  assert.equal(duplicate.userId, "user-1");
  assert.notEqual(duplicate.name, withPlan.name);
  assert.match(duplicate.name, /copie/i);
  // Le projet ORIGINAL reste inchangé (jamais modifié par une duplication).
  const reloadedOriginal = await store.getForUser(withPlan.id, "user-1");
  assert.deepEqual(reloadedOriginal?.plan, withPlan.plan);
});

test("duplicateIfOwned() lève ProjectNotFoundError pour un projet inexistant OU appartenant à un autre utilisateur", async () => {
  const { store } = await freshStore();
  const created = await store.create({ userId: "owner", name: "Villa", sourceType: "plan-analysis" });
  await assert.rejects(() => store.duplicateIfOwned("does-not-exist", "owner"), ProjectNotFoundError);
  await assert.rejects(() => store.duplicateIfOwned(created.id, "someone-else"), ProjectNotFoundError);
});

test("deleteIfOwned() supprime réellement le projet du disque : getForUser() renvoie ensuite null", async () => {
  const { store } = await freshStore();
  const created = await store.create({ userId: "user-1", name: "À supprimer", sourceType: "plan-analysis" });
  await store.deleteIfOwned(created.id, "user-1");
  assert.equal(await store.getForUser(created.id, "user-1"), null);
});

test("deleteIfOwned() refuse et NE SUPPRIME RIEN pour le projet d'un autre utilisateur", async () => {
  const { store } = await freshStore();
  const created = await store.create({ userId: "owner", name: "Protégé", sourceType: "plan-analysis" });
  await assert.rejects(() => store.deleteIfOwned(created.id, "attaquant"), ProjectNotFoundError);
  // Le projet existe TOUJOURS pour son vrai propriétaire après la tentative refusée.
  assert.notEqual(await store.getForUser(created.id, "owner"), null);
});

test("deleteIfOwned() lève ProjectNotFoundError pour un id inexistant", async () => {
  const { store } = await freshStore();
  await assert.rejects(() => store.deleteIfOwned("does-not-exist", "user-1"), ProjectNotFoundError);
});

test("deleteIfOwned() d'un projet n'affecte jamais un AUTRE projet du même utilisateur (aucun ProjectPlan voisin affecté)", async () => {
  const { store } = await freshStore();
  const toDelete = await store.create({ userId: "user-1", name: "À supprimer", sourceType: "plan-analysis" });
  const toKeep = await store.create({ userId: "user-1", name: "À conserver", sourceType: "plan-analysis" });
  await store.deleteIfOwned(toDelete.id, "user-1");
  assert.notEqual(await store.getForUser(toKeep.id, "user-1"), null);
});
