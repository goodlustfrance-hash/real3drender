// Origine canonique de l'application (étape "PASSE FONCTIONNELLE UX" — bug déconnexion critique).
// À utiliser PARTOUT où le serveur doit construire une URL ABSOLUE (redirections, liens email) —
// jamais depuis `request.url`/l'en-tête Host perçu par Next.js, qui reflète l'origine interne
// derrière le reverse proxy (observé en production : http://localhost:3001) plutôt que le domaine
// public réel, quelle que soit la configuration Nginx (non modifiable ici). `APP_URL` (voir
// .env.example) permet de surcharger pour un autre environnement (dev local, staging) ; par défaut,
// retombe sur le domaine réel de production, jamais sur localhost.
export function resolveAppUrl(env: Record<string, string | undefined> = process.env): string {
  return (env.APP_URL || "https://real3drender.com").replace(/\/+$/, "");
}
