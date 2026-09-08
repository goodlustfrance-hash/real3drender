import type { SeasonPreset } from "./types";

// Saisons extérieures (étape "PASSE CIBLÉE STUDIO 3D", point 3). Explicitement PAS une simulation
// physique : une saison est une PALETTE (feuillage, arbustes, plantes, tronc, teinte de gazon) plus
// une ambiance lumineuse proposée par défaut. C'est exactement ce qui a été demandé — « je ne
// demande pas une simulation physique parfaite, je veux une expérience crédible visuellement » —
// et c'est ce que le moteur sait réellement faire : la végétation est dessinée procéduralement
// (voir ExteriorMesh.tsx), sa couleur est donc directement pilotable, alors qu'une chute de
// feuilles ou une couche de neige demanderait une géométrie qui n'existe pas.
//
// `defaultEnvironmentId`/`defaultLightingId` ne sont qu'une PROPOSITION appliquée au moment du
// clic : l'ambiance reste ensuite librement modifiable dans le panneau Lumière, et changer
// d'ambiance ne remet jamais la saison à zéro (deux réglages indépendants, voir SceneEdits).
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
    defaultEnvironmentId: "env-clear-day", defaultLightingId: "light-day",
    description: "Verts profonds et saturés, ombres courtes, lumière franche de plein été.",
  },
  {
    id: "autumn", name: "Automne",
    foliage: "#b5762f", shrub: "#a86f3a", plant: "#9d7442", trunk: "#5c4632",
    groundTint: "#8d8a4e",
    defaultEnvironmentId: "env-golden-hour", defaultLightingId: "light-golden-hour",
    description: "Feuillages cuivrés, gazon jauni, lumière basse et dorée.",
  },
  {
    id: "winter", name: "Hiver",
    foliage: "#7d8a80", shrub: "#75837a", plant: "#6f7d75", trunk: "#4d3f31",
    groundTint: "#9aa39a",
    defaultEnvironmentId: "env-evening-interior", defaultLightingId: "light-studio",
    description: "Végétation dénudée et grisée, gazon terne, lumière froide et diffuse.",
  },
];

export function findSeasonPreset(id: string): SeasonPreset | undefined { return SEASON_PRESETS.find((season) => season.id === id); }
