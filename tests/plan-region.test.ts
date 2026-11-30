// LA PLANCHE COMPOSÉE : seule la zone du plan est lue. Images synthétiques, aucun fichier client.
import test from "node:test";
import assert from "node:assert/strict";
import { detectPlanRegion, planDrawingBounds } from "../src/lib/plan-import/raster-sheet-layout.ts";

const W = 1040, H = 1040;
function sheet(draw: (fill: (x0: number, y0: number, x1: number, y1: number, value?: number) => void) => void): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(W * H * 4).fill(255);
  draw((x0, y0, x1, y1, value = 0) => { for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) { const i = (y * W + x) * 4; pixels[i] = pixels[i + 1] = pixels[i + 2] = value; } });
  return pixels;
}
// Un bâtiment poché : quatre murs de 12 px, avec une baie de `gap` px dans le mur du haut.
const building = (fill: Parameters<Parameters<typeof sheet>[0]>[0], x0: number, y0: number, x1: number, y1: number, gap = 0) => {
  const mid = (x0 + x1) / 2;
  fill(x0, y0, mid - gap / 2, y0 + 12); fill(mid + gap / 2, y0, x1, y0 + 12);
  fill(x0, y1 - 12, x1, y1); fill(x0, y0, x0 + 12, y1); fill(x1 - 12, y0, x1, y1);
};

test("un plan qui n'occupe qu'un coin de la feuille : la zone se resserre sur lui, pas sur le titre ni la photo", () => {
  const pixels = sheet((fill) => {
    building(fill, 100, 500, 500, 900);
    fill(700, 80, 960, 110); fill(700, 130, 900, 160);   // un gros titre, de biais par rapport au plan
    fill(620, 600, 900, 860, 170);                        // une photo : grise, pas de l'encre pleine
  });
  const region = detectPlanRegion(pixels, W, H, 1)!;
  assert.ok(region, "le plan est trouvé");
  assert.ok(region.x0 <= 100 && region.x1 >= 500 && region.y0 <= 500 && region.y1 >= 900, "tout le bâtiment est dans la zone");
  assert.ok(region.x1 < 620 && region.y0 > 160, "ni la photo ni le titre n'y sont");
  assert.deepEqual(planDrawingBounds(pixels, W, H, 1, []), region);
});

test("une baie coupe le poché : les deux moitiés d'un même bâtiment restent ensemble", () => {
  const pixels = sheet((fill) => {
    fill(100, 500, 400, 512); fill(100, 500, 112, 900); fill(100, 888, 400, 900);         // moitié gauche
    fill(480, 500, 760, 512); fill(748, 500, 760, 900); fill(480, 888, 760, 900);         // moitié droite, après une baie de 80 px
    fill(800, 60, 1000, 90);                                                              // titre
  });
  const region = detectPlanRegion(pixels, W, H, 1)!;
  assert.ok(region && region.x0 <= 100 && region.x1 >= 760, "la moitié de droite n'est pas amputée");
  assert.ok(region.y0 > 90, "le titre reste dehors");
});

test("rien n'est rogné quand le plan occupe la feuille, ni quand ses murs sont en traits", () => {
  assert.equal(detectPlanRegion(sheet((fill) => building(fill, 40, 40, 1000, 1000, 120)), W, H, 1), undefined, "le plan couvre déjà la feuille");
  const thin = sheet((fill) => { fill(100, 500, 500, 501); fill(100, 900, 500, 901); fill(100, 500, 101, 900); fill(500, 500, 501, 900); });
  assert.equal(detectPlanRegion(thin, W, H, 1), undefined, "des murs en traits fins ne font pas une masse");
  assert.equal(planDrawingBounds(thin, W, H, 1, []), undefined);
});
