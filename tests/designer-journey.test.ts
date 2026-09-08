// Parcours DESIGNER / DÉCORATEUR (ticket « PARCOURS DESIGNER / DÉCORATEUR »).
//
// Six tests ciblés : les cinq étapes dans l'ordre, l'unique action recommandée qui suit les
// données réelles, la distinction stricte entre un projet PHOTO et un projet 3D (destinations et
// promesses), les styles réellement cochables par le Photo Studio, les matières adossées au vrai
// catalogue (textures présentes sur le disque), et un vocabulaire sans jargon.
import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { buildDesignerJourney, nextStepForDesignProject, projectKindLabel, DESIGNER_MATERIALS, DESIGNER_PHOTO_ACTIONS, DESIGNER_STYLES, type DesignerProjectState } from "../src/lib/workspace/designer-journey.ts";
import { PHOTO_INSPIRATIONS, PHOTO_STUDIO_ACTIONS } from "../src/lib/photo-redesign/photo-redesign-actions.ts";
import { materialCatalog } from "../src/lib/3d/material-catalog.ts";

const root = join(import.meta.dirname, "..");
const photo = (patch: Partial<DesignerProjectState> = {}): DesignerProjectState => ({
  id: "p-photo", name: "Salon client", kind: "photo", hasPhoto: true, versionCount: 0, requests: [],
  versionsWithProducts: 0, hasPlan: false, furnitureCount: 0, materialCount: 0, renderCount: 0, videoCount: 0, tourPointCount: 0, ...patch,
});
const scene = (patch: Partial<DesignerProjectState> = {}): DesignerProjectState => ({
  id: "p-3d", name: "Villa", kind: "3d", hasPhoto: false, versionCount: 0, requests: [],
  versionsWithProducts: 0, hasPlan: true, furnitureCount: 0, materialCount: 0, renderCount: 0, videoCount: 0, tourPointCount: 0, ...patch,
});
const fragment = (id: string): string => PHOTO_STUDIO_ACTIONS.find((action) => action.id === id)!.promptFragment;

test("cinq étapes visuelles, dans l'ordre du ticket, avec une vraie image chacune", () => {
  const { steps } = buildDesignerJourney([]);
  assert.deepEqual(steps.map((step) => step.id), ["transformer", "direction", "composer", "matieres", "presenter"]);
  assert.deepEqual(steps.map((step) => step.title), [
    "Transformer un espace", "Créer une direction artistique", "Composer avec des produits",
    "Finaliser matières et lumière", "Présenter le projet",
  ]);
  // Peu de texte : une ligne par étape, et une image RÉELLE présente sur le disque.
  for (const step of steps) {
    assert.ok(step.copy.length > 0 && step.copy.length <= 100, `texte trop long : ${step.title}`);
    assert.ok(existsSync(join(root, "public", step.media)), `image absente : ${step.media}`);
  }
});

test("une seule action recommandée, qui suit le contenu réel des projets", () => {
  const empty = buildDesignerJourney([]);
  assert.equal(empty.next.label, "Transformer mon premier espace");
  assert.equal(empty.next.href, "/projets/nouveau?type=photo");
  assert.equal(empty.summary, null);
  assert.equal(empty.steps.filter((step) => step.state === "current").length, 1);

  // La chaîne du ticket, étape par étape, sur un projet photo réel.
  assert.equal(buildDesignerJourney([photo()]).next.label, "Choisir un style");
  assert.equal(buildDesignerJourney([photo({ versionCount: 1, requests: ["ambiance japandi"] })]).next.label, "Ajouter mobilier et décoration");
  const furnished = photo({ versionCount: 2, requests: ["ambiance japandi", fragment("add-furniture")] });
  assert.equal(buildDesignerJourney([furnished]).next.label, "Finaliser matières et lumière");
  const surfaced = photo({ versionCount: 3, requests: [fragment("add-furniture"), fragment("floor")] });
  assert.equal(buildDesignerJourney([surfaced]).next.label, "Créer une vidéo");
  assert.equal(buildDesignerJourney([surfaced]).summary, "1 projet · 3 versions");
});

test("l'état vient du CONTENU, jamais d'un clic : un produit posé compte comme un aménagement", () => {
  // Aucune demande d'aménagement, mais un produit réellement utilisé : l'étape est franchie.
  const withProduct = photo({ versionCount: 1, versionsWithProducts: 1, requests: ["ambiance"] });
  assert.equal(nextStepForDesignProject(withProduct).cta, "Finaliser matières et lumière");
  // Une pièce sans photo ne prétend jamais avoir un style à choisir.
  assert.deepEqual(nextStepForDesignProject(photo({ hasPhoto: false })), { title: "Votre projet est créé", cta: "Ajouter la photo de l'espace", href: "/projets/p-photo" });
  // Et le parcours global reflète le projet le plus avancé, pas une consigne générale.
  assert.equal(buildDesignerJourney([withProduct]).next.label, "Finaliser matières et lumière");
});

test("projet PHOTO et projet 3D : ni les mêmes destinations, ni les mêmes promesses", () => {
  assert.equal(projectKindLabel("photo"), "Projet Photo");
  assert.equal(projectKindLabel("3d"), "Projet 3D");

  // 3D : la chaîne passe par les panneaux réels du Studio, jusqu'à la visite 360°.
  assert.deepEqual(nextStepForDesignProject(scene()), { title: "Scène prête", cta: "Ajouter mobilier et décoration", href: "/projets/p-3d?outil=add" });
  assert.equal(nextStepForDesignProject(scene({ furnitureCount: 3 })).href, "/projets/p-3d?outil=materials");
  assert.equal(nextStepForDesignProject(scene({ furnitureCount: 3, materialCount: 2 })).cta, "Créer mon rendu");
  assert.equal(nextStepForDesignProject(scene({ furnitureCount: 3, materialCount: 2, renderCount: 1, videoCount: 1 })).cta, "Créer une visite 360°");
  assert.equal(nextStepForDesignProject(scene({ hasPlan: false })).cta, "Créer la scène 3D");

  // PHOTO : jamais de visite 360°, jamais de panneau de Studio 3D — tout se passe sur la pièce.
  const photoSteps = [photo(), photo({ versionCount: 1 }), photo({ versionCount: 2, requests: [fragment("add-furniture")] }), photo({ versionCount: 3, requests: [fragment("floor")] })];
  for (const state of photoSteps) {
    const step = nextStepForDesignProject(state);
    assert.equal(step.href, "/projets/p-photo", "un projet photo ouvre sa pièce, jamais un panneau 3D");
    assert.ok(!/360|visite/i.test(step.cta), `promesse 3D sur un projet photo : ${step.cta}`);
  }
});

test("styles et matières sont RÉELS : cochables par le Photo Studio, adossés au catalogue", () => {
  // Huit directions, chacune correspondant EXACTEMENT à un style que le Photo Studio sait cocher.
  assert.equal(DESIGNER_STYLES.length, 8);
  for (const style of DESIGNER_STYLES) {
    assert.ok(PHOTO_INSPIRATIONS.includes(style.label), `« ${style.label} » n'est pas un style du Photo Studio`);
    assert.ok(existsSync(join(root, "public", style.image)), `visuel de style absent : ${style.image}`);
  }
  // Les douze familles de matières demandées, chacune reliée à un matériau EXISTANT du catalogue,
  // avec sa vraie texture (ou, pour la peinture, sa teinte — elle n'a pas de texture).
  assert.deepEqual(DESIGNER_MATERIALS.map((material) => material.label), [
    "Peinture", "Bois", "Parquet", "Marbre", "Zellige", "Travertin", "Carrelage", "Béton", "Terrazzo", "Onyx", "Métal", "Tissu",
  ]);
  for (const material of DESIGNER_MATERIALS) {
    assert.ok(materialCatalog.some((entry) => entry.id === material.materialId), `matériau inconnu : ${material.materialId}`);
    if (material.thumbnail) assert.ok(existsSync(join(root, "public", material.thumbnail)), `texture absente : ${material.thumbnail}`);
    else assert.match(material.swatch ?? "", /^#[0-9a-f]{6}$/i);
  }
  // Les huit gestes du Photo Studio sont remontés tels quels — aucun libellé réinventé.
  assert.equal(DESIGNER_PHOTO_ACTIONS, PHOTO_STUDIO_ACTIONS);
});

test("vocabulaire de designer, et parcours réservé au mode design", () => {
  const journey = buildDesignerJourney([photo({ versionCount: 1 })]);
  const words = [...journey.steps.flatMap((step) => [step.title, step.copy, step.cta]), journey.next.label].join(" ").toLowerCase();
  for (const jargon of ["adapter", "snapshot", "pipeline", "provider", "sceneedits", "projectplan", "prompt", "rendu snapshot"]) {
    assert.ok(!words.includes(jargon), `jargon exposé : ${jargon}`);
  }
  for (const expected of ["transformer", "ajouter", "harmoniser", "créer"]) assert.ok(words.includes(expected), `mot attendu manquant : ${expected}`);
  // Un style choisi AVANT la photo doit rester visible : les pastilles de style n'apparaissent
  // qu'une fois la photo posée, la ligne de rappel est donc la seule trace du choix.
  const photoForm = readFileSync(join(root, "src", "components", "projects", "PhotoRedesignForm.tsx"), "utf8");
  assert.ok(photoForm.includes('data-testid="preselected-style"'));
  const dashboard = readFileSync(join(root, "src", "app", "dashboard", "page.tsx"), "utf8");
  assert.ok(dashboard.includes('mode.id === "design" ? await'));
  assert.ok(dashboard.includes("{designer && <DesignerJourney"));
});
