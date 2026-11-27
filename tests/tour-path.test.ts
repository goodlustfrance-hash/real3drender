import { test } from "node:test";
import assert from "node:assert/strict";
import { azimuthFrom, loopingTour, tourDimensions, tourFraming, tourPose, TOUR_FORMATS, TOUR_KINDS, type TourBounds, type TourKind } from "../src/lib/3d/tour-path.ts";

// Le parcours de caméra d'une vidéo de visite se calcule sur le seul volume du bâtiment : ces
// volumes sont synthétiques, aucune règle ne connaît un projet particulier.
const HOUSE: TourBounds = { min: { x: -6, y: 0, z: -4 }, max: { x: 6, y: 6, z: 4 } };
const TOWER: TourBounds = { min: { x: 100, y: -3, z: 50 }, max: { x: 112, y: 45, z: 62 } };
const FOV = 40;

/** Le bâtiment tient-il dans l'image ? Chaque sommet de sa boîte est projeté dans la vue. */
function fits(bounds: TourBounds, pose: { position: { x: number; y: number; z: number }; target: { x: number; y: number; z: number } }, aspect: number): boolean {
  const forward = { x: pose.target.x - pose.position.x, y: pose.target.y - pose.position.y, z: pose.target.z - pose.position.z };
  const length = Math.hypot(forward.x, forward.y, forward.z);
  const f = { x: forward.x / length, y: forward.y / length, z: forward.z / length };
  // Base de la caméra : droite = f × haut, haut' = droite × f.
  const right = { x: -f.z, y: 0, z: f.x }, rightLength = Math.hypot(right.x, right.z) || 1;
  const r = { x: right.x / rightLength, y: 0, z: right.z / rightLength };
  const u = { x: r.y * f.z - r.z * f.y, y: r.z * f.x - r.x * f.z, z: r.x * f.y - r.y * f.x };
  const tanV = Math.tan((FOV * Math.PI) / 360), tanH = tanV * aspect;
  for (const x of [bounds.min.x, bounds.max.x]) for (const y of [bounds.min.y, bounds.max.y]) for (const z of [bounds.min.z, bounds.max.z]) {
    const d = { x: x - pose.position.x, y: y - pose.position.y, z: z - pose.position.z };
    const depth = d.x * f.x + d.y * f.y + d.z * f.z;
    if (depth <= 0) return false;
    if (Math.abs(d.x * r.x + d.y * r.y + d.z * r.z) > depth * tanH + 1e-6 || Math.abs(d.x * u.x + d.y * u.y + d.z * u.z) > depth * tanV + 1e-6) return false;
  }
  return true;
}

test("le bâtiment entier reste dans l'image, à chaque instant, dans chaque format", () => {
  // Les parcours EXTÉRIEURS : le survol intérieur, lui, est dans le bâtiment (voir plus bas).
  for (const bounds of [HOUSE, TOWER]) for (const kind of TOUR_KINDS.map((entry) => entry.id).filter((id) => id !== "flyover")) for (const format of TOUR_FORMATS) {
    const aspect = format.width / format.height;
    for (let step = 0; step <= 40; step += 1) {
      const pose = tourPose(kind, step / 40, bounds, aspect, FOV, 0.7);
      assert.ok(fits(bounds, pose, aspect), `${kind} ${format.id} t=${step / 40} : le bâtiment sort de l'image`);
      assert.ok(pose.position.y >= bounds.min.y + 1.5 - 1e-9, "la caméra ne passe jamais sous le sol");
    }
  }
});

test("un tour complet revient à son point de départ et tourne à vitesse constante", () => {
  const first = tourPose("orbit", 0, HOUSE, 16 / 9, FOV, 0.4), last = tourPose("orbit", 1, HOUSE, 16 / 9, FOV, 0.4);
  assert.ok(Math.hypot(first.position.x - last.position.x, first.position.y - last.position.y, first.position.z - last.position.z) < 1e-6);
  const angle = (t: number) => azimuthFrom(tourPose("orbit", t, HOUSE, 16 / 9, FOV, 0).position, HOUSE);
  assert.ok(Math.abs(angle(0.25) - Math.PI / 2) < 1e-6);
  assert.ok(Math.abs(Math.abs(angle(0.5)) - Math.PI) < 1e-6);
});

test("le parcours part de la vue de l'utilisateur et se termine sur un cadrage serré", () => {
  const centre = { x: 0, y: 3, z: 0 };
  const reach = (point: { x: number; y: number; z: number }) => Math.hypot(point.x - centre.x, point.y - centre.y, point.z - centre.z);
  // Le survol et l'approche FINISSENT sous l'angle de départ demandé, aussi près qu'un tour complet.
  const orbit = reach(tourPose("orbit", 0, HOUSE, 16 / 9, FOV, 1.1).position);
  for (const kind of ["reveal", "approach"] as TourKind[]) {
    const end = tourPose(kind, 1, HOUSE, 16 / 9, FOV, 1.1);
    assert.ok(Math.abs(azimuthFrom(end.position, HOUSE) - 1.1) < 1e-6, kind);
    assert.ok(reach(end.position) <= orbit * 1.05, `${kind} finit près du bâtiment`);
  }
  // Le survol commence haut, l'approche commence loin.
  assert.ok(tourPose("reveal", 0, HOUSE, 16 / 9, FOV).position.y > tourPose("reveal", 1, HOUSE, 16 / 9, FOV).position.y * 2);
  assert.ok(reach(tourPose("approach", 0, HOUSE, 16 / 9, FOV).position) > reach(tourPose("approach", 1, HOUSE, 16 / 9, FOV).position) * 1.5);
});

test("un bâtiment bas remplit l'image : il est cadré sur son cylindre, pas sur sa sphère", () => {
  // Un plateau de 28 m × 25 m sur 3 m de haut, vu de trois quarts en 16:9.
  const flat: TourBounds = { min: { x: 0, y: 0, z: 0 }, max: { x: 28, y: 3, z: 25 } };
  const pose = tourPose("orbit", 0, flat, 16 / 9, FOV, 0);
  const distance = Math.hypot(pose.position.x - 14, pose.position.y - 1.5, pose.position.z - 12.5);
  // La sphère englobante demandait 58 m de recul ; le cylindre en demande un quart de moins, et le
  // bâtiment vu de face occupe la moitié de la largeur de l'image (toute la largeur, vu d'angle).
  const sphere = (Math.hypot(28, 3, 25) / 2 / Math.sin((FOV * Math.PI) / 360)) * 1.06;
  assert.ok(distance < sphere * 0.8, `recul ${distance.toFixed(1)} m pour ${sphere.toFixed(1)} m à la sphère`);
  const frameWidth = 2 * distance * Math.tan((FOV * Math.PI) / 360) * (16 / 9);
  assert.ok(28 / frameWidth > 0.48, `le bâtiment n'occupe que ${(28 / frameWidth * 100).toFixed(0)} % de la largeur`);
  // En format vertical, ce même bâtiment bas se regarde de plus haut ; une tour, non.
  const portrait = tourPose("orbit", 0, flat, 9 / 16, FOV, 0), landscape = tourPose("orbit", 0, flat, 16 / 9, FOV, 0);
  const elevation = (p: typeof portrait, c: { x: number; y: number; z: number }) => Math.atan2(p.position.y - c.y, Math.hypot(p.position.x - c.x, p.position.z - c.z));
  assert.ok(elevation(portrait, { x: 14, y: 1.5, z: 12.5 }) > elevation(landscape, { x: 14, y: 1.5, z: 12.5 }) + 0.3);
  const towerCentre = { x: 106, y: 21, z: 56 };
  assert.ok(Math.abs(elevation(tourPose("orbit", 0, TOWER, 9 / 16, FOV, 0), towerCentre) - elevation(tourPose("orbit", 0, TOWER, 16 / 9, FOV, 0), towerCentre)) < 1e-6);
});

test("un format vertical recule la caméra, un instant hors bornes est ramené dans le parcours", () => {
  assert.ok(tourFraming(HOUSE, 9 / 16, FOV).distanceAt(0.4) > tourFraming(HOUSE, 16 / 9, FOV).distanceAt(0.4));
  assert.deepEqual(tourPose("reveal", -3, HOUSE, 1, FOV), tourPose("reveal", 0, HOUSE, 1, FOV));
  assert.deepEqual(tourPose("reveal", 9, HOUSE, 1, FOV), tourPose("reveal", 1, HOUSE, 1, FOV));
  assert.deepEqual(tourPose("orbit", Number.NaN, HOUSE, 1, FOV), tourPose("orbit", 0, HOUSE, 1, FOV));
  assert.throws(() => tourFraming({ min: { x: 0, y: 0, z: 0 }, max: { x: Number.NaN, y: 1, z: 1 } }, 1, FOV));
});

test("les dimensions d'une vidéo sont paires et au grand côté demandé", () => {
  assert.deepEqual(tourDimensions("landscape", 1920), { width: 1920, height: 1080 });
  assert.deepEqual(tourDimensions("portrait", 1920), { width: 1080, height: 1920 });
  assert.deepEqual(tourDimensions("square", 1280), { width: 1280, height: 1280 });
  assert.deepEqual(tourDimensions("landscape", 1280), { width: 1280, height: 720 });
  for (const format of TOUR_FORMATS) for (const edge of [641, 999, 1280, 1921]) { const size = tourDimensions(format.id, edge); assert.equal(size.width % 2, 0); assert.equal(size.height % 2, 0); }
});

test("le survol intérieur reste dans l'emprise, au-dessus des murs, et regarde devant lui vers le sol", () => {
  for (const bounds of [HOUSE, TOWER]) {
    const top = bounds.max.y;
    for (let step = 0; step <= 60; step += 1) {
      const pose = tourPose("flyover", step / 60, bounds, 16 / 9, FOV, 0.3);
      // Dans l'emprise, loin des façades ; au-dessus des têtes de murs, de 2,40 m à 5 m.
      assert.ok(pose.position.x > bounds.min.x + 1 && pose.position.x < bounds.max.x - 1 && pose.position.z > bounds.min.z + 1 && pose.position.z < bounds.max.z - 1);
      assert.ok(pose.position.y >= top + 2.4 - 1e-9 && pose.position.y <= top + 5 + 1e-9);
      // Le regard porte dans l'emprise aussi, et descend : vers le sol du dernier niveau.
      assert.ok(pose.target.x > bounds.min.x && pose.target.x < bounds.max.x && pose.target.z > bounds.min.z && pose.target.z < bounds.max.z);
      assert.ok(pose.target.y < top - 1 && pose.target.y >= bounds.min.y);
      // … et il regarde DEVANT : vers où la caméra sera un instant plus tard.
      const later = tourPose("flyover", (step + 2) / 60 > 1 ? (step + 2) / 60 - 1 : (step + 2) / 60, bounds, 16 / 9, FOV, 0.3);
      const heading = { x: later.position.x - pose.position.x, z: later.position.z - pose.position.z }, gaze = { x: pose.target.x - pose.position.x, z: pose.target.z - pose.position.z };
      assert.ok(heading.x * gaze.x + heading.z * gaze.z > 0, `t=${step / 60} : la caméra regarde derrière elle`);
    }
    // Une boucle : la dernière image rejoint la première.
    assert.deepEqual(tourPose("flyover", 1, bounds, 16 / 9, FOV, 0.3).position.y, tourPose("flyover", 0, bounds, 16 / 9, FOV, 0.3).position.y);
    const first = tourPose("flyover", 0, bounds, 16 / 9, FOV, 0.3).position, last = tourPose("flyover", 1, bounds, 16 / 9, FOV, 0.3).position;
    assert.ok(Math.hypot(first.x - last.x, first.z - last.z) < 1e-6);
  }
  assert.ok(loopingTour("flyover") && loopingTour("orbit") && !loopingTour("reveal") && !loopingTour("approach"));
});
