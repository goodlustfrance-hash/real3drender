"use client";
import { useEffect, useState } from "react";
import type { CreditEstimate } from "@/lib/credits/credit-pricing";
import type { CreditCapability } from "@/lib/credits/credit-pricing";

/** Ce que le serveur — et lui seul — dit du coût d'une génération (ticket « CRÉDITS + ESTIMATION DU
 *  COÛT IA »). Aucun montant n'est calculé côté navigateur : la grille de prix, le modèle réellement
 *  utilisé et la présence d'une clé personnelle sont des faits serveur. */
export interface CreditEstimateState {
  loading: boolean;
  /** `null` tant que la réponse n'est pas arrivée, ou si elle a échoué : l'écran n'affiche alors
   *  simplement aucun coût, jamais un montant approché. */
  balance: number | null;
  estimate: CreditEstimate | null;
  personalKey: boolean;
  model: string | null;
}

interface CreditsPayload {
  balance: number;
  capabilities: Array<{ capability: CreditCapability; estimate: CreditEstimate; personalKey: boolean; model: string | null }>;
}

/** Interroge /api/account/credits une fois par montage. `refreshKey` permet à un écran de
 *  redemander le solde APRÈS une génération — c'est la seule façon honnête de l'actualiser, le
 *  navigateur ne pouvant pas deviner ce qui a été réellement débité. */
export function useCreditEstimate(capability: CreditCapability, refreshKey: unknown = null): CreditEstimateState {
  const [state, setState] = useState<CreditEstimateState>({ loading: true, balance: null, estimate: null, personalKey: false, model: null });

  useEffect(() => {
    let cancelled = false;
    fetch("/api/account/credits")
      .then((response) => (response.ok ? response.json() : null))
      .then((payload: CreditsPayload | null) => {
        if (cancelled) return;
        const entry = payload?.capabilities.find((item) => item.capability === capability) ?? null;
        if (!payload || !entry) { setState({ loading: false, balance: null, estimate: null, personalKey: false, model: null }); return; }
        setState({ loading: false, balance: payload.balance, estimate: entry.estimate, personalKey: entry.personalKey, model: entry.model });
      })
      .catch(() => { if (!cancelled) setState({ loading: false, balance: null, estimate: null, personalKey: false, model: null }); });
    return () => { cancelled = true; };
  }, [capability, refreshKey]);

  return state;
}
