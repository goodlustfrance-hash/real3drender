// Fondation légère pour la manipulation directe du mobilier (Real3D Studio — Direct Manipulation
// V1). Volontairement minimal : un magnétisme discret sur la position et la rotation, pas un moteur
// CAD (pas d'alignement aux murs, pas de collision, pas de guides). Passer `null` à la place de ces
// constantes désactive le magnétisme correspondant (voir FurnitureGizmo.tsx, translationSnap /
// rotationSnap) — pensé pour devenir un réglage utilisateur plus tard sans changer l'API du gizmo.
export const GIZMO_TRANSLATION_SNAP_METERS = 0.05;
export const GIZMO_ROTATION_SNAP_RADIANS = Math.PI / 36; // 5°
export const GIZMO_SIZE = 0.75;

export type GizmoMode = "translate" | "rotate" | "scale";
