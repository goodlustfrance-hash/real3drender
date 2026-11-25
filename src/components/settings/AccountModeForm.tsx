"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useState } from "react";
import Image from "next/image";
import { Button } from "@/components/ui/Button";
import { updateAccountMode } from "@/app/parametres/actions";
import { ACCOUNT_MODE_CHOICES, type AccountMode } from "@/lib/auth/account-mode";

/** « Mode d'utilisation » (ticket « INSCRIPTION + CHOIX DU MODE UTILISATEUR ») : le même choix
 *  qu'à l'inscription, modifiable à tout moment. Le changement est enregistré côté serveur et
 *  s'applique au chargement suivant du tableau de bord — il ne retire jamais l'accès à un outil. */
export function AccountModeForm({ initialMode }: { initialMode: AccountMode }) {
  const ui = useTranslations();

  const [mode, setMode] = useState<AccountMode>(initialMode);
  return <form action={updateAccountMode} data-form="account-mode">
    <div className="mode-select is-compact">
      {ACCOUNT_MODE_CHOICES.map((choice) => (
        <label key={choice.id} className={`mode-card${mode === choice.id ? " is-selected" : ""}`} data-mode={choice.id}>
          <input type="radio" name="accountMode" value={choice.id} checked={mode === choice.id} onChange={() => setMode(choice.id)} className="visually-hidden" />
          <span className="mode-card-visual"><Image src={choice.image} alt={ui(choice.imageAlt)} fill sizes="(max-width: 720px) 100vw, 220px" style={{ objectFit: "cover" }} /></span>
          <span className="mode-card-body"><strong>{ui(choice.label)}</strong><small>{ui(choice.tagline)}</small></span>
          <span className="mode-card-check" aria-hidden="true">✓</span>
        </label>
      ))}
    </div>
    <Button type="submit">{ui("Enregistrer le mode ↗")}</Button>
  </form>;
}
