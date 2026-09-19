// LE STUDIO AU TÉLÉPHONE : CONTRAT QUI EMPÊCHE LE RETOUR DU BUG (ticket « DWG FIDÈLE + MOBILE »).
//
// Capture Android réelle : « RDC » et « Étage 1 » en gris de 10 px sur fond transparent, posés sur
// la scène claire — quasi invisibles —, masqués dans une pièce, sous des rangées de commandes qui
// défilaient (« Exporter » et « Visite 360 » coupés au bord). Ce test lit la feuille de style
// RÉELLE et le code du Studio : il échoue dès qu'une de ces conditions revient.
// Le parcours au doigt, lui, est vérifié dans un vrai navigateur (browser/27-mobile-niveaux.mjs).
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../src/app/plan-analysis.css", import.meta.url), "utf8");
const tokens = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");

/** Le bloc « téléphone » : la dernière règle `@media (max-width: 760px)` de la feuille. */
function phoneBlock(): string {
  const start = css.lastIndexOf("@media (max-width: 760px)");
  assert.ok(start >= 0, "règles téléphone absentes");
  let depth = 0, index = css.indexOf("{", start);
  const open = index;
  for (; index < css.length; index += 1) {
    if (css[index] === "{") depth += 1;
    else if (css[index] === "}" && (depth -= 1) === 0) break;
  }
  return css.slice(open + 1, index);
}

/** Les déclarations d'une règle dont la liste de sélecteurs contient exactement `selector`. */
function rule(block: string, selector: string): Record<string, string> {
  const pattern = /([^{}]+)\{([^{}]*)\}/g;
  const merged: Record<string, string> = {};
  for (const match of block.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(pattern)) {
    const selectors = match[1].split(",").map((entry) => entry.trim());
    if (!selectors.includes(selector)) continue;
    for (const declaration of match[2].split(";")) {
      const [property, ...value] = declaration.split(":");
      if (property?.trim() && value.length) merged[property.trim()] = value.join(":").replace("!important", "").trim();
    }
  }
  assert.ok(Object.keys(merged).length > 0, `règle « ${selector} » absente du bloc téléphone`);
  return merged;
}

const token = (name: string): string => {
  const value = new RegExp(`--${name}:\\s*([^;]+);`).exec(tokens)?.[1]?.trim() ?? "";
  const reference = /^var\(--([\w-]+)\)$/.exec(value);
  return reference ? token(reference[1]) : value;
};
const resolve = (value: string) => { const reference = /^var\(--([\w-]+)\)$/.exec(value.trim()); return reference ? token(reference[1]) : value.trim(); };
const rgba = (value: string): [number, number, number, number] => {
  const hex = /^#([0-9a-f]{6})$/i.exec(value.trim());
  if (hex) return [0, 2, 4].map((at) => parseInt(hex[1].slice(at, at + 2), 16)).concat(1) as [number, number, number, number];
  const parts = (value.match(/[\d.]+/g) ?? []).map(Number);
  return [parts[0], parts[1], parts[2], parts[3] ?? 1];
};
const luminance = ([r, g, b]: number[]) => { const [lr, lg, lb] = [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb; };
const contrast = (a: number[], b: number[]) => { const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (high + 0.05) / (low + 0.05); };
/** Le fond réellement vu : la couleur posée sur le pire cas, la scène de travail claire. */
const over = ([r, g, b, a]: [number, number, number, number], base = [232, 236, 240]) => [r * a + base[0] * (1 - a), g * a + base[1] * (1 - a), b * a + base[2] * (1 - a)];
const px = (value: string) => Number(/([\d.]+)px/.exec(value)?.[1] ?? NaN);

test("téléphone : les niveaux sont lisibles (≥ 4,5:1 sur la scène claire), actif compris, et font 44 px", () => {
  const block = phoneBlock();
  const container = rule(block, ".studio-room-navigation .level-switcher");
  const chip = rule(block, ".studio-room-navigation .level-chip");
  const active = rule(block, ".studio-room-navigation .level-chip.is-active");
  const background = over(rgba(container.background));
  assert.ok(contrast(rgba(resolve(chip.color)), background) >= 4.5, `niveau inactif : ${contrast(rgba(resolve(chip.color)), background).toFixed(1)}:1`);
  assert.ok(contrast(rgba(resolve(active.color)), over(rgba(resolve(active.background)))) >= 4.5, "niveau actif");
  assert.ok(px(chip["min-height"]) >= 44 && px(chip["min-width"]) >= 44, "zone tactile");
  assert.ok(px(chip["font-size"]) >= 13, "texte lisible");
});

test("téléphone : les niveaux restent là dans une pièce, et ne sont jamais désactivés", () => {
  const block = phoneBlock();
  assert.equal(rule(block, ".studio-workshop-active .studio-room-navigation .level-switcher").display, "flex");
  const switcher = readFileSync(new URL("../src/components/3d/LevelSwitcher.tsx", import.meta.url), "utf8");
  assert.ok(!/disabled/.test(switcher), "une puce de niveau n'est jamais désactivée");
});

test("téléphone : une seule barre, au pouce, sans rangée qui défile ni commande coupée", () => {
  const block = phoneBlock();
  assert.equal(rule(block, ".studio-stage > .studio-presentation-actions").display, "none");
  assert.equal(rule(block, ".scene-toolbar-shell").display, "none");
  assert.equal(rule(block, ".studio-room-navigation .workshop-bar").display, "none");
  const bar = rule(block, ".studio-mobile-bar");
  assert.equal(bar.display, "grid", "quatre colonnes fixes : rien ne défile");
  assert.ok(px(rule(block, ".studio-mobile-bar button")["min-height"]) >= 48);
  assert.ok(px(rule(block, ".studio-mobile-more-grid button")["min-height"]) >= 44);
  const scene = readFileSync(new URL("../src/components/3d/Real3DScene.tsx", import.meta.url), "utf8");
  assert.ok(scene.includes("<StudioMobileBar"), "le Studio pose la barre du téléphone");
  const mobileBar = readFileSync(new URL("../src/components/3d/StudioMobileBar.tsx", import.meta.url), "utf8");
  const nav = mobileBar.slice(mobileBar.indexOf('<nav className="studio-mobile-bar"'), mobileBar.indexOf("</nav>"));
  assert.equal((nav.match(/<button /g) ?? []).length, 5, "Pièce ou Terminé, la vue, Ajouter, Plus — rien d'autre");
});
