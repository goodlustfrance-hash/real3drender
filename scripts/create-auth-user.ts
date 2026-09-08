import { hashPassword } from "../src/lib/auth/password.ts";

// Usage : node --experimental-strip-types scripts/create-auth-user.ts "mot-de-passe"
// Affiche uniquement le hachage (sel:hachage) à coller dans AUTH_USER_PASSWORD_HASH ;
// le mot de passe en clair n'est jamais écrit sur disque par ce script.
const password = process.argv[2];
if (!password) {
  console.error("Usage: node --experimental-strip-types scripts/create-auth-user.ts <mot-de-passe>");
  process.exit(1);
}
console.log(hashPassword(password));
