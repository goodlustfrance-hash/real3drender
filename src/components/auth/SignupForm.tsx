"use client";
import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { ACCOUNT_MODE_CHOICES, DEFAULT_ACCOUNT_MODE, type AccountMode } from "@/lib/auth/account-mode";
import { register } from "@/app/inscription/actions";

const ERROR_MESSAGES: Record<string, string> = {
  invalid: "Adresse email et mot de passe requis.",
  MISMATCH: "Les deux mots de passe ne sont pas identiques.",
  INVALID_EMAIL: "Adresse email invalide.",
  WEAK_PASSWORD: "Le mot de passe doit contenir au moins 8 caractères.",
  EMAIL_TAKEN: "Un compte existe déjà avec cette adresse email.",
};

/** Inscription en UNE page (ticket « INSCRIPTION + CHOIX DU MODE UTILISATEUR ») : email, mot de
 *  passe, confirmation, et le choix du mode d'utilisation sous forme de grandes cartes illustrées.
 *  Aucune étape supplémentaire, aucun questionnaire : les informations de cabinet ou de catalogue
 *  sont PROPOSÉES après la création du compte, jamais exigées pendant.
 *
 *  Le mode est une préférence d'affichage — il ne donne aucun droit (voir account-mode.ts). */
export function SignupForm({ error }: { error?: string }) {
  const [mode, setMode] = useState<AccountMode>(DEFAULT_ACCOUNT_MODE);

  return (
    <form className="auth-form signup-form" action={register}>
      <p className="eyebrow">Commencer simplement</p>
      <h1>Créer un compte</h1>
      {error && <p className="upload-error" role="alert">{ERROR_MESSAGES[error] ?? "Une erreur est survenue."}</p>}

      <div className="field"><label htmlFor="signup-email">ADRESSE EMAIL</label><input id="signup-email" name="email" type="email" required autoComplete="email" placeholder="vous@entreprise.fr" /></div>
      <div className="field"><label htmlFor="signup-password">MOT DE PASSE</label><input id="signup-password" name="password" type="password" required minLength={8} autoComplete="new-password" placeholder="8 caractères minimum" /></div>
      <div className="field"><label htmlFor="signup-password-confirm">CONFIRMATION DU MOT DE PASSE</label><input id="signup-password-confirm" name="passwordConfirm" type="password" required minLength={8} autoComplete="new-password" placeholder="Retapez le même mot de passe" /></div>

      {/* La grille est un enfant du fieldset, pas le fieldset lui-même : une <legend> placée
          directement dans une grille en occupe la première cellule et décale toutes les cartes. */}
      <fieldset className="mode-fieldset" data-field="account-mode">
        <legend className="signup-step-label">Comment allez-vous utiliser Real3DRender&nbsp;?</legend>
        <div className="mode-select">
        {ACCOUNT_MODE_CHOICES.map((choice) => (
          <label key={choice.id} className={`mode-card${mode === choice.id ? " is-selected" : ""}`} data-mode={choice.id}>
            {/* Le champ radio reste un VRAI champ de formulaire, simplement masqué visuellement :
                la sélection au clavier et l'envoi du formulaire sans JavaScript continuent de
                fonctionner exactement comme avec un formulaire natif. */}
            <input type="radio" name="accountMode" value={choice.id} checked={mode === choice.id} onChange={() => setMode(choice.id)} className="visually-hidden" />
            <span className="mode-card-visual">
              <Image src={choice.image} alt={choice.imageAlt} fill sizes="(max-width: 720px) 100vw, 260px" style={{ objectFit: "cover" }} priority={choice.id === DEFAULT_ACCOUNT_MODE} />
            </span>
            <span className="mode-card-body">
              <strong>{choice.label}</strong>
              <small>{choice.tagline}</small>
            </span>
            <span className="mode-card-check" aria-hidden="true">✓</span>
          </label>
        ))}
        </div>
      </fieldset>

      <Button type="submit">Créer mon espace ↗</Button>
      <p className="panel-hint">Vous pourrez changer de mode à tout moment dans Paramètres. Le mode personnalise votre espace : il ne limite aucun outil.</p>
      <p className="auth-footer">Déjà membre ? <Link href="/connexion">Se connecter</Link></p>
    </form>
  );
}
