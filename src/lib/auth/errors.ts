// Isolé de session.ts (qui importe next/headers) : ce module reste chargeable tel quel par les
// tests exécutés en Node nu, sans passer par le résolveur de modules de Next.js.
export class AuthError extends Error { constructor() { super("UNAUTHENTICATED"); this.name = "AuthError"; } }

// Sous-classe d'AuthError (étape "LAUNCH READY" : vérification d'email) : un utilisateur non
// vérifié EST authentifié (session valide), donc distinct d'AuthError pour un message/statut HTTP
// précis (403, pas 401) — mais reste `instanceof AuthError`, donc tout code existant qui ne
// distingue pas les deux le traite au minimum comme non autorisé, jamais comme autorisé par défaut.
export class EmailNotVerifiedError extends AuthError { constructor() { super(); this.name = "EmailNotVerifiedError"; } }

// Sous-classe d'AuthError (étape "PASSE PRODUCT CREDIBILITY / PRO", Super Admin) : un utilisateur
// authentifié mais SANS le rôle super_admin — distinct pour un statut HTTP précis (403), reste
// `instanceof AuthError` pour le même filet de sécurité par défaut que les autres sous-classes.
export class ForbiddenError extends AuthError { constructor() { super(); this.name = "ForbiddenError"; } }
