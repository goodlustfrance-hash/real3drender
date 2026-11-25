import type { SeasonPreset } from "./types";

// Palettes et éclairages saisonniers, sans modifier la géométrie du projet.
// Une ambiance choisie ensuite reste prioritaire pour la lumière.
export const SEASON_PRESETS: SeasonPreset[] = [
  {
    id: "spring", name: "Printemps",
    foliage: "#6f9e4e", shrub: "#7cab5e", plant: "#7fae63", trunk: "#6b533c",
    groundTint: "#7fa85f",
    defaultEnvironmentId: "env-clear-day", defaultLightingId: "light-day",
    description: "Feuillages vert tendre, gazon dense, lumière claire de milieu de matinée.",
  },
  {
    id: "summer", name: "Été",
    foliage: "#4f7f42", shrub: "#5c8a4c", plant: "#5f9053", trunk: "#6b533c",
    groundTint: "#6f9550",
    defaultEnvironmentId: "env-clear-day", defaultLightingId: "light-summer",
    description: "Verts profonds et saturés, ombres courtes, lumière franche de plein été.",
  },
  {
    id: "autumn", name: "Automne",
    foliage: "#b5762f", shrub: "#a86f3a", plant: "#9d7442", trunk: "#5c4632",
    groundTint: "#b09a61",
    defaultEnvironmentId: "env-golden-hour", defaultLightingId: "light-golden-hour",
    description: "Feuillages caducs cuivrés, gazon doré, lumière basse et dorée.",
  },
  {
    id: "winter", name: "Hiver",
    foliage: "#7d8a80", shrub: "#75837a", plant: "#6f7d75", trunk: "#4d3f31",
    groundTint: "#9aa39a",
    defaultEnvironmentId: "env-overcast", defaultLightingId: "light-overcast",
    description: "Feuillages caducs assourdis, gazon grisé, ciel couvert et lumière froide diffuse. Les palmiers restent verts.",
  },
];

export function findSeasonPreset(id: string): SeasonPreset | undefined { return SEASON_PRESETS.find((season) => season.id === id); }
