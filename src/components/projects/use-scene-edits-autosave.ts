import { useCallback, useEffect, useRef, useState } from "react";
import type { SceneEdits } from "@/lib/3d/types";

export type EditsSaveStatus = "idle" | "saving" | "saved" | "failed";

// Regroupe les commits rapprochés (ex. plusieurs champs modifiés coup sur coup dans
// EntityPropertiesPanel) en une seule requête, sans jamais sauvegarder une frappe intermédiaire :
// Real3DScene ne notifie de toute façon qu'après un commit métier déjà validé (voir
// Real3DScene.tsx, onEditsChange), jamais pendant une frappe ou un glisser en cours.
const DEBOUNCE_MS = 1200;

export interface SceneEditsAutosave {
  status: EditsSaveStatus;
  notify: (edits: SceneEdits) => void;
}

// projectId absent (projet de démonstration, ou fenêtre avant la création du projet dans
// NewProjectForm) : notify() ne fait rien, status reste "idle" — aucune tentative de sauvegarde
// pour un projet qui n'existe pas réellement côté serveur.
export function useSceneEditsAutosave(projectId: string | undefined): SceneEditsAutosave {
  const [status, setStatus] = useState<EditsSaveStatus>("idle");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingEditsRef = useRef<SceneEdits | null>(null);
  const inFlightRef = useRef(false);
  const resendNeededRef = useRef(false);

  useEffect(() => () => { if (timerRef.current) clearTimeout(timerRef.current); }, []);

  // Boucle plutôt que récursion : si une nouvelle édition arrive pendant une requête déjà en vol,
  // on la renvoie après coup au lieu de la perdre — sans jamais deux requêtes réseau simultanées.
  const flush = useCallback(async (id: string) => {
    if (inFlightRef.current) { resendNeededRef.current = true; return; }
    inFlightRef.current = true;
    try {
      let again = true;
      while (again) {
        resendNeededRef.current = false;
        const edits = pendingEditsRef.current;
        if (!edits) break;
        setStatus("saving");
        try {
          const response = await fetch(`/api/projects/${id}/edits`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ edits }) });
          setStatus(response.ok ? "saved" : "failed");
        } catch {
          // L'édition reste utilisable localement même si la sauvegarde échoue (réseau coupé,
          // serveur indisponible) : seul le statut affiché change, jamais l'état de la scène.
          setStatus("failed");
        }
        again = resendNeededRef.current;
      }
    } finally {
      inFlightRef.current = false;
    }
  }, []);

  const notify = useCallback((edits: SceneEdits) => {
    if (!projectId) return;
    pendingEditsRef.current = edits;
    setStatus("saving");
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => { void flush(projectId); }, DEBOUNCE_MS);
  }, [projectId, flush]);

  return { status, notify };
}
