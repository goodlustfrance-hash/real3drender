// Identité du CABINET qui produit les documents (ticket « COUPES / FAÇADES + DAT PDF », section
// « IDENTITÉ CABINET / LOGO DANS LE DAT »).
//
// Module PUR : aucune lecture disque, aucun secret, importable depuis un composant client. Il ne
// décrit QUE des informations que le titulaire du compte a lui-même renseignées — jamais une
// donnée réglementaire devinée, jamais un numéro professionnel fabriqué (point 10 du ticket : un
// DAT n'est pas un document officiel et ne doit jamais en avoir l'apparence).
export interface CabinetLogo {
  mimeType: string;
  byteSize: number;
  updatedAt: string;
  /** Nom du fichier tel que déposé, uniquement pour l'affichage dans les paramètres. */
  filename: string;
}

export interface CabinetIdentity {
  name: string;
  address: string;
  email: string;
  phone: string;
  website: string;
  /** Informations légales/professionnelles LIBREMENT saisies (n° d'ordre, SIRET, assurance…).
   *  Jamais vérifiées ni générées : ce champ est recopié tel quel dans le cartouche du DAT. */
  legalInfo: string;
  logo: CabinetLogo | null;
  updatedAt: string | null;
}

export const EMPTY_CABINET_IDENTITY: CabinetIdentity = { name: "", address: "", email: "", phone: "", website: "", legalInfo: "", logo: null, updatedAt: null };

export const CABINET_LIMITS = { name: 90, address: 200, email: 120, phone: 40, website: 120, legalInfo: 400 } as const;

/** Formats de logo acceptés. Le PNG et le JPEG sont les deux formats qu'un cabinet fournit en
 *  pratique ; le WEBP est accepté parce que le reste du produit le manipule déjà. Le SVG est
 *  volontairement EXCLU : c'est un document exécutable (scripts, références externes), et il n'a
 *  aucun intérêt ici puisque le logo finit rastérisé dans le PDF. */
export const CABINET_LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export const CABINET_LOGO_MAX_BYTES = 4 * 1024 * 1024;

const trim = (value: unknown, max: number): string => (typeof value === "string" ? value.trim().slice(0, max) : "");

/** Normalise une saisie utilisateur. Ne valide PAS le contenu (une adresse e-mail mal écrite reste
 *  la saisie de l'utilisateur, affichée telle quelle) — elle borne seulement les longueurs et retire
 *  les sauts de ligne des champs qui tiennent sur une ligne dans un cartouche. */
export function sanitizeCabinetIdentity(input: unknown, previous: CabinetIdentity = EMPTY_CABINET_IDENTITY): CabinetIdentity {
  const source = (typeof input === "object" && input !== null ? input : {}) as Record<string, unknown>;
  const line = (value: unknown, max: number) => trim(value, max).replace(/[\r\n]+/g, " ");
  return {
    name: line(source.name, CABINET_LIMITS.name),
    address: trim(source.address, CABINET_LIMITS.address).replace(/[\r\n]+/g, ", "),
    email: line(source.email, CABINET_LIMITS.email),
    phone: line(source.phone, CABINET_LIMITS.phone),
    website: line(source.website, CABINET_LIMITS.website),
    legalInfo: trim(source.legalInfo, CABINET_LIMITS.legalInfo),
    // Le logo n'est JAMAIS modifié par une écriture de formulaire : il a sa propre route (dépôt et
    // suppression explicites), pour qu'un enregistrement d'identité ne puisse pas l'effacer par
    // accident ni en fabriquer un.
    logo: previous.logo,
    updatedAt: new Date().toISOString(),
  };
}

export function readCabinetIdentity(value: unknown): CabinetIdentity {
  if (typeof value !== "object" || value === null) return EMPTY_CABINET_IDENTITY;
  const source = value as Record<string, unknown>;
  const logo = typeof source.logo === "object" && source.logo !== null ? (source.logo as Record<string, unknown>) : null;
  return {
    name: trim(source.name, CABINET_LIMITS.name),
    address: trim(source.address, CABINET_LIMITS.address),
    email: trim(source.email, CABINET_LIMITS.email),
    phone: trim(source.phone, CABINET_LIMITS.phone),
    website: trim(source.website, CABINET_LIMITS.website),
    legalInfo: trim(source.legalInfo, CABINET_LIMITS.legalInfo),
    logo: logo && typeof logo.mimeType === "string" && typeof logo.updatedAt === "string"
      ? { mimeType: logo.mimeType, byteSize: typeof logo.byteSize === "number" ? logo.byteSize : 0, updatedAt: logo.updatedAt, filename: typeof logo.filename === "string" ? logo.filename : "logo" }
      : null,
    updatedAt: typeof source.updatedAt === "string" ? source.updatedAt : null,
  };
}

/** Le cabinet a-t-il RÉELLEMENT été renseigné ? Sert à décider si le DAT porte l'identité du
 *  cabinet ou le repli Real3DRender — jamais à inventer un nom. */
export function hasCabinetIdentity(identity: CabinetIdentity): boolean {
  return identity.name.length > 0;
}

/** Lignes de contact du cartouche, dans l'ordre, sans jamais laisser de ligne vide. */
export function cabinetContactLines(identity: CabinetIdentity): string[] {
  return [identity.address, [identity.phone, identity.email].filter(Boolean).join(" · "), identity.website, identity.legalInfo].filter((line) => line.length > 0);
}
