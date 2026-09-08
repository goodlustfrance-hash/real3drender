// Liste des profils professionnels demandée à l'inscription (étape "MASTER PRODUCT PASS", point
// 12) et réutilisée dans /parametres (AccountTypeForm) — une seule source de vérité, jamais deux
// listes qui pourraient diverger. `professionalRole` est purement déclaratif (affiché à l'admin et
// sur le profil Pro) ; `accountType` reste le bucket technique existant ("architecte" | "vendeur")
// dont dépend la gestion du catalogue vendeur — deriveAccountType() relie les deux sans dupliquer
// de logique d'autorisation.
export const PROFESSIONAL_ROLES = [
  { value: "architecte", label: "Architecte" },
  { value: "cabinet-architecture", label: "Cabinet d'architecture" },
  { value: "architecte-interieur", label: "Architecte d'intérieur" },
  { value: "designer", label: "Designer" },
  { value: "decorateur", label: "Décorateur" },
  { value: "graphiste-3d", label: "Graphiste / artiste 3D" },
  { value: "promoteur", label: "Promoteur immobilier" },
  { value: "vendeur-marque", label: "Vendeur / marque" },
  { value: "fabricant", label: "Fabricant" },
  { value: "autre", label: "Autre professionnel" },
] as const;

export type ProfessionalRole = (typeof PROFESSIONAL_ROLES)[number]["value"];

export function isProfessionalRole(value: string): value is ProfessionalRole {
  return PROFESSIONAL_ROLES.some((role) => role.value === value);
}

// Seuls "vendeur-marque" et "fabricant" ont réellement besoin de la gestion catalogue vendeur ;
// tout autre profil pro rejoint le bucket "architecte" existant (gestion de projets clients).
export function deriveAccountType(role: ProfessionalRole | undefined): "architecte" | "vendeur" {
  return role === "vendeur-marque" || role === "fabricant" ? "vendeur" : "architecte";
}
