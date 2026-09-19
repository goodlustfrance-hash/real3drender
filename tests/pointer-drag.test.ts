// LE GLISSER SUIT LE POINTEUR À L'ÉCRAN, SOUS TOUTES LES CAMÉRAS (ticket « TACTILE : LE DRAG EST INVERSÉ »).
//
// Symptôme réel : au téléphone, l'objet partait à l'opposé du doigt. Le contrat testé ici est celui
// que voit l'utilisateur, en pixels : le doigt va à droite → la projection de l'objet va à droite ;
// à gauche → à gauche ; vers le haut → vers le haut ; vers le bas → vers le bas. Vérifié caméra de
// face, tournée de 90°, de 180° (là où un repère monde « x = droite » s'inverse), en vue oblique, en
// vue de dessus et à hauteur d'œil dans la pièce ; pour un objet au sol comme à l'étage.
import assert from "node:assert/strict";
import test from "node:test";
import { PerspectiveCamera, Vector3 } from "three";
import { nudgeOnScreen, nudgePosition } from "../src/lib/3d/simple-edit-actions.ts";
import { beginPlaneDrag, continuePlaneDrag, pointOnHorizontalPlane, pointerNdc, screenTurnToYaw, worldToScreen, MAX_DRAG_REACH_M } from "../src/lib/3d/pointer-drag.ts";

const RECT = { left: 0, top: 120, width: 390, height: 600 };
function camera(position: [number, number, number], target: [number, number, number]): PerspectiveCamera {
  const cam = new PerspectiveCamera(45, RECT.width / RECT.height, 0.1, 500);
  cam.position.set(...position);
  cam.lookAt(new Vector3(...target));
  cam.updateMatrixWorld(true);
  cam.updateProjectionMatrix();
  return cam;
}
const CAMERAS: Array<[string, PerspectiveCamera]> = [
  ["face au mur nord", camera([0, 6, 10], [0, 0, 0])],
  ["tournée de 90°", camera([10, 6, 0], [0, 0, 0])],
  ["tournée de 180°", camera([0, 6, -10], [0, 0, 0])],
  ["tournée de 270°", camera([-10, 6, 0], [0, 0, 0])],
  ["oblique", camera([7, 9, 5], [1, 0, -1])],
  ["de dessus", camera([0.001, 14, 0.001], [0, 0, 0])],
  ["à hauteur d'œil dans la pièce", camera([3, 1.6, 4], [0, 0.4, 0])],
];

test("le pointeur normalisé : x croît vers la droite, y croît vers le HAUT (l'écran descend, la caméra monte)", () => {
  const centre = pointerNdc(RECT, RECT.left + RECT.width / 2, RECT.top + RECT.height / 2);
  assert.ok(Math.abs(centre.x) < 1e-9 && Math.abs(centre.y) < 1e-9);
  assert.ok(pointerNdc(RECT, RECT.left + RECT.width, RECT.top + RECT.height / 2).x === 1);
  assert.ok(pointerNdc(RECT, RECT.left + RECT.width / 2, RECT.top).y === 1, "le haut de l'écran est +1");
  assert.ok(pointerNdc(RECT, RECT.left + RECT.width / 2, RECT.top + RECT.height).y === -1, "le bas de l'écran est −1");
});

for (const [name, cam] of CAMERAS) {
  for (const elevation of [0, 2.75]) {
    test(`caméra ${name}, objet à ${elevation} m : l'objet suit le pointeur dans les quatre sens, au pixel près`, () => {
      const object = { x: 0.4, y: elevation, z: -0.3 };
      const start = worldToScreen(cam, RECT, object);
      // Saisi 12 px à côté de son origine : l'écart initial est conservé pendant tout le geste.
      const grab = { x: start.x + 12, y: start.y - 7 };
      const drag = beginPlaneDrag(cam, RECT, grab.x, grab.y, object);
      assert.ok(drag, "le rayon du pointeur recoupe le plan de l'objet");
      for (const [dx, dy] of [[60, 0], [-60, 0], [0, -40], [0, 40], [35, -25]] as const) {
        const moved = continuePlaneDrag(drag!, cam, RECT, grab.x + dx, grab.y + dy);
        assert.ok(moved, `déplacement (${dx}, ${dy}) sur le plan`);
        // LE POINT SAISI reste sous le doigt, au pixel près : c'est la construction elle-même.
        const held = worldToScreen(cam, RECT, { x: moved!.x - drag!.offsetX, y: elevation, z: moved!.z - drag!.offsetZ });
        assert.ok(Math.abs(held.x - (grab.x + dx)) < 0.5 && Math.abs(held.y - (grab.y + dy)) < 0.5, `point saisi sous le doigt (${held.x.toFixed(1)}, ${held.y.toFixed(1)}) pour (${grab.x + dx}, ${grab.y + dy})`);
        // L'OBJET part dans le sens du doigt — jamais à l'opposé — et d'une distance d'écran comparable
        // (la perspective raccourcit ou allonge l'écart initial de quelques pixels, pas davantage).
        const screen = worldToScreen(cam, RECT, { x: moved!.x, y: elevation, z: moved!.z });
        const sx = screen.x - start.x, sy = screen.y - start.y;
        const along = (sx * dx + sy * dy) / Math.hypot(dx, dy);
        const across = Math.abs(sx * dy - sy * dx) / Math.hypot(dx, dy);
        assert.ok(along > Math.hypot(dx, dy) * 0.7 && along < Math.hypot(dx, dy) * 1.3, `doigt (${dx}, ${dy}) px → objet (${sx.toFixed(1)}, ${sy.toFixed(1)}) px`);
        assert.ok(across < Math.hypot(dx, dy) * 0.25, `dérive latérale ${across.toFixed(1)} px`);
      }
    });
  }
}

test("au-dessus de l'horizon, le rayon ne recoupe pas le sol DEVANT la caméra : l'objet ne bouge pas, il ne part jamais à l'opposé", () => {
  const cam = camera([3, 1.6, 4], [0, 1.6, 0]);
  assert.equal(pointOnHorizontalPlane(cam, RECT, RECT.left + RECT.width / 2, RECT.top + 20, 0), null, "pointeur dans le ciel");
  const object = { x: 0, y: 0, z: 0 };
  const start = worldToScreen(cam, RECT, object);
  const drag = beginPlaneDrag(cam, RECT, start.x, start.y, object)!;
  assert.equal(continuePlaneDrag(drag, cam, RECT, start.x, RECT.top + 10), null);
  // Juste sous l'horizon, un pixel vaut des dizaines de mètres : la portée est bornée.
  const horizon = worldToScreen(cam, RECT, { x: -300, y: 0, z: -400 });
  const far = continuePlaneDrag(drag, cam, RECT, horizon.x, horizon.y);
  assert.equal(far, null, `au-delà de ${MAX_DRAG_REACH_M} m, le geste est ignoré`);
});

test("tourner au doigt : un tour horaire à l'écran fait tourner l'objet dans le sens horaire vu de la caméra, dessus comme dessous", () => {
  const quarter = Math.PI / 2;
  assert.ok(Math.abs(screenTurnToYaw(0, quarter, true) + quarter) < 1e-9, "caméra au-dessus : horaire à l'écran = lacet négatif");
  assert.ok(Math.abs(screenTurnToYaw(0, quarter, false) - quarter) < 1e-9, "caméra sous le plan : le même geste est un lacet positif");
  assert.ok(Math.abs(screenTurnToYaw(3, -3, true) - (-(2 * Math.PI - 6))) < 1e-9, "le passage par ±π ne fait pas un tour complet");
});

// --- Les flèches « Déplacer » du panneau : elles suivent l'écran, pas les axes du plan ---------------
test("flèches du panneau : « → » va vers la droite DE L'ÉCRAN sous toutes les caméras (avant : toujours +x du plan, donc à gauche caméra retournée)", () => {
  const start = { x: 2, y: 3 };
  for (const [name, cam] of CAMERAS) {
    if (name === "de dessus") continue; // regard vertical : aucune direction dans le plan, les axes du plan font foi
    const direction = cam.getWorldDirection(new Vector3());
    const forward = { x: direction.x, y: direction.z };
    const before = worldToScreen(cam, RECT, { x: start.x, y: 0, z: start.y });
    for (const [arrow, axis, sign] of [["right", "x", 1], ["left", "x", -1], ["up", "y", -1], ["down", "y", 1]] as const) {
      const moved = nudgeOnScreen(start, arrow, forward, 0.5);
      assert.ok((moved.x === start.x) !== (moved.y === start.y), `${name} ${arrow} : un pas sur UN axe du plan`);
      const after = worldToScreen(cam, RECT, { x: moved.x, y: 0, z: moved.y });
      assert.ok(Math.sign(after[axis] - before[axis]) === sign, `${name} : « ${arrow} » déplace l'objet de ${(after[axis] - before[axis]).toFixed(1)} px sur l'axe ${axis} de l'écran`);
    }
  }
  // La preuve du défaut : caméra retournée de 180°, l'ancienne flèche « → » (axes du plan) partait à GAUCHE.
  const turned = CAMERAS.find(([name]) => name === "tournée de 180°")![1];
  const legacy = nudgePosition(start, "right", 0.5);
  assert.ok(worldToScreen(turned, RECT, { x: legacy.x, y: 0, z: legacy.y }).x < worldToScreen(turned, RECT, { x: start.x, y: 0, z: start.y }).x);
  // Sans direction exploitable, le comportement d'avant est conservé tel quel.
  assert.deepEqual(nudgeOnScreen(start, "right", null, 0.5), legacy);
  assert.deepEqual(nudgeOnScreen(start, "up", { x: 0, y: 0 }, 0.5), nudgePosition(start, "up", 0.5));
});
