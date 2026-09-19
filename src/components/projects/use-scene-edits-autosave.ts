import { useCallback, useEffect, useRef, useState } from "react";
import type { SceneEdits } from "@/lib/3d/types";

export type EditsSaveStatus = "idle" | "saving" | "saved" | "failed";

// Regroupe les commits rapprochés (ex. plusieurs champs modifiés coup sur coup dans
// EntityPropertiesPanel) en une seule requête, sans jamais sauvegarder une frappe intermédiaire :
// Real3DScene ne notifie de toute façon qu'après un commit métier déjà validé (voir
// Real3DScene.tsx, onEditsChange), jamais pendant une frappe ou un glisser en cours.
const DEBOUNCE_MS = 1200;
const KEEPALIVE_LIMIT_BYTES = 60_000;

export interface SceneEditsAutosave {
  status: EditsSaveStatus;
  notify: (edits: SceneEdits) => void;
  retry: () => void;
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


  // Boucle plutôt que récursion : si une nouvelle édition arrive pendant une requête déjà en vol,
  // on la renvoie après coup au lieu de la perdre — sans jamais deux requêtes réseau simultanées.
  // `keepalive` : un envoi déclenché parce que l'onglet se cache ou se ferme doit SURVIVRE à la
  // fermeture — une requête ordinaire est annulée avec la page. Les navigateurs limitent un tel envoi
  // à 64 Ko : au-delà, la requête ordinaire reste la seule possible (et l'alerte de sortie protège).
  const flush = useCallback(async (id: string, leaving = false) => {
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
          const body = JSON.stringify({ edits });
          const response = await fetch(`/api/projects/${id}/edits`, { method: "PUT", keepalive: leaving && body.length < KEEPALIVE_LIMIT_BYTES, signal: AbortSignal.timeout(30_000), headers: { "Content-Type": "application/json" }, body });
          if (response.ok && pendingEditsRef.current === edits) pendingEditsRef.current = null;
          setStatus(response.ok ? (pendingEditsRef.current ? "saving" : "saved") : "failed");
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

  const retry = useCallback(() => {
    if (!projectId || !pendingEditsRef.current) return;
    if (timerRef.current) clearTimeout(timerRef.current);
    void flush(projectId);
  }, [projectId, flush]);
  /** Envoi IMMÉDIAT parce que la page se cache ou se ferme : il doit arriver même si elle disparaît. */
  const flushLeaving = useCallback(() => {
    if (!projectId || !pendingEditsRef.current) return;
    if (timerRef.current) clearTimeout(timerRef.current);
    void flush(projectId, true);
  }, [projectId, flush]);

  useEffect(() => {
    const protectUnsaved = (event: BeforeUnloadEvent) => {
      if (!pendingEditsRef.current) return;
      flushLeaving();
      event.preventDefault();
      event.returnValue = '';
    };
    // Au téléphone, « masqué » est souvent le DERNIER signal avant que l'onglet ne soit fermé ou tué.
    const saveWhenHidden = () => { if (document.visibilityState === 'hidden') flushLeaving(); };
    window.addEventListener('beforeunload', protectUnsaved);
    window.addEventListener('online', retry);
    document.addEventListener('visibilitychange', saveWhenHidden);
    return () => {
      window.removeEventListener('beforeunload', protectUnsaved);
      window.removeEventListener('online', retry);
      document.removeEventListener('visibilitychange', saveWhenHidden);
      if (timerRef.current) clearTimeout(timerRef.current);
      // Client navigation keeps fetch alive; a full reload is protected above.
      retry();
    };
  }, [retry, flushLeaving]);

  return { status, notify, retry };
}
