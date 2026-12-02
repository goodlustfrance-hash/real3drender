"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import type { GizmoMode } from "@/lib/3d/gizmo-config";

const MODE_BUTTONS: Array<{ mode: GizmoMode; label: string; icon: string }> = [
  { mode: "translate", label: "Déplacer", icon: "⤧" },
  { mode: "rotate", label: "Tourner", icon: "⟲" },
  { mode: "scale", label: "Taille", icon: "⤢" },
];

/** Shared object actions. TransformControls handles mouse and touch pointer events;
 * the same operations, validation and undo history apply on both inputs. */
export function FurnitureContextToolbar({ label, mode, onModeChange, gizmoSupported, onDuplicate, onReplace, onDelete, onEditPoints, editingPoints = false }: { label?: string; /** Sol dessiné : modifier ses points (voir SurfaceOutlineEditor). */ onEditPoints?: () => void; editingPoints?: boolean; mode: GizmoMode; onModeChange: (mode: GizmoMode) => void; gizmoSupported: boolean; onDuplicate?: () => void; onReplace?: () => void; onDelete: () => void }) {
  const ui = useTranslations();

  return <div className="furniture-toolbar" role="toolbar" aria-label={ui(label ?? "Actions sur le mobilier sélectionné")}>
    {gizmoSupported && MODE_BUTTONS.map((button) => <button key={button.mode} type="button" className={`furniture-toolbar-button${mode === button.mode ? " is-active" : ""}`} aria-pressed={mode === button.mode} onClick={() => onModeChange(button.mode)}>
      <span aria-hidden="true">{ui(button.icon)}</span>{ui(button.label)}
    </button>)}
    {onEditPoints && <button type="button" className={`furniture-toolbar-button${editingPoints ? " is-active" : ""}`} aria-pressed={editingPoints} data-action="edit-points" onClick={onEditPoints}><span aria-hidden="true">◇</span>{ui("Points")}</button>}
    {onDuplicate && <button type="button" className="furniture-toolbar-button" onClick={onDuplicate}>{ui("Dupliquer")}</button>}
    {onReplace && <button type="button" className="furniture-toolbar-button" onClick={onReplace}>{ui("Remplacer")}</button>}
    <button type="button" className="furniture-toolbar-button furniture-toolbar-danger" onClick={onDelete}>{ui("Supprimer")}</button>
  </div>;
}
