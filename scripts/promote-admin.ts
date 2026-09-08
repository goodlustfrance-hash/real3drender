import { userStore } from "../src/lib/auth/user-store.ts";

// Usage : npm run admin:promote -- user@email.com [--revoke]
// Outil CLI réservé au propriétaire du serveur (accès disque local requis) — c'est la SEULE façon
// de créer un premier super_admin autre que le compte bootstrap : il n'existe aucune inscription
// publique super_admin, et aucune route HTTP ne permet à un utilisateur de se promouvoir lui-même
// (étape "MASTER PRODUCT PASS", point 13).
const email = process.argv[2];
const revoke = process.argv.includes("--revoke");

if (!email || email.startsWith("--")) {
  console.error("Usage: npm run admin:promote -- user@email.com [--revoke]");
  process.exit(1);
}

const users = await userStore.listAll();
const target = users.find((user) => user.email.toLowerCase() === email.trim().toLowerCase());

if (!target) {
  console.error(`Aucun compte trouvé pour ${email}. L'utilisateur doit d'abord s'inscrire.`);
  process.exit(1);
}

const outcome = await userStore.setRole(target.id, revoke ? null : "super_admin");

if (!outcome.ok) {
  console.error("Échec de la mise à jour du rôle.");
  process.exit(1);
}

console.log(revoke ? `${email} n'est plus super_admin.` : `${email} est maintenant super_admin.`);
