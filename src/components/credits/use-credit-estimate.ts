"use client";
import { useEffect, useState } from "react";
import type { CreditCapability, CreditEstimate } from "@/lib/credits/credit-pricing";
import type { RenderKeySelection } from "@/lib/render/render-key-selection";

export interface CreditEstimateState {
  loading: boolean;
  error?: string;
  balance: number | null;
  estimate: CreditEstimate | null;
  personalKey: boolean;
  model: string | null;
}
interface CreditsPayload {
  balance: number;
  capabilities: Array<{ capability: CreditCapability; estimate: CreditEstimate; personalKey: boolean; model: string | null }>;
}
const pending: CreditEstimateState = { loading: true, balance: null, estimate: null, personalKey: false, model: null };

/** Le choix IA fait partie de la requête et de l'identité de la réponse : un changement
 * de modèle ne peut afficher le prix du choix précédent, même si sa réponse arrive après. */
export function useCreditEstimate(capability: CreditCapability, refreshKey: unknown = null, selection?: RenderKeySelection): CreditEstimateState {
  const query = selection ? new URLSearchParams({ capability, source: selection.source, provider: selection.provider, model: selection.model ?? "" }).toString() : "";
  const requestKey = `${capability}:${query}:${JSON.stringify(refreshKey)}`;
  const [state, setState] = useState<{ requestKey: string; value: CreditEstimateState } | null>(null);
  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    fetch(`/api/account/credits${query ? `?${query}` : ""}`, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]) })
      .then(response => response.ok ? response.json() : Promise.reject(new Error("credits unavailable")))
      .then((payload: CreditsPayload) => {
        if (cancelled) return;
        const entry = payload.capabilities.find(item => item.capability === capability);
        if (!entry || !Number.isFinite(payload.balance)) throw new Error("credits invalid");
        setState({ requestKey, value: { loading: false, balance: payload.balance, estimate: entry.estimate, personalKey: entry.personalKey, model: entry.model } });
      })
      .catch(() => { if (!cancelled) setState({ requestKey, value: { ...pending, loading: false, error: "Impossible de vérifier le coût et le solde. Réessayez avant de générer." } }); });
    return () => { cancelled = true; controller.abort(); };
  }, [capability, query, requestKey]);
  return state?.requestKey === requestKey ? state.value : pending;
}
