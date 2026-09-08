// Presets de mouvement vidéo (étape "PASSE CIBLÉE STUDIO 3D", point 5). Volontairement des
// PRESETS, pas une timeline : le fournisseur vidéo réel (image -> vidéo) reçoit une image de
// référence et une instruction textuelle, il n'accepte aucune trajectoire de caméra numérique —
// exposer une timeline avec des clés temporelles laisserait croire à un contrôle qui n'existe pas.
// Ce que ces presets font réellement : ils imposent au provider un mouvement nommé et précis, à la
// place d'un « ton cinématique » vague, et ils partent TOUJOURS de la vue déjà choisie dans le
// Studio (l'image de référence EST cette vue, voir Real3DScene.tsx / video-handler.ts).
export interface VideoMotionPreset {
  id: string;
  label: string;
  /** Description injectée telle quelle dans l'instruction du provider (video-instruction.ts). */
  instruction: string;
  /** Ce que l'utilisateur lit dans le panneau — jamais une promesse de contrôle image par image. */
  hint: string;
}

export const VIDEO_MOTION_PRESETS: VideoMotionPreset[] = [
  {
    id: "orbit-slow", label: "Orbit lent",
    instruction: "Mouvement de caméra : une orbite lente et régulière autour du sujet principal, sur un arc court (moins d'un quart de tour), à hauteur constante. Aucun changement de focale.",
    hint: "La caméra tourne doucement autour de la scène, sans changer de hauteur.",
  },
  {
    id: "dolly-in", label: "Travelling avant",
    instruction: "Mouvement de caméra : un travelling avant lent et rectiligne, la caméra s'approche du sujet en conservant strictement le même axe et la même hauteur. Aucun zoom optique.",
    hint: "La caméra avance en ligne droite vers la scène.",
  },
  {
    id: "dolly-side", label: "Travelling latéral",
    instruction: "Mouvement de caméra : un travelling latéral lent et régulier, la caméra glisse parallèlement au sujet, axe et hauteur inchangés.",
    hint: "La caméra glisse sur le côté, parallèlement à la scène.",
  },
  {
    id: "soft-zoom", label: "Zoom doux",
    instruction: "Mouvement de caméra : un zoom optique très doux et continu vers le centre du cadre, la caméra elle-même reste immobile.",
    hint: "La caméra ne bouge pas, seule la focale se resserre lentement.",
  },
  {
    id: "interior-walk", label: "Visite intérieure",
    instruction: "Mouvement de caméra : une progression fluide vers l'avant à hauteur d'œil, comme quelqu'un qui traverse la pièce, avec une très légère respiration verticale. Ne franchis aucun mur et ne révèle aucune pièce absente de l'image de référence.",
    hint: "Une avancée à hauteur d'œil dans la pièce, sans traverser les murs.",
  },
  {
    id: "exterior-cinematic", label: "Vue extérieure cinématique",
    instruction: "Mouvement de caméra : un large mouvement ascendant et légèrement latéral qui découvre le bâtiment et son terrain, façon plan d'ouverture immobilier. Reste à l'extérieur du bâtiment.",
    hint: "Un plan d'ouverture large qui découvre le bâtiment et son extérieur.",
  },
];

export function findVideoMotionPreset(id: string): VideoMotionPreset | undefined { return VIDEO_MOTION_PRESETS.find((preset) => preset.id === id); }
