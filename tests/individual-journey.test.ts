// Parcours PARTICULIER (ticket « PARCOURS PARTICULIER SIMPLE ET LUDIQUE »).
//
// Six tests ciblés sur ce que le ticket exige : quatre grandes actions dans l'ordre, des
// destinations qui fonctionnent à chaque moment (jamais une liste vide), les cinq entrées
// secondaires conservées, la prochaine étape déduite du CONTENU réel du projet pour les deux
// parcours (photo et plans), et un vocabulaire d'utilisateur, jamais de moteur.
//
// Le module est pur : aucun appel réseau, aucun appel IA.
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildIndividualStarter, nextStepForProject, type IndividualProjectState } from "../src/lib/workspace/individual-journey.ts";

const photo = (patch: Partial<IndividualProjectState> = {}): IndividualProjectState => ({
  id: "p-photo", name: "Mon salon", kind: "photo", hasPhoto: true, proposalCount: 0, hasPlan: false,
  furnitureCount: 0, materialCount: 0, exteriorCount: 0, renderCount: 0, videoCount: 0, tourPointCount: 0, ...patch,
});
const plan = (patch: Partial<IndividualProjectState> = {}): IndividualProjectState => ({
  id: "p-plan", name: "Ma maison", kind: "plan", hasPhoto: false, proposalCount: 0, hasPlan: true,
  furnitureCount: 0, materialCount: 0, exteriorCount: 0, renderCount: 0, videoCount: 0, tourPointCount: 0, ...patch,
});

test("quatre grandes actions, dans l'ordre du ticket, avec une vraie image chacune", () => {
  const { actions } = buildIndividualStarter([]);
  assert.deepEqual(actions.map((action) => action.id), ["photo", "imagine", "plan", "exterior"]);
  assert.deepEqual(actions.map((action) => action.title), ["Transformer ma pièce", "Imaginer mon projet", "Partir de mes plans", "Aménager l'extérieur"]);
  // Une image réelle et une phrase courte : l'image doit dire l'action avant le texte.
  assert.ok(actions.every((action) => action.media.startsWith("/media/") && action.copy.length > 0 && action.copy.length <= 110));
  assert.ok(actions.every((action) => action.cta.length > 0));
});

test("sur un compte NEUF, aucune action ne mène à une liste vide", () => {
  const { actions, secondary } = buildIndividualStarter([]);
  // Sans projet, tout ramène à une création réelle — jamais /rendus, /videos ou une page d'outil.
  for (const href of [...actions.map((action) => action.href), ...secondary.map((item) => item.href)]) {
    assert.ok(href.startsWith("/projets/nouveau"), `destination sans issue : ${href}`);
  }
});

test("avec une 3D, chaque entrée ouvre directement le bon panneau du Studio", () => {
  const { actions, secondary } = buildIndividualStarter([plan()]);
  assert.equal(actions.find((action) => action.id === "exterior")?.href, "/projets/p-plan?outil=exterior");
  assert.equal(actions.find((action) => action.id === "imagine")?.href, "/projets/p-plan?outil=imagine");
  // Créer reste créer : les deux portes d'entrée ne deviennent jamais l'ouverture d'un projet.
  assert.equal(actions.find((action) => action.id === "photo")?.href, "/projets/nouveau?type=photo");
  assert.equal(actions.find((action) => action.id === "plan")?.href, "/projets/nouveau?type=plan");
  assert.equal(secondary.find((item) => item.id === "materials")?.href, "/projets/p-plan?outil=materials");
  assert.equal(secondary.find((item) => item.id === "render")?.href, "/projets/p-plan?outil=render");
  assert.equal(secondary.find((item) => item.id === "tour")?.href, "/projets/p-plan?outil=tour");
  // Une pièce photo sans 3D garde sa propre destination pour la vidéo.
  assert.equal(buildIndividualStarter([photo({ proposalCount: 1 })]).secondary.find((item) => item.id === "video")?.href, "/projets/p-photo");
});

test("rien n'est retiré : les cinq entrées secondaires restent accessibles", () => {
  const { secondary } = buildIndividualStarter([plan()]);
  assert.deepEqual(secondary.map((item) => item.label), ["Produit → Pièce", "Matériaux", "Rendu photoréaliste", "Vidéo", "Visite 360°"]);
});

test("prochaine étape d'une PIÈCE : photo → transformation → vidéo, déduite du contenu réel", () => {
  assert.deepEqual(nextStepForProject(photo({ hasPhoto: false })), { title: "Votre projet est créé", cta: "Ajouter la photo de ma pièce", href: "/projets/p-photo" });
  assert.deepEqual(nextStepForProject(photo()), { title: "Votre photo est prête", cta: "Transformer ma pièce", href: "/projets/p-photo" });
  assert.deepEqual(nextStepForProject(photo({ proposalCount: 3 })), { title: "Votre pièce est transformée", cta: "Créer ma vidéo", href: "/projets/p-photo" });
  // Une vidéo déjà produite ne re-propose jamais la même étape.
  assert.equal(nextStepForProject(photo({ proposalCount: 3, videoCount: 1 })).cta, "Continuer ma pièce");
});

test("prochaine étape d'un LOGEMENT : 3D → meubles → sol/murs → rendu → visite, et un seul CTA", () => {
  assert.deepEqual(nextStepForProject(plan({ hasPlan: false })), { title: "Vos plans sont importés", cta: "Créer ma 3D", href: "/projets/p-plan" });
  assert.deepEqual(nextStepForProject(plan()), { title: "Votre 3D est prête", cta: "Ajouter des meubles", href: "/projets/p-plan?outil=add" });
  assert.deepEqual(nextStepForProject(plan({ furnitureCount: 4 })), { title: "Votre mobilier est en place", cta: "Changer le sol et les murs", href: "/projets/p-plan?outil=materials" });
  assert.deepEqual(nextStepForProject(plan({ furnitureCount: 4, materialCount: 2 })), { title: "Votre aménagement est prêt", cta: "Créer mon rendu", href: "/projets/p-plan?outil=render" });
  assert.deepEqual(nextStepForProject(plan({ furnitureCount: 4, materialCount: 2, renderCount: 1 })), { title: "Votre rendu est prêt", cta: "Créer ma visite 360°", href: "/projets/p-plan?outil=tour" });
  assert.equal(nextStepForProject(plan({ furnitureCount: 4, materialCount: 2, renderCount: 1, tourPointCount: 3 })).cta, "Créer ma vidéo");

  // Aucun mot de moteur nulle part : ni dans les étapes, ni dans les quatre actions.
  const words = [
    ...["photo", "plan"].flatMap((kind) => [nextStepForProject(kind === "photo" ? photo() : plan()), nextStepForProject(kind === "photo" ? photo({ proposalCount: 1 }) : plan({ furnitureCount: 1 }))]).flatMap((step) => [step.title, step.cta]),
    ...buildIndividualStarter([plan()]).actions.flatMap((action) => [action.title, action.copy, action.cta]),
  ].join(" ");
  for (const jargon of ["RenderSnapshot", "SceneEdits", "ProjectPlan", "provider", "adapter", "pipeline", "canonical"]) {
    assert.ok(!words.toLowerCase().includes(jargon.toLowerCase()), `vocabulaire technique exposé : ${jargon}`);
  }

  // Le tableau de bord ne montre ce parcours QUE pour un compte Particulier : les autres modes
  // gardent exactement leur écran.
  const page = readFileSync(join(import.meta.dirname, "..", "src", "app", "dashboard", "page.tsx"), "utf8");
  assert.ok(page.includes('mode.id === "individual"'));
  assert.ok(page.includes("{individual && <IndividualStarter"));
});
