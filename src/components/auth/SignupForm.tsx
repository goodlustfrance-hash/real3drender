"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { ACCOUNT_MODE_CHOICES, DEFAULT_ACCOUNT_MODE, type AccountMode } from "@/lib/auth/account-mode";
import { PasswordInput } from "./PasswordInput";
import { AuthProtection } from "./AuthProtection";
import { AUTH_ERRORS } from "./auth-errors";
import styles from "./auth-fields.module.css";
import { register } from "@/app/inscription/actions";

const ERROR_MESSAGES: Record<string, string> = {
  ...AUTH_ERRORS,
  invalid: "Prénom, nom, email et mot de passe requis.",
  MISMATCH: "Les deux mots de passe ne sont pas identiques.",
  INVALID_EMAIL: "Adresse email invalide.",
  WEAK_PASSWORD: "Le mot de passe doit contenir entre 8 et 128 caractères.",
  EMAIL_TAKEN: "Un compte existe déjà avec cette adresse email.",
};

/** Le mode choisi personnalise le studio, sans accorder de droits administrateur. */
export function SignupForm({ error, token, siteKey, google, compact = false }: { error?: string; token: string; siteKey?: string; google?: { email: string; firstName: string; lastName: string }; compact?: boolean }) {
  const ui = useTranslations();

  const [mode, setMode] = useState<AccountMode>(DEFAULT_ACCOUNT_MODE);

  return (
    <form className="auth-form signup-form" action={register}>
      <p className="eyebrow">{ui("Commencer simplement")}</p>
      {compact ? <h2>{ui("Créer mon accès")}</h2> : <h1>{ui("Créer un compte")}</h1>}
      {error && <p className="upload-error" role="alert">{ui(ERROR_MESSAGES[error] ?? "Une erreur est survenue.")}</p>}

      <p>{ui("Votre prénom, votre nom et votre email sont obligatoires. L’entreprise et le téléphone pourront être complétés plus tard dans votre profil.")}</p>
      <AuthProtection token={token} siteKey={siteKey} purpose="signup" />
      {google && <><input type="hidden" name="googleSignup" value="1" /><p className="auth-success">{ui("Email vérifié par Google. Complétez votre profil pour créer votre espace.")}</p></>}
      <div className={styles.identity}>
        <div className="field"><label htmlFor="signup-firstName">{ui("Prénom *")}</label><input id="signup-firstName" name="firstName" required maxLength={120} autoComplete="given-name" defaultValue={google?.firstName} /></div>
        <div className="field"><label htmlFor="signup-lastName">{ui("Nom *")}</label><input id="signup-lastName" name="lastName" required maxLength={120} autoComplete="family-name" defaultValue={google?.lastName} /></div>
      </div>
      <div className="field"><label htmlFor="signup-email">{ui("Email *")}</label><input id="signup-email" name="email" type="email" required maxLength={254} autoComplete="email" placeholder={ui("vous@entreprise.fr")} defaultValue={google?.email} readOnly={Boolean(google)} /></div>
      {!compact && <><div className="field"><label htmlFor="signup-company">{ui("Entreprise · facultatif")}</label><input id="signup-company" name="company" maxLength={120} autoComplete="organization" /></div>
      <div className="field"><label htmlFor="signup-phone">{ui("Téléphone · facultatif")}</label><input id="signup-phone" name="phone" type="tel" maxLength={40} autoComplete="tel" /></div></>}
      {!google && <>
        <div className="field"><label htmlFor="signup-password">{ui("Mot de passe *")}</label><PasswordInput id="signup-password" name="password" required minLength={8} maxLength={128} autoComplete="new-password" placeholder={ui("8 caractères minimum")} /></div>
        <div className="field"><label htmlFor="signup-password-confirm">{ui("Confirmer le mot de passe *")}</label><PasswordInput id="signup-password-confirm" name="passwordConfirm" required minLength={8} maxLength={128} autoComplete="new-password" placeholder={ui("Retapez le même mot de passe")} /></div>
      </>}

      {/* La grille est un enfant du fieldset, pas le fieldset lui-même : une <legend> placée
          directement dans une grille en occupe la première cellule et décale toutes les cartes. */}
      {compact ? <div className="field"><label htmlFor="signup-accountMode">{ui("Votre profil")}</label><select id="signup-accountMode" name="accountMode" value={mode} onChange={event => setMode(event.target.value as AccountMode)}>{ACCOUNT_MODE_CHOICES.map(choice => <option key={choice.id} value={choice.id}>{ui(choice.label)}</option>)}</select></div> : <fieldset className="mode-fieldset" data-field="account-mode">
        <legend className="signup-step-label">{ui("Comment allez-vous utiliser Real3DRender ?")}</legend>
        <div className="mode-select">
        {ACCOUNT_MODE_CHOICES.map((choice) => (
          <label key={choice.id} className={`mode-card${mode === choice.id ? " is-selected" : ""}`} data-mode={choice.id}>
            {/* Le champ radio reste un VRAI champ de formulaire, simplement masqué visuellement :
                la sélection au clavier et l'envoi du formulaire sans JavaScript continuent de
                fonctionner exactement comme avec un formulaire natif. */}
            <input type="radio" name="accountMode" value={choice.id} checked={mode === choice.id} onChange={() => setMode(choice.id)} className="visually-hidden" />
            <span className="mode-card-visual">
              <Image src={choice.image} alt={ui(choice.imageAlt)} fill sizes="(max-width: 720px) 100vw, 260px" style={{ objectFit: "cover" }} priority={choice.id === DEFAULT_ACCOUNT_MODE} />
            </span>
            <span className="mode-card-body">
              <strong>{ui(choice.label)}</strong>
              <small>{ui(choice.tagline)}</small>
            </span>
            <span className="mode-card-check" aria-hidden="true">✓</span>
          </label>
        ))}
        </div>
      </fieldset>}

      <Button type="submit">{ui("Créer mon espace ↗")}</Button>
      <p className="panel-hint">{ui("Vous pourrez changer de mode à tout moment dans Paramètres. Le mode personnalise votre espace : il ne limite aucun outil.")}</p>
      <p className="auth-footer">{ui("Déjà membre ? ")}<Link href="/connexion">{ui("Se connecter")}</Link></p>
    </form>
  );
}
