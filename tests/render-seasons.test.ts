import test from "node:test";
import assert from "node:assert/strict";
import { MeshStandardMaterial, Texture } from "three";
import { SEASON_PRESETS } from "../src/lib/3d/season-catalog.ts";
import { findEnvironmentPreset } from "../src/lib/3d/environment-catalog.ts";
import { findLightingPreset } from "../src/lib/3d/lighting-catalog.ts";
import { seasonalGrassMaterial } from "../src/lib/3d/season-material.ts";
import { daylightDirection, daylightTexture } from "../src/lib/3d/daylight.ts";
import { buildRenderInstruction } from "../src/lib/render/render-instruction.ts";
import { compareRenderGeometry } from "../src/lib/render/geometry-validation.ts";
import { renderSourceFixture } from "./fixtures/render-source.ts";

test("four seasons have distinct real lighting, an outdoor winter and a higher summer sun", () => {
  assert.equal(new Set(SEASON_PRESETS.map(s => s.defaultLightingId)).size, 4);
  for (const season of SEASON_PRESETS) {
    assert.ok(findEnvironmentPreset(season.defaultEnvironmentId));
    assert.ok(findLightingPreset(season.defaultLightingId));
  }
  const winter = SEASON_PRESETS.find(s => s.id === "winter")!;
  assert.equal(findEnvironmentPreset(winter.defaultEnvironmentId)!.type, "day");
  assert.ok(daylightDirection("light-summer").y > daylightDirection("light-day").y);
  const clear = daylightTexture("light-day", 32), covered = daylightTexture("light-overcast", 32);
  assert.notDeepEqual(clear.image.data, covered.image.data);
  assert.ok((covered.image.data as Float32Array).every(Number.isFinite));
  clear.dispose(); covered.dispose();
});

test("seasonal grass changes visibly, preserves texture and finish, and never contaminates shared materials", () => {
  const base = new MeshStandardMaterial({ color: "white", map: new Texture(), roughness: .7 });
  const colors = SEASON_PRESETS.map(s => seasonalGrassMaterial(base, "#7c9a63", s.groundTint!) as MeshStandardMaterial);
  assert.equal(new Set(colors.map(m => m.color.getHexString())).size, 4);
  for (const material of colors) { assert.equal(material.map, base.map); assert.equal(material.roughness, .7); }
  assert.equal(base.color.getHexString(), "ffffff");
  assert.equal(seasonalGrassMaterial(base, "#7c9a63", SEASON_PRESETS[0].groundTint!), colors[0]);
  const override = base.clone(); override.color.set("#aaaaaa");
  assert.notEqual(seasonalGrassMaterial(override, "#7c9a63", SEASON_PRESETS[0].groundTint!), colors[0]);
});

test("current season overrides a stale Pro text and staging palette while preserving camera and user text", async () => {
  const { snapshot } = await renderSourceFixture();
  for (const season of SEASON_PRESETS) {
    snapshot.season = season;
    snapshot.lighting = findLightingPreset(season.defaultLightingId)!;
    for (const custom of [undefined, "Ancienne saison : été. Mon texte personnalisé."]) {
      const prompt = buildRenderInstruction(snapshot, "Détail de matière", "villa-premium", custom);
      assert.ok(prompt.includes(`SAISON ACTUELLE — ${season.name}`));
      assert.ok(prompt.includes("palmiers, conifères"));
      assert.ok(prompt.includes("never replace it with an eye-level facade photograph"));
      assert.ok(prompt.indexOf("SAISON ACTUELLE") > prompt.indexOf("Détail de matière"));
      if (custom) assert.ok(prompt.includes(custom));
    }
  }
});

test("seasonal vegetation is not a building rejection; walls, openings, pool and roof remain protected", async () => {
  const source = await renderSourceFixture();
  const changedGarden = await renderSourceFixture(0, [7]);
  assert.equal((await compareRenderGeometry(source, changedGarden.referenceImage)).status, "rejected");
  source.snapshot.season = SEASON_PRESETS[3];
  const seasonal = await compareRenderGeometry(source, changedGarden.referenceImage);
  assert.equal(seasonal.status, "unverified");
  assert.ok(!seasonal.groups.some(g => g.name === "vegetation"));
  for (const id of [1, 3, 4, 6, 9]) {
    const changed = await renderSourceFixture(0, [id]);
    assert.equal((await compareRenderGeometry(source, changed.referenceImage)).status, "rejected");
  }
  source.snapshot.season = { ...SEASON_PRESETS[3], id: "unknown" };
  assert.equal((await compareRenderGeometry(source, changedGarden.referenceImage)).status, "rejected");
});
