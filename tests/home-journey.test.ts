import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { HERO_JOURNEY, HOME_DEMO_COVERS, TRANSFORMATION_STORY, cycleStep, storyFrame, swipeDelta } from "../src/lib/marketing/home-journey.ts";
import { DEMO_PROJECTS } from "../src/lib/marketing/demo-projects.ts";

test("le hero raconte Plan 2D → Modèle 3D → Rendu photoréaliste, dans cet ordre, chaque étape complète", () => {
  assert.deepEqual(HERO_JOURNEY.map((step) => step.label), ["Plan 2D", "Modèle 3D", "Rendu photoréaliste"]);
  for (const step of HERO_JOURNEY) {
    assert.ok(step.headline[0] && step.headline[1] && step.copy.length > 40 && step.alt.length > 20 && step.primaryCta, step.id);
    assert.match(step.secondary.href, /^#[a-z]+$/);
  }
});

test("la transformation va d'AVANT à APRÈS en passant par le modèle 3D et l'aménagement", () => {
  assert.deepEqual(TRANSFORMATION_STORY.map((beat) => `${beat.phase}:${beat.title}`), ["Avant:Plan 2D", "Étape:Modèle 3D", "Étape:Aménagement", "Après:Rendu photoréaliste"]);
});

test("chaque carte démo de la homepage a une couverture premium, et la page détail garde la sienne", () => {
  for (const demo of DEMO_PROJECTS) {
    assert.ok(HOME_DEMO_COVERS[demo.slug]?.startsWith("/media/home/premium/"), demo.slug);
    assert.ok(!demo.cover.includes("/premium/"), "demo-projects.ts n'est pas modifié");
  }
});

test("les visuels référencés existent quand public/media est synchronisé", { skip: !existsSync(join(process.cwd(), "public/media/home/premium")) }, () => {
  const paths = new Set([...HERO_JOURNEY.map((step) => step.image), ...TRANSFORMATION_STORY.map((beat) => beat.image), ...Object.values(HOME_DEMO_COVERS)]);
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
