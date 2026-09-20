import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { HERO_JOURNEY, HOME_DEMO_COVERS, HOME_PORTFOLIO_COVERS, PREMIUM_VISUALS, TRANSFORMATION_STORY, cycleStep, storyFrame, swipeDelta } from "../src/lib/marketing/home-journey.ts";
import { DEMO_PROJECTS } from "../src/lib/marketing/demo-projects.ts";

test("le hero raconte Plan 2D → Scène 3D → Aménagement → Rendu réaliste, dans cet ordre, chaque étape complète", () => {
  assert.deepEqual(HERO_JOURNEY.map((step) => step.label), ["Plan 2D", "Scène 3D", "Aménagement", "Rendu réaliste"]);
  for (const step of HERO_JOURNEY) {
    assert.ok(step.headline[0] && step.headline[1] && step.copy.length > 40 && step.alt.length > 20 && step.primaryCta, step.id);
    // Une ancre de la page, ou le catalogue public (étape « Aménagement »).
    assert.match(step.secondary.href, /^(#[a-z]+|\/catalogue)$/);
  }
});

test("la transformation va d'AVANT à APRÈS en passant par la scène 3D et l'aménagement", () => {
  assert.deepEqual(TRANSFORMATION_STORY.map((beat) => `${beat.phase}:${beat.title}`), ["Avant:Plan 2D", "Étape:Scène 3D", "Étape:Aménagement & matériaux", "Après:Rendu réaliste"]);
});

test("chaque carte démo de la homepage a une couverture premium, et la page détail garde la sienne", () => {
  for (const demo of DEMO_PROJECTS) {
    assert.ok(HOME_DEMO_COVERS[demo.slug]?.startsWith("/media/home/premium/"), demo.slug);
    assert.ok(!demo.cover.includes("/premium/"), "demo-projects.ts n'est pas modifié");
  }
});

test("les visuels référencés existent quand public/media est synchronisé", { skip: !existsSync(join(process.cwd(), "public/media/home/premium")) }, () => {
  const paths = new Set([...HERO_JOURNEY.map((step) => step.image), ...TRANSFORMATION_STORY.map((beat) => beat.image), ...Object.values(HOME_DEMO_COVERS), ...Object.values(HOME_PORTFOLIO_COVERS), ...Object.values(PREMIUM_VISUALS)]);
  for (const path of paths) assert.ok(existsSync(join(process.cwd(), "public", path)), path);
});

test("étapes en boucle, dans les deux sens", () => {
  assert.equal(cycleStep(2, 1, 3), 0);
  assert.equal(cycleStep(0, -1, 3), 2);
  assert.equal(cycleStep(1, 1, 3), 2);
  assert.equal(cycleStep(0, 1, 0), 0);
});

test("seul un glisser horizontal franc change d'étape — jamais le défilement vertical de la page", () => {
  assert.equal(swipeDelta(-80, 10), 1);
  assert.equal(swipeDelta(90, -12), -1);
  assert.equal(swipeDelta(-30, 0), 0, "trop court");
  assert.equal(swipeDelta(-70, 90), 0, "défilement vertical");
  assert.equal(swipeDelta(-60, 55), 0, "diagonale ambiguë");
});

test("récit piloté par le défilement : bornes, continuité, temps dominant", () => {
  const start = storyFrame(0, 4), end = storyFrame(1, 4);
  assert.equal(start.active, 0);
  assert.deepEqual(start.layers.map((layer) => layer.enter), [1, 0, 0, 0]);
  assert.equal(end.active, 3);
  assert.ok(end.layers.every((layer) => layer.enter === 1));
  assert.equal(end.layers[3].exit, 0, "le dernier temps ne sort jamais");
  // Hors bornes ou valeur folle : jamais de NaN envoyé au CSS.
  for (const progress of [-3, 7, Number.NaN, Number.POSITIVE_INFINITY]) for (const layer of storyFrame(progress, 4).layers) assert.ok(layer.enter >= 0 && layer.enter <= 1 && layer.exit >= 0 && layer.exit <= 1);
  // Monotone et sans saut : 200 pas, écart maximal entre deux images < 0,05.
  let previous = storyFrame(0, 4);
  for (let step = 1; step <= 200; step += 1) {
    const frame = storyFrame(step / 200, 4);
    frame.layers.forEach((layer, index) => {
      assert.ok(layer.enter >= previous.layers[index].enter - 1e-9 && layer.exit >= previous.layers[index].exit - 1e-9);
      assert.ok(layer.enter - previous.layers[index].enter < 0.05 && layer.exit - previous.layers[index].exit < 0.05);
    });
    assert.ok(frame.active >= previous.active);
    previous = frame;
  }
  // Le temps courant reste posé avant de céder : à 20 % d'un intervalle, rien n'a encore bougé.
  const resting = storyFrame(0.2 / 3, 4);
  assert.equal(resting.layers[0].exit, 0);
  assert.equal(resting.layers[1].enter, 0);
  // La sortie d'un temps et l'entrée du suivant occupent la même fenêtre.
  const mid = storyFrame(0.7 / 3, 4);
  assert.ok(Math.abs(mid.layers[0].exit - mid.layers[1].enter) < 1e-9 && mid.layers[1].enter > 0 && mid.layers[1].enter < 1);
});

test("le plan ouvre le hero, y reste le plus longtemps, et ouvre aussi la transformation", () => {
  assert.equal(HERO_JOURNEY[0].image, PREMIUM_VISUALS.plan);
  assert.equal(TRANSFORMATION_STORY[0].image, PREMIUM_VISUALS.plan);
  assert.ok(HERO_JOURNEY.every((step) => step.seconds >= 5 && step.seconds <= 8), "durées d'étape hors 5–8 s");
  assert.equal(Math.max(...HERO_JOURNEY.map((step) => step.seconds)), HERO_JOURNEY[0].seconds, "le plan doit rester à l'écran plus longtemps que les autres étapes");
});

test("vignettes du portfolio sur la homepage : les cinq cartes Démo demandées, chacune son visuel", () => {
  assert.deepEqual(HOME_PORTFOLIO_COVERS, {
    "0a9e06f0-5cce-4ccc-91e3-8ab46199855a": "/media/home/premium/villa_moderne_au_coucher_du_soleil_côtier.png",
    "4250f132-d9f6-4528-ae43-500b1a544b97": "/media/home/premium/loft_studio_baigné_de_lumière_dorée.png",
    "0179bb3f-eb2e-4c9f-93a7-811297c38eb9": "/media/home/premium/villa_méditerranéenne_au_coucher_du_soleil.png",
    "0659daa7-1eab-4d47-8f43-9d05152ddd2a": "/media/home/premium/salon_moderne_baigné_de_lumière_naturelle.png",
    "6f998742-5450-4cc9-955c-9b1dadec018f": "/media/home/premium/salon_panoramique_face_à_la_mer_au_coucher_du_sole.png",
  });
  assert.equal(new Set(Object.values(HOME_PORTFOLIO_COVERS)).size, 5);
});
