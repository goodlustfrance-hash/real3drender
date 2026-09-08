// Table de correspondance UI uniquement (étape "Lighting / Environment / Camera", point 7) : le
// Mode Simple ne présente jamais un choix d'environnement et un choix de lumière séparément
// ("ne pas surcharger cette étape") — un seul clic ("Jour"/"Soir"/"Neutre"/"Chaud") applique les
// deux à la fois via une unique opération "ambiance-set" (voir Real3DScene.tsx). Ce module ne
// contient aucune donnée persistée : seuls environmentId/lightingId (définis dans
// environment-catalog.ts/lighting-catalog.ts) le sont dans SceneEdits.
//
// `group` (étape "PASSE CIBLÉE STUDIO 3D", point 3) sépare les ambiances pensées pour une scène
// intérieure de celles pensées pour une scène extérieure (jardin, piscine, façade) : c'est la même
// mécanique et le même stockage, seul l'affichage est regroupé — jamais deux systèmes d'ambiance.
export interface AmbianceChoice { id: string; label: string; group: "Intérieur" | "Extérieur"; environmentId: string; lightingId: string; }

export const AMBIANCE_PRESETS: AmbianceChoice[] = [
  { id: "day", label: "Jour", group: "Intérieur", environmentId: "env-day-natural", lightingId: "light-day" },
  { id: "evening", label: "Soir", group: "Intérieur", environmentId: "env-evening-interior", lightingId: "light-evening" },
  { id: "neutral", label: "Neutre", group: "Intérieur", environmentId: "env-studio-neutral", lightingId: "light-studio" },
  { id: "warm", label: "Chaud", group: "Intérieur", environmentId: "env-sunset", lightingId: "light-warm-sunset" },
  { id: "clear-day", label: "Journée claire", group: "Extérieur", environmentId: "env-clear-day", lightingId: "light-clear-day" },
  { id: "golden-hour", label: "Golden hour", group: "Extérieur", environmentId: "env-golden-hour", lightingId: "light-golden-hour" },
  { id: "sunset", label: "Coucher de soleil", group: "Extérieur", environmentId: "env-sunset", lightingId: "light-warm-sunset" },
  { id: "night-soft", label: "Nuit douce", group: "Extérieur", environmentId: "env-night-soft", lightingId: "light-night-soft" },
];

export function findAmbianceChoice(id: string): AmbianceChoice | undefined { return AMBIANCE_PRESETS.find((choice) => choice.id === id); }
