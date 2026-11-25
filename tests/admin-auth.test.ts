import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFileUserStore } from "../src/lib/auth/user-store.ts";
import { isAdminUser, listUsersForAdmin, setUserRole, setUserSuspended } from "../src/lib/auth/users.ts";

async function freshUsers() {
  const dir = await mkdtemp(join(tmpdir(), "users-admin-"));
  return createFileUserStore(dir);
}

test("isAdmin() : un utilisateur normal n'est jamais admin par défaut", async () => {
  const users = await freshUsers();
  const { userId } = (await users.register("vendeur@example.com", "motdepasse123")) as { userId: string };
  assert.equal(await users.isAdmin(userId), false);
});

test("setRole('super_admin') puis isAdmin() -> true ; setRole(null) rétrograde réellement", async () => {
  const users = await freshUsers();
  const { userId } = (await users.register("promu@example.com", "motdepasse123")) as { userId: string };
  await users.setRole(userId, "super_admin");
  assert.equal(await users.isAdmin(userId), true);
  await users.setRole(userId, null);
  assert.equal(await users.isAdmin(userId), false);
});

test("isAdminUser('bootstrap-user') : admin UNIQUEMENT en mode amorçage, jamais d'office", async () => {
  const users = await freshUsers();
  const env = { AUTH_USER_EMAIL: "amorcage@real3drender.test", AUTH_USER_PASSWORD_HASH: "sel:condensat" };
  // Base neuve, aucun super_admin : le compte d'amorçage sert à créer le premier administrateur.
  assert.equal(await isAdminUser("bootstrap-user", users, env), true);
  // Aucune variable d'environnement configurée : il n'existe simplement pas.
  assert.equal(await isAdminUser("bootstrap-user", users, {}), false);
  // Dès qu'un super_admin RÉEL existe, l'amorçage est clos — c'est le correctif de la faille :
  // l'identifiant réservé ne confère plus jamais de privilège par lui-même.
  const created = await users.register("vrai-admin@real3drender.test", "mot-de-passe-solide");
  assert.equal(created.ok, true);
  if (created.ok) await users.setRole(created.userId, "super_admin");
  assert.equal(await isAdminUser("bootstrap-user", users, env), false);
});

test("setUserRole/setUserSuspended : refusés proprement (NOT_SUPPORTED) pour bootstrap-user", async () => {
  const users = await freshUsers();
  assert.deepEqual(await setUserRole("bootstrap-user", "super_admin", users), { ok: false, reason: "NOT_SUPPORTED" });
  assert.deepEqual(await setUserSuspended("bootstrap-user", true, users), { ok: false, reason: "NOT_SUPPORTED" });
});

test("suspension : verify() refuse la connexion d'un compte suspendu, exactement comme un mauvais mot de passe (anti-énumération)", async () => {
  const users = await freshUsers();
  const { userId } = (await users.register("suspendu@example.com", "motdepasse123")) as { userId: string };
  await users.setSuspended(userId, true);
  assert.equal(await users.verify("suspendu@example.com", "motdepasse123"), null);
});

test("suspension : réactivation -> verify() fonctionne de nouveau", async () => {
  const users = await freshUsers();
  const { userId } = (await users.register("reactive@example.com", "motdepasse123")) as { userId: string };
  await users.setSuspended(userId, true);
  await users.setSuspended(userId, false);
  const result = await users.verify("reactive@example.com", "motdepasse123");
  assert.ok(result);
});

test("listUsersForAdmin() : ne renvoie JAMAIS passwordHash/verifyTokenHash/resetTokenHash", async () => {
  const users = await freshUsers();
  await users.register("audit@example.com", "motdepasse123");
  const list = await listUsersForAdmin(users);
  assert.equal(list.length, 1);
  const view = list[0] as unknown as Record<string, unknown>;
  assert.equal(view.passwordHash, undefined);
  assert.equal(view.verifyTokenHash, undefined);
  assert.equal(view.resetTokenHash, undefined);
  assert.equal(view.email, "audit@example.com");
});

test("listAll() : isolation totale, chaque compte reste distinct (jamais fusionné/écrasé)", async () => {
  const users = await freshUsers();
  await users.register("u1@example.com", "motdepasse123");
  await users.register("u2@example.com", "motdepasse123");
  const list = await users.listAll();
  assert.equal(list.length, 2);
  assert.deepEqual(new Set(list.map((user) => user.email)), new Set(["u1@example.com", "u2@example.com"]));
});

test("toute route /api/admin impose requireAdmin ou la garde plus stricte requireSuperAdmin", async () => {
  // Passe « PATCH PRODUIT COURT », point 2. Garde structurelle : le jour où une route admin est
  // ajoutée sans sa vérification de rôle, ce test échoue — plutôt qu'une API ouverte découverte en
  // production. On lit les fichiers plutôt que d'énumérer une liste, qui deviendrait périmée.
  const { readdirSync, readFileSync, statSync } = await import("node:fs");
  const { join } = await import("node:path");
  const root = join(process.cwd(), "src", "app", "api", "admin");
  const routes: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) walk(path);
      else if (entry === "route.ts") routes.push(path);
    }
  };
  walk(root);
  assert.ok(routes.length > 10, `seulement ${routes.length} routes admin trouvées`);
  for (const path of routes) {
    const source = readFileSync(path, "utf8");
    const name = path.replace(process.cwd(), "");
    // requireSuperAdmin est plus strict que requireAdmin et protège également ces routes.
    // Deux formes légitimes coexistent dans le code : la route appelle requireAdmin() elle-même, ou
    // elle l'INJECTE dans une fabrique de handler (createUploadCommonAssetFileHandler…), qui
    // l'appelle et mappe ForbiddenError -> 403 (voir common-catalog-handler.ts et ses tests). Les
    // deux protègent réellement ; ce qui serait fautif, c'est une route sans requireAdmin du tout.
    // Troisième forme légitime : la route importe un module de DÉPENDANCES partagé (…-deps.ts) qui
    // porte requireAdmin et qu'elle transmet à la fabrique. Elle est tout aussi protégée, mais son
    // propre texte ne contient pas le mot — sans cette lecture des imports, la garde tombait en
    // erreur sur une route pourtant correcte (cas réel : api/admin/platform-settings).
    const guarded = /require(?:Super)?Admin/.test(source) || [...source.matchAll(/from "@\/lib\/([^"]+)"/g)].some((match) => {
      const candidate = join(process.cwd(), "src", "lib", `${match[1]}.ts`);
      try { return /require(?:Super)?Admin/.test(readFileSync(candidate, "utf8")); } catch { return false; }
    });
    assert.ok(guarded, `${name} n'utilise pas requireAdmin`);
    const delegates = /create[A-Za-z]*Handler\(\{[\s\S]*?require(?:Super)?Admin/.test(source) || !/require(?:Super)?Admin/.test(source);
    if (!delegates) assert.match(source, /ForbiddenError/, `${name} appelle requireAdmin mais ne renvoie pas 403 pour un non-admin`);
  }
});

test("le layout /admin garde la totalité de /admin/**, pas seulement la page d'accueil", async () => {
  // Masquer le lien « Administration » dans la navigation n'est PAS la protection : c'est ce layout
  // serveur, exécuté avant le rendu de toute page enfant.
  const { readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const layout = readFileSync(join(process.cwd(), "src", "app", "admin", "layout.tsx"), "utf8");
  assert.match(layout, /requireAdmin\s*\(\s*\)/);
  assert.match(layout, /redirect\("\/dashboard"\)/);
});
