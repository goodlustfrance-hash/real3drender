"use client";
import type { GizmoMode } from "@/lib/3d/gizmo-config";

const MODE_BUTTONS: Array<{ mode: GizmoMode; label: string; icon: string }> = [
  { mode: "translate", label: "Déplacer", icon: "⤧" },
  { mode: "rotate", label: "Tourner", icon: "⟲" },
  { mode: "scale", label: "Taille", icon: "⤢" },
];

/** Barre contextuelle compacte (Direct Manipulation V1, puis Smart Placement + Duplication +
 *  Replace) : apparaît près de la scène quand un objet manipulable est sélectionné, jamais dans une
 *  modale. `gizmoSupported` (souris/trackpad détecté, voir Real3DScene.tsx) masque Déplacer/Tourner/
 *  Taille sur tactile : le gizmo 3D n'y est pas monté, ces boutons n'auraient donc aucun effet — les
 *  commandes fiables existantes (inspecteur de droite) restent la seule voie de manipulation directe
 *  sur mobile/tablette. Supprimer ne dépend d'aucun gizmo : il reste affiché partout.
 *
 *  Étape "PASSE CIBLÉE STUDIO 3D" (point 1) : la même barre sert désormais au MOBILIER et aux OBJETS
 *  EXTÉRIEURS (arbres, piscine, terrasse…). `onDuplicate`/`onReplace` deviennent facultatifs — un
 *  arbre ne se "remplace" pas par un autre asset du catalogue mobilier —, plutôt qu'une seconde
 *  barre dupliquée avec les mêmes trois modes de gizmo. */
export function FurnitureContextToolbar({ label, mode, onModeChange, gizmoSupported, onDuplicate, onReplace, onDelete }: { label?: string; mode: GizmoMode; onModeChange: (mode: GizmoMode) => void; gizmoSupported: boolean; onDuplicate?: () => void; onReplace?: () => void; onDelete: () => void }) {
  return <div className="furniture-toolbar" role="toolbar" aria-label={label ?? "Actions sur le mobilier sélectionné"}>
    {gizmoSupported && MODE_BUTTONS.map((button) => <button key={button.mode} type="button" className={`furniture-toolbar-button${mode === button.mode ? " is-active" : ""}`} aria-pressed={mode === button.mode} onClick={() => onModeChange(button.mode)}>
      <span aria-hidden="true">{button.icon}</span>{button.label}
    </button>)}
    {onDuplicate && <button type="button" className="furniture-toolbar-button" onClick={onDuplicate}>Dupliquer</button>}
    {onReplace && <button type="button" className="furniture-toolbar-button" onClick={onReplace}>Remplacer</button>}
    <button type="button" className="furniture-toolbar-button furniture-toolbar-danger" onClick={onDelete}>Supprimer</button>
  </div>;
}
