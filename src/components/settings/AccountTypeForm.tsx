"use client";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { updateAccountType } from "@/app/parametres/actions";
import { PROFESSIONAL_ROLES, type ProfessionalRole } from "@/lib/auth/professional-roles";

type AccountType = "particulier" | "architecte" | "vendeur";

const OPTIONS: Array<{ value: AccountType; label: string; copy: string }> = [
  { value: "particulier", label: "Particulier", copy: "Appartement ou maison personnelle." },
  { value: "architecte", label: "Architecte / Studio", copy: "Gestion de projets clients." },
  { value: "vendeur", label: "Vendeur / Marque", copy: "Gestion d'un catalogue produits." },
];

/** Type de compte + profil professionnel + profil entreprise (étape "MASTER PRODUCT PASS", point
 *  12) : les champs Pro n'apparaissent que pour un compte non-Particulier — jamais affichés comme
 *  pertinents pour un Particulier. Même liste PROFESSIONAL_ROLES que l'inscription (SignupForm) —
 *  source unique, jamais dupliquée. */
export function AccountTypeForm({ initialType, initialRole, initialCompany }: { initialType: AccountType; initialRole?: ProfessionalRole; initialCompany?: { name?: string; website?: string; description?: string; phone?: string } }) {
  const [accountType, setAccountType] = useState<AccountType>(initialType);
  const isPro = accountType !== "particulier";

  return <form action={updateAccountType}>
    <div className="profile-select">
      {OPTIONS.map((option) => (
        <label key={option.value}>
          <input type="radio" name="accountType" value={option.value} checked={accountType === option.value} onChange={() => setAccountType(option.value)} />
          <strong>{option.label}</strong> — {option.copy}
        </label>
      ))}
    </div>
    {isPro && <>
      <div className="field">
        <label htmlFor="professionalRole">VOTRE PROFIL</label>
        <select id="professionalRole" name="professionalRole" defaultValue={initialRole ?? ""}>
          <option value="" disabled>Choisissez un profil</option>
          {PROFESSIONAL_ROLES.map((role) => <option key={role.value} value={role.value}>{role.label}</option>)}
        </select>
      </div>
      <div className="field"><label htmlFor="companyName">NOM DE L&apos;ENTREPRISE</label><input id="companyName" name="companyName" defaultValue={initialCompany?.name ?? ""} maxLength={120} /></div>
      <div className="field"><label htmlFor="companyWebsite">SITE WEB</label><input id="companyWebsite" name="companyWebsite" type="url" defaultValue={initialCompany?.website ?? ""} placeholder="https://…" /></div>
      <div className="field"><label htmlFor="companyPhone">TÉLÉPHONE</label><input id="companyPhone" name="companyPhone" defaultValue={initialCompany?.phone ?? ""} /></div>
      <div className="field"><label htmlFor="companyDescription">DESCRIPTION</label><textarea id="companyDescription" name="companyDescription" rows={3} defaultValue={initialCompany?.description ?? ""} /></div>
    </>}
    <Button type="submit">Enregistrer ↗</Button>
  </form>;
}
