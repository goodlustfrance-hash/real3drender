"use client";
import { Component, useEffect, useMemo, type ReactNode } from "react";
import { Mesh, MeshStandardMaterial } from "three";
import { useGLTF } from "@react-three/drei";
import { furnitureMaterialKind, furnitureVariantMaterial, sceneMaterial } from "@/components/3d/materials";
import type { FurnitureNominalDimensions } from "@/lib/3d/types";

/** Gabarit de repli lorsque l'asset ne fournit pas de dimensions : ce cube est une ancre de
 *  sélection explicitement identifiée, jamais une représentation du meuble réel. */
export const ANCHOR_SIZE = 0.3;

// tintColor (Phase 4 — Asset & Material Foundation) : couleur réelle de la variante sélectionnée
// (voir furniture-catalog.ts, FurnitureAssetVariant.baseColor) — la sélection reste toujours
// prioritaire sur la teinte, exactement comme pour un mur/sol personnalisé (voir WallMesh.tsx/
// RoomSurface.tsx). N'a d'effet que sur le placeholder : un modèle GLTF réel garde ses propres
// matériaux tant qu'aucune substitution par-mesh n'est câblée (voir le rapport d'étape).
export function PlaceholderModel({ dimensions, isSelected, tintColor }: { dimensions?: FurnitureNominalDimensions; isSelected: boolean; tintColor?: string }) {
  const width = dimensions ? dimensions.width : ANCHOR_SIZE;
  const depth = dimensions ? dimensions.depth : ANCHOR_SIZE;
  const height = dimensions ? dimensions.height : ANCHOR_SIZE;
  const material = isSelected ? sceneMaterial(furnitureMaterialKind(true, true)) : tintColor ? furnitureVariantMaterial(tintColor) : sceneMaterial(furnitureMaterialKind(false, true));
  return <mesh position={[0, height / 2, 0]} material={material}><boxGeometry args={[width, height, depth]} /></mesh>;
}

/** Chargement GLTF/GLB strictement côté client via Drei : ce composant n'est monté que sous
 *  le Canvas, jamais rendu côté serveur. Le clone est mémoïsé — sans cela chaque render
 *  dupliquerait tout le graphe du modèle. La transformation (position, rotation, échelle) est
 *  portée par le groupe parent, identique au chemin placeholder. */
export function GltfModel({ url, cabinetColor }: { url: string; cabinetColor?: string }) {
  const { scene } = useGLTF(url);
  const model = useMemo(() => {
    const instance = scene.clone(true);
    instance.traverse(node => { if (node instanceof Mesh) { node.castShadow = true; node.receiveShadow = true;
      if (cabinetColor) {
        const recolor = (material: import("three").Material) => {
          if (!(material instanceof MeshStandardMaterial) || material.name !== "#c8d0c5") return material;
          const copy = material.clone(); copy.color.set(cabinetColor); return copy;
        };
        node.material = Array.isArray(node.material) ? node.material.map(recolor) : recolor(node.material);
      } } });
    return instance;
  }, [scene, cabinetColor]);
  useEffect(() => () => {
    if (cabinetColor) model.traverse(node => {
      if (node instanceof Mesh) for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
        if (material.name === "#c8d0c5") material.dispose();
      }
    });
  }, [model, cabinetColor]);
  return <primitive object={model} />;
}

interface ModelErrorBoundaryProps { fallback: ReactNode; children: ReactNode; onError?: (error: Error) => void }

export class ModelErrorBoundary extends Component<ModelErrorBoundaryProps, { failed: boolean }> {
  constructor(props: ModelErrorBoundaryProps) { super(props); this.state = { failed: false }; }
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error) { this.props.onError?.(error); }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}
