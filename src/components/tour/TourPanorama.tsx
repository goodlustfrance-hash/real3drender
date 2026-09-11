"use client";
import { Component, useMemo, type ReactNode } from "react";
import { BackSide, SRGBColorSpace } from "three";
import { useTexture } from "@react-three/drei";
import { ProjectPlanScene } from "@/components/3d/ProjectPlanScene";
import type { ProjectPlan } from "@/types";
import type { FurnitureAssetRef, SceneEdits } from "@/lib/3d/types";
import { ALL_LEVELS } from "@/lib/3d/level-visibility";

// --- Source du panorama ------------------------------------------------------------------------
//
// Le lecteur de visite ne sait pas D'OÙ vient l'image qui l'entoure : il demande un panorama pour le
// point courant, et c'est tout. Deux sources implémentent ce contrat, et le reste du système
// (caméra, hotspots, navigation, plein écran, tactile) est rigoureusement identique dans les deux
// cas — c'est ce qui permettra de brancher un panorama photoréaliste généré par IA sans refaire la
// visite :
//
//   - "scene"           : la scène 3D RÉELLE du projet, rendue en direct autour de la caméra. C'est
//                         le même composant que le Studio (ProjectPlanScene) : mêmes niveaux, murs,
//                         ouvertures, toiture, terrasse, matériaux, mobilier, végétation, piscines
//                         et assets (personnels comme communs). Aucun second modèle du bâtiment
//                         n'existe, donc rien à resynchroniser quand le projet change.
//   - "equirectangular" : une texture panoramique 2:1 plaquée à l'intérieur d'une sphère. C'est le
//                         format que produira la génération IA (TourPoint.panoramaUrl) ; le chemin
//                         est déjà en place et fonctionnel, il n'attend qu'une image.
//
// Un panorama pré-calculé est volontairement rendu SANS la scène : il la remplace, il ne s'y
// superpose pas — sinon la géométrie WebGL transparaîtrait par-dessus l'image photoréaliste.

/** Sphère inversée portant un panorama équirectangulaire. Rayon volontairement grand mais fini :
 *  le panorama doit rester derrière tout hotspot placé à distance réelle. */
function EquirectangularPanorama({ url, position }: { url: string; position?: { x: number; y: number; z: number } }) {
  // La conversion colorimétrique est appliquée AU CHARGEMENT (rappel de useTexture) et non pendant
  // le rendu : muter la texture en cours de rendu est un effet de bord interdit.
  const texture = useTexture(url, (loaded) => {
    for (const item of Array.isArray(loaded) ? loaded : [loaded]) item.colorSpace = SRGBColorSpace;
  });
  return <mesh position={position ? [position.x, position.y, position.z] : [0, 0, 0]} rotation={[0, Math.PI / 2, 0]} renderOrder={-1}>
    <sphereGeometry args={[240, 60, 40]} />
    <meshBasicMaterial map={texture} side={BackSide} depthWrite={false} toneMapped={false} />
  </mesh>;
}

export function TourPanorama({ panoramaUrl, position, plan, edits, catalog }: {
  panoramaUrl?: string;
  position?: { x: number; y: number; z: number };
  plan: ProjectPlan;
  edits: SceneEdits;
  catalog: FurnitureAssetRef[];
}) {
  // La visite montre TOUS les niveaux : on regarde depuis l'intérieur d'un bâtiment complet, pas
  // depuis l'étage « en cours d'édition ». Les niveaux que l'auteur a explicitement masqués restent
  // masqués — ProjectPlanScene applique déjà cette règle.
  const noop = useMemo(() => () => {}, []);
  if (panoramaUrl) return <EquirectangularPanorama url={panoramaUrl} position={position} />;
  return <ProjectPlanScene plan={plan} furniture={[]} catalog={catalog} selection={null} activeLevelId={ALL_LEVELS} onSelect={noop} edits={edits} showOpeningMarkers={false} />;
}

/** A missing stored image must not leave a black canvas or crash the whole visit. */
export class PanoramaBoundary extends Component<{ children: ReactNode; onError: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onError(); }
  render() { return this.state.failed ? null : this.props.children; }
}
