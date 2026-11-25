"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import Image from "next/image";
import { Suspense, useCallback, useEffect, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { Bounds, Center, Environment, Html, OrbitControls } from "@react-three/drei";
import { GltfModel, ModelErrorBoundary } from "@/components/3d/FurnitureModel";
import type { ProductSheetView } from "@/lib/catalog/product-sheet";

// VUES DU PRODUIT (ticket « CATALOGUE COMMUN PRODUITS »).
//
// Deux comportements, et rien entre les deux :
//
//   • un modèle GLB/GLTF existe -> VUE 360° RÉELLE, tournable à la souris et au doigt. Elle
//     réutilise exactement le chargeur du Studio (GltfModel, @react-three/drei) : aucun second
//     moteur n'est écrit pour ce ticket. `Bounds`/`Center` cadrent le produit quelle que soit son
//     échelle, et OrbitControls fait tourner la caméra AUTOUR de lui.
//
//   • pas de modèle -> aucune fausse 3D. On montre les vues réellement fournies (face, trois
//     quarts, profil, arrière, détail…) avec une navigation claire. Le composant ne fabrique jamais
//     une rotation à partir d'images fixes, et ne prétend pas qu'il y en a une.
//
// Une erreur de chargement du modèle ne casse pas la fiche : elle retombe sur la galerie, en le
// disant.
function ModelReady({ onReady }: { onReady: () => void }) {
  useEffect(onReady, [onReady]);
  return null;
}

function ModelStage({ url, onReady }: { url: string; onReady: () => void }) {
  const ui = useTranslations();

  return (
    <Canvas camera={{ position: [1.6, 1.2, 1.8], fov: 42 }} dpr={[1, 2]} style={{ width: "100%", height: "100%" }}>
      <ambientLight intensity={0.7} />
      <directionalLight position={[3, 5, 2]} intensity={1.1} />
      <Suspense fallback={<Html center>{ui("Chargement du modèle 3D…")}</Html>}>
        <Bounds fit clip observe margin={1.25}>
          <Center><GltfModel url={url} /></Center>
        </Bounds>
        <Environment preset="city" />
        <ModelReady onReady={onReady} />
      </Suspense>
      {/* Rotation libre autour du produit, zoom autorisé, pas de translation : on regarde un objet,
         on ne se déplace pas dans une scène. */}
      <OrbitControls enablePan={false} autoRotate autoRotateSpeed={0.9} minDistance={0.6} maxDistance={6} />
    </Canvas>
  );
}

export function ProductViewer({ sheet }: { sheet: ProductSheetView }) {
  const ui = useTranslations();

  const [active, setActive] = useState(0);
  const [mode, setMode] = useState<"360" | "images">(sheet.modelUrl ? "360" : "images");
  const [modelFailed, setModelFailed] = useState(false);
  const [modelReady, setModelReady] = useState(false);
  const onReady = useCallback(() => setModelReady(true), []);
  const current = sheet.views[Math.min(active, Math.max(0, sheet.views.length - 1))];
  const showing360 = mode === "360" && sheet.modelUrl !== null && !modelFailed;
  useEffect(() => {
    if (!showing360 || modelReady) return;
    const timeout = window.setTimeout(() => setModelFailed(true), 30_000);
    return () => window.clearTimeout(timeout);
  }, [showing360, modelReady]);

  // `data-mode` décrit ce qui est RÉELLEMENT à l'écran maintenant (360° ou photos) ; `data-capability`
  // dit ce dont le produit est capable. Confondre les deux ferait dire à la page qu'elle montre une
  // 360° alors qu'elle affiche une photo.
  return (
    <div className="product-viewer" data-mode={showing360 ? modelReady ? "360" : "loading" : "images"} data-capability={sheet.viewerMode}>
      <div className="product-stage">
        {showing360
          ? <Suspense fallback={<p className="product-stage-note">{ui("Chargement du modèle 3D… Les informations de la fiche restent modifiables.")}</p>}>
            <ModelErrorBoundary fallback={<p className="product-stage-note">{ui("La vue 360° n'a pas pu être chargée. Les photos du produit restent disponibles ci-dessous.")}</p>} onError={() => setModelFailed(true)}>
              <ModelStage url={sheet.modelUrl as string} onReady={onReady} />
            </ModelErrorBoundary>
            </Suspense>
          : current
            ? <Image src={current.url} alt={ui("{0} — {1}", sheet.name, current.label)} fill sizes="(max-width: 900px) 100vw, 640px" style={{ objectFit: "contain" }} unoptimized priority />
            : <p className="product-stage-note">{ui("Aucune image pour ce produit.")}</p>}
        {showing360 && modelReady && <span className="product-stage-badge">{ui("Vue 360° · faites tourner le produit")}</span>}
      </div>

      {modelFailed && <p className="product-stage-note" role="alert">{ui("Le modèle 3D ne peut pas être chargé. Vérifiez le fichier et ses textures, puis remplacez-le. Les photos restent disponibles.")}</p>}

      {/* Basculer entre la 360° et les photos : les deux existent, l'utilisateur choisit. */}
      {sheet.modelUrl && !modelFailed && sheet.views.length > 0 && (
        <div className="product-view-switch">
          <button type="button" className={`catalog-filter${mode === "360" ? " is-active" : ""}`} data-view-mode="360" onClick={() => setMode("360")}>{ui("Vue 360°")}</button>
          <button type="button" className={`catalog-filter${mode === "images" ? " is-active" : ""}`} data-view-mode="images" onClick={() => setMode("images")}>{ui("Photos (")}{sheet.views.length})</button>
        </div>
      )}

      {(!showing360 || sheet.views.length > 1) && sheet.views.length > 1 && (
        <div className="product-thumbs" role="tablist" aria-label={ui("Vues du produit")}>
          {sheet.views.map((view, index) => (
            <button
              key={view.url}
              type="button"
              role="tab"
              aria-selected={!showing360 && index === active}
              className={`product-thumb${!showing360 && index === active ? " is-active" : ""}`}
              data-view-index={index}
              onClick={() => { setActive(index); setMode("images"); }}
            >
              <span className="product-thumb-visual"><Image src={view.url} alt="" fill sizes="88px" style={{ objectFit: "cover" }} unoptimized /></span>
              <span className="product-thumb-label">{ui(view.label)}</span>
            </button>
          ))}
        </div>
      )}
      {sheet.views.length === 1 && !sheet.modelUrl && <p className="product-stage-note">{ui("Une seule vue est disponible pour ce produit.")}</p>}
    </div>
  );
}
