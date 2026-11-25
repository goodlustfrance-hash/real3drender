"use client";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CreditCost } from "@/components/credits/CreditCost";
import { useTranslations } from "@/components/i18n/LanguageProvider";
import type { AiChoiceValue } from "@/components/ai/AiChoice";
import styles from "./RenderWorkspace.module.css";

export function RenderGenerationConfirm({ ai, retry, onConfirm, onCancel, onLocal }: {
  ai: AiChoiceValue; retry: boolean; onConfirm: () => void; onCancel: () => void; onLocal?: () => void;
}) {
  const ui = useTranslations(), title = useId();
  const dialog = useRef<HTMLDialogElement>(null), confirmed = useRef(false);
  const [blocked, setBlocked] = useState<string | null>("Vérification du coût…");
  useEffect(() => {
    const node = dialog.current, previous = document.activeElement as HTMLElement | null;
    node?.showModal();
    return () => { node?.close(); previous?.focus(); };
  }, []);
  return createPortal(<dialog ref={dialog} className={styles.confirmation} aria-labelledby={title} onCancel={event => { event.preventDefault(); onCancel(); }}>
    <p className="eyebrow">{ui("Avant de lancer l’IA")}</p>
    <h2 id={title}>{ui(retry ? "Un nouvel essai peut être facturé." : "Confirmer cette génération")}</h2>
    <p>{ui(ai.source === "personal" ? "Clé utilisée : votre clé personnelle." : "Clé utilisée : la clé de l’application.")}</p>
    <p>{ui("Fournisseur : ")}{ai.provider}{ai.model ? ` · ${ai.model}` : ` · ${ui("modèle recommandé")}`}</p>
    <CreditCost capability="image-render" selection={ai} personalOverride={ai.source === "personal"} onAvailabilityChange={setBlocked} />
    <div className={styles.billingNotice}>
      <strong>{ui("Deux coûts différents")}</strong>
      <p>{ui("Crédits Real3DRender : aucun débit si le résultat est rejeté automatiquement.")}</p>
      <p>{ui("Frais du fournisseur IA : l’appel peut être facturé au propriétaire de la clé, même si l’image est rejetée. Real3DRender ne peut pas annuler ces frais.")}</p>
    </div>
    {retry && <p>{ui("Vous pouvez consulter l’image déjà produite sans relancer l’IA. Un nouvel essai ne garantit pas un résultat conforme.")}</p>}
    {blocked && <p role="status">{ui(blocked)}</p>}
    <div className={styles.confirmationActions}>
      <button type="button" className="button button-secondary" onClick={onCancel}>{ui("Annuler")}</button>
      {onLocal && <button type="button" className="button button-secondary" onClick={onLocal}>{ui("Choisir le rendu sans IA")}</button>}
      <button type="button" className="button button-primary" disabled={!!blocked} onClick={() => { if (confirmed.current || blocked) return; confirmed.current = true; onConfirm(); }}>{ui("Confirmer et lancer 1 génération")}</button>
    </div>
  </dialog>, document.body);
}
