"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { Html } from "@react-three/drei";
import type { TourHotspot as TourHotspotData } from "@/lib/3d/tour";

// Hotspot = un vrai point enregistré, affiché À SA POSITION RÉELLE dans la scène. Sa direction et
// sa distance sont donc celles du point : regarder vers la cuisine montre le hotspot « Cuisine ».
// Aucun hotspot décoratif, aucun marqueur posé arbitrairement sur le pourtour de l'image.
//
// `Html` (drei) plutôt qu'un sprite 3D : le hotspot devient un vrai <button> du DOM, donc lisible
// par un lecteur d'écran, activable au clavier, et cliquable au doigt avec une cible d'au moins
// 44 px — ce qu'un sprite ne donne pas. `zIndexRange` le maintient au-dessus du canvas, et
// `occlude={false}` le laisse visible à travers un mur : un point situé dans la pièce voisine ou à
// l'étage doit rester atteignable, c'est exactement ce qui permet la navigation multi-étages.
export function TourHotspot({ hotspot, onSelect }: { hotspot: TourHotspotData; onSelect: (pointId: string) => void }) {
  const ui = useTranslations();

  const distance = hotspot.distanceMeters >= 10 ? `${Math.round(hotspot.distanceMeters)} m` : `${hotspot.distanceMeters.toFixed(1)} m`;
  return <group position={[hotspot.world.x, hotspot.world.y, hotspot.world.z]}>
    <Html center distanceFactor={12} zIndexRange={[40, 10]} occlude={false} style={{ pointerEvents: "auto" }}>
      <button
        type="button"
        className={`tour-hotspot${hotspot.isOtherLevel ? " is-other-level" : ""}`}
        data-hotspot={hotspot.point.id}
        data-hotspot-name={hotspot.point.name}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => { event.stopPropagation(); onSelect(hotspot.point.id); }}
        title={ui("Aller à {0}", hotspot.point.name)}
      >
        <span className="tour-hotspot-dot" aria-hidden="true" />
        <span className="tour-hotspot-label">
          {hotspot.point.name}
          <small>{ui(hotspot.isOtherLevel ? `${hotspot.levelName} · ${distance}` : distance)}</small>
        </span>
      </button>
    </Html>
  </group>;
}
