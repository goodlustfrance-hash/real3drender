// Identité du compte affichée en tête du tableau de bord (ticket « FINITION PRODUIT — IDENTITÉ SUR
// LE DASHBOARD »).
//
// SÉCURITÉ, avant tout le reste : ce module ne connaît QUE le mode d'utilisation (`accountMode`,
// une préférence d'affichage choisie librement — voir account-mode.ts) et des champs déclaratifs
// (nom affiché, société). Il n'accepte, ne lit et n'affiche AUCUN rôle : « super_admin » est un
// droit de sécurité, jamais une étiquette de profil, et confondre les deux dans un en-tête serait
// le premier pas vers un droit déduit d'un libellé. Le tableau de bord ne passe donc rien d'autre
// que ce que décrit AccountIdentityInput.
//
// Le module est PUR : aucune lecture disque, aucune dépendance next/*. Il décide seulement de ce
// qui est écrit, à partir de ce que le compte a RÉELLEMENT renseigné — jamais un nom inventé, un
// prénom deviné à partir d'une adresse, ni une société supposée.
import type { AccountMode } from "../auth/account-mode.ts";

/** Libellés du ticket, volontairement plus courts que ceux du catalogue d'inscription (qui décrit
 *  aussi les métiers voisins, ex. « Designer / Décorateur / Graphiste 3D ») : en tête de tableau de
 *  bord, c'est une signature, pas une définition. */
export const ACCOUNT_MODE_IDENTITY_LABELS: Record<AccountMode, string> = {
  individual: "Particulier",
  architecture: "Architecte / Cabinet",
  design: "Designer / Décorateur",
  real_estate: "Promoteur / Immobilier",
  seller: "Vendeur / Fabricant",
};

export interface AccountIdentityInput {
  email: string;
  mode: AccountMode;
  /** Nom affiché, saisi dans les paramètres. Facultatif : la plupart des comptes n'en ont pas. */
  displayName?: string;
  /** Société déclarée dans le profil. */
  company?: string;
  /** Nom du profil entreprise (comptes Pro) — utilisé seulement si `company` est vide. */
  companyName?: string;
  /** Nom du cabinet, tel qu'il signe les DAT (voir cabinet-store.ts) : c'est l'organisation la plus
   *  « officielle » dont dispose un compte architecte, elle prime donc sur les deux précédentes. */
  cabinetName?: string;
}

export interface AccountIdentity {
  /** Ligne 1, telle qu'elle est écrite : « Bienvenue, Sophie Martin » ou, faute de nom, le nom de
   *  l'organisation seule (« Maison Nova ») — jamais « Bienvenue, » suivi d'un vide. */
  title: string;
  /** Ligne 2 : le mode, et l'organisation quand elle n'a pas déjà servi de titre. */
  subtitle: string;
  modeLabel: string;
  organisation: string | null;
  /** `true` quand aucun nom ni aucune société n'est renseigné : le titre retombe alors sur la
   *  partie locale de l'adresse. L'appelant peut proposer de compléter le profil — jamais inventer
   *  un nom à la place. */
  isFallback: boolean;
}

function clean(value: string | undefined): string {
  return typeof value === "string" ? value.trim() : "";
}

/** Partie locale de l'adresse, telle quelle : c'est ce que la personne a choisi comme adresse, donc
 *  la seule chose honnête à afficher quand elle n'a rien renseigné d'autre. Aucune tentative d'en
 *  extraire un prénom, de le capitaliser ou de séparer un « prenom.nom » : on n'invente pas une
 *  identité à partir d'une adresse email. */
function localPart(email: string): string {
  const at = email.indexOf("@");
  return (at > 0 ? email.slice(0, at) : email).trim();
}

export function accountIdentity(input: AccountIdentityInput): AccountIdentity {
  const modeLabel = ACCOUNT_MODE_IDENTITY_LABELS[input.mode];
  const organisation = clean(input.cabinetName) || clean(input.company) || clean(input.companyName) || null;
  const name = clean(input.displayName);

  if (name) return { title: `Bienvenue, ${name}`, subtitle: organisation ? `${modeLabel} — ${organisation}` : modeLabel, modeLabel, organisation, isFallback: false };
  // Pas de nom mais une organisation : c'est ELLE qui devient la signature — « Bienvenue, » suivi
  // d'un nom de société sonnerait faux.
  if (organisation) return { title: organisation, subtitle: modeLabel, modeLabel, organisation, isFallback: false };
  return { title: `Bienvenue, ${localPart(input.email)}`, subtitle: modeLabel, modeLabel, organisation: null, isFallback: true };
}
