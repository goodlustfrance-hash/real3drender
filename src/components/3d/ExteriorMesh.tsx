"use client";
import * as THREE from "three";
import { Suspense, memo, useMemo } from "react";
import type { ThreeEvent } from "@react-three/fiber";
import { toMeters } from "@/lib/3d/coordinates";
import { surfaceMaterial as catalogSurfaceMaterial, sceneMaterial } from "@/components/3d/materials";
import { findMaterialDefinition, isGrassMaterial } from "@/lib/3d/material-catalog";
import { POOL_WATER, vegetationPalette } from "@/lib/3d/exterior-catalog";
import type { ExteriorObject, FurnitureAssetRef, SceneSelection, SeasonPreset , SurfaceMaterialOverride } from "@/lib/3d/types";
import { GltfModel, ModelErrorBoundary } from "@/components/3d/FurnitureModel";
import type { PlanUnit } from "@/types";

// Objets extérieurs (étape "AUTHORING 3D + BIBLIOTHÈQUE PRO", point 2 ; natures étendues à l'étape
// "PASSE CIBLÉE STUDIO 3D", point 2). Toutes les natures sont dessinées PROCÉDURALEMENT à partir de
// primitives (boîte, cylindre, sphère, icosaèdre) — jamais un GLTF d'arbre ou de piscine qui
// n'existe pas dans public/. C'est une représentation de VOLUME, honnête sur ce qu'elle est : elle
// sert à composer une scène et à cadrer un rendu, pas à faire croire à un feuillage photoréaliste.

const materialCache = new Map<string, THREE.Material>();
function solidMaterial(color: string, roughness = 0.85): THREE.Material {
  const key = `${color}:${roughness}`;
  const existing = materialCache.get(key);
  if (existing) return existing;
  const created = new THREE.MeshStandardMaterial({ color, roughness });
  created.name = `exterior:${key}`;
  materialCache.set(key, created);
  return created;
}

// Un gazon TEINTÉ par la saison ne peut pas réutiliser le matériau partagé du catalogue
// (customMaterial est mémoïsé par materialId, une teinte saisonnière y contaminerait toutes les
// scènes ouvertes) : on clone le matériau une seule fois par couple materialId+teinte.
const tintedCache = new Map<string, THREE.Material>();
function tintedMaterial(base: THREE.Material, materialId: string, tint: string): THREE.Material {
  const key = `${materialId}:${tint}`;
  const existing = tintedCache.get(key);
  if (existing) return existing;
  const clone = (base as THREE.MeshStandardMaterial).clone();
  // La teinte de saison est un MULTIPLICATEUR appliqué à la texture de gazon, pas un aplat de
  // remplacement. Correction (étape "FINAL PRODUCT PASS") : appliquée brute, une teinte d'été
  // saturée (#6f9550) multipliait une texture d'herbe déjà verte et sombre — le gazon virait au
  // noir. On garde donc la TEINTE de la saison (sa nuance, ce qui distingue un printemps tendre d'un
  // automne cuivré) mais on remonte sa luminosité pour qu'elle module la texture au lieu de
  // l'éteindre. La saison reste parfaitement lisible, la texture reste visible.
  // Mélange vers le blanc plutôt qu'un réglage HSL : `getHSL`/`setHSL` travaillent dans l'espace
  // colorimétrique de travail (linéaire), une « luminosité 0,82 » n'y correspond donc pas du tout à
  // une teinte claire — la teinte restait sombre et éteignait la texture. Un mélange vers le blanc
  // est sans ambiguïté quel que soit l'espace : la saison ne fait plus que MODULER la texture.
  const seasonal = new THREE.Color(tint).lerp(new THREE.Color("#ffffff"), 0.62);
  clone.color = seasonal;
  clone.name = `exterior-tinted:${key}`;
  tintedCache.set(key, clone);
  return clone;
}

const waterMaterialCache = new Map<string, THREE.Material>();
function waterMaterial(): THREE.Material {
  const existing = waterMaterialCache.get("water");
  if (existing) return existing;
  const created = new THREE.MeshStandardMaterial({ color: POOL_WATER.color, roughness: 0.12, metalness: 0.05, transparent: true, opacity: POOL_WATER.opacity });
  created.name = "exterior:water";
  waterMaterialCache.set("water", created);
  return created;
}

type Size = { width: number; depth: number; height: number };
type Palette = ReturnType<typeof vegetationPalette>;

/** Palmier (étape "FINAL PRODUCT PASS", point 15) : un stipe fin légèrement conique surmonté d'une
 *  couronne de palmes rayonnantes et retombantes. Dessiné procéduralement comme le reste de la
 *  végétation — c'est une SILHOUETTE crédible, jamais un modèle photoréaliste feuille par feuille,
 *  et c'est justement la silhouette qui fait lire « méditerranéen » ou « tropical » dans un cadrage.
 *  Le nombre de palmes suit la taille de l'objet plutôt qu'une constante : un petit palmier avec
 *  douze palmes ferait une boule. */
function Palm({ size, palette }: { size: Size; palette: Palette }) {
  const spread = Math.max(size.width, size.depth) / 2;
  const trunkHeight = size.height * 0.72;
  const trunkRadius = Math.max(0.06, spread * 0.07);
  const frondCount = Math.max(6, Math.min(11, Math.round(spread * 2.4)));
  const frondLength = Math.max(spread, 0.35);
  const fronds = Array.from({ length: frondCount }, (_, index) => {
    const angle = (index / frondCount) * Math.PI * 2;
    // Les palmes alternent entre deux inclinaisons : une couronne parfaitement régulière ferait
    // mécanique, cette variation suffit à donner une silhouette vivante.
    const tilt = index % 2 === 0 ? 0.42 : 0.66;
    return { angle, tilt, length: frondLength * (index % 3 === 0 ? 0.86 : 1) };
  });
  return <>
    <mesh position={[0, trunkHeight / 2, 0]} material={solidMaterial(palette.trunk, 0.95)}>
      <cylinderGeometry args={[trunkRadius * 0.78, trunkRadius * 1.25, trunkHeight, 9]} />
    </mesh>
    <mesh position={[0, trunkHeight + 0.04, 0]} material={solidMaterial(palette.foliage, 0.9)}>
      <sphereGeometry args={[trunkRadius * 1.7, 8, 6]} />
    </mesh>
    {fronds.map((frond, index) => (
      <mesh
        key={index}
        position={[Math.cos(frond.angle) * frond.length * 0.42, trunkHeight + (size.height - trunkHeight) * 0.42 - frond.tilt * 0.25, Math.sin(frond.angle) * frond.length * 0.42]}
        rotation={[0, -frond.angle, frond.tilt]}
        scale={[frond.length, Math.max(0.05, frond.length * 0.09), Math.max(0.09, frond.length * 0.24)]}
        material={solidMaterial(palette.foliage, 0.88)}
      >
        <sphereGeometry args={[0.5, 7, 5]} />
      </mesh>
    ))}
  </>;
}

/** Graminée : quelques lames verticales légèrement inclinées et tournées, plutôt qu'une sphère —
 *  c'est la verticalité qui rend une graminée reconnaissable. */
function GrassTuft({ size, palette }: { size: Size; palette: Palette }) {
  const spread = Math.max(size.width, size.depth) / 2;
  const blades = Array.from({ length: 7 }, (_, index) => ({
    angle: (index / 7) * Math.PI * 2,
    lean: 0.12 + (index % 3) * 0.09,
    height: size.height * (0.72 + (index % 4) * 0.09),
  }));
  return <>{blades.map((blade, index) => (
    <mesh
      key={index}
      position={[Math.cos(blade.angle) * spread * 0.32, blade.height / 2, Math.sin(blade.angle) * spread * 0.32]}
      rotation={[blade.lean * Math.sin(blade.angle), blade.angle, blade.lean * Math.cos(blade.angle)]}
      material={solidMaterial(palette.plant, 0.94)}
    >
      <boxGeometry args={[Math.max(0.03, spread * 0.13), blade.height, Math.max(0.02, spread * 0.05)]} />
    </mesh>
  ))}</>;
}

/** Massif fleuri : une bande basse composée de plusieurs volumes irréguliers, avec quelques touches
 *  de couleur. Un massif régulier ressemblerait à une haie ; c'est l'irrégularité qui le distingue. */
function FlowerBed({ size, palette }: { size: Size; palette: Palette }) {
  const count = Math.max(3, Math.min(12, Math.round(size.width / 0.55)));
  const clumps = Array.from({ length: count }, (_, index) => {
    const t = count === 1 ? 0.5 : index / (count - 1);
    return {
      x: (t - 0.5) * size.width * 0.88,
      z: ((index % 3) - 1) * size.depth * 0.22,
      radius: Math.max(0.12, Math.min(size.depth, size.height * 1.5) * (0.42 + (index % 4) * 0.07)),
      flowering: index % 3 === 0,
    };
  });
  return <>{clumps.map((clump, index) => (
    <mesh key={index} position={[clump.x, size.height * 0.5, clump.z]} scale={[1, Math.max(0.4, size.height / clump.radius / 2), 1]} material={solidMaterial(clump.flowering ? palette.plant : palette.shrub, 0.93)}>
      <sphereGeometry args={[clump.radius, 9, 7]} />
    </mesh>
  ))}</>;
}

/** Mur végétal / façade végétalisée (point 15). Un panneau plaqué composé d'une trame de touffes :
 *  il est AJOUTÉ devant la façade — l'objet a sa propre position, sa propre taille et son propre
 *  gizmo, exactement comme n'importe quel objet extérieur. Le mur qu'il habille n'est jamais
 *  touché : ni sa géométrie, ni ses ouvertures, ni ses dimensions. C'est ce qui permet au rendu de
 *  rester fidèle à l'architecture tout en montrant la végétalisation. */
function GreenWall({ size, palette }: { size: Size; palette: Palette }) {
  const columns = Math.max(2, Math.min(20, Math.round(size.width / 0.42)));
  const rows = Math.max(2, Math.min(16, Math.round(size.height / 0.42)));
  const cellW = size.width / columns;
  const cellH = size.height / rows;
  const radius = Math.max(cellW, cellH) * 0.62;
  const cells: Array<{ x: number; y: number; scale: number; tone: string }> = [];
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const index = row * columns + column;
      cells.push({
        x: (column + 0.5) * cellW - size.width / 2,
        y: (row + 0.5) * cellH,
        // Variation de taille et de teinte : une trame parfaitement régulière ferait grillage.
        scale: 0.82 + ((index * 7) % 5) * 0.07,
        tone: index % 4 === 0 ? palette.shrub : index % 7 === 0 ? palette.plant : palette.foliage,
      });
    }
  }
  return <>
    {/* Support sombre : sans lui, la trame laisse voir le mur entre les touffes. */}
    <mesh position={[0, size.height / 2, 0]} material={solidMaterial("#2f3a2c", 0.96)}>
      <boxGeometry args={[size.width, size.height, Math.max(0.04, size.depth * 0.3)]} />
    </mesh>
    {cells.map((cell, index) => (
      <mesh key={index} position={[cell.x, cell.y, size.depth * 0.28]} scale={[cell.scale, cell.scale, cell.scale * 0.6]} material={solidMaterial(cell.tone, 0.94)}>
        <sphereGeometry args={[radius, 7, 6]} />
      </mesh>
    ))}
  </>;
}

function Vegetation({ kind, size, palette }: { kind: "tree" | "shrub" | "plant"; size: Size; palette: Palette }) {
  const spread = Math.max(size.width, size.depth) / 2;
  if (kind === "tree") {
    const trunkHeight = size.height * 0.42;
    const crownRadius = Math.max(spread, 0.2);
    return <>
      <mesh position={[0, trunkHeight / 2, 0]} material={solidMaterial(palette.trunk, 0.95)}><cylinderGeometry args={[crownRadius * 0.12, crownRadius * 0.17, trunkHeight, 10]} /></mesh>
      <mesh position={[0, trunkHeight + (size.height - trunkHeight) / 2, 0]} material={solidMaterial(palette.foliage, 0.9)}><sphereGeometry args={[crownRadius, 14, 10]} /></mesh>
    </>;
  }
  if (kind === "shrub") {
    return <mesh position={[0, size.height / 2, 0]} scale={[1, size.height / Math.max(spread, 0.05) / 2, 1]} material={solidMaterial(palette.shrub, 0.92)}><sphereGeometry args={[Math.max(spread, 0.1), 12, 9]} /></mesh>;
  }
  const potHeight = size.height * 0.32;
  return <>
    <mesh position={[0, potHeight / 2, 0]} material={solidMaterial(palette.pot, 0.85)}><cylinderGeometry args={[spread * 0.62, spread * 0.5, potHeight, 12]} /></mesh>
    <mesh position={[0, potHeight + (size.height - potHeight) / 2, 0]} material={solidMaterial(palette.plant, 0.9)}><sphereGeometry args={[Math.max(spread, 0.08), 12, 9]} /></mesh>
  </>;
}

/** Pergola : quatre poteaux + un cadre + des lames de couverture espacées. Une structure OUVERTE
 *  (on voit le ciel entre les lames) — c'est ce qui la distingue visuellement d'une simple dalle
 *  surélevée, et c'est ce qu'un architecte attend d'une pergola dans un cadrage extérieur. */
function Pergola({ size, material }: { size: Size; material: THREE.Material }) {
  const post = Math.min(0.14, size.width / 12, size.depth / 12);
  const beam = post * 0.9;
  const halfW = size.width / 2 - post / 2;
  const halfD = size.depth / 2 - post / 2;
  const slatCount = Math.max(3, Math.min(14, Math.round(size.width / 0.45)));
  const slats = Array.from({ length: slatCount }, (_, index) => -size.width / 2 + (size.width * (index + 0.5)) / slatCount);
  return <>
    {[[-halfW, -halfD], [halfW, -halfD], [-halfW, halfD], [halfW, halfD]].map(([x, z]) => (
      <mesh key={`${x}:${z}`} position={[x, size.height / 2, z]} material={material}><boxGeometry args={[post, size.height, post]} /></mesh>
    ))}
    <mesh position={[0, size.height - beam / 2, -halfD]} material={material}><boxGeometry args={[size.width, beam, beam]} /></mesh>
    <mesh position={[0, size.height - beam / 2, halfD]} material={material}><boxGeometry args={[size.width, beam, beam]} /></mesh>
    {slats.map((x) => <mesh key={x} position={[x, size.height + beam / 2, 0]} material={material}><boxGeometry args={[beam * 0.7, beam * 0.7, size.depth]} /></mesh>)}
  </>;
}

function ExteriorMeshComponent({ object, unit, isSelected, season, onSelect, materialOverride, catalog }: { object: ExteriorObject; unit: PlanUnit; isSelected: boolean; season: SeasonPreset | null; onSelect: (selection: SceneSelection) => void; materialOverride?: SurfaceMaterialOverride; catalog?: FurnitureAssetRef[] }) {
  const { kind, dimensions } = object;
  const size = useMemo(() => ({ width: dimensions.width, depth: dimensions.depth, height: dimensions.height }), [dimensions.width, dimensions.depth, dimensions.height]);
  const palette = vegetationPalette(season);
  const definition = object.materialId ? findMaterialDefinition(object.materialId) : undefined;
  const catalogMaterial = definition ? catalogSurfaceMaterial(definition, materialOverride) : solidMaterial("#b7b2a8");
  // Seuls les GAZONS suivent la saison (voir isGrassMaterial) : un dallage ou un gravier ne change
  // pas de couleur entre l'été et l'hiver, le teinter serait une invention visuelle.
  const seasoned = season?.groundTint && definition && isGrassMaterial(object.materialId) ? tintedMaterial(catalogMaterial, definition.id, season.groundTint) : catalogMaterial;
  const surfaceMaterial = isSelected ? sceneMaterial("furniture-selected") : seasoned;

  // Asset RÉEL (ticket « ASSETS IMPORTÉS → STUDIO ») : quand l'objet référence un modèle du
  // catalogue et que ce modèle est réellement résolu, c'est LUI qui est rendu — pas la primitive.
  // Sans résolution (asset retiré du catalogue, catalogue pas encore chargé), on retombe sur le
  // volume procédural : un projet existant continue de s'ouvrir, jamais un trou dans la scène.
  const assetRef = useMemo(() => {
    if (!object.assetId || !catalog) return null;
    const found = catalog.find((item) => item.id === object.assetId);
    return found && found.kind === "gltf" ? found : null;
  }, [object.assetId, catalog]);

  const body = (() => {
    if (assetRef) {
      // Même chaîne de chargement que le mobilier (FurnitureMesh) : Suspense + frontière d'erreur,
      // avec le volume procédural en repli. Un GLB illisible n'a jamais fait tomber la scène côté
      // mobilier, il ne le fera pas davantage ici.
      const fallback = <mesh position={[0, size.height / 2, 0]} material={surfaceMaterial}><boxGeometry args={[size.width, size.height, size.depth]} /></mesh>;
      return <>
        <ModelErrorBoundary fallback={fallback}><Suspense fallback={fallback}><GltfModel url={assetRef.modelRef} /></Suspense></ModelErrorBoundary>
        {isSelected && <mesh position={[0, size.height / 2, 0]} material={sceneMaterial("opening-selected")}><boxGeometry args={[size.width, size.height, size.depth]} /></mesh>}
      </>;
    }
    if (kind === "palm" || kind === "grass-tuft" || kind === "flower-bed" || kind === "green-wall") {
      // Même traitement de sélection que la végétation existante : un cadre translucide plutôt
      // qu'une recolorisation, sinon un palmier sélectionné deviendrait orange.
      const shape = kind === "palm" ? <Palm size={size} palette={palette} />
        : kind === "grass-tuft" ? <GrassTuft size={size} palette={palette} />
        : kind === "flower-bed" ? <FlowerBed size={size} palette={palette} />
        : <GreenWall size={size} palette={palette} />;
      return <>
        {shape}
        {isSelected && <mesh position={[0, size.height / 2, 0]} material={sceneMaterial("opening-selected")}><boxGeometry args={[size.width, size.height, size.depth]} /></mesh>}
      </>;
    }
    if (kind === "tree" || kind === "shrub" || kind === "plant") {
      // La sélection d'une plante ne remplace pas ses couleurs (un arbre orange serait illisible) :
      // elle ajoute une boîte de sélection translucide autour du volume, comme un cadre.
      return <>
        <Vegetation kind={kind} size={size} palette={palette} />
        {isSelected && <mesh position={[0, size.height / 2, 0]} material={sceneMaterial("opening-selected")}><boxGeometry args={[size.width, size.height, size.depth]} /></mesh>}
      </>;
    }
    if (kind === "hedge") {
      // Une haie EST un volume végétal continu : même traitement de sélection qu'une plante (cadre
      // translucide plutôt que recolorisation), sinon une haie sélectionnée deviendrait orange.
      return <>
        <mesh position={[0, size.height / 2, 0]} material={solidMaterial(palette.shrub, 0.93)}><boxGeometry args={[size.width, size.height, size.depth]} /></mesh>
        {isSelected && <mesh position={[0, size.height / 2, 0]} material={sceneMaterial("opening-selected")}><boxGeometry args={[size.width * 1.02, size.height * 1.02, size.depth * 1.02]} /></mesh>}
      </>;
    }
    if (kind === "rock") {
      // Icosaèdre à détail 0 : une forme anguleuse irrégulière une fois mise à l'échelle — le
      // volume minéral le plus crédible qu'une primitive puisse donner sans maillage sculpté.
      return <mesh position={[0, size.height / 2, 0]} scale={[size.width / 2, size.height / 2, size.depth / 2]} rotation={[0.4, 0.7, 0.2]} material={surfaceMaterial}><icosahedronGeometry args={[1, 0]} /></mesh>;
    }
    if (kind === "pot") {
      const spread = Math.max(size.width, size.depth) / 2;
      return <mesh position={[0, size.height / 2, 0]} material={isSelected ? surfaceMaterial : solidMaterial(palette.pot, 0.85)}><cylinderGeometry args={[spread, spread * 0.78, size.height, 14]} /></mesh>;
    }
    if (kind === "pergola") return <Pergola size={size} material={surfaceMaterial} />;
    if (kind === "pool") {
      // Une piscine est CREUSÉE : le bassin descend sous le niveau du sol (y négatif), la surface
      // d'eau reste juste sous le bord — jamais un bloc d'eau posé en surélévation.
      const wallThickness = Math.min(0.15, size.width / 8, size.depth / 8);
      return <>
        <mesh position={[0, -size.height / 2, 0]} material={surfaceMaterial}><boxGeometry args={[size.width, size.height, size.depth]} /></mesh>
        <mesh position={[0, -wallThickness, 0]} material={waterMaterial()}><boxGeometry args={[size.width - wallThickness * 2, size.height * 0.9, size.depth - wallThickness * 2]} /></mesh>
      </>;
    }
    // Terrain, terrasse, allée et mobilier extérieur : une dalle/boîte posée sur le sol.
    return <mesh position={[0, size.height / 2, 0]} material={surfaceMaterial}><boxGeometry args={[size.width, size.height, size.depth]} /></mesh>;
  })();

  return <group
    name={object.entityId}
    position={[toMeters(object.position.x, unit), object.elevationZ, toMeters(object.position.y, unit)]}
    rotation={[0, object.rotationZ, 0]}
    userData={{ entityId: object.entityId, entityType: "exterior" }}
    onClick={(event: ThreeEvent<MouseEvent>) => { event.stopPropagation(); onSelect({ entityId: object.entityId, entityType: "exterior" }); }}
  >{body}</group>;
}

export const ExteriorMesh = memo(ExteriorMeshComponent);
