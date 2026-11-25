"use client";
import { Icon } from "@/components/ui/Icon";
import { useTranslations } from "@/components/i18n/LanguageProvider";


// Mini-barre de vues TOUJOURS visible, superposée à la scène 3D (étape "FINITION DU WORKFLOW CORE",
// point 3 : "contrôles immédiatement accessibles") — distincte du panneau "Caméra" (CameraPanel,
// qui reste utile pour les vues enregistrées et les 3 presets de distance existants) : ici, aucun
// clic sur l'outil "Caméra" n'est nécessaire pour changer de vue, exactement la demande. "Recentrer"
// n'est pas un simple retour à `null` : voir SceneControls.tsx (recenterToken) pour pourquoi un
// jeton dédié est nécessaire même quand la vue active est déjà la vue par défaut.
export function ViewControls({ measuring = false, onMeasure, activeId, onPerspective, onTop, onAxonometric, onRecenter, dimensionsVisible, onToggleDimensions, expanded = false, onToggleExpanded, onFacade }: { measuring?: boolean; onMeasure?: () => void; activeId: string | null; onPerspective: () => void; onTop: () => void; onAxonometric: () => void; onRecenter: () => void; dimensionsVisible: boolean; onToggleDimensions: () => void; expanded?: boolean; onToggleExpanded?: () => void; onFacade?: (id: string) => void }) {
  const ui = useTranslations();

  return <div className="view-controls" data-guide="views" role="toolbar" aria-label={ui("Vues de la caméra")}>
    <button type="button" className={activeId === null ? "is-active" : undefined} aria-pressed={activeId === null} onClick={onPerspective} title={ui("Vue perspective")}><Icon name="product" size={15} />{ui("Perspective")}</button>
    <button type="button" className={activeId === "top" ? "is-active" : undefined} aria-pressed={activeId === "top"} onClick={onTop} title={ui("Vue de dessus")}>{ui("Dessus")}</button>
    <button type="button" className={activeId === "axonometric" ? "is-active" : undefined} aria-pressed={activeId === "axonometric"} onClick={onAxonometric} title={ui("Vue axonométrique")}>{ui("Axo")}</button>
    {onFacade && <select className="view-facade" aria-label={ui("Choisir une façade")} value={activeId?.startsWith("facade-") ? activeId : ""} onChange={event => onFacade(event.target.value)}><option value="" disabled>{ui("Façades")}</option><option value="facade-front">{ui("Façade avant")}</option><option value="facade-back">{ui("Façade arrière")}</option><option value="facade-left">{ui("Façade gauche")}</option><option value="facade-right">{ui("Façade droite")}</option></select>}
    <button type="button" onClick={onRecenter} title={ui("Recentrer la caméra sur le plan")}><Icon name="cursor" size={15} />{ui("Recentrer")}</button>
    <span className="view-controls-separator" aria-hidden="true" />
    <button type="button" className={dimensionsVisible ? "is-active" : undefined} aria-pressed={dimensionsVisible} onClick={onToggleDimensions} title={ui("Afficher les cotes")}>{ui("Cotes")}</button>
    {onMeasure && <button type="button" className={measuring ? "is-active" : undefined} aria-pressed={measuring} onClick={onMeasure} title={ui("Mesurer entre deux éléments")}>{ui("Distance A ↔ B")}</button>}
    {onToggleExpanded && <button type="button" className={`view-expand ${expanded ? "is-active" : ""}`} aria-pressed={expanded} onClick={onToggleExpanded} title={ui(expanded ? "Réduire la vue 3D" : "Agrandir la vue 3D")} aria-label={ui(expanded ? "Réduire la vue 3D" : "Agrandir la vue 3D")}><Icon name={expanded ? "collapse" : "expand"} size={17} /><span>{ui(expanded ? "Réduire" : "Agrandir")}</span></button>}
  </div>;
}
