// Projets démo ouvrables et séparation d'avec les projets personnels
// (ticket « MES PROJETS ≠ PROJETS DÉMO »).
//
// Cinq tests ciblés sur ce que le ticket exige VRAIMENT : un modèle démo qui est un vrai projet
// (et pas une image), qui n'appartient à personne, qui ne peut entrer dans un compte que par une
// duplication explicite, et un tableau de bord où « Mes projets » ne contient que les projets de
// l'utilisateur. Aucun appel réseau, aucun appel IA.
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SAMPLE_PROJECTS, buildSamplePlan, buildSampleEdits, getSampleProject } from "../src/lib/demo/sample-projects.ts";
import { createAdoptSampleHandler, sampleCopyName } from "../src/lib/demo/adopt-sample-handler.ts";
import { getProjectPlanValidationErrors } from "../src/lib/plan-analysis.ts";
import { firstProjectCta, ACCOUNT_MODES } from "../src/lib/auth/account-mode.ts";
import { AuthError } from "../src/lib/auth/errors.ts";
import type { ProjectPlan } from "../src/types/index.ts";
import type { SceneEdits } from "../src/lib/3d/types.ts";

const dashboardSource = (): string => {
  const source = readFileSync(join(import.meta.dirname, "..", "src", "app", "dashboard", "page.tsx"), "utf8");
  // Les commentaires RACONTENT le défaut corrigé : seul le code rendu est vérifié ici.
  return source.split("\n").filter((line) => !line.trim().startsWith("//") && !line.trim().startsWith("*")).join("\n");
};

test("un projet démo est un VRAI modèle : plan valide, pièces nommées, ouvertures rattachées à un mur", () => {
  assert.ok(SAMPLE_PROJECTS.length >= 2 && SAMPLE_PROJECTS.length <= 4, "2 à 4 cartes, comme demandé");
  for (const sample of SAMPLE_PROJECTS) {
    const plan = buildSamplePlan(sample);
    assert.deepEqual(getProjectPlanValidationErrors(plan), [], `${sample.slug} : plan invalide`);
    assert.ok(plan.walls.length >= 10 && plan.rooms.length >= 4, `${sample.slug} : géométrie trop pauvre pour découvrir le produit`);
    // Aucune pièce ne garde le nom générique « Pièce N » : le modèle est écrit par nous, il nomme
    // donc ses pièces — sans jamais prétendre les avoir reconnues sur un plan client.
    assert.ok(plan.rooms.every((room) => !/^Pièce \d+$/.test(room.name)), `${sample.slug} : pièce non nommée`);
    const wallIds = new Set(plan.walls.map((wall) => wall.id));
    const openings = [...plan.doors, ...plan.windows];
    assert.ok(openings.length >= 5, `${sample.slug} : un bâtiment sans ouverture n'est pas une démonstration`);
    // Une ouverture flottante est refusée par le moteur : jamais de porte sans mur hôte.
    assert.ok(openings.every((opening) => opening.hostWallId !== undefined && wallIds.has(opening.hostWallId)));
    assert.ok(openings.every((opening) => opening.positionOnWall !== undefined && opening.positionOnWall >= 0 && opening.positionOnWall <= 1));
  }
});

test("le modèle « Jardin & piscine » livre ses objets extérieurs, les autres n'inventent aucune édition", () => {
  const garden = getSampleProject("jardin-piscine");
  assert.ok(garden);
  const edits = buildSampleEdits(garden);
  assert.ok(edits);
  assert.ok(edits.exterior.some((object) => object.kind === "pool"));
  assert.ok(edits.exterior.some((object) => object.kind === "ground"));
  assert.ok(edits.exterior.some((object) => object.kind === "tree"));
  // Rien d'autre n'est préréglé : ni toiture, ni mobilier, ni ambiance imposée.
  assert.equal(edits.roof, null);
  assert.deepEqual(edits.addedFurniture, []);
  assert.equal(edits.environmentId, null);
  for (const sample of SAMPLE_PROJECTS.filter((item) => item.slug !== "jardin-piscine")) {
    assert.equal(buildSampleEdits(sample), null, `${sample.slug} : aucune édition ne doit être fabriquée`);
  }
});

test("« Dupliquer dans mes projets » crée un VRAI projet personnel, avec la géométrie du modèle", async () => {
  const created: Array<{ userId: string; name: string; sourceType: string }> = [];
  const plans: Array<{ id: string; plan: ProjectPlan }> = [];
  const editsSaved: Array<{ id: string; edits: SceneEdits }> = [];
  const handler = createAdoptSampleHandler({
    requireUser: async () => ({ userId: "user-1", email: "archi@example.test" }),
    store: {
      async create(params) { created.push(params); return { id: "project-1" }; },
      async savePlanIfOwned(id, _userId, plan) { plans.push({ id, plan }); return null; },
      async saveEditsIfOwned(id, _userId, edits) { editsSaved.push({ id, edits }); return null; },
    },
  });

  const response = await handler(new Request("http://localhost/api/demo/jardin-piscine/dupliquer", { method: "POST" }), { params: Promise.resolve({ slug: "jardin-piscine" }) });
  assert.equal(response.status, 201);
  assert.equal((await response.json()).projectId, "project-1");
  // Un projet ORDINAIRE du compte : même store, même sourceType qu'un plan importé.
  assert.deepEqual(created, [{ userId: "user-1", name: sampleCopyName(getSampleProject("jardin-piscine")!), sourceType: "plan-analysis" }]);
  assert.match(created[0].name, /copie du modèle/i, "la copie dit d'où elle vient");
  assert.equal(plans.length, 1);
  assert.equal(plans[0].plan.rooms.length, buildSamplePlan(getSampleProject("jardin-piscine")!).rooms.length);
  assert.equal(editsSaved.length, 1);
  assert.ok(editsSaved[0].edits.exterior.length > 0, "le jardin est copié avec le bâtiment");
});

test("aucune autre porte d'entrée : slug inconnu refusé, visiteur non connecté refusé, rien n'est créé", async () => {
  let creations = 0;
  const store = {
    async create() { creations += 1; return { id: "project-x" }; },
    async savePlanIfOwned() { return null; },
    async saveEditsIfOwned() { return null; },
  };
  const authenticated = createAdoptSampleHandler({ requireUser: async () => ({ userId: "user-1", email: "a@b.test" }), store });
  const unknown = await authenticated(new Request("http://localhost", { method: "POST" }), { params: Promise.resolve({ slug: "villa-inexistante" }) });
  assert.equal(unknown.status, 404);

  const anonymous = createAdoptSampleHandler({ requireUser: async () => { throw new AuthError(); }, store });
  const refused = await anonymous(new Request("http://localhost", { method: "POST" }), { params: Promise.resolve({ slug: "villa-architecture" }) });
  assert.equal(refused.status, 401);
  assert.equal(creations, 0, "un projet démo n'entre jamais dans un compte sans utilisateur ni modèle réel");
});

test("le tableau de bord sépare « Mes projets » des projets démo, et propose une vraie première action", () => {
  const page = dashboardSource();
  assert.match(page, /<h2>\{ui\("Mes projets\s*"\)\}/);
  assert.ok(page.includes("Découvrir avec un exemple"));
  // Les vignettes démo ne peuvent plus être mêlées aux projets du compte : la source marketing
  // n'est plus importée ici du tout.
  assert.ok(!page.includes("DEMO_PROJECTS"), "les projets démo marketing ne reviennent pas dans le tableau de bord");
  const myProjects = page.slice(page.indexOf("data-testid=\"my-projects\""), page.indexOf("data-testid=\"demo-projects\""));
  assert.ok(!myProjects.includes("SAMPLE_PROJECTS"), "aucun projet démo dans la section des projets personnels");
  // État vide : une invitation avec une action réelle, jamais une grille remplie de démos.
  assert.ok(page.includes("Créez votre premier projet") && page.includes("projects-empty-cta"));
  // Et cette action existe pour CHAQUE mode, vers une destination de création réelle.
  for (const mode of ACCOUNT_MODES) {
    const cta = firstProjectCta(mode);
    assert.ok(cta.label.length > 0 && cta.href.startsWith("/projets/nouveau"), `${mode} : CTA de création manquant`);
  }
});
