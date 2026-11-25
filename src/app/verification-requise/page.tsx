import { getTranslations } from "@/lib/i18n/server";
import Link from "next/link";
import { redirect } from "next/navigation";
import { BrandLockup } from "@/components/ui/Brand";
import { Button } from "@/components/ui/Button";
import { getSession } from "@/lib/auth/session";
import { isEmailVerified } from "@/lib/auth/users";
import { correctEmail, logout, resendVerification } from "./actions.ts";

// ÉCRAN « Vérifiez votre email » (ticket « FINITION PRODUIT — EMAIL OBLIGATOIREMENT VÉRIFIÉ »).
//
// C'est le SEUL écran de l'espace connecté qu'un compte non vérifié peut ouvrir : le middleware y
// renvoie toute autre page privée, et les routes d'API du compte répondent 403 (voir
// verified-gate.ts). Il n'y a donc rien ici qui laisse deviner que l'espace serait « presque »
// accessible : trois actions, et rien d'autre — renvoyer le lien, corriger l'adresse, se
// déconnecter.
//
// Un compte DÉJÀ vérifié qui atterrit ici (lien gardé en favori, retour arrière) est renvoyé à son
// espace : cette page n'est jamais un cul-de-sac.
export async function generateMetadata() { const ui = await getTranslations(); return { title: ui("Vérifiez votre email — Real3DRender") }; }

const ERROR_MESSAGES: Record<string, string> = {
  INVALID_PASSWORD: "Mot de passe incorrect : l'adresse n'a pas été modifiée.",
  INVALID_EMAIL: "Cette adresse email n'est pas valide.",
  EMAIL_TAKEN: "Cette adresse est déjà utilisée par un autre compte.",
  NOT_FOUND: "Compte introuvable.",
  NOT_SUPPORTED: "Ce compte ne permet pas de changer d'adresse depuis cette page.",
};

export default async function VerificationRequiredPage({ searchParams }: { searchParams: Promise<{ statut?: string; erreur?: string }> }) {
  const ui = await getTranslations();

  const user = await getSession();
  if (!user) redirect("/connexion?from=/verification-requise");
  if (await isEmailVerified(user)) redirect("/dashboard");
  const { statut, erreur } = await searchParams;

  return (
    <div className="auth-page">
      <div className="auth-visual" style={{ ["--auth-visual" as string]: "url('/media/tools/interieur.webp')" } as React.CSSProperties}>
        <Link href="/" className="brand brand-auth" aria-label={ui("Real3DRender — accueil")}><BrandLockup width={188} priority /></Link>
        <div><h1>{ui("Une dernière étape.")}</h1><p>{ui("Confirmez votre adresse pour ouvrir votre espace.")}</p></div>
      </div>
      <div className="auth-panel">
        <div className="auth-form">
          <p className="eyebrow">{ui("Vérification d'email")}</p>
          <h1>{ui("Vérifiez votre email")}</h1>
          <p>{ui("Nous avons envoyé un lien de confirmation à ")}<strong>{user.email}</strong>{ui(". Ouvrez-le pour accéder à votre espace : projets, Studio, rendus, vidéos et visites restent fermés jusque-là.")}</p>

          {statut === "renvoye" && <p className="auth-success">{ui("Lien renvoyé à ")}{user.email}{ui(". Pensez à regarder dans les indésirables.")}</p>}
          {statut === "adresse-corrigee" && <p className="auth-success">{ui("Adresse mise à jour : un nouveau lien vient de partir vers votre nouvelle adresse.")}</p>}
          {statut === "trop-souvent" && <p className="upload-error" role="alert">{ui("Trop de renvois en peu de temps. Réessayez dans une heure.")}</p>}
          {erreur && <p className="upload-error" role="alert">{ui(ERROR_MESSAGES[erreur] ?? "L'adresse n'a pas pu être modifiée.")}</p>}

          <form action={resendVerification}><Button type="submit">{ui("Renvoyer l'email ↗")}</Button></form>

          {/* Corriger une adresse mal saisie à l'inscription : sans cette issue, une faute de frappe
             rendrait le compte définitivement inaccessible — /parametres n'est plus atteignable tant
             que la vérification n'est pas faite. Le mot de passe actuel est exigé, exactement comme
             dans les paramètres (voir users.ts#changeEmail) : personne d'autre que le titulaire ne
             peut déplacer un compte vers une autre boîte mail. */}
          <details className="auth-details">
            <summary>{ui("Ce n'est pas la bonne adresse ?")}</summary>
            <form action={correctEmail}>
              <div className="field"><label htmlFor="email">{ui("NOUVELLE ADRESSE EMAIL")}</label><input id="email" name="email" type="email" required placeholder={ui("vous@entreprise.fr")} /></div>
              <div className="field"><label htmlFor="password">{ui("MOT DE PASSE ACTUEL")}</label><input id="password" name="password" type="password" required placeholder="••••••••" autoComplete="current-password" /></div>
              <Button type="submit" variant="secondary">{ui("Corriger mon adresse ↗")}</Button>
            </form>
          </details>

          <p className="auth-footer">{ui("Déjà confirmé ? ")}<Link href="/dashboard">{ui("Ouvrir mon espace")}</Link></p>
          <form action={logout}><button type="submit" className="auth-linkish">{ui("Se déconnecter")}</button></form>
        </div>
      </div>
    </div>
  );
}
