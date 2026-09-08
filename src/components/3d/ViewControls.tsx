"use client";

// Mini-barre de vues TOUJOURS visible, superposée à la scène 3D (étape "FINITION DU WORKFLOW CORE",
// point 3 : "contrôles immédiatement accessibles") — distincte du panneau "Caméra" (CameraPanel,
// qui reste utile pour les vues enregistrées et les 3 presets de distance existants) : ici, aucun
// clic sur l'outil "Caméra" n'est nécessaire pour changer de vue, exactement la demande. "Recentrer"
// n'est pas un simple retour à `null` : voir SceneControls.tsx (recenterToken) pour pourquoi un
// jeton dédié est nécessaire même quand la vue active est déjà la vue par défaut.
export function ViewControls({ activeId, onPerspective, onTop, onAxonometric, onRecenter, dimensionsVisible, onToggleDimensions }: { activeId: string | null; onPerspective: () => void; onTop: () => void; onAxonometric: () => void; onRecenter: () => void; dimensionsVisible: boolean; onToggleDimensions: () => void }) {
  return <div className="view-controls" role="toolbar" aria-label="Vues de la caméra">
    <button type="button" className={activeId === null ? "is-active" : undefined} aria-pressed={activeId === null} onClick={onPerspective} title="Vue perspective">Perspective</button>
    <button type="button" className={activeId === "top" ? "is-active" : undefined} aria-pressed={activeId === "top"} onClick={onTop} title="Vue de dessus">Dessus</button>
    <button type="button" className={activeId === "axonometric" ? "is-active" : undefined} aria-pressed={activeId === "axonometric"} onClick={onAxonometric} title="Vue axonométrique">Axo</button>
    <button type="button" onClick={onRecenter} title="Recentrer la caméra sur le plan">Recentrer</button>
    <span className="view-controls-separator" aria-hidden="true" />
    <button type="button" className={dimensionsVisible ? "is-active" : undefined} aria-pressed={dimensionsVisible} onClick={onToggleDimensions} title="Afficher les cotes">Cotes</button>
  </div>;
}
