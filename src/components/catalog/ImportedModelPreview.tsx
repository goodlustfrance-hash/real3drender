"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { Suspense, useCallback, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { Bounds, Center, Html, OrbitControls } from "@react-three/drei";
import { Box3, Vector3, type Object3D } from "three";
import { GltfModel, ModelErrorBoundary } from "@/components/3d/FurnitureModel";

// APERÇU 3D D'UN MODÈLE IMPORTÉ (ticket « IMPORT LOCAL », point 5C).
//
// Ce que le ticket demande : « afficher un viewer 3D de prévisualisation · permettre rotation/zoom ·
// demander ou détecter les dimensions ». Les dimensions sont DÉTECTÉES ici, sur la géométrie
// réellement chargée — boîte englobante de la scène glTF, en unités glTF, qui valent des mètres par
// convention de la spécification. Ce n'est pas une supposition : c'est la mesure du fichier.
//
// Elle reste corrigeable. Un export mal échelonné (centimètres pris pour des mètres) est courant, et
// l'utilisateur est le seul à savoir quelle taille fait son meuble ; l'écran propose la mesure, il
// ne l'impose pas.
//
// Le chargeur est celui du Studio (GltfModel) : aucun second moteur n'est écrit ici, et un modèle
// qui s'affiche dans cet aperçu est exactement celui qui s'affichera dans la scène.
function Measured({ url, onMeasured }: { url: string; onMeasured: (size: { width: number; depth: number; height: number }) => void }) {
  const measure = useCallback((node: Object3D | null) => {
    if (!node) return;
    const box = new Box3().setFromObject(node);
    const size = box.getSize(new Vector3());
    if (!Number.isFinite(size.x) || size.x <= 0) return;
    // x = largeur, z = profondeur, y = hauteur : la convention glTF (Y vers le haut, Z vers
    // l'observateur), la même que celle du Studio.
    onMeasured({ width: size.x, depth: size.z, height: size.y });
  }, [onMeasured]);
  return <group ref={measure}><GltfModel url={url} /></group>;
}

export function ImportedModelPreview({ url, onMeasured, onError }: { url: string; onMeasured: (size: { width: number; depth: number; height: number }) => void; onError?: (error: Error) => void }) {
  const ui = useTranslations();

  const [failed, setFailed] = useState(false);
  if (failed) {
    return <p className="edit-rejected" role="status" data-testid="model-preview-error">{ui("Ce modèle n'a pas pu être affiché. Le fichier est peut-être incomplet ou utilise une extension glTF non prise en charge.")}</p>;
  }
  return <div className="imported-model-preview" data-testid="model-preview">
    <ModelErrorBoundary fallback={<p className="edit-hint">{ui("Aperçu indisponible.")}</p>} onError={(error) => { setFailed(true); onError?.(error); }}>
      <Canvas camera={{ position: [1.6, 1.2, 1.8], fov: 42 }} dpr={[1, 2]} style={{ width: "100%", height: "100%" }}>
        <ambientLight intensity={0.75} />
        <directionalLight position={[3, 5, 2]} intensity={1.1} />
        <Suspense fallback={<Html center>{ui("Chargement du modèle…")}</Html>}>
          <Bounds fit clip observe margin={1.25}>
            <Center><Measured url={url} onMeasured={onMeasured} /></Center>
          </Bounds>
        </Suspense>
        <OrbitControls enablePan={false} enableDamping dampingFactor={0.08} />
      </Canvas>
    </ModelErrorBoundary>
  </div>;
}
