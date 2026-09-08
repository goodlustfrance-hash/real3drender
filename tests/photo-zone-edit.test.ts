// Édition de la zone Photo Studio (étape "REFONTE VISUELLE", point 2). Tout est vérifié sur les
// fonctions PURES : c'est exactement ce que le composant appelle, donc un déplacement ou un
// redimensionnement testé ici est celui qui part réellement au backend.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { PhotoZone } from "../src/lib/photo-redesign/photo-zone.ts";
import { isValidPhotoZone } from "../src/lib/photo-redesign/photo-zone.ts";
import { MIN_ZONE_SIZE, ZONE_HANDLES, describeZoneSize, moveZone, resizeZone, scaleZone, zoneHandlePoint, zoneTargetAt } from "../src/lib/photo-redesign/photo-zone-edit.ts";

const zone: PhotoZone = { x: 0.3, y: 0.3, width: 0.4, height: 0.4 };
const bounds = { width: 1000, height: 500 };

test("déplacer la zone décale l'origine sans changer la taille", () => {
  const moved = moveZone(zone, 0.1, -0.05);
  assert.equal(Math.round(moved.x * 1000) / 1000, 0.4);
  assert.equal(Math.round(moved.y * 1000) / 1000, 0.25);
  assert.equal(moved.width, zone.width);
  assert.equal(moved.height, zone.height);
});

test("un déplacement au-delà du bord borne l'origine sans rogner la sélection", () => {
  const moved = moveZone(zone, 5, 5);
  assert.equal(moved.width, 0.4, "la largeur choisie par l'utilisateur est préservée");
  assert.equal(moved.height, 0.4);
  assert.ok(moved.x + moved.width <= 1 + 1e-9);
  assert.ok(moved.y + moved.height <= 1 + 1e-9);
  assert.ok(isValidPhotoZone(moved));
});

test("un déplacement vers le haut-gauche s'arrête à l'origine de l'image", () => {
  const moved = moveZone(zone, -3, -3);
  assert.equal(moved.x, 0);
  assert.equal(moved.y, 0);
  assert.ok(isValidPhotoZone(moved));
});

test("redimensionner par un coin ne bouge que les deux bords concernés", () => {
  const resized = resizeZone(zone, "se", 0.1, 0.1);
  assert.equal(resized.x, 0.3, "le bord gauche est intact");
  assert.equal(resized.y, 0.3, "le bord haut est intact");
  assert.ok(Math.abs(resized.width - 0.5) < 1e-9);
  assert.ok(Math.abs(resized.height - 0.5) < 1e-9);
});

test("redimensionner par le coin haut-gauche déplace l'origine", () => {
  const resized = resizeZone(zone, "nw", -0.1, -0.1);
  assert.ok(Math.abs(resized.x - 0.2) < 1e-9);
  assert.ok(Math.abs(resized.y - 0.2) < 1e-9);
  assert.ok(Math.abs(resized.width - 0.5) < 1e-9);
});

test("une poignée latérale ne touche qu'un seul axe", () => {
  const resized = resizeZone(zone, "e", 0.15, 0.9);
  assert.equal(resized.y, zone.y);
  assert.ok(Math.abs(resized.height - zone.height) < 1e-9, "la hauteur est figée sur une poignée latérale");
  assert.ok(Math.abs(resized.width - 0.55) < 1e-9);
});

test("tirer une poignée au-delà du bord opposé bloque à la taille minimale, jamais une zone inversée", () => {
  for (const handle of ZONE_HANDLES) {
    const resized = resizeZone(zone, handle, -9, -9);
    assert.ok(resized.width >= MIN_ZONE_SIZE - 1e-9, `${handle} : largeur ${resized.width}`);
    assert.ok(resized.height >= MIN_ZONE_SIZE - 1e-9, `${handle} : hauteur ${resized.height}`);
    assert.ok(isValidPhotoZone(resized), `${handle} : zone refusée par le garde-fou serveur`);
    const grown = resizeZone(zone, handle, 9, 9);
    assert.ok(isValidPhotoZone(grown), `${handle} (agrandi) : zone refusée par le garde-fou serveur`);
    assert.ok(grown.x + grown.width <= 1 + 1e-9);
    assert.ok(grown.y + grown.height <= 1 + 1e-9);
  }
});

test("toute zone redimensionnée reste acceptée par isValidPhotoZone", () => {
  const extremes = [-0.9, -0.3, 0, 0.3, 0.9];
  for (const handle of ZONE_HANDLES) {
    for (const dx of extremes) {
      for (const dy of extremes) {
        assert.ok(isValidPhotoZone(resizeZone(zone, handle, dx, dy)), `${handle} ${dx}/${dy}`);
      }
    }
  }
});

test("les poignées se placent bien sur les coins et les milieux de côté", () => {
  const near = (handle: (typeof ZONE_HANDLES)[number], x: number, y: number) => {
    const point = zoneHandlePoint(zone, handle);
    assert.ok(Math.abs(point.x - x) < 1e-9 && Math.abs(point.y - y) < 1e-9, `${handle} → ${point.x}/${point.y}`);
  };
  near("nw", 0.3, 0.3);
  near("se", 0.7, 0.7);
  near("n", 0.5, 0.3);
  near("w", 0.3, 0.5);
});

test("un appui sur un coin vise la poignée, pas le déplacement", () => {
  assert.equal(zoneTargetAt(zone, { x: 0.3, y: 0.3 }, bounds, 14), "nw");
  assert.equal(zoneTargetAt(zone, { x: 0.7, y: 0.7 }, bounds, 14), "se");
});

test("un appui au centre déplace, un appui hors zone ne vise rien", () => {
  assert.equal(zoneTargetAt(zone, { x: 0.5, y: 0.5 }, bounds, 14), "move");
  assert.equal(zoneTargetAt(zone, { x: 0.05, y: 0.05 }, bounds, 14), null);
  assert.equal(zoneTargetAt(null, { x: 0.5, y: 0.5 }, bounds, 14), null);
});

test("un rayon de préhension plus large (tactile) attrape la poignée de plus loin", () => {
  const nearCorner = { x: 0.3 + 18 / bounds.width, y: 0.3 + 18 / bounds.height };
  assert.equal(zoneTargetAt(zone, nearCorner, bounds, 12), "move", "au doigt fin, ce point déplace");
  assert.equal(zoneTargetAt(zone, nearCorner, bounds, 26), "nw", "avec un rayon tactile, il redimensionne");
});

test("agrandir puis réduire autour du centre conserve le centre", () => {
  const bigger = scaleZone(zone, 1.25);
  assert.ok(Math.abs((bigger.x + bigger.width / 2) - 0.5) < 1e-9);
  assert.ok(Math.abs((bigger.y + bigger.height / 2) - 0.5) < 1e-9);
  assert.ok(bigger.width > zone.width);
  const smaller = scaleZone(zone, 0.8);
  assert.ok(smaller.width < zone.width);
  assert.ok(isValidPhotoZone(bigger) && isValidPhotoZone(smaller));
});

test("agrandir sans limite reste dans l'image et réduire sans limite garde une zone visible", () => {
  const huge = scaleZone(zone, 40);
  assert.ok(isValidPhotoZone(huge));
  assert.ok(huge.width <= 1 && huge.height <= 1);
  const tiny = scaleZone(zone, 0.0001);
  assert.ok(tiny.width >= MIN_ZONE_SIZE - 1e-9 && tiny.height >= MIN_ZONE_SIZE - 1e-9);
  assert.ok(isValidPhotoZone(tiny));
});

test("les proportions affichées correspondent à la zone réelle", () => {
  assert.equal(describeZoneSize(zone), "40 % × 40 % de l'image");
  assert.equal(describeZoneSize({ x: 0, y: 0, width: 1, height: 0.5 }), "100 % × 50 % de l'image");
});
