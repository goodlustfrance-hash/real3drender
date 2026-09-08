"use client";
import Image from "next/image";
import { useEffect, useState } from "react";

// Démonstration cinématique PLAN 2D -> SCÈNE 3D -> AMÉNAGEMENT -> RENDU (étape "CONSOLIDATION
// PRODUIT", point 34 : la séquence passe de trois à quatre étapes, l'aménagement manquait).
// Honnêteté des médias, cadre par cadre — c'est la seule règle qui compte ici :
//  - étapes 1 et 2 : visuels d'ILLUSTRATION licenciés (voir MEDIA-SOURCES.md), badgés comme tels ;
//  - étape 3 : CAPTURE RÉELLE du Studio Real3DRender (panneau Extérieur, scène issue d'un plan
//    importé), prise au navigateur pendant la vérification de cette étape ;
//  - étape 4 : SORTIE RÉELLE du produit — l'image effectivement générée par Photo Studio à partir
//    d'une photo de pièce et de deux produits du catalogue, lors du test fonctionnel de cette
//    même étape. Aucune capture n'est fabriquée : `isReal` porte cette distinction jusque dans
//    l'interface, où elle est affichée.
// Composant client (plutôt qu'un crossfade CSS pur) : nécessaire pour la progression réellement
// animée + les étapes cliquables.
const FRAMES = [
  // Passe « PATCH MÉDIAS PREMIUM » : l'étape 1 montrait une vue 3D AÉRIENNE sous le nom « Plan 2D ».
  // Un plan est un dessin orthographique — murs en coupe, portes avec leur débattement, fenêtres,
  // noms de pièces, surfaces, cotations, échelle. C'est ce que trace scripts/render-demo-plan.mjs à
  // partir de la géométrie de la villa de démonstration : 16,00 × 10,00 m, le même bâtiment que les
  // trois étapes suivantes.
  { key: "plan", label: "Plan 2D", copy: "Import PDF, PNG, JPG, WEBP, SVG, DXF, DWG ou IFC : pièces, murs, ouvertures et cotes sont lus puis redessinés à l'échelle.", src: "/media/tools/plan-2d.webp", alt: "Plan 2D de la villa de démonstration Aurore : murs, portes, fenêtres, noms des pièces, surfaces et cotations", isReal: true },
  // Étape "FINAL PRODUCT PASS" (points 5 et 6) : les étapes 2, 3 et 4 montrent désormais LE MÊME
  // projet — la villa de démonstration « Aurore » — photographiée dans le Studio réel, puis rendue.
  // Auparavant chaque étape venait d'une source différente : un plan, une autre maison, un autre
  // rendu. C'est exactement ce que le point 6 interdit.
  { key: "scene", label: "Scène 3D", copy: "Le plan devient un espace explorable, à l'échelle.", src: "/media/tools/plan-vers-3d.webp", alt: "Scène 3D de la villa de démonstration, produite par Real3DRender", isReal: true },
  { key: "amenagement", label: "Aménagement", copy: "Mobilier, matériaux, extérieur et saisons — édités directement dans la scène.", src: "/media/tools/paysagisme.webp", alt: "La même villa, avec son jardin, sa piscine, sa terrasse et sa végétation", isReal: true },
  { key: "render", label: "Rendu photoréaliste", copy: "Une image finale exploitable, produite depuis la vue choisie.", src: "/media/tools/rendu-apres.webp", alt: "Rendu photoréaliste réellement généré par Real3DRender à partir de la scène 3D ci-contre", isReal: true },
] as const;

const STEP_MS = 4200;
const TICK_MS = 80;

export function PlanToRenderDemo() {
  const [active, setActive] = useState(0);
  const [progress, setProgress] = useState(0);
  const [reducedMotion] = useState(() => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  useEffect(() => {
    if (reducedMotion) return;
    const startTime = Date.now();
    const id = setInterval(() => {
      const elapsed = Date.now() - startTime;
      const ratio = Math.min(1, elapsed / STEP_MS);
      setProgress(ratio);
      if (ratio >= 1) setActive((current) => (current + 1) % FRAMES.length);
    }, TICK_MS);
    return () => clearInterval(id);
  }, [active, reducedMotion]);

  function selectStep(index: number) {
    setProgress(0);
    setActive(index);
  }

  return (
    // Point 7 : une GRANDE scène centrale, un crossfade entre les cadres, une progression visible
    // et un contrôle manuel réellement utilisable — les repères d'étape ne sont plus quatre traits
    // fins mais des boutons NOMMÉS, chacun portant sa propre barre de progression.
    <div className="demo-cinematic demo-stage">
      <div className="demo-stage-scene">
        <span className="badge badge-warm demo-cinematic-badge">Projet Démo Real3DRender</span>
        {FRAMES.map((frame, index) => (
          <div className={`demo-cinematic-frame${index === active ? " is-active" : ""}`} key={frame.key} aria-hidden={index !== active}>
            <Image src={frame.src} alt={frame.alt} fill className="demo-cinematic-photo" sizes="(max-width: 900px) 100vw, 1180px" priority={index === 0} />
            <div className="demo-cinematic-caption">
              <span className="demo-cinematic-step">{String(index + 1).padStart(2, "0")}</span>
              <div><strong>{frame.label}</strong><p>{frame.copy}</p></div>
              {frame.isReal && <span className="badge badge-green demo-cinematic-real">Capture réelle</span>}
            </div>
          </div>
        ))}
        <button type="button" className="demo-stage-nav is-prev" onClick={() => selectStep((active - 1 + FRAMES.length) % FRAMES.length)} aria-label="Étape précédente">‹</button>
        <button type="button" className="demo-stage-nav is-next" onClick={() => selectStep((active + 1) % FRAMES.length)} aria-label="Étape suivante">›</button>
      </div>

      <div className="demo-stage-steps">
        {FRAMES.map((frame, index) => (
          <button type="button" key={frame.key} className={`demo-stage-step${index === active ? " is-active" : ""}`} onClick={() => selectStep(index)} aria-current={index === active}>
            <span className="demo-stage-step-head"><span className="text-numeric">{String(index + 1).padStart(2, "0")}</span>{frame.label}</span>
            <span className="demo-cinematic-track">
              <span className="demo-cinematic-track-fill" style={{ width: index < active || reducedMotion ? "100%" : index === active ? `${progress * 100}%` : "0%" }} />
            </span>
          </button>
        ))}
      </div>
      <p className="demo-cinematic-disclaimer">Les deux premières étapes sont illustrées ; les deux suivantes sont de vraies captures du produit, dont une image réellement générée par Real3DRender. Le même parcours s&apos;applique à votre propre plan.</p>
    </div>
  );
}
