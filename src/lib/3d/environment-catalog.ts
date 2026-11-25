import type { EnvironmentPreset } from "./types";

// Catalogue d'ambiances d'environnement (étape "Lighting / Environment / Camera", point 3).
// `background` reste une couleur unie : aucun asset HDR n'existe dans public/, un fond panoramique
// serait donc simulé — jamais fait ici (voir aussi le rapport d'étape). "env-day-natural" reprend
// exactement l'ancien fond fixe (#e9eee7) : un projet qui n'a jamais choisi d'ambiance garde un
// rendu strictement identique à avant cette étape.
// "env-clear-day"/"env-golden-hour"/"env-night-soft" ajoutés à l'étape "PASSE CIBLÉE STUDIO 3D"
// (point 3) pour les ambiances EXTÉRIEURES demandées. Même contrainte qu'avant : `background` reste
// une couleur unie, aucun HDRI n'existe dans public/ — un ciel panoramique serait simulé.
export const environmentCatalog: EnvironmentPreset[] = [
  { id: "env-overcast", name: "Ciel couvert", type: "day", intensity: 0.85, background: "#c4cdd5" },
  { id: "env-day-natural", name: "Jour naturel", type: "day", intensity: 1.1, background: "#e9eee7" },
  { id: "env-clear-day", name: "Journée claire", type: "day", intensity: 1.25, background: "#dceaf2" },
  { id: "env-golden-hour", name: "Golden hour", type: "sunset", intensity: 1.0, background: "#f0d3ad" },
  { id: "env-sunset", name: "Coucher de soleil", type: "sunset", intensity: 0.9, background: "#e8c9a6" },
  { id: "env-evening-interior", name: "Soirée intérieure", type: "evening", intensity: 0.6, background: "#3d3a3f" },
  { id: "env-night-soft", name: "Nuit douce", type: "night", intensity: 0.35, background: "#1b2334" },
  { id: "env-studio-neutral", name: "Studio neutre", type: "studio", intensity: 1.0, background: "#d9d9d9" },
];

export function findEnvironmentPreset(id: string): EnvironmentPreset | undefined { return environmentCatalog.find((preset) => preset.id === id); }
