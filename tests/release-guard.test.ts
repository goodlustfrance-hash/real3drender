import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile, readFile, readdir, readlink, symlink } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { releaseProblems, RELEASE_DECLARATION } from "../src/lib/deploy/release-guard.ts";

const run = promisify(execFile);

// Ticket « VERROUILLER LE DÉPLOIEMENT ATOMIQUE ».
//
// Un déploiement a activé un build avant la fin de son écriture : `prerender-manifest.json`
// manquait, et real3drender.com a répondu 502 pendant ~2 minutes. Ces quatre tests verrouillent les
// deux causes — le code de sortie du build n'était pas attendu, et rien ne vérifiait ce qui avait
// réellement été écrit — puis la bascule elle-même et le retour arrière.

/** Une release COMPLÈTE, écrite comme Next l'écrit : une déclaration qui liste ses propres fichiers
 *  obligatoires, préfixés par le répertoire de build. Le contenu importe peu ; c'est la FORME qui
 *  est testée, et elle est celle du vrai `required-server-files.json` du projet. */
async function completeRelease(distDir = ".next-build"): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "release-"));
  const files = [
    "package.json", "routes-manifest.json", "build-manifest.json", "prerender-manifest.json",
    "app-path-routes-manifest.json", "BUILD_ID", RELEASE_DECLARATION,
    "server/pages-manifest.json", "server/app-paths-manifest.json", "server/middleware-manifest.json",
    "server/middleware-build-manifest.js",
  ];
  await mkdir(join(directory, "server"), { recursive: true });
  await mkdir(join(directory, "static"), { recursive: true });
  for (const file of files) {
    if (file === RELEASE_DECLARATION) continue;
    await writeFile(join(directory, file), file.endsWith(".json") ? '{"ok":true}' : "contenu", "utf8");
  }
  await writeFile(join(directory, RELEASE_DECLARATION),
    JSON.stringify({ version: 1, config: { distDir }, files: files.map((file) => `${distDir}/${file}`) }), "utf8");
  return directory;
}

test("une release complète est acceptée, et la liste des obligatoires vient de Next — pas d'ici", async () => {
  const directory = await completeRelease();
  try {
    assert.deepEqual(await releaseProblems(directory), []);

    // LA PREUVE QUE RIEN N'EST CODÉ EN DUR : on ajoute un fichier à la déclaration de Next sans le
    // créer. Une liste tenue à la main dans ce dépôt l'ignorerait ; la garde, elle, le réclame.
    // C'est ce qui la rendra encore juste après une mise à jour de Next.
    const declaration = JSON.parse(await readFile(join(directory, RELEASE_DECLARATION), "utf8")) as { files: string[]; config: { distDir: string } };
    declaration.files.push(".next-build/server/inventé-par-next.json");
    await writeFile(join(directory, RELEASE_DECLARATION), JSON.stringify(declaration), "utf8");
    assert.deepEqual(await releaseProblems(directory), [{ file: "server/inventé-par-next.json", reason: "absent" }]);

    // Et le préfixe est lu dans la déclaration : une release construite ailleurs reste valide.
    const elsewhere = await completeRelease("releases/20260907T120000Z");
    try {
      assert.deepEqual(await releaseProblems(elsewhere), []);
    } finally {
      await rm(elsewhere, { recursive: true, force: true });
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("les trois formes d'un build interrompu sont refusées, dont celle de l'incident", async () => {
  // 1. LE DÉFAUT RÉEL : prerender-manifest.json jamais écrit.
  const absent = await completeRelease();
  await rm(join(absent, "prerender-manifest.json"));
  // 2. Fichier créé mais pas encore rempli — invisible à un simple test d'existence.
  const empty = await completeRelease();
  await writeFile(join(empty, "routes-manifest.json"), "", "utf8");
  // 3. JSON tronqué en pleine écriture — le pire des trois : il EXISTE et n'est pas vide.
  const truncated = await completeRelease();
  await writeFile(join(truncated, "server/app-paths-manifest.json"), '{"/page":"app/pa', "utf8");
  // 4. Le code compilé absent : rien à servir.
  const noServer = await completeRelease();
  await rm(join(noServer, "server"), { recursive: true, force: true });

  try {
    const problems = await releaseProblems(absent);
    assert.equal(problems.length, 1);
    assert.deepEqual(problems[0], { file: "prerender-manifest.json", reason: "absent" });

    assert.deepEqual((await releaseProblems(empty))[0], { file: "routes-manifest.json", reason: "vide" });

    const [truncatedProblem] = await releaseProblems(truncated);
    assert.equal(truncatedProblem.file, "server/app-paths-manifest.json");
    assert.equal(truncatedProblem.reason, "json-illisible");

    assert.ok((await releaseProblems(noServer)).some((problem) => problem.file === "server"));

    // Un répertoire qui n'existe pas du tout n'est pas une exception : c'est un refus.
    assert.deepEqual(await releaseProblems(join(tmpdir(), "release-qui-n-existe-pas-9x7")), [{ file: RELEASE_DECLARATION, reason: "absent" }]);
  } finally {
    for (const directory of [absent, empty, truncated, noServer]) await rm(directory, { recursive: true, force: true });
  }
});

test("le vérificateur appelé par le script sort en 1 sur une release incomplète, en 0 sinon", async () => {
  const good = await completeRelease();
  const bad = await completeRelease();
  await rm(join(bad, "prerender-manifest.json"));
  try {
    // C'est CE code de sortie que scripts/deploy.sh teste avant d'autoriser la bascule.
    const ok = await run("node", ["--experimental-strip-types", "scripts/verify-release.ts", good], { cwd: process.cwd() });
    assert.match(ok.stdout, /Release complète/);

    const refused = await run("node", ["--experimental-strip-types", "scripts/verify-release.ts", bad], { cwd: process.cwd() })
      .then(() => null, (error: { code?: number; stderr?: string }) => error);
    assert.ok(refused, "une release incomplète DOIT faire échouer le vérificateur");
    assert.equal(refused!.code, 1);
    assert.match(refused!.stderr ?? "", /Release INCOMPLÈTE[\s\S]*prerender-manifest\.json : absent/);
  } finally {
    await rm(good, { recursive: true, force: true });
    await rm(bad, { recursive: true, force: true });
  }
});

test("la bascule remplace le lien, refuse un vrai répertoire, et laisse la release précédente intacte", async () => {
  const root = await mkdtemp(join(tmpdir(), "deploy-"));
  const previous = join(root, "releases", "A");
  const next = join(root, "releases", "B");
  const link = join(root, ".next");
  const swap = (target: string) => run("bash", [join(process.cwd(), "scripts", "swap-release.sh"), link, target]);
  try {
    await mkdir(previous, { recursive: true });
    await mkdir(next, { recursive: true });
    await writeFile(join(previous, "BUILD_ID"), "ancienne", "utf8");
    await writeFile(join(next, "BUILD_ID"), "nouvelle", "utf8");
    await symlink(previous, link);

    await swap(next);
    // Le lien DÉSIGNE la nouvelle release — il n'a pas été déposé à l'intérieur d'elle. C'est ce
    // que garantit `mv -T`, et l'oublier ferait une bascule qui a l'air de réussir sans rien servir.
    assert.equal(await readlink(link), next);
    assert.equal(await readFile(join(link, "BUILD_ID"), "utf8"), "nouvelle");
    assert.deepEqual(await readdir(next), ["BUILD_ID"], "rien n'a été créé dans la release");

    // La release précédente est INTACTE : c'est elle qui rend le retour arrière possible.
    assert.equal(await readFile(join(previous, "BUILD_ID"), "utf8"), "ancienne");
    await swap(previous);
    assert.equal(await readFile(join(link, "BUILD_ID"), "utf8"), "ancienne");

    // Un `.next` qui est un VRAI répertoire est refusé : le convertir est le rôle de la migration,
    // une fois, pas celui de la bascule — qui doit rester une opération unique.
    const other = await mkdtemp(join(tmpdir(), "deploy-dir-"));
    await mkdir(join(other, ".next"));
    const refused = await run("bash", [join(process.cwd(), "scripts", "swap-release.sh"), join(other, ".next"), next])
      .then(() => null, (error: { code?: number; stderr?: string }) => error);
    assert.ok(refused, "un .next répertoire doit faire échouer la bascule");
    assert.equal(refused!.code, 3);
    assert.deepEqual(await readdir(join(other, ".next")), [], "aucun lien ne doit être déposé dedans");
    await rm(other, { recursive: true, force: true });

    // Et une cible qui n'est pas une release n'est jamais mise en ligne.
    const missing = await run("bash", [join(process.cwd(), "scripts", "swap-release.sh"), link, join(root, "releases", "inexistante")])
      .then(() => null, (error: { code?: number }) => error);
    assert.equal(missing!.code, 2);
    assert.equal(await readlink(link), previous, "le lien n'a pas bougé");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
