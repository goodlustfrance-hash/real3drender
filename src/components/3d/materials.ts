import * as THREE from "three";
import type { MaterialDefinition, SurfaceMaterialOverride } from "@/lib/3d/types";
import { isLocalModelRef } from "@/lib/3d/furniture";

export type SceneMaterialKind = "wall" | "roof" | "wall-cut" | "wall-selected" | "room" | "room-selected" | "opening-door" | "opening-window" | "opening-generic" | "opening-selected" | "furniture" | "furniture-selected" | "furniture-placeholder" | "stair" | "stair-selected" | "invalid";

const HIGHLIGHT = "#c8834f";
// ENDUIT CLAIR PAR DÉFAUT. Un bâtiment qui vient d'être lu s'affichait en gris de maquette : un
// volume juste, mais qui ne ressemblait à rien de construit — « il n'y a rien sur ce rendu ». Tant
// que personne n'a choisi de matière, les murs prennent la teinte d'un enduit minéral clair : c'est
// une présentation, pas une affirmation sur le dossier, et tout choix de matière la remplace.
export const DEFAULT_WALL_COLOR = "#e3dccd";

const openingMaterial = (color: string) => new THREE.MeshStandardMaterial({ color, transparent: true, opacity: 0.2, depthWrite: false });

const factories: Record<SceneMaterialKind, () => THREE.Material> = {
  // Les matériaux choisis et les finitions documentées gardent leur priorité.
  // (Standard et non Lambert : l'export path tracing n'accepte que des matériaux PBR standard.)
  wall: () => new THREE.MeshStandardMaterial({ color: DEFAULT_WALL_COLOR, roughness: 0.88 }),
  roof: () => new THREE.MeshStandardMaterial({ color: "#5d6266", roughness: 0.9 }),
  // La TÊTE d'un mur coupé par la vue de travail : l'aplat sombre d'un plan d'architecte.
  "wall-cut": () => new THREE.MeshBasicMaterial({ color: "#3d4249" }),
  "wall-selected": () => new THREE.MeshStandardMaterial({ color: HIGHLIGHT, roughness: 0.82, emissive: new THREE.Color(HIGHLIGHT), emissiveIntensity: 0.28 }),
  // Un sol OPAQUE : l'ancien voile vert translucide laissait voir la dalle ou le fond au travers et ne
  // ressemblait à aucun revêtement. Non éclairé : il couvre la moitié de l'image, et un sol uni n'a
  // presque pas de modelé à rendre — la fluidité de manipulation passe avant.
  room: () => new THREE.MeshBasicMaterial({ color: "#d3cabc", side: THREE.DoubleSide }),
  "room-selected": () => new THREE.MeshBasicMaterial({ color: "#e6c6a0", side: THREE.DoubleSide }),
  "opening-door": () => openingMaterial("#bd836b"),
  "opening-window": () => openingMaterial("#7198a0"),
  "opening-generic": () => openingMaterial("#8d9c93"),
  "opening-selected": () => new THREE.MeshStandardMaterial({ color: HIGHLIGHT, transparent: true, opacity: 0.62, depthWrite: false, emissive: new THREE.Color(HIGHLIGHT), emissiveIntensity: 0.45 }),
  furniture: () => new THREE.MeshStandardMaterial({ color: "#9a8266", roughness: 0.68, metalness: 0.04 }),
  "furniture-selected": () => new THREE.MeshStandardMaterial({ color: HIGHLIGHT, roughness: 0.68, emissive: new THREE.Color(HIGHLIGHT), emissiveIntensity: 0.35 }),
  "furniture-placeholder": () => new THREE.MeshStandardMaterial({ color: "#b9a689", roughness: 0.9, transparent: true, opacity: 0.72, wireframe: false }),
  // L'escalier de la Villa Mimoun est annoté « Escalier léger » : une teinte minérale claire, sans
  // reflet, qui le distingue des murs sans prétendre nommer un matériau que le dossier ne donne pas.
  stair: () => new THREE.MeshStandardMaterial({ color: "#a9a49c", roughness: 0.78 }),
  "stair-selected": () => new THREE.MeshStandardMaterial({ color: HIGHLIGHT, roughness: 0.78, emissive: new THREE.Color(HIGHLIGHT), emissiveIntensity: 0.3 }),
  invalid: () => new THREE.MeshStandardMaterial({ color: "#c9a227", roughness: 0.9, transparent: true, opacity: 0.35, depthWrite: false }),
};

const registry = new Map<SceneMaterialKind, THREE.Material>();

export function sceneMaterial(kind: SceneMaterialKind): THREE.Material {
  const existing = registry.get(kind);
  if (existing) return existing;
  const created = factories[kind]();
  created.name = `scene-material:${kind}`;
  registry.set(kind, created);
  return created;
}

export function furnitureMaterialKind(isSelected: boolean, isPlaceholder: boolean): SceneMaterialKind { if (isSelected) return "furniture-selected"; return isPlaceholder ? "furniture-placeholder" : "furniture"; }

export function openingMaterialKind(type: string, isSelected: boolean): SceneMaterialKind { if (isSelected) return "opening-selected"; if (type === "door") return "opening-door"; if (type === "window") return "opening-window"; return "opening-generic"; }

export const sceneMaterialKinds = Object.keys(factories) as SceneMaterialKind[];
export function sceneMaterialRegistrySize(): number { return registry.size; }

// Registre séparé, indexé par materialId (voir SceneEdits.wallMaterials / MaterialDefinition) :
// jamais un THREE.Material n'est stocké dans SceneEdits ou ProjectPlan — un objet Three.js n'est
// construit qu'ici, à la demande du rendu, et mis en cache par materialId (même principe de
// partage d'instance que sceneMaterial ci-dessus, jamais un THREE.Material par instance de mur).
const customRegistry = new Map<string, THREE.Material>();

// side: DoubleSide (Phase 4 — Asset & Material Foundation) : ce matériau sert désormais aussi bien
// aux murs (extrusions 3D, où l'orientation de la face importe peu) qu'au sol d'une pièce
// (RoomSurface, un plan plat dont la normale doit rester visible depuis une caméra intérieure) —
// un réglage neutre pour les deux usages, jamais un changement de rendu pour les murs existants.
const textureLoader = new THREE.TextureLoader();
const textureCache = new Map<string, THREE.Texture>();

// Chaque référence est validée par `isLocalModelRef` (même garde-fou que FurnitureAssetRef.modelRef
// : jamais une texture chargée depuis une URL externe). `colorSpace` : SEUL colorMapRef porte de la
// couleur perçue (albedo) et doit être décodé en sRGB — normal/roughness/metalness/ao sont des
// données linéaires (voir MaterialTextureSet dans types.ts), sinon le rendu serait délavé/faux.
//
// La clé de cache inclut le colorSpace ET la répétition, pas seulement le chemin du fichier
// (correction, étape "FINAL PRODUCT PASS") : `wood-095` est utilisé par « Chêne naturel »
// (repeat 2×2) ET par « Bois de terrasse » (repeat 5×1), `grass-004` par les trois gazons avec des
// répétitions différentes. Avec une clé réduite au chemin, les deux matériaux partageaient LE MÊME
// objet THREE.Texture et le dernier créé écrasait la répétition de l'autre : une terrasse pouvait
// afficher les lames du parquet intérieur, un gazon la densité d'un autre gazon. Une texture par
// (fichier, espace colorimétrique, répétition) supprime la fuite, tout en gardant le partage réel
// entre matériaux qui demandent exactement le même réglage.
function loadTexture(ref: string | undefined, colorSpace: THREE.ColorSpace, repeat?: { x: number; y: number }, channel = 0): THREE.Texture | null {
  if (!ref || !isLocalModelRef(ref)) return null;
  const key = `${ref}|${colorSpace}|${repeat ? `${repeat.x}x${repeat.y}` : "1x1"}|${channel}`;
  const cached = textureCache.get(key);
  if (cached) return cached;
  const texture = textureLoader.load(ref);
  texture.colorSpace = colorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  // `channel` = jeu d'UV lu par cette carte. Three.js fait lire l'occlusion ambiante sur `uv1` PAR
  // DÉFAUT, or aucune des géométries de cette application n'a de second jeu d'UV : les boîtes, les
  // plans et les extrusions de murs ne portent que `uv`. Résultat avant correction : les six
  // revêtements extérieurs (les trois gazons, le gravier, la terre) et le tissu, seuls matériaux à
  // fournir une carte d'occlusion, s'affichaient PRESQUE NOIRS — un jardin entier rendu en noir.
  // Forcer le canal 0 fait lire l'occlusion sur les UV réellement présents.
  texture.channel = channel;
  texture.anisotropy = 8;
  if (repeat) texture.repeat.set(repeat.x, repeat.y);
  textureCache.set(key, texture);
  return texture;
}

// Matériau texturé RÉEL (étape "MASTER PRODUCT PASS", point 9) — premier jeu de textures PBR
// disponible dans public/assets/textures/ (voir material-catalog.ts + MEDIA-SOURCES.md pour la
// provenance CC0). `THREE.TextureLoader.load` est asynchrone en interne : la texture retournée est
// un placeholder 1×1 mis à jour en mémoire dès que le fichier est chargé, puis React Three Fiber
// re-rend automatiquement au prochain frame (onUpdate/needsUpdate déjà gérés par Three.js) — aucun
// état React supplémentaire n'est nécessaire ici.
export function customMaterial(definition: MaterialDefinition): THREE.Material {
  const existing = customRegistry.get(definition.id);
  if (existing) return existing;
  const t = definition.textures;
  // `color` est un MULTIPLICATEUR appliqué à la carte de couleur, pas une couleur de remplacement.
  // Correction (étape "FINAL PRODUCT PASS") : `baseColor` du catalogue décrit la teinte du matériau
  // — vert pour un gazon, brun pour un chêne. L'appliquer TEL QUEL par-dessus une texture qui porte
  // déjà cette teinte revenait à la multiplier par elle-même : un gazon vert moyen (#6f9159) sur une
  // texture d'herbe verte donnait un vert quasi noir, et les six revêtements extérieurs texturés
  // s'affichaient noirs dans toutes les scènes de jardin. Quand une carte de couleur existe, elle
  // porte seule la couleur et le multiplicateur reste neutre ; `baseColor` garde son rôle d'origine
  // — la couleur de repli des matériaux SANS texture (toutes les peintures).
  const created = new THREE.MeshStandardMaterial({
    color: t?.colorMapRef ? "#ffffff" : definition.baseColor,
    roughness: definition.roughness ?? 0.8,
    metalness: definition.metallic ?? 0,
    side: THREE.DoubleSide,
    map: loadTexture(t?.colorMapRef, THREE.SRGBColorSpace, t?.repeat),
    normalMap: loadTexture(t?.normalMapRef, THREE.NoColorSpace, t?.repeat),
    normalScale: new THREE.Vector2(definition.normalStrength ?? 1, definition.normalStrength ?? 1),
    roughnessMap: loadTexture(t?.roughnessMapRef, THREE.NoColorSpace, t?.repeat),
    metalnessMap: loadTexture(t?.metalnessMapRef, THREE.NoColorSpace, t?.repeat),
    aoMap: loadTexture(t?.aoMapRef, THREE.NoColorSpace, t?.repeat),
  });
  created.name = `custom-material:${definition.id}`;
  customRegistry.set(definition.id, created);
  return created;
}

export function customMaterialRegistrySize(): number { return customRegistry.size; }

// Registre dédié aux teintes de variante de mobilier (Phase 4), indexé par couleur hexadécimale —
// distinct de customRegistry (indexé par materialId d'un vrai MaterialDefinition) : une variante
// de placeholder (voir furniture-catalog.ts, FurnitureAssetVariant.baseColor) n'est pas un
// matériau du catalogue mur/sol, seulement une couleur unie choisie pour ce meuble précis.
const variantRegistry = new Map<string, THREE.Material>();

export function furnitureVariantMaterial(color: string): THREE.Material {
  const existing = variantRegistry.get(color);
  if (existing) return existing;
  const created = new THREE.MeshStandardMaterial({ color, roughness: 0.75, metalness: 0.02 });
  created.name = `furniture-variant:${color}`;
  variantRegistry.set(color, created);
  return created;
}

export function furnitureVariantMaterialRegistrySize(): number { return variantRegistry.size; }

// --- Réglages par surface (étape "FINAL PRODUCT PASS", point 14) ---------------------------------
//
// Couleur libre, rugosité, échelle et rotation du motif appliquées AU-DESSUS d'un matériau du
// catalogue, pour UNE surface. Le matériau partagé du catalogue n'est jamais muté (il sert à toutes
// les autres surfaces) : chaque combinaison réglage+matériau produit un clone, mis en cache par une
// clé stable — deux murs réglés à l'identique partagent donc bien la même instance Three.js.
//
// Les cartes sont clonées quand l'échelle ou la rotation changent : une THREE.Texture porte sa
// propre répétition et son propre centre de rotation, la partager reviendrait à appliquer le
// réglage d'un mur à tous les autres — exactement la fuite corrigée plus haut dans loadTexture.
const overrideCache = new Map<string, THREE.Material>();

function overrideKey(materialId: string, override: SurfaceMaterialOverride): string {
  return `${materialId}|${override.color ?? ""}|${override.roughness ?? ""}|${override.scale ?? ""}|${override.rotationDegrees ?? ""}`;
}

export function hasSurfaceOverride(override: SurfaceMaterialOverride | undefined): override is SurfaceMaterialOverride {
  return Boolean(override && (override.color !== undefined || override.roughness !== undefined || override.scale !== undefined || override.rotationDegrees !== undefined));
}

/** Matériau du catalogue + réglages de CETTE surface. Sans réglage, renvoie le matériau partagé
 *  inchangé — aucun clone inutile, aucun changement de rendu pour une scène qui n'en utilise pas. */
export function surfaceMaterial(definition: MaterialDefinition, override?: SurfaceMaterialOverride): THREE.Material {
  const base = customMaterial(definition);
  if (!hasSurfaceOverride(override)) return base;
  const key = overrideKey(definition.id, override);
  const existing = overrideCache.get(key);
  if (existing) return existing;

  const clone = (base as THREE.MeshStandardMaterial).clone();
  // La couleur reste un MULTIPLICATEUR sur la carte : sur une matière texturée recolorable (le
  // zellige et sa glaçure), elle teinte le relief ; sur une peinture unie, elle EST la couleur.
  if (override.color) clone.color = new THREE.Color(override.color);
  if (override.roughness !== undefined) clone.roughness = override.roughness;

  const scale = override.scale;
  const rotation = override.rotationDegrees;
  if (scale !== undefined || rotation !== undefined) {
    for (const slot of ["map", "normalMap", "roughnessMap", "metalnessMap", "aoMap"] as const) {
      const texture = clone[slot];
      if (!texture) continue;
      const copy = texture.clone();
      copy.needsUpdate = true;
      if (scale !== undefined) copy.repeat.set(texture.repeat.x * scale, texture.repeat.y * scale);
      if (rotation !== undefined) { copy.center.set(0.5, 0.5); copy.rotation = (rotation * Math.PI) / 180; }
      clone[slot] = copy;
    }
  }
  clone.name = `surface-material:${key}`;
  overrideCache.set(key, clone);
  return clone;
}

export function surfaceMaterialCacheSize(): number { return overrideCache.size; }
