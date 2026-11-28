import type { CameraPreset, ExteriorObject, SceneEdits, SceneFraming, WorldCoordinate } from "./types";
import { pointsFitDistance } from "./geometry.ts";

// Gabarits des presets prédéfinis (étape "Lighting / Environment / Camera", point 2) : une simple
// distance/hauteur RELATIVE au cadrage réel du plan (SceneFraming), jamais une coordonnée absolue
// fixe — un appartement de 20 m² et un plateau de 200 m² n'ont pas le même rayon de cadrage,
// resolveCameraPreset() ci-dessous transforme ce gabarit en CameraPreset concret pour le plan
// affiché. `id` sert aussi d'identifiant stable pour SceneEdits.activeCameraViewId.
//
// Étape "PASSE CIBLÉE STUDIO 3D" (point 4) : trois notions s'ajoutent aux gabarits d'origine, pour
// couvrir les vues réellement demandées (façades, intérieur, jardin, piscine) sans introduire un
// second système de caméra.
//   - `azimuthDegrees` : oriente la caméra sur un axe FIXE (0° = depuis +Z, 90° = depuis +X, repère
//     monde où X = plan X et Z = plan Y). Sans lui, un preset conserve l'azimut du cadrage
//     automatique, comportement historique de "Vue salon"/"Vue large"/"Vue rapprochée".
//   - `eyeHeightMeters` : hauteur ABSOLUE de la caméra en mètres, pour une vue intérieure à hauteur
//     d'œil — `heightFactor` (relatif au rayon du plan) placerait la caméra d'autant plus haut que
//     le bâtiment est grand, exactement l'inverse de ce qu'on veut pour se tenir DANS une pièce.
//   - `focus` : la vue vise un objet extérieur réel de la scène (piscine, terrasse, jardin) plutôt
//     que le centre du plan. Un preset avec `focus` n'est PROPOSÉ que si la scène contient
//     réellement l'objet correspondant (voir availableCameraTemplates) — jamais un bouton
//     "Vue piscine" dans un projet sans piscine.
export type CameraFocus = "pool" | "terrace" | "garden";
export interface CameraPresetTemplate {
  id: string; name: string; distanceFactor: number; heightFactor: number; fovOverride?: number;
  azimuthDegrees?: number; eyeHeightMeters?: number; focus?: CameraFocus;
  group: "Vues générales" | "Façades" | "Intérieur" | "Extérieur";
  description: string;
  /** Sujet que ce cadrage doit remplir (correction, étape "FINAL PRODUCT PASS") :
   *  "building" = les murs seuls, "scene" = tout le projet, terrain et jardin compris.
   *  Sans cette distinction, ajouter un terrain de 40 m autour d'une maison de 16 m faisait reculer
   *  TOUTES les vues — la maison devenait un point au centre de l'écran, y compris sur « Façade
   *  avant » ou « Vue salon ». Par défaut "building" : c'est le sujet dans la grande majorité des
   *  cadrages. */
  subject?: "building" | "scene";
}

// "top"/"axonometric" (étape "FINITION DU WORKFLOW CORE", point 3) : mêmes gabarits relatifs que
// les presets suivants (distance/hauteur proportionnelles au rayon de cadrage réel du plan),
// jamais une caméra orthographique séparée — un FOV réduit suffit à limiter la distorsion de
// perspective pour une vue "dessus" quasi orthogonale sans introduire un second type de caméra dans
// toute la chaîne (SceneCamera/SceneCapture/gizmo). "top" : heightFactor très élevé + distanceFactor
// quasi nul (jamais tout à fait 0, pour éviter un vecteur haut dégénéré dans OrbitControls) place la
// caméra presque directement au-dessus du centre du plan. Ces deux ids sont aussi utilisés
// directement par la mini-barre "vues" toujours visible (voir ViewControls.tsx), pas seulement par
// le panneau "Caméra" existant.
export const CAMERA_PRESET_TEMPLATES: CameraPresetTemplate[] = [
  // AZIMUT 0 : sans lui, le léger décalage horizontal de la caméra suivait la diagonale par défaut et
  // le plan s'affichait tourné de 45° — illisible à côté du plan source. Le plan se lit droit.
  { id: "top", name: "Dessus", distanceFactor: 0.06, heightFactor: 4.1, fovOverride: 32, azimuthDegrees: 0, subject: "scene", group: "Vues générales", description: "Vue de dessus quasi orthogonale, lecture du plan." },
  { id: "axonometric", name: "Axonométrique", distanceFactor: 0.92, heightFactor: 0.85, fovOverride: 38, subject: "scene", group: "Vues générales", description: "Vue de trois quarts en surplomb, lecture des volumes." },
  { id: "living-room", name: "Vue salon", distanceFactor: 0.82, heightFactor: 0.5, fovOverride: 45, subject: "building", group: "Vues générales", description: "Cadrage rapproché sur l'ensemble aménagé." },
  { id: "wide", name: "Vue large", distanceFactor: 1.08, heightFactor: 0.6, fovOverride: 50, subject: "scene", group: "Vues générales", description: "Recul maximal, l'ensemble du projet dans le cadre." },
  { id: "close", name: "Vue rapprochée", distanceFactor: 0.45, heightFactor: 0.3, fovOverride: 40, subject: "building", group: "Vues générales", description: "Cadrage serré, détail des matériaux." },

  // Façades : azimut fixe, hauteur basse et FOV modéré — un élévation-like, pas une plongée.
  { id: "facade-front", name: "Façade avant", distanceFactor: 0.95, heightFactor: 0.22, fovOverride: 36, azimuthDegrees: 0, subject: "building", group: "Façades", description: "Face au bâtiment depuis le sud du plan (Y croissant)." },
  { id: "facade-back", name: "Façade arrière", distanceFactor: 0.95, heightFactor: 0.22, fovOverride: 36, azimuthDegrees: 180, subject: "building", group: "Façades", description: "Face au bâtiment depuis le nord du plan." },
  { id: "facade-left", name: "Façade gauche", distanceFactor: 0.95, heightFactor: 0.22, fovOverride: 36, azimuthDegrees: 270, subject: "building", group: "Façades", description: "Pignon ouest, depuis les X décroissants." },
  { id: "facade-right", name: "Façade droite", distanceFactor: 0.95, heightFactor: 0.22, fovOverride: 36, azimuthDegrees: 90, subject: "building", group: "Façades", description: "Pignon est, depuis les X croissants." },

  // Intérieur : caméra à hauteur d'œil, quasiment au centre du plan, FOV large comme un objectif
  // grand-angle d'architecture — c'est le cadrage attendu d'une « vue intérieure ».
  { id: "interior-eye", name: "Vue intérieure", distanceFactor: 0.22, heightFactor: 0, eyeHeightMeters: 1.6, fovOverride: 62, subject: "building", group: "Intérieur", description: "Depuis l'intérieur, à hauteur d'œil (1,60 m), objectif grand-angle." },

  { id: "garden", name: "Vue extérieure / jardin", distanceFactor: 0.78, heightFactor: 0.28, fovOverride: 48, focus: "garden", subject: "scene", group: "Extérieur", description: "Recul sur la végétation et le terrain, bâtiment en arrière-plan." },
  { id: "pool", name: "Vue piscine / terrasse", distanceFactor: 0.5, heightFactor: 0.22, fovOverride: 50, focus: "pool", subject: "scene", group: "Extérieur", description: "Cadrage centré sur le bassin ou la terrasse." },
];

export function findCameraPresetTemplate(id: string): CameraPresetTemplate | undefined { return CAMERA_PRESET_TEMPLATES.find((template) => template.id === id); }

// Étendu à l'étape "FINAL PRODUCT PASS" (point 15) : palmier, graminée, massif fleuri et mur
// végétal font évidemment partie du jardin — sans eux, une scène plantée uniquement de palmiers
// n'aurait pas proposé la vue « jardin ».
const GARDEN_KINDS = new Set(["tree", "palm", "shrub", "plant", "grass-tuft", "flower-bed", "green-wall", "hedge", "rock", "path", "ground", "pot"]);
const POOL_KINDS = new Set(["pool", "terrace", "pergola"]);

function focusKinds(focus: CameraFocus): Set<string> {
  if (focus === "garden") return GARDEN_KINDS;
  if (focus === "terrace") return new Set(["terrace", "pergola"]);
  return POOL_KINDS;
}

/** Centre (repère monde, mètres) des objets extérieurs correspondant à un focus donné, ou `null`
 *  si la scène n'en contient aucun — c'est ce `null` qui rend un preset « Vue piscine » réellement
 *  indisponible plutôt que trompeusement pointé vers le vide. `toWorld` convertit une coordonnée de
 *  plan en mètres (l'appelant connaît l'unité du plan, ce module non). */
export function exteriorFocusPoint(exterior: ExteriorObject[], focus: CameraFocus, toWorld: (value: number) => number): { x: number; z: number } | null {
  const kinds = focusKinds(focus);
  const matching = exterior.filter((object) => kinds.has(object.kind));
  if (matching.length === 0) return null;
  const sum = matching.reduce((total, object) => ({ x: total.x + toWorld(object.position.x), z: total.z + toWorld(object.position.y) }), { x: 0, z: 0 });
  return { x: sum.x / matching.length, z: sum.z / matching.length };
}

/** Les presets réellement proposables pour une scène donnée : tous ceux sans `focus`, plus ceux
 *  dont l'objet de focus existe vraiment. Ne jamais afficher un bouton qui viserait un objet absent
 *  — c'est exactement le genre de commande morte que le produit doit éviter. */
export function availableCameraTemplates(exterior: ExteriorObject[]): CameraPresetTemplate[] {
  return CAMERA_PRESET_TEMPLATES.filter((template) => !template.focus || exterior.some((object) => focusKinds(template.focus as CameraFocus).has(object.kind)));
}

/** Conserve l'azimut du cadrage automatique existant (planFraming) — seules la distance et la
 *  hauteur varient selon le gabarit — pour rester certain que la caméra pointe toujours vers le
 *  plan, quelle que soit sa taille réelle. Un gabarit portant `azimuthDegrees` impose au contraire
 *  son propre axe (façades), et un gabarit portant `focus` recentre la cible sur les objets
 *  extérieurs correspondants (`focusPoint`, calculé par l'appelant qui connaît l'unité du plan).
 *  Fonction pure : aucune dépendance Three.js. */
export function resolveCameraPreset(template: CameraPresetTemplate, framing: SceneFraming, defaultFov: number, focusPoint?: { x: number; z: number } | null): CameraPreset {
  // Sujet du cadrage (correction, étape "FINAL PRODUCT PASS") : les murs seuls, ou toute la scène.
  // `buildingRadius`/`buildingCenter` sont facultatifs — un cadrage produit avant cette correction
  // n'en a pas et retombe sur l'englobant complet, soit exactement l'ancien comportement.
  const usesBuilding = (template.subject ?? "building") === "building" && framing.buildingRadius !== undefined;
  const subjectRadius = usesBuilding ? framing.buildingRadius! : framing.radius;
  const subjectCenter = usesBuilding && framing.buildingCenter ? framing.buildingCenter : framing.target;
  const target: WorldCoordinate = focusPoint
    ? { x: focusPoint.x, y: subjectCenter.y, z: focusPoint.z }
    : { ...subjectCenter };
  const dx = framing.position.x - framing.target.x;
  const dz = framing.position.z - framing.target.z;
  const horizontalLength = Math.hypot(dx, dz) || 1;
  // Distance calculée à partir du FOV DE CE PRESET et du rayon de SON sujet — plus à partir de la
  // distance du cadrage automatique, qui était elle-même calculée pour un autre FOV et pour
  // l'englobant complet. `distanceFactor` vaut désormais 1 quand le sujet remplit exactement le
  // cadre ; en dessous on serre, au-dessus on laisse de l'air.
  const fieldOfView = template.fovOverride ?? defaultFov;
  const tightDistance = subjectRadius / Math.sin((fieldOfView * Math.PI) / 360);
  const scaledHorizontal = tightDistance * template.distanceFactor;
  // Azimut : soit imposé par le gabarit (façades), soit hérité du cadrage automatique.
  const direction = template.azimuthDegrees === undefined
    ? { x: dx / horizontalLength, z: dz / horizontalLength }
    : { x: Math.sin((template.azimuthDegrees * Math.PI) / 180), z: Math.cos((template.azimuthDegrees * Math.PI) / 180) };
  const height = template.eyeHeightMeters !== undefined ? template.eyeHeightMeters : target.y + subjectRadius * template.heightFactor;
  const position: WorldCoordinate = {
    x: target.x + direction.x * scaledHorizontal,
    y: height,
    z: target.z + direction.z * scaledHorizontal,
  };
  // Une vue intérieure regarde DEVANT elle, à hauteur d'œil, pas vers le sol du centre du plan :
  // sans cela la caméra plongerait vers `target.y` (mi-hauteur du bâtiment) et cadrerait le sol.
  const lookAt: WorldCoordinate = template.eyeHeightMeters !== undefined ? { x: target.x, y: template.eyeHeightMeters, z: target.z } : target;
  return { id: template.id, name: template.name, position, target: lookAt, fov: template.fovOverride ?? defaultFov };
}

/** Marge laissée autour du sujet quand une vue prédéfinie est resserrée sur lui. */
const PRESET_FIT_MARGIN = 1.1;

/** UNE VUE PRÉDÉFINIE SERRE SON SUJET. Les gabarits reculent à la distance d'une sphère englobante :
 *  juste pour une maison ramassée, beaucoup trop loin pour un projet long et bas — une villa de
 *  90 m vue de dessus n'occupait qu'un tiers de l'écran. La caméra garde sa cible, sa direction et
 *  son champ ; elle AVANCE seulement jusqu'où chaque point du sujet tient encore dans le cadre, au
 *  format réel de la vue. Elle ne recule que si on le lui demande (`recede`) — pour une vue
 *  d'ENSEMBLE dans un cadre étroit, téléphone tenu droit, où le sujet serait coupé des deux côtés.
 *  Une vue volontairement rapprochée reste rapprochée. */
export function fitCameraPreset(preset: CameraPreset, points: Array<{ x: number; y: number; z: number }>, aspect: number, recede = false): CameraPreset {
  const dx = preset.position.x - preset.target.x, dy = preset.position.y - preset.target.y, dz = preset.position.z - preset.target.z;
  const current = Math.hypot(dx, dy, dz);
  if (points.length === 0 || !(current > 0) || !Number.isFinite(aspect) || aspect <= 0) return preset;
  const fitted = pointsFitDistance(points, preset.target, [dx / current, dy / current, dz / current], preset.fov, aspect) * PRESET_FIT_MARGIN;
  if (!(fitted > 0) || (fitted >= current && !recede)) return preset;
  const scale = fitted / current;
  return { ...preset, position: { x: preset.target.x + dx * scale, y: preset.target.y + dy * scale, z: preset.target.z + dz * scale } };
}

/** Une vue d'ENSEMBLE montre son sujet en entier : dessus, axonométrie, vue large, façades. */
export const isOverviewTemplate = (template: CameraPresetTemplate): boolean => !template.focus && template.eyeHeightMeters === undefined && (template.id === "top" || template.distanceFactor >= 0.9);

/** Résout la vue caméra actuellement sélectionnée (built-in OU enregistrée par l'utilisateur) en un
 *  CameraPreset concret prêt à être appliqué à la scène. `null` dans tous les cas de repli sûr :
 *  aucune sélection, aucun cadrage disponible (plan sans mur), ou identifiant devenu inconnu
 *  (preset renommé/retiré, document corrompu) — jamais un plantage, la scène garde alors son
 *  cadrage automatique existant. */
export function resolveActiveCameraPreset(edits: Pick<SceneEdits, "activeCameraViewId" | "cameraViews" | "exterior">, framing: SceneFraming | null, defaultFov: number, toWorld: (value: number) => number = (value) => value): CameraPreset | null {
  if (!edits.activeCameraViewId) return null;
  const saved = edits.cameraViews.find((view) => view.id === edits.activeCameraViewId);
  if (saved) return saved;
  if (!framing) return null;
  const template = findCameraPresetTemplate(edits.activeCameraViewId);
  if (!template) return null;
  const focusPoint = template.focus ? exteriorFocusPoint(edits.exterior ?? [], template.focus, toWorld) : null;
  return resolveCameraPreset(template, framing, defaultFov, focusPoint);
}
