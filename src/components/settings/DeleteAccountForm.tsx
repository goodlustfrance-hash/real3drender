"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { deleteMyAccount } from "@/app/parametres/actions";

// Confirmation FORTE de suppression de compte (passe « PATCH PRODUIT COURT », point 4).
//
// Trois obstacles délibérés, dans cet ordre : ouvrir la zone, retaper son mot de passe, puis écrire
// SUPPRIMER en toutes lettres. Le bouton reste désactivé tant que les deux champs ne sont pas
// remplis correctement — mais ce n'est QUE du confort : la Server Action revérifie les trois
// conditions côté serveur (voir actions.ts, deleteMyAccount), parce qu'un bouton désactivé
// n'empêche personne de poster le formulaire.
export function DeleteAccountForm() {
  const ui = useTranslations();

  const [open, setOpen] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const [password, setPassword] = useState("");

  if (!open) {
    return <div className="danger-zone-actions">
      <Button type="button" variant="secondary" onClick={() => setOpen(true)} data-testid="open-delete-account">{ui("Supprimer mon compte")}</Button>
    </div>;
  }

  return <form action={deleteMyAccount} className="danger-zone-form">
    <div className="field">
      <label htmlFor="deletePassword">{ui("MOT DE PASSE ACTUEL")}</label>
      <input id="deletePassword" name="password" type="password" required autoComplete="current-password" placeholder="••••••••" value={password} onChange={(event) => setPassword(event.target.value)} />
    </div>
    <div className="field">
      <label htmlFor="deleteConfirmation">{ui("TAPEZ ")}<strong>{ui("SUPPRIMER")}</strong> {ui(" POUR CONFIRMER")}</label>
      <input id="deleteConfirmation" name="confirmation" type="text" required autoComplete="off" placeholder={ui("SUPPRIMER")} value={confirmation} onChange={(event) => setConfirmation(event.target.value)} />
    </div>
    <div className="danger-zone-actions">
      <button type="submit" className="button button-danger" disabled={confirmation.trim() !== "SUPPRIMER" || password.length === 0} data-testid="confirm-delete-account">{ui("Supprimer définitivement")}</button>
      <Button type="button" variant="secondary" onClick={() => { setOpen(false); setConfirmation(""); setPassword(""); }}>{ui("Annuler")}</Button>
    </div>
  </form>;
}
