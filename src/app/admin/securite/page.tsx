import { getTranslations } from "@/lib/i18n/server";
import { redirect } from "next/navigation";
import { AuthError } from "@/lib/auth/errors.ts";
import Link from "next/link";
import { requireSuperAdmin } from "@/lib/auth/session.ts";
import { authSecurityStore } from "@/lib/auth/security-config.ts";
import { googleCallbackUrl } from "@/lib/auth/google-oauth.ts";
import { isEmailProviderConfigured } from "@/lib/email/email-sender.ts";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { saveAuthSecurity } from "./actions";

export default async function AuthSecurityPage({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string }> }) {
  const ui = await getTranslations();
  try { await requireSuperAdmin(); } catch (error) { if (error instanceof AuthError) redirect("/dashboard"); throw error; }
  const config = authSecurityStore.read(), query = await searchParams;
  return <div className="auth-security-page">
    <Link href="/admin/systeme">{ui("← Réglages de l’application")}</Link>
    <PageHeader eyebrow="Super administration" title={ui("Inscription & sécurité")} description={ui("Google, protection anti-robot et notifications de nouveaux clients. Les secrets sont chiffrés sur le serveur et ne sont jamais réaffichés.")} />
    {query.saved && <p role="status" className="auth-success">{ui("Réglages enregistrés. Ils s’appliquent immédiatement.")}</p>}
    {query.error && <p role="alert" className="upload-error">{ui("Enregistrement impossible. Vérifiez les identifiants et renseignez le secret avant d’activer le service.")}</p>}
    <Card className="security-notification">
      <h2>{ui("Un nouveau client, un email à votre équipe")}</h2>
      <p>{ui("Chaque nouvelle inscription déclenche une notification à ")}<strong>contact@real3drender.com</strong>{ui(" et à chaque super administrateur actif. Une adresse commune n’est contactée qu’une fois.")}</p>
      <p>{ui("L’email contient le nom, le prénom, l’entreprise, l’adresse email, le téléphone facultatif et le type de compte choisi. Une inscription classique reste « en attente de confirmation » jusqu’à la vérification de son email.")}</p>
      <p><strong>{ui(isEmailProviderConfigured() ? "Service email configuré." : "Service email à configurer : les notifications ne peuvent pas encore être envoyées.")}</strong>{ui(" La configuration ne garantit pas la réception : celle-ci dépend aussi de l’acceptation du fournisseur et de la boîte du destinataire.")}</p>
    </Card>
    <form action={saveAuthSecurity} className="security-form">
      <Card>
        <h2>{ui("1 · Connexion Google")}</h2>
        <p>{ui("Dans ")}<a href="https://console.cloud.google.com/auth/clients" target="_blank" rel="noreferrer">Google Cloud → Google Auth Platform → Clients</a>{ui(", créez un client OAuth de type ")}<strong>{ui("Application Web")}</strong>{ui(". Configurez le nom Real3DRender, votre domaine et l’écran de consentement avec les accès email et profil. Publiez l’application pour permettre l’accès aux clients hors utilisateurs de test.")}</p>
        <p>{ui("URI de redirection autorisée (à copier exactement) :")}</p><code style={{ overflowWrap: "anywhere" }}>{googleCallbackUrl()}</code>
        <p>{ui("Ce sont des identifiants OAuth Google, distincts des clés Gemini ou OpenRouter.")}</p>
        <div className="field"><label htmlFor="googleClientId">{ui("ID client Google")}</label><input id="googleClientId" name="googleClientId" maxLength={4096} autoComplete="off" defaultValue={config.googleClientId} placeholder="…apps.googleusercontent.com" /></div>
        <div className="field"><label htmlFor="googleClientSecret">{ui("Secret client Google · ")}{ui(config.googleClientSecret ? "enregistré, laisser vide pour le conserver" : "à renseigner")}</label><input id="googleClientSecret" name="googleClientSecret" type="password" autoComplete="new-password" maxLength={4096} /></div>
        <label><input type="checkbox" name="googleEnabled" defaultChecked={config.googleEnabled} />{ui(" Activer « Continuer avec Google » sur la connexion et l’inscription")}</label>
        <p className="panel-hint">{ui("Pour un client déjà inscrit, l’association se fait depuis ses paramètres après connexion, avec la même adresse email. Aucun rôle administrateur n’est attribué par Google.")}</p>
      </Card>
      <Card>
        <h2>{ui("2 · Protection contre les robots")}</h2>
        <p>{ui("La limitation des tentatives par adresse réseau et par email, le contrôle des formulaires et le champ piège sont déjà appliqués. Pour renforcer le filtrage des robots, créez un widget ")}<strong>Managed</strong>{ui(" dans ")}<a href="https://dash.cloudflare.com/?to=/:account/turnstile" target="_blank" rel="noreferrer">Cloudflare Turnstile</a>{ui(" et autorisez le domaine ")}<strong>real3drender.com</strong>.</p>
        <div className="field"><label htmlFor="turnstileSiteKey">{ui("Clé de site Turnstile · publique")}</label><input id="turnstileSiteKey" name="turnstileSiteKey" maxLength={4096} autoComplete="off" defaultValue={config.turnstileSiteKey} /></div>
        <div className="field"><label htmlFor="turnstileSecretKey">{ui("Clé secrète Turnstile · ")}{ui(config.turnstileSecretKey ? "enregistrée, laisser vide pour la conserver" : "à renseigner")}</label><input id="turnstileSecretKey" name="turnstileSecretKey" type="password" maxLength={4096} autoComplete="new-password" /></div>
        <label><input type="checkbox" name="turnstileEnabled" defaultChecked={config.turnstileEnabled} />{ui(" Activer le contrôle anti-robot sur l’inscription, la connexion et la récupération du mot de passe")}</label>
        <p className="panel-hint">{ui("Une fois activé, le serveur refuse tout contrôle invalide ou expiré. Si le widget ne se charge pas, le visiteur doit le relancer : le contrôle n’est jamais contourné silencieusement.")}</p>
      </Card>
      <Button type="submit">{ui("Enregistrer les réglages")}</Button>
    </form>
  </div>;
}
