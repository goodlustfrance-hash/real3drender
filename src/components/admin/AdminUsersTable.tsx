"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { ClientAiAccess } from "./ClientAiAccess";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { AdminUserView } from "@/lib/auth/users";
import { ACCOUNT_MODE_IDENTITY_LABELS } from "@/lib/workspace/account-identity";
import { accountModeOrDefault } from "@/lib/auth/account-mode";

/** Console Utilisateurs (ticket « FINITION ADMIN & VITRINE », points 3 et 4).
 *
 *  Deux informations que cet écran ne confondra jamais :
 *   — le MODE D'UTILISATION (Particulier, Architecte / Cabinet, Vendeur / Fabricant…), une
 *     préférence d'affichage que la personne choisit elle-même ;
 *   — le RÔLE SYSTÈME (Utilisateur, Administrateur, Super administrateur), un droit de sécurité que
 *     seul un super administrateur accorde.
 *  Elles vivent dans deux champs distincts du compte, s'affichent sur deux lignes distinctes, et
 *  aucune action de cet écran ne fait passer de l'une à l'autre — c'est écrit noir sur blanc dans
 *  la confirmation.
 *
 *  Les actions RÉELLES restent côté serveur (voir admin-users-handler.ts : requireSuperAdmin pour
 *  le rôle, la suspension et la suppression, refus explicite d'accorder super_admin). Ce composant
 *  ne fait que les demander clairement. */

const ROLE_LABELS = { super_admin: "Super administrateur", admin: "Administrateur", user: "Utilisateur" } as const;

/** Ce que l'accès administrateur permet RÉELLEMENT — la liste des sections de la console, pas une
 *  promesse vague. Affichée dans la confirmation pour que la décision soit prise en connaissance
 *  de cause. */
const ADMIN_GRANTS = [
  "Voir et gérer les comptes utilisateurs",
  "Gérer le catalogue commun, le portfolio, les témoignages et la médiathèque",
  "Consulter l'usage IA, les crédits et la configuration de la plateforme",
];

type Pending =
  | { kind: "grant"; user: AdminUserView }
  | { kind: "revoke"; user: AdminUserView }
  | { kind: "suspend"; user: AdminUserView }
  | { kind: "delete"; user: AdminUserView };

function roleOf(user: AdminUserView): keyof typeof ROLE_LABELS {
  return user.role === "super_admin" ? "super_admin" : user.role === "admin" ? "admin" : "user";
}
function organisationOf(user: AdminUserView): string | null {
  return user.company?.trim() || user.companyName?.trim() || null;
}

export function AdminUsersTable({ users, currentUserId, projectCounts }: { users: AdminUserView[]; currentUserId: string; projectCounts?: Record<string, number> }) {
  const ui = useTranslations();

  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);

  async function send(id: string, init: RequestInit) {
    setError("");
    setBusyId(id);
    try {
      const response = await fetch(`/api/admin/users/${id}`, init);
      const payload = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) setError(payload.error ?? "Une erreur est survenue.");
      else router.refresh();
    } catch {
      setError("Une erreur est survenue.");
    } finally {
      setBusyId(null);
      setPending(null);
    }
  }
  const patch = (id: string, body: Record<string, unknown>) => send(id, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

  function confirmPending() {
    if (!pending) return;
    const { kind, user } = pending;
    // Une seule décision accordable ici : « admin ». Le serveur refuse de toute façon super_admin
    // (SUPER_ADMIN_NOT_GRANTABLE) — cette valeur n'est pas une garantie, c'est une cohérence.
    if (kind === "grant") void patch(user.id, { role: "admin" });
    else if (kind === "revoke") void patch(user.id, { role: null });
    else if (kind === "suspend") void patch(user.id, { suspended: !user.suspended });
    else void send(user.id, { method: "DELETE" });
  }

  return <div className="admin-users">
    {error && <p className="upload-error" role="alert">{ui(error)}</p>}
    {users.map((user) => {
      const isSelf = user.id === currentUserId || user.id === "bootstrap-user";
      const role = roleOf(user);
      const organisation = organisationOf(user);
      const projects = projectCounts?.[user.id];
      return <article className="card user-card" key={user.id} data-user-role={role}>
        <header className="user-card-head">
          <div className="user-card-identity">
            <h3>{user.displayName?.trim() || user.email}</h3>
            {user.displayName?.trim() && <p className="user-card-email">{user.email}</p>}
            {organisation && <p className="user-card-org">{organisation}</p>}
          </div>
          <div className="user-card-flags">
            <span className={`badge ${user.suspended ? "badge-danger" : "badge-green"}`}>{ui(user.suspended ? "Suspendu" : "Actif")}</span>
            <span className={`badge ${user.emailVerified ? "badge-neutral" : "badge-warm"}`}>{ui(user.emailVerified ? "Email vérifié" : "Email non vérifié")}</span>
          </div>
        </header>

        {/* Les deux natures, l'une sous l'autre, jamais fusionnées en une seule étiquette. */}
        <dl className="user-card-facts">
          <div><dt>{ui("Mode d'utilisation")}</dt><dd data-user-mode>{ui(ACCOUNT_MODE_IDENTITY_LABELS[accountModeOrDefault(user.accountMode)])}</dd></div>
          <div><dt>{ui("Rôle système")}</dt><dd data-user-role-label>{ui(ROLE_LABELS[role])}</dd></div>
          <div><dt>{ui("Inscrit le")}</dt><dd>{ui(new Date(user.createdAt).toLocaleDateString(ui.formatLocale, { day: "2-digit", month: "long", year: "numeric" }))}</dd></div>
          {projects !== undefined && <div><dt>{ui("Projets")}</dt><dd>{projects}</dd></div>}
        </dl>

        {!isSelf && <div className="user-card-actions">
          {role === "user" && <button type="button" className="button button-secondary" disabled={busyId === user.id} onClick={() => setPending({ kind: "grant", user })}>{ui("Donner accès à l'administration")}</button>}
          {role === "admin" && <button type="button" className="button button-secondary" data-danger disabled={busyId === user.id} onClick={() => setPending({ kind: "revoke", user })}>{ui("Retirer l'accès administrateur")}</button>}
          {role === "super_admin" && <p className="user-card-locked">{ui("Super administrateur — son accès ne se retire pas depuis cet écran.")}</p>}
          <div className="user-card-danger">
            <button type="button" className="button button-quiet" data-danger disabled={busyId === user.id} onClick={() => setPending({ kind: "suspend", user })}>{ui(user.suspended ? "Réactiver le compte" : "Suspendre")}</button>
            <button type="button" className="button button-quiet" data-danger data-action="delete-user" disabled={busyId === user.id} onClick={() => setPending({ kind: "delete", user })}>{ui("Supprimer")}</button>
          </div>
        </div>}
        {isSelf && <p className="user-card-locked">{ui("Votre propre compte — les actions d'administration se font depuis Paramètres.")}</p>}
        <ClientAiAccess userId={user.id} />
      </article>;
    })}
    {users.length === 0 && <div className="empty-state"><h3>{ui("Aucun compte")}</h3><p>{ui("Les inscriptions apparaîtront ici.")}</p></div>}

    {pending && <ConfirmDialog pending={pending} busy={busyId === pending.user.id} onCancel={() => setPending(null)} onConfirm={confirmPending} />}
  </div>;
}

function ConfirmDialog({ pending, busy, onCancel, onConfirm }: { pending: Pending; busy: boolean; onCancel: () => void; onConfirm: () => void }) {
  const ui = useTranslations();

  const { kind, user } = pending;
  const role = roleOf(user);
  const name = user.displayName?.trim() || user.email;
  const title = kind === "grant" ? "Donner les droits Administrateur à cet utilisateur ?"
    : kind === "revoke" ? "Retirer l'accès administrateur ?"
    : kind === "suspend" ? (user.suspended ? "Réactiver ce compte ?" : "Suspendre ce compte ?")
    : "Supprimer définitivement ce compte ?";
  const nextRole = kind === "grant" ? ROLE_LABELS.admin : kind === "revoke" ? ROLE_LABELS.user : ROLE_LABELS[role];

  return <div className="modal-backdrop" role="presentation" onClick={onCancel}>
    <div className="product-modal confirm-modal" role="dialog" aria-modal="true" aria-label={ui(title)} onClick={(event) => event.stopPropagation()}>
      <button className="modal-close" onClick={onCancel} aria-label={ui("Fermer")}>×</button>
      <p className="eyebrow">{ui(kind === "delete" ? "Action irréversible" : "Confirmation")}</p>
      <h2>{ui(title)}</h2>

      <dl className="confirm-facts">
        <div><dt>{ui("Personne concernée")}</dt><dd>{ui(name)}<br /><span className="confirm-muted">{user.email}</span></dd></div>
        <div><dt>{ui("Rôle actuel")}</dt><dd>{ui(ROLE_LABELS[role])}</dd></div>
        {(kind === "grant" || kind === "revoke") && <div><dt>{ui("Nouveau rôle")}</dt><dd>{ui(nextRole)}</dd></div>}
        <div><dt>{ui("Mode d'utilisation")}</dt><dd>{ui(ACCOUNT_MODE_IDENTITY_LABELS[accountModeOrDefault(user.accountMode)])}</dd></div>
      </dl>

      {kind === "grant" && <>
        <p className="confirm-lede">{ui("Ce compte pourra :")}</p>
        <ul className="confirm-list">{ADMIN_GRANTS.map((grant) => <li key={grant}>{ui(grant)}</li>)}</ul>
        <p className="confirm-note">{ui("Cette action ne change pas son mode d'utilisation. Elle n'accorde pas le rôle Super administrateur : accorder ou retirer un accès, suspendre et supprimer un compte restent réservés au super administrateur.")}</p>
      </>}
      {kind === "revoke" && <p className="confirm-note">{ui("Ce compte redevient un utilisateur normal : la console d'administration lui sera refusée dès sa prochaine requête. Ses projets, ses fichiers et son mode d'utilisation ne changent pas.")}</p>}
      {kind === "suspend" && <p className="confirm-note">{ui(user.suspended ? "Le compte pourra de nouveau se connecter. Ses données n'ont jamais été touchées." : "Le compte ne pourra plus se connecter et ses sessions en cours deviennent immédiatement invalides. Ses données sont conservées.")}</p>}
      {kind === "delete" && <p className="confirm-note confirm-danger">{ui("Ses projets, rendus, vidéos, clés API et fichiers seront effacés, ses sessions immédiatement invalidées, et il ne pourra plus se connecter. Cette action est irréversible.")}</p>}

      <div className="confirm-actions">
        <button type="button" className="button button-secondary" onClick={onCancel}>{ui("Annuler")}</button>
        <button type="button" className={`button ${kind === "delete" || kind === "revoke" ? "button-danger" : "button-primary"}`} disabled={busy} onClick={onConfirm}>
          {ui(kind === "grant" ? "Donner l'accès" : kind === "revoke" ? "Retirer l'accès" : kind === "suspend" ? (user.suspended ? "Réactiver" : "Suspendre") : "Supprimer définitivement")}
        </button>
      </div>
    </div>
  </div>;
}
