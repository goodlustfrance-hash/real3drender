"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { RebuildJobView } from "@/lib/projects/rebuild-job-handler";
import type { RebuildPreflight } from "@/lib/projects/rebuild-preflight";

// LE SUIVI D'UNE RECONSTRUCTION, UNE SEULE FOIS (ticket « STUDIO : RELANCER LA RECONSTRUCTION DU
// DOSSIER », point 2 : « Ne crée aucun nouveau pipeline »).
//
// Deux endroits lancent exactement la même reconstruction : le dossier d'un projet qui n'a pas
// encore de bâtiment, et le panneau Sources du Studio d'un projet qui en a déjà un. Le job, ses
// étapes, son idempotence et sa reprise après rechargement sont identiques dans les deux cas — ce
// hook les tient une fois pour toutes, plutôt que de laisser deux copies diverger.
//
// Trois phases seulement, et elles décrivent ce qui se passe VRAIMENT :
//   checking  -> on lit le dossier pour savoir ce que le clic va déclencher (rien n'est lancé) ;
//   confirm   -> l'utilisateur voit ce qui sera recalculé, et ce que cela coûte ;
//   running   -> le job existe côté serveur et avance ; le quitter ne l'interrompt pas.

export type RebuildPhase = "idle" | "checking" | "confirm" | "running";

export function useRebuildJob({ projectId, onRebuilt }: { projectId: string | null; onRebuilt?: (projectId: string) => void }) {
  const [phase, setPhase] = useState<RebuildPhase>("idle");
  const [job, setJob] = useState<RebuildJobView | null>(null);
  const [preflight, setPreflight] = useState<RebuildPreflight | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  // La clé d'idempotence est produite AU MOMENT DE LA VÉRIFICATION, pas à l'envoi : un double clic
  // sur « Continuer » désigne alors le même travail, jamais une seconde reconstruction (point 2).
  const requestId = useRef<string | null>(null);
  const router = useRouter();

  const follow = useCallback(async (id: string, jobId: string) => {
    for (;;) {
      const response = await fetch(`/api/projects/${id}/rebuild/jobs/${jobId}`);
      if (!response.ok) { setError("Suivi de la reconstruction impossible : rechargez la page pour voir où elle en est."); return; }
      const payload = await response.json() as { job: RebuildJobView };
      setJob(payload.job);
      if (payload.job.status === "completed") {
        const done = payload.job.result;
        // Ce qui a été construit, ET ce qui manque — nommé. « 1 plan illisible » sans dire lequel
        // laissait croire à un incident passager alors qu'il manque un niveau au bâtiment.
        const missing = done?.failedDocuments?.length ? ` Non lu : ${done.failedDocuments.join(", ")}.` : "";
        setResult(done
          ? `Bâtiment construit : ${done.levels} niveau${done.levels > 1 ? "x" : ""}, ${done.walls} murs, ${done.openings} ouvertures.${missing}`
          : "Bâtiment construit.");
        onRebuilt?.(id);
        // LE NOUVEAU PLAN REMPLACE L'ANCIEN ICI, ET NULLE PART AVANT. Le serveur n'écrit le
        // ProjectPlan qu'une fois la reconstruction entièrement réussie (une seule écriture
        // atomique, voir project-store.ts) : rafraîchir maintenant affiche le bâtiment recalculé,
        // et un échec aurait laissé le précédent intact à l'écran comme sur le disque.
        router.refresh();
        return;
      }
      if (payload.job.status === "failed") { setError(payload.job.error ?? "La reconstruction a échoué."); return; }
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }, [onRebuilt, router]);

  /** Lit le dossier pour savoir ce que la reconstruction fera — sans rien lancer et sans aucun
   *  appel payant. C'est ce que la confirmation affiche ensuite. */
  const check = useCallback(async () => {
    if (!projectId) return;
    setError(null); setResult(null); setPreflight(null); setPhase("checking");
    try {
      const response = await fetch(`/api/projects/${projectId}/rebuild/preflight`, { cache: "no-store" });
      const payload = await response.json().catch(() => null) as (RebuildPreflight & { error?: string }) | null;
      if (!response.ok || !payload) { setError(payload?.error ?? "Vérification du dossier impossible."); setPhase("idle"); return; }
      requestId.current = crypto.randomUUID();
      setPreflight(payload);
      setPhase("confirm");
    } catch { setError("Vérification du dossier impossible : vérifiez votre connexion."); setPhase("idle"); }
  }, [projectId]);

  const cancel = useCallback(() => { setPhase("idle"); setPreflight(null); }, []);

  /** Lance RÉELLEMENT la reconstruction, avec l'accord de dépense que l'utilisateur vient de
   *  donner : `allowAi` vaut exactement ce que la confirmation a annoncé. */
  const confirm = useCallback(async () => {
    if (!projectId) return;
    const allowAi = (preflight?.needsAi.length ?? 0) > 0;
    setPhase("running"); setError(null); setResult(null); setJob(null); setStartedAt(Date.now());
    try {
      const response = await fetch(`/api/projects/${projectId}/rebuild/jobs`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId: requestId.current ?? crypto.randomUUID(), allowAi }),
      });
      const payload = await response.json().catch(() => null) as { job?: RebuildJobView; error?: string } | null;
      if (!response.ok || !payload?.job) { setError(payload?.error ?? "Reconstruction impossible."); setPhase("idle"); setStartedAt(null); return; }
      setJob(payload.job);
      await follow(projectId, payload.job.id);
    } catch { setError("Reconstruction impossible : vérifiez votre connexion."); }
    finally { setPhase("idle"); setStartedAt(null); }
  }, [projectId, preflight, follow]);

  // Une reconstruction lancée puis quittée continue côté serveur : au retour, on la reprend là où
  // elle en est plutôt que de laisser croire qu'il ne s'est rien passé.
  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    fetch(`/api/projects/${projectId}/rebuild/jobs`)
      .then((response) => (response.ok ? response.json() : null))
      .then((payload: { active?: RebuildJobView | null } | null) => {
        if (cancelled || !payload?.active) return;
        setPhase("running"); setJob(payload.active); setStartedAt(Date.parse(payload.active.createdAt) || Date.now());
        void follow(projectId, payload.active.id).finally(() => { setPhase("idle"); setStartedAt(null); });
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [projectId, follow]);

  return { phase, job, preflight, error, result, startedAt, check, confirm, cancel };
}
