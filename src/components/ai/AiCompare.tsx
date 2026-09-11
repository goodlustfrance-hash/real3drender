"use client";
import { useEffect, useMemo, useState } from "react";
import type { CompatibleModel } from "@/lib/ai-guard/provider-catalog";
import type { CreditCapability } from "@/lib/credits/credit-pricing";
import { rankModelsForTask, type AiTaskType } from "@/lib/ai-guard/model-capabilities";

// COMPARER 2 IA (ticket « SIMPLIFIER REAL3DRENDER + CHOIX DE L'IA », point 12).
//
// Réservé au MODE PRO. Ce que ce bloc fait réellement : préparer DEUX générations sur exactement la
// même source — même zone, même produit, même prompt, même décor — en ne changeant que le modèle.
//
// La règle non négociable du point 12 : « avant de lancer : "Cette comparaison générera 2 images et
// doublera le coût." Confirmation obligatoire. » La confirmation est donc un ÉTAT de ce composant,
// pas une case pré-cochée : tant qu'elle n'a pas été donnée, le bouton de lancement n'existe pas.
// Changer le modèle B la reprend à zéro — on ne confirme pas une comparaison qu'on n'a pas lue.
export function AiCompare({ capability, task, provider, modelA, disabled, onRun }: {
  capability: CreditCapability;
  task: AiTaskType;
  provider: string;
  /** Le modèle A : celui déjà choisi dans le sélecteur d'IA. Vide = modèle par défaut du fournisseur. */
  modelA: string;
  disabled: boolean;
  onRun: (modelB: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [modelB, setModelB] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [models, setModels] = useState<CompatibleModel[]>([]);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/account/api-keys?capability=${encodeURIComponent(capability)}&provider=${encodeURIComponent(provider)}`)
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error("keys"))))
      .then((payload: { imageModels?: CompatibleModel[] }) => { if (!cancelled) setModels(payload.imageModels ?? []); })
      .catch(() => { /* catalogue indisponible : la comparaison reste simplement impossible */ });
    return () => { cancelled = true; };
  }, [capability, provider]);

  // Mêmes règles de capacité que le sélecteur principal : comparer contre un modèle incapable de la
  // tâche ne produirait pas une comparaison, mais un échec payant.
  const candidates = useMemo(() => rankModelsForTask(provider, models, task).filter((entry) => entry.profile.model !== modelA), [provider, models, task, modelA]);

  if (!open) {
    return <button type="button" className="button button-secondary button-quiet" data-testid="compare-open" disabled={disabled} onClick={() => setOpen(true)}>⇄ Comparer 2 IA</button>;
  }

  return <div className="structure-group ai-compare" data-section="compare">
    <p className="structure-group-title">Comparer 2 IA</p>
    <p className="edit-hint">Même photo, même zone, même produit, même demande. Seul le modèle change.</p>
    <p className="ai-compare-line"><strong>A</strong> — {modelA || `modèle par défaut de ${provider}`}</p>
    <label className="ai-compare-line"><strong>B</strong>
      <select className="render-model-select" aria-label="Second modèle à comparer" value={modelB} onChange={(event) => { setModelB(event.target.value); setConfirmed(false); }}>
        <option value="">Choisir un modèle…</option>
        {candidates.map((entry) => <option key={entry.profile.model} value={entry.profile.model}>{entry.profile.model}{entry.profile.evidence === "verified" ? " ✓ vérifié" : ""}</option>)}
      </select>
    </label>
    {candidates.length === 0 && <p className="edit-hint" data-testid="compare-no-candidate">Aucun second modèle capable de cette tâche n&apos;est disponible chez ce fournisseur.</p>}

    {modelB && !confirmed && <div className="ai-compare-confirm" data-testid="compare-confirm">
      <p>Cette comparaison générera <strong>2 images</strong> et <strong>doublera le coût</strong> de cette opération.</p>
      <button type="button" className="button button-secondary" onClick={() => setConfirmed(true)}>J&apos;ai compris, préparer la comparaison</button>
    </div>}

    {modelB && confirmed && <button type="button" className="button button-primary" data-testid="compare-run" disabled={disabled} onClick={() => onRun(modelB)}>Générer les 2 versions</button>}
    <button type="button" className="button button-secondary button-quiet" onClick={() => { setOpen(false); setConfirmed(false); }}>Annuler la comparaison</button>
  </div>;
}

/** Affichage côte à côte des DEUX versions réellement produites. Chaque colonne dit avec quoi elle a
 *  été faite et combien de temps l'appel a pris, mesuré au navigateur. Le coût en dollars facturé par
 *  le fournisseur n'est jamais renvoyé au client (il reste dans le journal serveur) : le coût que
 *  l'utilisateur voit est celui en crédits, annoncé avant le clic. */
export function AiCompareResult({ a, b }: { a: { image: string; provider?: string; model?: string; durationMs: number }; b: { image: string; provider?: string; model?: string; durationMs: number } }) {
  return <div className="ai-compare-result" data-testid="compare-result">
    {([["A", a], ["B", b]] as const).map(([label, entry]) => (
      <figure key={label} className="ai-compare-pane">
        <figcaption><strong>{label}</strong> — {entry.provider ?? "fournisseur inconnu"} · {entry.model ?? "modèle par défaut"} · {(entry.durationMs / 1000).toFixed(1)} s</figcaption>
        {/* eslint-disable-next-line @next/next/no-img-element -- data URL générée, jamais une ressource statique du site */}
        <img src={entry.image} alt={`Version ${label}`} />
      </figure>
    ))}
  </div>;
}
