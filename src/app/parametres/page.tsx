import { PasswordInput } from "@/components/auth/PasswordInput";
import { GoogleSignIn } from "@/components/auth/GoogleSignIn";
import { publicAuthSecurity } from "@/lib/auth/security-config.ts";
import { clientAiPolicyStore } from '@/lib/ai-guard/client-ai-policy';
import { getTranslations } from "@/lib/i18n/server";
import { redirect } from "next/navigation";
import { CreditPurchasePanel } from "@/components/billing/CreditPurchasePanel";
import { billingStore } from "@/lib/billing/billing-store";
import { toPurchaseView } from "@/lib/billing/billing-handler";
import { resolveStripe } from "@/lib/billing/billing-deps";
import Link from "next/link";
import { AppShell } from "@/components/layout/AppShell";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { PageHeader } from "@/components/ui/PageHeader";
import { getSession } from "@/lib/auth/session";
import { isEmailVerified, getProfile, isAdminUser } from "@/lib/auth/users";
import { creditSnapshot } from "@/lib/credits/credit-service";
import { formatCreditEstimate, formatCredits, PERSONAL_KEY_NOTICE } from "@/lib/credits/credit-pricing";
import type { CreditEntryKind } from "@/lib/credits/credit-store";
import { projectStore, toProjectSummary } from "@/lib/projects/project-store";
import { getAccountUsage, formatBytes } from "@/lib/account-usage";
import { quotaStore, currentQuotaLimits, STORAGE_QUOTA_BYTES, type QuotaCapability } from "@/lib/quota/quota-store";
import { userStore } from "@/lib/auth/user-store";
import { changePassword, updateProfile, changeEmail } from "./actions.ts";
import { AccountTypeForm } from "@/components/settings/AccountTypeForm";
import { AccountModeForm } from "@/components/settings/AccountModeForm";
import { accountModeOrDefault } from "@/lib/auth/account-mode";
import { ApiKeysPanel } from "@/components/settings/ApiKeysPanel";
import { DeleteAccountForm } from "@/components/settings/DeleteAccountForm";

const PASSWORD_ERROR_MESSAGES: Record<string, string> = {
  INVALID_OLD_PASSWORD: "Ancien mot de passe incorrect.",
  WEAK_PASSWORD: "Le nouveau mot de passe doit contenir entre 8 et 128 caractères.",
  NOT_SUPPORTED: "Le mot de passe du compte d'amorçage n'est pas modifiable depuis cette interface (il est défini par variable d'environnement serveur).",
};

const PROFILE_ERROR_MESSAGES: Record<string, string> = {
  IDENTITY_REQUIRED: "Prénom et nom requis (120 caractères maximum). Vérifiez le format du téléphone facultatif.",
  NOT_FOUND: "Une erreur est survenue.",
  NOT_SUPPORTED: "Le profil du compte d'amorçage n'est pas modifiable depuis cette interface.",
};

const EMAIL_ERROR_MESSAGES: Record<string, string> = {
  INVALID_EMAIL: "Adresse email invalide.",
  INVALID_PASSWORD: "Mot de passe incorrect.",
  EMAIL_TAKEN: "Cette adresse email est déjà utilisée par un autre compte.",
  NOT_SUPPORTED: "L'email du compte d'amorçage n'est pas modifiable depuis cette interface.",
};

const DELETE_ERROR_MESSAGES: Record<string, string> = {
  CONFIRMATION: "Pour confirmer, tapez SUPPRIMER en majuscules.",
  INVALID_PASSWORD: "Mot de passe incorrect : le compte n'a pas été supprimé.",
  LAST_SUPER_ADMIN: "Vous êtes le dernier super administrateur : nommez-en un autre avant de supprimer ce compte, sinon plus personne ne pourrait administrer la plateforme.",
  NOT_SUPPORTED: "Le compte d'amorçage vit dans une variable d'environnement serveur : il n'y a rien à supprimer ici.",
};

const CAPABILITY_LABELS: Record<QuotaCapability, string> = {
  "plan-analysis": "Analyses de plans",
  imagine: "Imagine",
  "image-render": "Rendus image",
  "photo-redesign": "Photo Studio",
  video: "Vidéos",
};

// Onglets (passe « PATCH PRODUIT COURT », point 5). La page empilait neuf sections à la file :
// profil, email, type de compte, clés API, divers, sécurité, quotas — il fallait faire défiler
// pour trouver quoi que ce soit. Le découpage est fait par de VRAIS liens (?tab=…), rendus côté
// serveur : pas de JavaScript, chaque onglet est une URL partageable, et une Server Action peut
// renvoyer directement sur le bon onglet après un enregistrement.
/** Libellés d'historique : ce que l'utilisateur lit, jamais le nom technique du mouvement. */
const CREDIT_ENTRY_LABELS: Record<CreditEntryKind, string> = {
  grant: "Crédits attribués",
  debit: "Génération",
  refund: "Crédits restitués",
  adjustment: "Ajustement",
};

const TABS = [
  { id: "profil", label: "Profil" },
  { id: "email", label: "Email & sécurité" },
  { id: "ia", label: "IA & clés API" },
  { id: "credits", label: "Crédits" },
  { id: "preferences", label: "Préférences" },
  { id: "compte", label: "Compte" },
] as const;
type TabId = (typeof TABS)[number]["id"];

interface SettingsSearchParams {
  google?: string; tab?: string; pwError?: string; pwSuccess?: string; profileError?: string; profileSuccess?: string;
  emailError?: string; emailSuccess?: string; deleteError?: string;
}

export default async function SettingsPage({ searchParams }: { searchParams: Promise<SettingsSearchParams> }) {
  const ui = await getTranslations();

  const user = await getSession();
  if (!user) redirect("/connexion?from=/parametres");
  const query = await searchParams;
  const { pwError, pwSuccess, profileError, profileSuccess, emailError, emailSuccess, deleteError } = query;

  // Un onglet inconnu retombe sur « Profil » plutôt que d'afficher une page vide. Une erreur
  // renvoyée par une action force l'onglet correspondant : sinon le message d'erreur s'afficherait
  // sur un onglet que l'utilisateur ne regarde pas.
  let tab: TabId = (TABS.find((item) => item.id === query.tab)?.id ?? "profil");
  if (pwError || pwSuccess || emailError || emailSuccess) tab = "email";
  if (profileError || profileSuccess || query.google) tab = "profil";
  if (deleteError) tab = "compte";

  const projects = (await projectStore.list(user.userId)).map(toProjectSummary);
  // Packs et achats sont lus par le MÊME store que les routes d'API : un seul chemin, jamais deux
  // sources qui pourraient afficher des prix différents (ticket « PAIEMENT RÉEL »).
  const [creditPacks, creditPurchases] = await Promise.all([billingStore.listActivePacks(), billingStore.listPurchases(user.userId)]);
  const paymentStatus = { available: Boolean(resolveStripe()), mode: resolveStripe()?.config.mode ?? null };
  const usage = await getAccountUsage(user.userId, projects.map((project) => project.id));
  const aiPolicy = clientAiPolicyStore.get(user.userId);
  const quotaUsage = await quotaStore.getUsage(user.userId, currentQuotaLimits(user.userId));
  const verified = await isEmailVerified(user);
  const profile = await getProfile(user);
  // Solde, historique et coût estimé de chaque capacité — la MÊME source que celle interrogée par
  // les écrans de génération (voir credit-service.ts), jamais un second calcul.
  const credits = await creditSnapshot(user.userId);
  const canEditAccount = user.userId !== "bootstrap-user";
  const isSuperAdmin = await isAdminUser(user.userId);
  // Garde du dernier super administrateur : la même condition que celle appliquée côté serveur par
  // deleteAccount(). Ici elle sert seulement à EXPLIQUER le refus à l'avance — la protection réelle
  // reste dans l'action, pas dans cet affichage.
  const isLastSuperAdmin = isSuperAdmin && canEditAccount && (await userStore.countSuperAdmins()) <= 1;

  return <AppShell>
    <PageHeader eyebrow={ui("Votre espace")} title={ui("Paramètres")} description={ui("Les réglages de votre espace Real3DRender.")} />

    {!verified && (
      <Card className="setting-row" style={{ borderColor: "var(--danger)" }}>
        <div><h3>{ui("Email non vérifié")}</h3><p>{ui("Les fonctionnalités IA (analyse de plan, Imagine, rendus, Photo Studio, vidéos) restent bloquées tant que ")}{user.email} {ui(" n'est pas confirmé via le lien reçu par email.")}</p></div>
      </Card>
    )}

    <nav className="catalog-filters settings-tabs" aria-label={ui("Sections des paramètres")}>
      {TABS.map((item) => <Link key={item.id} href={`/parametres?tab=${item.id}`} className={`filter ${tab === item.id ? "active" : ""}`} aria-current={tab === item.id ? "page" : undefined}>{ui(item.label)}</Link>)}
    </nav>

    {tab === "profil" && <>
      {/* Nom affiché/société sont réellement persistés (voir user-store.ts) — langue et
         notifications ne sont PAS proposées ici, aucune infrastructure réelle ne les prend en
         charge. */}
      <div className="subhead" style={{ marginTop: 24 }}><h2>{ui("Profil")}</h2></div>
      <Card className="setting-row" style={{ flexDirection: "column", alignItems: "stretch" }}>
        {canEditAccount ? (
          <form action={updateProfile}>
            {profileError && <p className="upload-error" role="alert">{ui(PROFILE_ERROR_MESSAGES[profileError] ?? "Une erreur est survenue.")}</p>}
            {profileSuccess && <p className="auth-success">{ui("Profil mis à jour.")}</p>}
            <div className="field"><label htmlFor="firstName">{ui("Prénom *")}</label><input id="firstName" name="firstName" required maxLength={120} autoComplete="given-name" defaultValue={profile.firstName ?? ""} /></div>
            <div className="field"><label htmlFor="lastName">{ui("Nom *")}</label><input id="lastName" name="lastName" required maxLength={120} autoComplete="family-name" defaultValue={profile.lastName ?? ""} /></div>
            <div className="field"><label htmlFor="phone">{ui("Téléphone · facultatif")}</label><input id="phone" name="phone" type="tel" maxLength={40} autoComplete="tel" defaultValue={profile.phone ?? profile.companyProfile?.phone ?? ""} /></div>
            <div className="field"><label htmlFor="displayName">{ui("NOM AFFICHÉ")}</label><input id="displayName" name="displayName" type="text" defaultValue={profile.displayName ?? ""} maxLength={120} placeholder={ui("Votre nom")} /></div>
            <div className="field"><label htmlFor="company">{ui("SOCIÉTÉ (FACULTATIF)")}</label><input id="company" name="company" type="text" defaultValue={profile.company ?? ""} maxLength={120} placeholder={ui("Nom de votre société")} /></div>
            <Button type="submit">{ui("Enregistrer ↗")}</Button>
          </form>
        ) : (
          <div><h3>{ui("Profil")}</h3><p>{ui("Le profil du compte d'amorçage n'est pas modifiable depuis cette interface.")}</p></div>
        )}
      </Card>

      {canEditAccount && publicAuthSecurity().googleEnabled && <Card style={{ marginTop: 24 }}>
        <h2>{ui("Connexion Google")}</h2><p>{ui("Associez le compte Google qui porte la même adresse email que votre compte Real3DRender. Après association, vous pourrez vous connecter avec Google.")}</p>
        {query.google === "linked" && <p className="auth-success" role="status">{ui("Compte Google associé. Vous pouvez maintenant l’utiliser pour vous connecter.")}</p>}
        {query.google === "error" && <p className="upload-error" role="alert">{ui("Association impossible. Choisissez le compte Google correspondant à l’adresse de votre profil, puis réessayez.")}</p>}
        <GoogleSignIn link />
      </Card>}

      {/* Mode d'utilisation (ticket « INSCRIPTION + CHOIX DU MODE UTILISATEUR ») : la même question
         qu'à l'inscription, modifiable ici. Le changement est appliqué au prochain chargement du
         tableau de bord ; il ne retire jamais l'accès à un outil. */}
      <div className="subhead" style={{ marginTop: 40 }}><h2>{ui("Mode d'utilisation")}</h2><p>{ui("Il personnalise votre espace de travail — l'ordre des raccourcis, les textes et les suggestions. Tous les outils restent accessibles, quel que soit le mode.")}</p></div>
      <Card className="setting-row" style={{ flexDirection: "column", alignItems: "stretch" }}>
        {canEditAccount
          ? <AccountModeForm initialMode={accountModeOrDefault(profile.accountMode)} />
          : <div><h3>{ui("Mode d'utilisation")}</h3><p>{ui("Non modifiable pour le compte d'amorçage.")}</p></div>}
      </Card>

      {/* Type de compte + profil entreprise : purement déclaratif — n'active aucune facturation ni
         permission avancée, seulement un profil affiché pour les comptes Pro. */}
      <div className="subhead" style={{ marginTop: 40 }}><h2>{ui("Type de compte")}</h2></div>
      <Card className="setting-row" style={{ flexDirection: "column", alignItems: "stretch" }}>
        {canEditAccount
          ? <AccountTypeForm initialType={profile.accountType ?? "particulier"} initialRole={profile.professionalRole} initialCompany={profile.companyProfile} />
          : <div><h3>{ui("Type de compte")}</h3><p>{ui("Non modifiable pour le compte d'amorçage.")}</p></div>}
      </Card>
    </>}

    {tab === "email" && <>
      <div className="subhead" style={{ marginTop: 24 }}><h2>{ui("Adresse email")}</h2></div>
      <Card className="setting-row" style={{ flexDirection: "column", alignItems: "stretch" }}>
        {canEditAccount ? (
          <form action={changeEmail}>
            <p style={{ color: "var(--text-muted)", fontSize: 12, marginBottom: 16 }}>{ui("Adresse actuelle : ")}{user.email}</p>
            {emailError && <p className="upload-error" role="alert">{ui(EMAIL_ERROR_MESSAGES[emailError] ?? "Une erreur est survenue.")}</p>}
            {emailSuccess && <p className="auth-success">{ui("Email mis à jour. Un lien de vérification a été envoyé à la nouvelle adresse.")}</p>}
            <div className="field"><label htmlFor="newEmail">{ui("NOUVELLE ADRESSE EMAIL")}</label><input id="newEmail" name="newEmail" type="email" required placeholder={ui("nouvelle@adresse.fr")} /></div>
            <div className="field"><label htmlFor="currentPassword">{ui("MOT DE PASSE ACTUEL (confirmation)")}</label><PasswordInput id="currentPassword" name="currentPassword" autoComplete="current-password" maxLength={128} required placeholder="••••••••" /></div>
            <Button type="submit">{ui("Changer d'email ↗")}</Button>
          </form>
        ) : (
          <div><h3>{ui("Email")}</h3><p>{ui("L'email du compte d'amorçage n'est pas modifiable depuis cette interface.")}</p></div>
        )}
      </Card>

      <div className="subhead" style={{ marginTop: 40 }}><h2>{ui("Sécurité")}</h2></div>
      <Card className="setting-row" style={{ flexDirection: "column", alignItems: "stretch" }}>
        {canEditAccount ? (
          <form action={changePassword}>
            <h3>{ui("Changer le mot de passe")}</h3>
            {pwError && <p className="upload-error" role="alert">{ui(PASSWORD_ERROR_MESSAGES[pwError] ?? "Une erreur est survenue.")}</p>}
            {pwSuccess && <p className="auth-success">{ui("Mot de passe mis à jour.")}</p>}
            <div className="field"><label htmlFor="oldPassword">{ui("MOT DE PASSE ACTUEL")}</label><PasswordInput id="oldPassword" name="oldPassword" autoComplete="current-password" maxLength={128} required placeholder="••••••••" /></div>
            <div className="field"><label htmlFor="newPassword">{ui("NOUVEAU MOT DE PASSE")}</label><PasswordInput id="newPassword" name="newPassword" autoComplete="new-password" maxLength={128} required minLength={8} placeholder={ui("8 caractères minimum")} /></div>
            <Button type="submit">{ui("Mettre à jour ↗")}</Button>
          </form>
        ) : (
          <div><h3>{ui("Changer le mot de passe")}</h3><p>{ui("Le compte d'amorçage n'est pas modifiable depuis cette interface (mot de passe défini par variable d'environnement serveur).")}</p></div>
        )}
      </Card>
    </>}

    {tab === "ia" && <>
      <Card className="setting-row"><div><h3>{ui("Mes autorisations IA")}</h3><p>{ui("Clés de l’application : ")}{ui(aiPolicy.platformAllowed ? "autorisées" : "désactivées par l’administrateur")}{ui(" · Clés personnelles : ")}{ui(aiPolicy.personalAllowed ? "autorisées" : "désactivées par l’administrateur")}</p><p>{ui("Les quotas ci-dessous s’appliquent aux deux sources de clés. Ils comptent les tentatives admises, même en cas d’échec du fournisseur, et sont remis à zéro le 1er du mois en UTC.")}</p></div></Card>
      {/* Ouvert à TOUS les comptes authentifiés — particulier, professionnel, admin, super_admin.
         Le chiffrement est celui déjà en place pour /admin/providers (AES-256-GCM, clé dérivée
         d'AUTH_SESSION_SECRET) ; la propriété est garantie côté serveur, l'identifiant utilisateur
         venant toujours de la session et jamais d'un paramètre. */}
      <div className="subhead" style={{ marginTop: 24 }}><h2>{ui("Mes clés API")}</h2><p>{ui("Utilisez votre propre compte fournisseur pour vos générations, ou restez sur les crédits Real3DRender.")}</p></div>
      <Card className="setting-row" style={{ flexDirection: "column", alignItems: "stretch" }}>
        {canEditAccount
          ? <ApiKeysPanel />
          : <div><h3>{ui("Mes clés API")}</h3><p>{ui("Le compte d'amorçage ne gère pas de clé personnelle depuis cette interface.")}</p></div>}
      </Card>

      {/* Quotas mensuels réels (voir quota-store.ts), jamais des chiffres de démonstration. */}
      <div className="subhead" style={{ marginTop: 40 }}><h2>{ui("Quotas ce mois-ci")}</h2></div>
      <div className="settings-list">
        {(Object.keys(quotaUsage.capabilities) as QuotaCapability[]).map((capability) => {
          const { used, limit } = quotaUsage.capabilities[capability];
          return <Card className="setting-row" key={capability}><div><h3>{ui(CAPABILITY_LABELS[capability])}</h3><p>{used} / {limit} {ui(" utilisé")}{ui(used > 1 ? "s" : "")} {ui(" ce mois-ci")}</p></div></Card>;
        })}
      </div>
    </>}

    {tab === "credits" && <>
      {/* CRÉDITS REAL3DRENDER (ticket « CRÉDITS + ESTIMATION DU COÛT IA »).
         Le solde et l'historique sont RÉELS : ils viennent du ledger (credit-store.ts), pas d'un
         chiffre d'illustration. Le coût de chaque capacité vient de la grille du Super Admin,
         résolue pour le modèle réellement utilisé — sans grille, l'écran dit « Coût non
         disponible » plutôt qu'un prix inventé, et rien n'est débité. */}
      <div className="subhead" style={{ marginTop: 24 }}><h2>{ui("Crédits Real3DRender")}</h2><p>{ui("Le solde utilisé par les générations qui passent par les clés de la plateforme.")}</p></div>
      <Card className="setting-row" style={{ flexDirection: "column", alignItems: "stretch" }}>
        <div className="credit-balance">
          <strong>{ui(formatCredits(credits.balance))}</strong>
          {credits.held > 0 && <small>{ui("dont ")}{ui(formatCredits(credits.held))} {ui(" retenus par une génération en cours")}</small>}
        </div>
        <p className="page-description" style={{ margin: 0 }}>{ui("Les crédits servent aux générations IA payantes de Real3DRender — analyse de plan, rendu, Photo Studio, vidéo. Une génération lancée avec VOTRE clé API n'en consomme aucun.")}</p>
      </Card>

      <div className="subhead" style={{ marginTop: 36 }}><h2>{ui("Acheter des crédits")}</h2><p>{ui("Le paiement est traité par Stripe. Les crédits sont ajoutés à votre solde après confirmation du paiement.")}</p></div>
      <CreditPurchasePanel packs={creditPacks} purchases={creditPurchases.map(toPurchaseView)} payment={paymentStatus} />

      <div className="subhead" style={{ marginTop: 36 }}><h2>{ui("Coût par génération")}</h2><p>{ui("Ce qui sera débité, et le quota anti-abus mensuel — deux choses distinctes.")}</p></div>
      <div className="settings-list">
        {credits.capabilities.map((entry) => (
          <Card className="setting-row" key={entry.capability}>
            <div>
              <h3>{ui(entry.label)}</h3>
              <p>{ui(entry.personalKey ? PERSONAL_KEY_NOTICE : formatCreditEstimate(entry.estimate))}{ui(entry.model ? ` · ${entry.model}` : "")}</p>
            </div>
            <span className="badge badge-neutral">{ui("Quota ")}{entry.quota.used}/{entry.quota.limit}</span>
          </Card>
        ))}
      </div>

      <div className="subhead" style={{ marginTop: 36 }}><h2>{ui("Historique des crédits")}</h2><p>{ui("Chaque mouvement du solde — achats, générations, restitutions.")}</p></div>
      <Card className="setting-row" style={{ flexDirection: "column", alignItems: "stretch" }}>
        {credits.entries.length === 0
          ? <p className="page-description" style={{ margin: 0 }}>{ui("Aucun mouvement pour l'instant.")}</p>
          : <div className="credit-scroll"><table className="credit-table">
            <thead><tr><th>{ui("Date")}</th><th>{ui("Opération")}</th><th>{ui("Fournisseur / modèle")}</th><th style={{ textAlign: "right" }}>{ui("Crédits")}</th></tr></thead>
            <tbody>
              {credits.entries.map((entry) => (
                <tr key={entry.id}>
                  <td>{ui(new Date(entry.at).toLocaleString(ui.formatLocale, { dateStyle: "short", timeStyle: "short" }))}</td>
                  <td>{ui(CREDIT_ENTRY_LABELS[entry.kind])}{ui(entry.capability ? ` · ${CAPABILITY_LABELS[entry.capability]}` : "")}{entry.note ? <small>{ui(entry.note)}</small> : null}</td>
                  <td>{ui(entry.provider ?? "—")}{entry.model ? <small>{ui(entry.model)}</small> : null}</td>
                  <td className="credit-amount" data-kind={entry.kind}>{ui(entry.kind === "debit" || entry.kind === "adjustment" ? "−" : "+")}{entry.credits}<small>{ui("solde ")}{entry.balanceAfter}</small></td>
                </tr>
              ))}
            </tbody>
          </table></div>}
      </Card>
    </>}

    {tab === "preferences" && <>
      <div className="subhead" style={{ marginTop: 24 }}><h2>{ui("Préférences")}</h2></div>
      <div className="settings-list">
        <Link href="/parametres?tab=credits" className="card setting-row" style={{ display: "flex", color: "inherit", textDecoration: "none" }}><div><h3>{ui("Crédits & consommation")}</h3><p>{ui("Consultez votre solde, vos tarifs et l’historique de vos crédits.")}</p></div><span className="arrow" aria-hidden="true">→</span></Link>
        {/* Accès discret à l'aide depuis l'espace authentifié : la sidebar desktop a sa propre
           entrée « Aide », masquée sur mobile — ce lien reste le seul chemin mobile vers /aide. */}
        <Link href="/aide" className="card setting-row" style={{ display: "flex", color: "inherit", textDecoration: "none" }}><div><h3>{ui("Aide")}</h3><p>{ui("Questions fréquentes et parcours pas à pas.")}</p></div><span className="arrow">↗</span></Link>
      </div>
    </>}

    {tab === "compte" && <>
      <div className="subhead" style={{ marginTop: 24 }}><h2>{ui("Votre compte")}</h2></div>
      <div className="settings-list">
        <Card className="setting-row"><div><h3>{ui("Adresse email")}</h3><p>{user.email}{ui(verified ? "" : " — non vérifiée")}</p></div></Card>
        <Card className="setting-row"><div><h3>{ui("Projets")}</h3><p>{projects.length} {ui(" projet")}{ui(projects.length > 1 ? "s" : "")}</p></div></Card>
        <Card className="setting-row"><div><h3>{ui("Stockage")}</h3><p>{ui(formatBytes(usage.bytesUsed))} / {ui(formatBytes(STORAGE_QUOTA_BYTES))}</p></div></Card>
        {isSuperAdmin && <Card className="setting-row"><div><h3>{ui("Rôle")}</h3><p>{ui("Super administrateur")}</p></div></Card>}
      </div>

      <div className="subhead" style={{ marginTop: 40 }}><h2>{ui("Zone dangereuse")}</h2></div>
      <Card className="setting-row danger-zone" style={{ flexDirection: "column", alignItems: "stretch" }}>
        {deleteError && <p className="upload-error" role="alert">{ui(DELETE_ERROR_MESSAGES[deleteError] ?? "Le compte n'a pas été supprimé.")}</p>}
        <h3>{ui("Supprimer mon compte")}</h3>
        <p className="danger-zone-text">
          {ui("Cette action est définitive. Sont supprimés : votre session, vos clés API personnelles, vos projets et leurs plans, vos rendus, vos vidéos, vos produits privés et vos fichiers. Vos produits ")}<strong>{ui("publiés")}</strong> {ui(" ne sont pas détruits mais ")}<strong>{ui("dépubliés")}</strong> {ui(" — ils peuvent être utilisés dans la scène d'un autre utilisateur, et les effacer casserait son projet.")}</p>
        {!canEditAccount
          ? <p className="danger-zone-text">{ui("Le compte d'amorçage vit dans une variable d'environnement serveur : il n'y a rien à supprimer ici.")}</p>
          : isLastSuperAdmin
            ? <p className="danger-zone-text" role="status" data-testid="last-admin-guard">{ui("Vous êtes le ")}<strong>{ui("dernier super administrateur")}</strong>{ui(". La suppression est refusée tant qu'un autre compte n'a pas ce rôle : sans administrateur, la plateforme ne serait plus administrable.")}</p>
            : <DeleteAccountForm />}
      </Card>
    </>}
  </AppShell>;
}
