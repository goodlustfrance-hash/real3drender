import { isAccountMode, type AccountMode } from "./account-mode.ts";
import { ForbiddenError } from "./errors.ts";
import type { AuthenticatedUser } from "./users.ts";

export interface ProfessionProfile { accountMode?: unknown; professionalRole?: unknown; accountType?: unknown }

/** The old "architecte" bucket also includes decorators: it cannot grant cabinet access. */
export function professionMode(profile: ProfessionProfile): AccountMode {
  if (isAccountMode(profile.accountMode)) return profile.accountMode;
  if (["architecte", "cabinet-architecture"].includes(String(profile.professionalRole))) return "architecture";
  if (["vendeur-marque", "fabricant"].includes(String(profile.professionalRole)) || profile.accountType === "vendeur") return "seller";
  if (profile.professionalRole === "promoteur") return "real_estate";
  if (["architecte-interieur", "designer", "decorateur", "graphiste-3d", "autre"].includes(String(profile.professionalRole))) return "design";
  return "individual";
}

export function canAccessCabinet(profile: ProfessionProfile): boolean { return professionMode(profile) === "architecture"; }

export function createRequireArchitect(requireUser: () => Promise<AuthenticatedUser>, getProfile: (user: AuthenticatedUser) => Promise<ProfessionProfile>) {
  return async () => {
    const user = await requireUser();
    if (!canAccessCabinet(await getProfile(user))) throw new ForbiddenError();
    return user;
  };
}

export const PROFESSION_WORKSPACES: Record<AccountMode, string> = {
  individual: "Mes présentations", architecture: "Présentations du cabinet", design: "Mon studio créatif",
  real_estate: "Mon espace immobilier", seller: "Mon espace vendeur",
};
