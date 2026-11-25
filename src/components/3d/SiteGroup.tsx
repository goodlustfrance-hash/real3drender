"use client";
import { sitePlatformPieces } from "@/lib/3d/site-surface-cutouts";
import { Suspense, memo, useMemo, type ReactNode } from "react";
import * as THREE from "three";
import type { ThreeEvent } from "@react-three/fiber";
import { toMeters } from "@/lib/3d/coordinates";
import { sceneMaterial, surfaceMaterial } from "@/components/3d/materials";
import { seasonalGrassMaterial } from "@/lib/3d/season-material";
import { findMaterialDefinition, isGrassMaterial } from "@/lib/3d/material-catalog";
import type { SurfaceKind } from "@/lib/3d/scene-surfaces";
import { GltfModel, ModelErrorBoundary } from "@/components/3d/FurnitureModel";
import { PalmGrove } from "@/components/3d/PalmGrove";
import { planSiteVegetation, type SiteVegetationPlacement } from "@/lib/3d/site-vegetation";
import type { Coordinate, PlanUnit, SiteBoundaryWall, SitePlan } from "@/types";
import type { BoundaryOverride, SceneSelection, SeasonPreset, SurfaceMaterialOverride } from "@/lib/3d/types";

// L'AMÉNAGEMENT EXTÉRIEUR LU SUR LE PLAN DE MASSE (ticket « PLAN DE MASSE / AMÉNAGEMENT »).
//
// Tout ce qui est dessiné ici a été MESURÉ sur la page et recalé sur les murs du rez-de-chaussée
// (voir pdf-site-plan.ts). Rien n'est décoratif : chaque contour est celui du dessin, à l'échelle
// retrouvée sur ses cotes imprimées.
//
// Ce groupe vit HORS des niveaux, comme le toit et les objets extérieurs : le jardin ne disparaît
// pas quand on monte à l'étage. Il n'est pas sélectionnable — il n'y a rien à y éditer tant que le
// dossier reste la source de vérité, et le rendre cliquable laisserait croire le contraire.
//
// VÉGÉTATION (ticket « REMPLACER LES BOULES VERTES PAR DE LA VRAIE VÉGÉTATION 3D ») : les massifs
// sont garnis de modèles glTF RÉELS de la bibliothèque commune, chargés par le même GltfModel que
// le mobilier et les objets extérieurs posés à la main — aucun second moteur de végétation n'est
// introduit ici. Quel modèle, tourné comment, à quelle taille : tout est décidé dans
// site-vegetation.ts, de façon déterministe et sans jamais toucher aux coordonnées du dossier.
// Les sphères vertes d'origine ne subsistent que sous `debug`, pour contrôler les positions
// extraites (point 8), et en repli si un modèle refuse de se charger — une plante schématique vaut
// mieux qu'une plante disparue.
//
// LES ARBRES, EUX, SONT CONSTRUITS (ticket « PALMIERS PREMIUM »). Ils sont posés par PalmGrove, en
// instances partagées et à niveau de détail variable. Aucun modèle n'est téléchargé pour eux, et le
// repli schématique n'a plus lieu d'être : une géométrie construite ne peut pas échouer à charger.

/** Épaisseur visible d'une dalle extérieure. Ce n'est PAS une mesure du dossier : le plan de masse
 *  donne une altitude de surface, jamais une épaisseur. On dessine donc la plus fine qui reste
 *  perceptible, plutôt que d'inventer un chiffre qui aurait l'air d'en être un. */
const SLAB_M = 0.06;
/** Profondeur d'affichage d'un bassin dont le dessin ne cote AUCUNE profondeur. Marquée comme telle
 *  dans le modèle (`depthStatus: "undocumented"`) : la 3D montre un bassin, le dossier ne dit pas
 *  lequel. */
const FALLBACK_POOL_DEPTH_M = 1.2;
const POOL_WALL_M = 0.15;
/** Le terrain est descendu de 5 mm sous son altitude documentaire. Ce n'est PAS une altitude : la
 *  plage de piscine et le stationnement sont posés exactement au niveau du sol naturel, et deux
 *  faces rigoureusement coplanaires scintillent (z-fighting). 5 mm sont invisibles à l'écran et
 *  très en dessous de la précision du dossier, qui cote au centimètre. */
const GROUND_CLEARANCE_M = 0.005;
/** Épaisseur minimale de la masse de terre. Elle est augmentée si un bassin descend plus bas :
 *  une piscine doit être CREUSÉE dans le terrain, pas traverser une dalle de sol. */
const GROUND_MIN_THICKNESS_M = 0.8;
/** Épaisseur de la plateforme bâtie. Elle plonge sous le terrain naturel pour qu'aucun jour ne
 *  subsiste entre la villa et son sol. */
const PLATFORM_THICKNESS_M = 0.6;
/** Le mur de clôture est ENFONCÉ de 5 cm dans le terrain : aucune face n'est alors coplanaire avec
 *  le sol, et le mur ne peut pas flotter au-dessus. */
const BOUNDARY_EMBED_M = 0.05;

const SURFACE_COLOURS: Record<string, string> = {
  terrace: "#b08a5e",
  ground: "#8f8a6d",
  pool_deck: "#cfc4b0",
  path: "#c2bcae",
  steps: "#bdb3a2",
  parking: "#9a9a97",
  lawn: "#7c9a63",
  other: "#b6b1a6",
};
const SITE_KIND: Record<string, SurfaceKind> = { terrace: "terrace", pool_deck: "pool_deck", path: "path", steps: "path", parking: "path", lawn: "lawn", other: "other" };
/** Le revêtement naturel d'une surface quand rien n'est choisi : un jardin est en gazon. */
const DEFAULT_MATERIAL: Partial<Record<string, string>> = { lawn: "outdoor-grass-natural" };
interface SurfaceHandlers { season?: SeasonPreset | null; selection?: SceneSelection | null; onSelect?: (selection: SceneSelection) => void; surfaceMaterials?: Record<string, string>; materialOverrides?: Record<string, SurfaceMaterialOverride> }

const material = (colour: string, roughness = 0.9) => new THREE.MeshStandardMaterial({ color: colour, roughness });
const cache = new Map<string, THREE.Material>();
const cached = (key: string, make: () => THREE.Material) => {
  const found = cache.get(key);
  if (found) return found;
  const created = make();
  cache.set(key, created);
  return created;
};

/** Un contour du plan devient une forme Three : X monde = X plan, Z monde = Y plan. La forme est
 *  construite dans le plan XY de Three puis couchée à plat, ce qui est la seule façon d'extruder un
 *  polygone quelconque — un `boxGeometry` ne saurait pas représenter une plage percée par son
 *  bassin. */
function shapeOf(polygon: Coordinate[], holes: Coordinate[][] | undefined, unit: PlanUnit): THREE.Shape | null {
  if (polygon.length < 3) return null;
  const shape = new THREE.Shape();
  polygon.forEach((point, index) => {
    const x = toMeters(point.x, unit), y = toMeters(point.y, unit);
    if (index === 0) shape.moveTo(x, y); else shape.lineTo(x, y);
  });
  shape.closePath();
  for (const hole of holes ?? []) {
    if (hole.length < 3) continue;
    const path = new THREE.Path();
    hole.forEach((point, index) => {
      const x = toMeters(point.x, unit), y = toMeters(point.y, unit);
      if (index === 0) path.moveTo(x, y); else path.lineTo(x, y);
    });
    path.closePath();
    shape.holes.push(path);
  }
  return shape;
}

/** La forme est dessinée dans le plan XY de Three, puis couchée par une rotation de +90° autour de
 *  X : (x, y) devient (x, 0, y), soit exactement X = X du plan et Z = Y du plan. L'extrusion part
 *  alors vers le BAS, si bien que la dalle pend sous son altitude — c'est ce qu'on veut : la surface
 *  foulée est à l'altitude imprimée, pas l'épaisseur au-dessus. */
function ExtrudedSurface({ shape, thickness, elevation, colour, name, kind, handlers, defaultMaterialId }: { shape: THREE.Shape; thickness: number; elevation: number; colour: string; name: string; kind?: SurfaceKind; handlers?: SurfaceHandlers; defaultMaterialId?: string }) {
  const geometry = useMemo(() => new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false }), [shape, thickness]);
  // UNE SURFACE SÉLECTIONNABLE (ticket « MATÉRIAUX »). Sans gestionnaire de clic, la surface était
  // transparente au pointeur : cliquer le jardin sélectionnait le mur derrière. Elle porte maintenant
  // son revêtement — choisi par l'utilisateur, sinon celui de sa nature (gazon d'un jardin), sinon sa couleur.
  const selected = !!kind && handlers?.selection?.entityType === "surface" && handlers.selection.entityId === name;
  const materialId = handlers?.surfaceMaterials?.[name] ?? defaultMaterialId;
  const definition = materialId ? findMaterialDefinition(materialId) : undefined;
  const base = definition ? surfaceMaterial(definition, handlers?.materialOverrides?.[name]) : cached(`site:${colour}`, () => material(colour));
  const seasonal = definition && isGrassMaterial(materialId) && handlers?.season?.groundTint ? seasonalGrassMaterial(base, definition.baseColor, handlers.season.groundTint) : base;
  const surface = selected ? sceneMaterial("room-selected") : seasonal;
  const pick = kind && handlers?.onSelect ? (event: ThreeEvent<MouseEvent>) => { event.stopPropagation(); handlers.onSelect!({ entityId: name, entityType: "surface", surfaceKind: kind }); } : undefined;
  return <mesh
    name={name}
    geometry={geometry}
    rotation={[Math.PI / 2, 0, 0]}
    position={[0, elevation, 0]}
    material={surface}
    receiveShadow
    onClick={pick}
    userData={kind ? { entityId: name, entityType: "surface", surfaceKind: kind } : undefined}
  />;
}

/** Un modèle de la bibliothèque, posé à l'emplacement documentaire. La transformation est portée
 *  par le groupe parent (comme pour le mobilier), et l'échelle par un groupe INTERNE : le repli
 *  schématique garde ainsi sa taille réelle même quand le modèle, lui, doit être agrandi. */
function VegetationAsset({ placement, unit, fallback }: { placement: SiteVegetationPlacement; unit: PlanUnit; fallback: ReactNode }) {
  return <group
    name={placement.id}
    position={[toMeters(placement.position.x, unit), placement.elevationZ, toMeters(placement.position.y, unit)]}
    rotation={[0, placement.rotationY, 0]}
    userData={{ entityType: "site-vegetation", zoneId: placement.zoneId, assetId: placement.assetId, note: placement.note }}
  >
    {/* Même chaîne que le mobilier : frontière d'erreur + Suspense. Pendant le chargement, RIEN
        n'est dessiné — une silhouette d'attente serait exactement la boule verte que ce ticket
        supprime. */}
    <ModelErrorBoundary fallback={fallback}>
      <Suspense fallback={null}>
        <group scale={placement.scale}><GltfModel url={placement.modelRef} /></group>
      </Suspense>
    </ModelErrorBoundary>
  </group>;
}

/** Repère de contrôle : le tronc + la couronne schématiques d'avant la végétation 3D, à l'envergure
 *  DESSINÉE. Il n'apparaît qu'en mode debug, pour vérifier d'un coup d'œil que les onze positions
 *  extraites n'ont pas bougé — jamais dans l'expérience normale. */
function SchematicTree({ radius }: { radius: number }) {
  return <>
    <mesh position={[0, radius * 0.45, 0]} material={cached("site:trunk", () => material("#6b563c", 0.95))}>
      <cylinderGeometry args={[radius * 0.07, radius * 0.09, radius * 0.9, 8]} />
    </mesh>
    <mesh position={[0, radius * 1.05, 0]} material={cached("site:canopy", () => material("#4f7a3f", 0.95))}>
      <sphereGeometry args={[radius, 14, 10]} />
    </mesh>
  </>;
}

/** LE TERRAIN (ticket « TERRAIN / PARCELLE RÉELLE »). Une MASSE, pas une nappe : elle descend plus
 *  bas que le fond du bassin, si bien que la piscine y est réellement creusée — le trou du bassin
 *  est percé dans la matière, et c'est de la terre qu'on voit sur ses quatre côtés. Tout le reste
 *  du site repose dessus : plages, terrasses, stationnement, plantations et villa. */
function SiteGround({ parcel, pools, surfaces, unit, handlers }: { parcel: NonNullable<SitePlan["parcel"]>; pools: SitePlan["pools"]; surfaces:SitePlan["surfaces"]; unit: PlanUnit; handlers: SurfaceHandlers }) {
  const shape = useMemo(() => shapeOf(parcel.polygon, parcel.holes, unit), [parcel, unit]);
  const platforms = useMemo(() => parcel.platform ? sitePlatformPieces(parcel.platform.polygon, [...pools.map(p=>p.polygon),...surfaces.filter(s=>s.confidence>=.8&&s.elevationZ<parcel.platform!.elevationZ&&(!s.holes?.length||s.holes.every(hole=>pools.some(pool=>JSON.stringify(pool.polygon)===JSON.stringify(hole))))).map(s=>s.polygon)]).map(p=>shapeOf(p,undefined,unit)).filter((s):s is THREE.Shape=>!!s) : [], [parcel, pools, surfaces, unit]);
  // La masse doit envelopper le point le plus bas du site : sous le fond de la piscine, jamais au-
  // dessus, sinon le bassin ressortirait sous le terrain.
  const deepest = pools.reduce((lowest, pool) => Math.min(lowest, pool.waterElevationZ - POOL_WALL_M - (pool.depth ?? FALLBACK_POOL_DEPTH_M)), parcel.elevationZ);
  const thickness = Math.max(GROUND_MIN_THICKNESS_M, parcel.elevationZ - deepest + 0.6);
  if (!shape) return null;
  return <group name="site-ground" userData={{ entityType: "site-ground", areaM2: parcel.areaM2, page: parcel.page }}>
    <ExtrudedSurface name="site-ground-parcel" shape={shape} thickness={thickness} elevation={parcel.elevationZ - GROUND_CLEARANCE_M} colour={SURFACE_COLOURS.ground} kind="ground" handlers={handlers} />
    {/* L'« espace bâti » : la page cote la villa au-dessus du terrain (+20 cm sur cette planche).
        Sans cette plateforme, le bâtiment resterait suspendu de la hauteur de cette cote. */}
    {parcel.platform && platforms.map((shape,index)=><ExtrudedSurface key={index} name={`site-ground-platform-${index}`} shape={shape} thickness={PLATFORM_THICKNESS_M} elevation={parcel.platform!.elevationZ - GROUND_CLEARANCE_M} colour={SURFACE_COLOURS.ground} kind="ground" handlers={handlers} />)}
  </group>;
}

/** LE MUR DE CLÔTURE (ticket « MUR DE CLÔTURE + PORTAIL / PORTILLON RÉELS »). On ne dessine QUE les
 *  tronçons réellement tracés sur la planche : les interruptions restent des vides, jamais un
 *  panneau plein. Chaque vide porte tout de même un repère effleuré, sinon il serait impossible de
 *  le sélectionner pour en renseigner la nature — mais c'est un VOILE, pas un vantail. */
function BoundaryWallGroup({ boundary, unit, override, selection, onSelect }: {
  boundary: SiteBoundaryWall; unit: PlanUnit; override: BoundaryOverride | undefined;
  selection: SceneSelection | null; onSelect: (selection: SceneSelection) => void;
}) {
  // La hauteur affichée : celle que l'utilisateur a renseignée, sinon celle du dossier, sinon
  // l'aperçu PROVISOIRE. Le Studio dit laquelle des trois est à l'écran (voir l'inspecteur).
  const height = override?.heightM ?? boundary.height ?? boundary.previewHeight;
  const base = boundary.elevationZ - BOUNDARY_EMBED_M;
  const total = height + BOUNDARY_EMBED_M;
  const selected = selection?.entityType === "boundary";
  const bar = (start: Coordinate, end: Coordinate) => {
    const x0 = toMeters(start.x, unit), z0 = toMeters(start.y, unit);
    const x1 = toMeters(end.x, unit), z1 = toMeters(end.y, unit);
    return { length: Math.hypot(x1 - x0, z1 - z0), cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, angle: -Math.atan2(z1 - z0, x1 - x0) };
  };
  return <group name="site-boundary" userData={{ entityType: "boundary", page: boundary.page }}>
    {boundary.runs.map((run, index) => {
      const { length, cx, cz, angle } = bar(run.start, run.end);
      if (!(length > 0.01)) return null;
      return <mesh
        key={`run-${index}`}
        name={`site-boundary-run-${index}`}
        position={[cx, base + total / 2, cz]}
        rotation={[0, angle, 0]}
        material={selected ? sceneMaterial("furniture-selected") : cached("site:boundary", () => material("#c9c2b2", 0.92))}
        userData={{ entityId: "site-boundary", entityType: "boundary" }}
        onClick={(event: ThreeEvent<MouseEvent>) => { event.stopPropagation(); onSelect({ entityId: "site-boundary", entityType: "boundary" }); }}
        castShadow
      >
        <boxGeometry args={[length, total, boundary.thickness]} />
      </mesh>;
    })}
    {boundary.openings.map((opening) => {
      const { length, cx, cz, angle } = bar(opening.start, opening.end);
      if (!(length > 0.01)) return null;
      const active = selection?.entityType === "boundary-opening" && selection.entityId === opening.id;
      return <mesh
        key={opening.id}
        name={opening.id}
        position={[cx, boundary.elevationZ + height / 2, cz]}
        rotation={[0, angle, 0]}
        material={active ? sceneMaterial("opening-selected") : cached("site:boundary-gap", () => new THREE.MeshStandardMaterial({ color: "#7f9bb0", transparent: true, opacity: 0.08, depthWrite: false }))}
        userData={{ entityId: opening.id, entityType: "boundary-opening" }}
        onClick={(event: ThreeEvent<MouseEvent>) => { event.stopPropagation(); onSelect({ entityId: opening.id, entityType: "boundary-opening" }); }}
      >
        <boxGeometry args={[length, height, boundary.thickness * 0.25]} />
      </mesh>;
    })}
  </group>;
}

function SiteGroupComponent({ site, unit, debug = false, boundaryOverride, selection, onSelect, surfaceMaterials, materialOverrides, season }: { season?: SeasonPreset | null; site: SitePlan; unit: PlanUnit; debug?: boolean; boundaryOverride?: BoundaryOverride; selection?: SceneSelection | null; onSelect?: (selection: SceneSelection) => void; surfaceMaterials?: Record<string, string>; materialOverrides?: Record<string, SurfaceMaterialOverride> }) {
  // Positions, envergures et contours viennent du dossier ; ce calcul ne décide que de l'habillage.
  const vegetation = useMemo(() => planSiteVegetation(site, unit), [site, unit]);
  const handlers: SurfaceHandlers = { selection, onSelect, surfaceMaterials, materialOverrides, season };
  return <group name="site-plan" userData={{ entityType: "site", documentId: site.documentId, page: site.page }}>
    {/* LE SUPPORT COMMUN, dessiné en premier : tout ce qui suit repose dessus. */}
    {site.parcel && <SiteGround parcel={site.parcel} pools={site.pools} surfaces={site.surfaces} unit={unit} handlers={handlers} />}
    {site.boundary && boundaryOverride?.hidden !== true && onSelect
      && <BoundaryWallGroup boundary={site.boundary} unit={unit} override={boundaryOverride} selection={selection ?? null} onSelect={onSelect} />}
    {/* Sols extérieurs : terrasses, plages, cheminements, stationnement. Des DALLES, jamais des
        murs — le ticket l'interdit explicitement, et un contour extrudé de 6 cm ne peut pas être
        confondu avec de la maçonnerie. */}
    {site.surfaces.map((surface) => {
      const shape = shapeOf(surface.polygon, surface.holes, unit);
      if (!shape) return null;
      return <ExtrudedSurface
        key={surface.id}
        name={surface.id}
        shape={shape}
        thickness={SLAB_M}
        elevation={surface.elevationZ}
        colour={SURFACE_COLOURS[surface.kind] ?? SURFACE_COLOURS.other}
        kind={SITE_KIND[surface.kind] ?? "other"}
        handlers={handlers}
        defaultMaterialId={DEFAULT_MATERIAL[surface.kind]}
      />;
    })}

    {/* La piscine est CREUSÉE : l'eau descend sous le sol depuis juste sous la margelle. Sa
        profondeur vient des cotes « -30cm … -160cm » écrites dans le bassin quand elles y sont. */}
    {site.pools.map((pool) => {
      const shape = shapeOf(pool.polygon, undefined, unit);
      if (!shape) return null;
      const depth = pool.depth ?? FALLBACK_POOL_DEPTH_M;
      return <group key={pool.id} name={pool.id} userData={{ entityId: pool.id, entityType: "surface", surfaceKind: "pool", depthStatus: pool.depthStatus }}>
        <SunkBasin shape={shape} depth={depth} elevation={pool.waterElevationZ} selected={selection?.entityType === "surface" && selection.entityId === pool.id} onSelect={onSelect ? () => onSelect({ entityId: pool.id, entityType: "surface", surfaceKind: "pool" }) : undefined} />
      </group>;
    })}

    {/* Massifs : le CONTOUR RÉEL de la zone reste dessiné, en terre végétale, sous les plantes —
        c'est lui qui porte l'information du dossier. Il n'est plus le rectangle vert qui tenait
        lieu de plantation. */}
    {site.landscape.filter((zone) => zone.kind === "planting").map((zone) => {
      const shape = shapeOf(zone.polygon, undefined, unit);
      return shape ? <ExtrudedSurface key={zone.id} name={zone.id} shape={shape} thickness={0.04} elevation={vegetation.groundElevationZ} colour="#5c5340" /> : null;
    })}

    {/* Les palmiers : une géométrie construite, partagée entre les onze sujets. */}
    <PalmGrove palms={vegetation.trees} unit={unit} />
    {/* Garniture des massifs : les modèles réels de la bibliothèque. */}
    {vegetation.understory.map((placement) => (
      <VegetationAsset key={placement.id} placement={placement} unit={unit} fallback={null} />
    ))}

    {/* MODE DEBUG (point 8) : les repères sphériques d'origine, aux positions extraites, pour
        vérifier d'un coup d'œil que rien n'a bougé. Jamais dans l'expérience normale. */}
    {debug && site.landscape.filter((zone) => zone.kind === "tree").map((zone) => (
      <group key={`${zone.id}-debug`} name={`${zone.id}-debug`} position={[toMeters(zone.position.x, unit), vegetation.groundElevationZ, toMeters(zone.position.y, unit)]} userData={{ entityType: "site-tree-marker" }}>
        <SchematicTree radius={Math.max(0.6, toMeters(zone.spread, unit) / 2)} />
      </group>
    ))}
  </group>;
}

/** L'EAU, et rien d'autre. Une piscine est CREUSÉE : le volume d'eau descend sous le sol depuis
 *  juste sous la margelle, et c'est la plage percée par le bassin (voir `holes`) qui forme le bord.
 *  Poser en plus une cuve pleine remplirait le trou et masquerait l'eau — le bassin paraîtrait
 *  bouché. Même parti pris que pour les piscines posées à la main (voir ExteriorMesh). */
function SunkBasin({ shape, depth, elevation, selected = false, onSelect }: { shape: THREE.Shape; depth: number; elevation: number; selected?: boolean; onSelect?: () => void }) {
  const water = useMemo(() => new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false }), [shape, depth]);
  return <mesh
    geometry={water}
    rotation={[Math.PI / 2, 0, 0]}
    position={[0, elevation - POOL_WALL_M, 0]}
    material={selected ? sceneMaterial("room-selected") : cached("site:water", () => new THREE.MeshStandardMaterial({ color: "#2f7f92", roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.9 }))}
    onClick={onSelect ? (event: ThreeEvent<MouseEvent>) => { event.stopPropagation(); onSelect(); } : undefined}
  />;
}

export const SiteGroup = memo(SiteGroupComponent);
