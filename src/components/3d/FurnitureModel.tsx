"use client";
import { Component, useEffect, useMemo, type ReactNode } from "react";
import { MeshStandardMaterial } from "three";
import { findMaterialDefinition } from "@/lib/3d/material-catalog";
import { cloneFurnitureWithFinish } from "@/lib/3d/furniture-finish-model";
import { useGLTF } from "@react-three/drei";
import { furnitureMaterialKind, furnitureVariantMaterial, sceneMaterial, surfaceMaterial } from "@/components/3d/materials";
import type { FurnitureNominalDimensions, FurnitureFinish } from "@/lib/3d/types";

/** Gabarit de repli lorsque l'asset ne fournit pas de dimensions : ce cube est une ancre de
 *  sélection explicitement identifiée, jamais une représentation du meuble réel. */
export const ANCHOR_SIZE = 0.3;

// tintColor (Phase 4 — Asset & Material Foundation) : couleur réelle de la variante sélectionnée
// (voir furniture-catalog.ts, FurnitureAssetVariant.baseColor) — la sélection reste toujours
// prioritaire seulement en l’absence de finition personnalisée. Les finitions restent visibles
// pendant la sélection pour permettre de juger la couleur avant le rendu.
export function PlaceholderModel({ dimensions, isSelected, tintColor, finish }: { finish?: FurnitureFinish; dimensions?: FurnitureNominalDimensions; isSelected: boolean; tintColor?: string }) {
  const width = dimensions ? dimensions.width : ANCHOR_SIZE;
  const depth = dimensions ? dimensions.depth : ANCHOR_SIZE;
  const height = dimensions ? dimensions.height : ANCHOR_SIZE;
  const definition=finish?.materialId?findMaterialDefinition(finish.materialId):undefined;
  const override=useMemo(()=>finish&&!definition?new MeshStandardMaterial({color:finish.color??tintColor??"#b9a689",roughness:finish.roughness??.75}):null,[finish,definition,tintColor]);
  useEffect(()=>()=>{override?.dispose();},[override]);
  const material = definition ? surfaceMaterial(definition,finish) : override ?? (isSelected ? sceneMaterial(furnitureMaterialKind(true, true)) : tintColor ? furnitureVariantMaterial(tintColor) : sceneMaterial(furnitureMaterialKind(false, true)));

  return <mesh position={[0, height / 2, 0]} material={material}><boxGeometry args={[width, height, depth]} /></mesh>;
}

/** Chargement GLTF/GLB strictement côté client via Drei : ce composant n'est monté que sous
 *  le Canvas, jamais rendu côté serveur. Le clone est mémoïsé — sans cela chaque render
 *  dupliquerait tout le graphe du modèle. La transformation (position, rotation, échelle) est
 *  portée par le groupe parent, identique au chemin placeholder. */
export function GltfModel({ url, cabinetColor, finish }: { url: string; cabinetColor?: string; finish?: FurnitureFinish }) {
  const { scene } = useGLTF(url);
  const instance = useMemo(() => {
    const definition=finish?.materialId?findMaterialDefinition(finish.materialId):undefined;
    return cloneFurnitureWithFinish(scene,finish,definition?surfaceMaterial(definition,finish):undefined,cabinetColor);
  }, [scene, cabinetColor, finish]);
  useEffect(() => () => instance.dispose(), [instance]);
  return <primitive object={instance.model} dispose={null} />;
}

interface ModelErrorBoundaryProps { fallback: ReactNode; children: ReactNode; onError?: (error: Error) => void }

export class ModelErrorBoundary extends Component<ModelErrorBoundaryProps, { failed: boolean }> {
  constructor(props: ModelErrorBoundaryProps) { super(props); this.state = { failed: false }; }
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error) { this.props.onError?.(error); }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}
