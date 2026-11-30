"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { RebuildJobView } from "@/lib/projects/rebuild-job-handler";
import type { RebuildPreflight } from "@/lib/projects/rebuild-preflight";
import type { RebuildPreflightCheckView } from "@/lib/projects/rebuild-preflight-handler";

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

/** Où en est la vérification du dossier : documents lus, à lire, et celui qui est en cours. */
export interface RebuildCheckProgress { done: number; total: number; label: string | null }

/** UN SUIVI NE SE PERD PAS POUR UNE REQUÊTE MANQUÉE. Pendant qu'il lit un plan, le serveur peut mettre
 *  plusieurs secondes à répondre, ou une requête peut tomber : le traitement, lui, continue. Le
 *  suivi réessaie donc — ce nombre de fois d'affilée, soit une trentaine de secondes — avant de
 *  dire qu'il a perdu le fil. */
const MAX_MISSED_POLLS = 12;
const CHECK_POLL_MS = 1500;
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function useRebuildJob({ projectId, onRebuilt }: { projectId: string | null; onRebuilt?: (projectId: string) => void }) {
  const [phase, setPhase] = useState<RebuildPhase>("idle");
  const [job, setJob] = useState<RebuildJobView | null>(null);
  const [preflight, setPreflight] = useState<RebuildPreflight | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [checkProgress, setCheckProgress] = useState<RebuildCheckProgress | null>(null);
  const [checkStartedAt, setCheckStartedAt] = useState<number | null>(null);
  // Le composant peut quitter l'écran pendant une vérification : son suivi s'arrête avec lui.
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  // La clé d'idempotence est produite AU MOMENT DE LA VÉRIFICATION, pas à l'envoi : un double clic
  // sur « Continuer » désigne alors le même travail, jamais une seconde reconstruction (point 2).
  const requestId = useRef<string | null>(null);
  const router = useRouter();

  const follow = useCallback(async (id: string, jobId: string) => {
    let misses = 0;
    for (;;) {
      const response = await fetch(`/api/projects/${id}/rebuild/jobs/${jobId}`, { cache: "no-store" }).catch(() => null);
      // Requête tombée ou serveur occupé à lire un plan : le job continue, le suivi réessaie.
      const payload = response?.ok ? await response.json().catch(() => null) as { job?: RebuildJobView } | null : null;
      if (!payload?.job) {
        misses += 1;
        if ((response && response.status < 500) || misses >= MAX_MISSED_POLLS) { setError("Suivi de la reconstruction impossible : rechargez la page pour voir où elle en est."); return; }
        await wait(2000);
        continue;
      }
      misses = 0;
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
   *  appel payant. C'est ce que la confirmation affiche ensuite.
   *
   *  La lecture est RÉELLE (chaque plan est relu comme la reconstruction le relira) et peut durer
   *  plusieurs minutes sur un dossier de quinze pages : elle tourne côté serveur, et ce suivi dit à
   *  l'écran quel document est en cours — jamais un bouton grisé sans explication. */
  const check = useCallback(async () => {
    if (!projectId) return;
    setError(null); setResult(null); setPreflight(null); setCheckProgress(null); setCheckStartedAt(Date.now()); setPhase("checking");
    const base = `/api/projects/${projectId}/rebuild/preflight`;
    try {
      const started = await fetch(base, { method: "POST", cache: "no-store" });
      const first = await started.json().catch(() => null) as { check?: RebuildPreflightCheckView; error?: string } | null;
      if (!started.ok || !first?.check) { setError(first?.error ?? "Vérification du dossier impossible."); setPhase("idle"); return; }
      let view = first.check;
      let misses = 0;
      while (view.status === "processing") {
        if (!mounted.current) return;
        setCheckProgress({ done: view.done, total: view.total, label: view.label });
        await wait(CHECK_POLL_MS);
        const response = await fetch(`${base}?check=${encodeURIComponent(view.id)}`, { cache: "no-store" }).catch(() => null);
        if (response?.status === 404) { setError("La vérification a été interrompue : relancez-la."); setPhase("idle"); return; }
        const payload = response?.ok ? await response.json().catch(() => null) as { check?: RebuildPreflightCheckView } | null : null;
        if (!payload?.check) {
          misses += 1;
          if (misses >= MAX_MISSED_POLLS) { setError("Vérification du dossier impossible : vérifiez votre connexion."); setPhase("idle"); return; }
          continue;
        }
        misses = 0;
        view = payload.check;
      }
      if (view.status === "failed" || !view.result) { setError(view.error ?? "Vérification du dossier impossible."); setPhase("idle"); return; }
      requestId.current = crypto.randomUUID();
      setPreflight(view.result);
      setPhase("confirm");
    } catch { setError("Vérification du dossier impossible : vérifiez votre connexion."); setPhase("idle"); }
    finally { setCheckProgress(null); setCheckStartedAt(null); }
  }, [projectId]);

  const cancel = useCallback(() => { setPhase("idle"); setPreflight(null); }, []);

  /** Lance RÉELLEMENT la reconstruction, avec l'accord de dépense que l'utilisateur vient de
   *  donner : `allowAi` vaut exactement ce que la confirmation a annoncé. */
  const confirm = useCallback(async (options: { enrichMeasured?: boolean } = {}) => {
    if (!projectId) return;
    const allowAi = (preflight?.needsAi.length ?? 0) > 0;
    // La qualification des plans mesurés n'est demandée que si elle a été cochée ET annoncée.
    const enrichMeasured = options.enrichMeasured === true && (preflight?.optionalAi?.length ?? 0) > 0;
    setPhase("running"); setError(null); setResult(null); setJob(null); setStartedAt(Date.now());
    try {
      const response = await fetch(`/api/projects/${projectId}/rebuild/jobs`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId: requestId.current ?? crypto.randomUUID(), allowAi, ...(enrichMeasured ? { enrichMeasured } : {}) }),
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

  return { phase, job, preflight, error, result, startedAt, checkProgress, checkStartedAt, check, confirm, cancel };
}
