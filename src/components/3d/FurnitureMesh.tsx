"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { Suspense, memo } from "react";
import { Html } from "@react-three/drei";
import type { ThreeEvent } from "@react-three/fiber";
import { findAssetVariant, furnitureRenderPlan, furnitureWorldTransform, isFurnitureTransformValid } from "@/lib/3d/furniture";
import { GltfModel, ModelErrorBoundary, PlaceholderModel } from "@/components/3d/FurnitureModel";
import type { FurnitureFinish, FurnitureAssetRef, FurniturePlacement, SceneSelection } from "@/lib/3d/types";
import type { PlanUnit } from "@/types";

// variantId (Phase 4 — Asset & Material Foundation) : override résolu par le parent (SceneEdits.
// furnitureVariants, voir ProjectPlanScene.tsx/LevelGroup.tsx), sinon la variante d'origine du
// placement — jamais lu directement depuis `placement.variant` ici pour ne dépendre que d'une
// seule source de vérité déjà résolue en amont.
// `showMarkers` (étape "FINAL PRODUCT PASS") : l'étiquette portant le nom du meuble était affichée
// EN PERMANENCE au-dessus de chaque objet. Dans un séjour meublé, une dizaine d'étiquettes
// recouvraient entièrement la scène et masquaient précisément ce qu'on venait aménager. Elles
// restent utiles pour retrouver et sélectionner un meuble : elles apparaissent donc quand
// l'utilisateur travaille réellement dessus — outil Mobilier ouvert, repère « Cotes » actif, ou
// meuble sélectionné. Le clic sur le meuble lui-même le sélectionne toujours, dans tous les cas.
/** L'étiquette de l'objet SÉLECTIONNÉ est posée sur son centre : elle ne doit pas recevoir l'appui qui
 *  sert à le saisir (au doigt, c'est elle qui prenait le geste). */
const SELECTED_MARKER_STYLE = { pointerEvents: "none" } as const;

function FurnitureMeshComponent({ placement, catalog, unit, isSelected, onSelect, variantId, finish, showMarkers = false }: { placement: FurniturePlacement; catalog: FurnitureAssetRef[]; unit: PlanUnit; isSelected: boolean; onSelect: (selection: SceneSelection) => void; variantId?: string; finish?: FurnitureFinish; showMarkers?: boolean }) {
  const ui = useTranslations();

  const userData = { entityId: placement.entityId, entityType: "furniture", levelId: placement.levelId };
  if (!isFurnitureTransformValid(placement.transform)) return <group userData={userData}><Html center><span className="scene-warning">{ui("Transformation de mobilier invalide")}</span></Html></group>;
  const plan = furnitureRenderPlan(catalog, placement);
  const world = furnitureWorldTransform(placement, unit);
  const select = () => onSelect({ entityId: placement.entityId, entityType: "furniture", levelId: placement.levelId });
  const effectiveVariantId = variantId ?? placement.variant;
  const tintColor = plan.mode !== "missing" ? findAssetVariant(plan.asset, effectiveVariantId)?.baseColor : undefined;
  const fallback = <PlaceholderModel dimensions={plan.mode === "gltf" ? plan.fallbackDimensions : plan.mode === "placeholder" ? plan.dimensions : undefined} isSelected={isSelected} tintColor={tintColor} finish={finish} />;
  // curseur "pointer" au survol (Smart Placement — feedback visuel léger) : un meuble est cliquable
  // (sélection) même quand le gizmo n'est pas monté (tactile, ou avant sélection) — jamais de
  // "grab"/"grabbing" ici, qui laisserait croire à un drag direct sur l'objet lui-même, alors que
  // la manipulation passe par le gizmo une fois sélectionné (voir FurnitureGizmo.tsx).
  const setPointerCursor = () => { document.body.style.cursor = "pointer"; };
  const resetCursor = () => { document.body.style.cursor = "auto"; };
  return <group name={placement.entityId} position={[world.position.x, world.position.y, world.position.z]} rotation={[0, world.rotationY, 0]} scale={[world.scale.x, world.scale.y, world.scale.z]} onClick={(event: ThreeEvent<MouseEvent>) => { event.stopPropagation(); select(); }} onPointerOver={(event: ThreeEvent<PointerEvent>) => { event.stopPropagation(); setPointerCursor(); }} onPointerOut={resetCursor} userData={userData}>
    {plan.mode === "missing" && <>{fallback}<Html center><span className="scene-warning">{ui(plan.reason)}</span></Html></>}
    {plan.mode === "placeholder" && fallback}
    {plan.mode === "gltf" && <ModelErrorBoundary fallback={fallback}><Suspense fallback={fallback}><GltfModel finish={finish} url={plan.url} cabinetColor={plan.asset.metadata?.kitchenKind ? tintColor : undefined} /></Suspense></ModelErrorBoundary>}
    {plan.mode !== "missing" && (showMarkers || isSelected) && <Html center style={isSelected ? SELECTED_MARKER_STYLE : undefined}><button type="button" className={`furniture-marker${isSelected ? " is-selected" : ""}`} onClick={(event) => { event.stopPropagation(); event.nativeEvent.stopPropagation(); select(); }} aria-pressed={isSelected} aria-label={ui("Mobilier {0}", plan.asset.name)}>{plan.asset.name}{isSelected && plan.asset.nominalDimensions && <span className="furniture-dimensions">{ui([
        plan.asset.nominalDimensions.width * placement.transform.scale.x,
        plan.asset.nominalDimensions.depth * placement.transform.scale.y,
        plan.asset.nominalDimensions.height * placement.transform.scale.z,
      ].map(v => Number(v.toFixed(2))).join(" × "))} m · L × P × H</span>}</button></Html>}
  </group>;
}

export const FurnitureMesh = memo(FurnitureMeshComponent);
