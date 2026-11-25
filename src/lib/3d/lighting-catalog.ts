import type { LightingPreset } from "./types";

// Catalogue de presets d'éclairage (étape "Lighting / Environment / Camera", point 4).
// "light-day" reprend exactement les intensités fixes déjà utilisées avant cette étape
// (ambientLight 1.1, directionalLight 1.5) : l'ambiance "Jour" ne change donc rien au rendu par
// défaut d'un projet existant, seules les 3 autres ambiances proposent un éclairage différent.
export const lightingCatalog: LightingPreset[] = [
  { id: "light-summer", name: "Soleil d’été", sunIntensity: 2.1, ambientIntensity: 0.8, temperature: 5900 },
  { id: "light-overcast", name: "Jour couvert", sunIntensity: 0.3, ambientIntensity: 1.25, temperature: 6500 },
  { id: "light-day", name: "Jour", sunIntensity: 1.5, ambientIntensity: 1.1, temperature: 5600 },
  { id: "light-clear-day", name: "Journée claire", sunIntensity: 1.9, ambientIntensity: 1.15, temperature: 6200 },
  { id: "light-golden-hour", name: "Golden hour", sunIntensity: 1.35, ambientIntensity: 0.85, temperature: 3000 },
  { id: "light-evening", name: "Soir", sunIntensity: 0.5, ambientIntensity: 0.7, temperature: 3200 },
  { id: "light-night-soft", name: "Nuit douce", sunIntensity: 0.22, ambientIntensity: 0.45, temperature: 4200 },
  { id: "light-studio", name: "Neutre", sunIntensity: 1.3, ambientIntensity: 1.3, temperature: 4500 },
  { id: "light-warm-sunset", name: "Chaud", sunIntensity: 1.2, ambientIntensity: 0.8, temperature: 2800 },
];

export function findLightingPreset(id: string): LightingPreset | undefined { return lightingCatalog.find((preset) => preset.id === id); }

const WARM_ANCHOR = { kelvin: 2700, color: { r: 0xff, g: 0xb0, b: 0x66 } };
const COOL_ANCHOR = { kelvin: 6500, color: { r: 0xdc, g: 0xe8, b: 0xff } };

const toHex = (value: number) => Math.round(Math.min(255, Math.max(0, value))).toString(16).padStart(2, "0");

/** Teinte approximative de la lumière directionnelle pour une température donnée (kelvins),
 *  par interpolation linéaire entre une ancre chaude et une ancre froide — pas un modèle de corps
 *  noir physiquement exact, seulement une approximation visuelle suffisante pour une ambiance.
 *  `undefined` (aucun preset choisi) renvoie du blanc pur, le comportement d'avant cette étape. */
export function temperatureToLightColor(temperature: number | undefined): string {
  if (temperature === undefined || !Number.isFinite(temperature)) return "#ffffff";
  const ratio = Math.min(1, Math.max(0, (temperature - WARM_ANCHOR.kelvin) / (COOL_ANCHOR.kelvin - WARM_ANCHOR.kelvin)));
  const r = WARM_ANCHOR.color.r + (COOL_ANCHOR.color.r - WARM_ANCHOR.color.r) * ratio;
  const g = WARM_ANCHOR.color.g + (COOL_ANCHOR.color.g - WARM_ANCHOR.color.g) * ratio;
  const b = WARM_ANCHOR.color.b + (COOL_ANCHOR.color.b - WARM_ANCHOR.color.b) * ratio;
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}
