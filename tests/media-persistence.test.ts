// Ticket « MÉDIAS PERSISTANTS / MEDIA-ID UNIQUEMENT » — 5 tests ciblés.
//
// Ce que ces tests doivent prouver, et pas autre chose : l'identité d'un média est un mediaId ;
// ses octets vivent dans un MediaStorage hors de public/ ; un déploiement ne peut plus effacer un
// média administré ; les chemins publics existants continuent de fonctionner ; sauvegarde,
// restauration et suppression avec dépendances se comportent correctement.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, writeFile, copyFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createFileMediaLibraryStore } from "../src/lib/media/media-library-store.ts";
import { createLocalMediaStorage, isStorageKey, MediaStorageError, type MediaStorage } from "../src/lib/media/media-storage.ts";
import { isMediaId, mediaIdForPath, migrateMediaDocument } from "../src/lib/media/media-library-types.ts";

const ROOT = "/var/www/real3drender";
/** Emplacement RÉEL du dépôt, référencé par le catalogue des outils. */
const USED_PATH = "media/tools/saisons.webp";

function pngBytes(width = 2, height = 3): Uint8Array {
  const png = new Uint8Array(33);
  png.set([137, 80, 78, 71, 13, 10, 26, 10], 0);
  png.set([0, 0, 0, 13], 8);
  png.set([73, 72, 68, 82], 12);
  png.set([0, 0, 0, width], 16);
  png.set([0, 0, 0, height], 20);
  return png;
}

async function makeStore() {
  const base = await mkdtemp(join(tmpdir(), "r3d-persist-"));
  const publicDir = join(base, "public");
  const storageRoot = join(base, "data", "media");
  await mkdir(join(publicDir, "media", "tools"), { recursive: true });
  await copyFile(join(ROOT, "public", USED_PATH), join(publicDir, USED_PATH));
  const storage = createLocalMediaStorage({ root: storageRoot });
  return { base, publicDir, storageRoot, storage, store: createFileMediaLibraryStore({ publicDir, dataDir: join(base, "data"), storage }) };
}

// --- 1 ---------------------------------------------------------------------------------------
test("MediaStorage : contrat put/read/getUrl/replace/delete/exists, clés sûres, hors de public/", async () => {
  const base = await mkdtemp(join(tmpdir(), "r3d-storage-"));
  const root = join(base, "data", "media");
  const storage: MediaStorage = createLocalMediaStorage({ root });

  assert.equal(await storage.exists("u_abc/v1.png"), false);
  const put = await storage.put("u_abc/v1.png", { bytes: pngBytes(), mimeType: "image/png" });
  assert.equal(put.storageKey, "u_abc/v1.png");
  assert.equal(put.bytes, 33);
  assert.equal(await storage.exists("u_abc/v1.png"), true);

  const read = await storage.read("u_abc/v1.png");
  assert.deepEqual(new Uint8Array(read!.bytes), pngBytes());
  assert.equal(read!.mimeType, "image/png");
  assert.equal(storage.getUrl("u_abc/v1.png"), "/api/media/u_abc/v1.png");
  assert.match(storage.name, /^local:/);

  // Écrire deux fois la même clé est TOUJOURS une erreur d'appelant : les clés sont versionnées.
  await assert.rejects(() => storage.put("u_abc/v1.png", { bytes: pngBytes(), mimeType: "image/png" }), (error: unknown) => error instanceof MediaStorageError && error.code === "ALREADY_EXISTS");
  await storage.replace("u_abc/v1.png", { bytes: pngBytes(4, 5), mimeType: "image/png" });
  assert.deepEqual(new Uint8Array((await storage.read("u_abc/v1.png"))!.bytes), pngBytes(4, 5));

  // Aucune clé ne peut sortir du répertoire de stockage.
  for (const bad of ["../secret.png", "a/../../b.png", "/etc/passwd", "", "a".repeat(70) + "/x.png"]) {
    assert.equal(isStorageKey(bad), false, `clé acceptée à tort : ${bad}`);
    assert.equal(await storage.read(bad), null);
    assert.equal(await storage.exists(bad), false);
  }
  await assert.rejects(() => storage.put("../evade.png", { bytes: pngBytes(), mimeType: "image/png" }));

  await storage.delete("u_abc/v1.png");
  assert.equal(await storage.exists("u_abc/v1.png"), false);
  await storage.delete("u_abc/v1.png"); // supprimer deux fois n'échoue jamais
  await rm(base, { recursive: true, force: true });
});

// --- 2 ---------------------------------------------------------------------------------------
test("mediaId : identité stable et déterministe, aucun chemin physique pour un média téléversé", async () => {
  // Un média livré garde le MÊME identifiant sur tous les déploiements : c'est ce qui relie un
  // remplacement administré à son emplacement après une mise en ligne.
  assert.equal(mediaIdForPath(USED_PATH), mediaIdForPath(USED_PATH));
  assert.notEqual(mediaIdForPath(USED_PATH), mediaIdForPath("media/home/hero-poster.webp"));
  assert.ok(isMediaId(mediaIdForPath(USED_PATH)));
  assert.equal(isMediaId("media/tools/saisons.webp"), false, "un chemin n'est pas une identité");

  const { store, publicDir, storageRoot, base } = await makeStore();
  const added = await store.upload({ filename: "canape.png", mimeType: "image/png", bytes: pngBytes() });
  assert.ok(isMediaId(added.id) && added.id.startsWith("u_"));
  assert.equal(added.legacyPath, undefined, "un média téléversé n'a aucun chemin physique comme identité");
  assert.ok(added.storageKey?.startsWith(`${added.id}/`), added.storageKey ?? "aucune clé");
  assert.equal(added.url, `/api/media/${added.storageKey}`);
  // Les octets sont dans le stockage persistant, JAMAIS dans public/.
  assert.ok(await stat(join(storageRoot, added.storageKey!)).then(() => true, () => false));
  await assert.rejects(() => stat(join(publicDir, "media", "bibliotheque")));
  // Les mesures ont été lues à l'import, pas devinées.
  assert.deepEqual([added.width, added.height, added.bytes], [2, 3, 33]);
  assert.equal(added.mimeType, "image/png");

  // Deux imports du même fichier = deux médias distincts.
  const second = await store.upload({ filename: "canape.png", mimeType: "image/png", bytes: pngBytes() });
  assert.notEqual(second.id, added.id);
  assert.equal((await store.get(added.id))?.id, added.id);
  await rm(base, { recursive: true, force: true });
});

// --- 3 ---------------------------------------------------------------------------------------
test("un déploiement ne peut plus effacer un média administré : public/ est rétabli depuis le stockage", async () => {
  const { store, publicDir, base } = await makeStore();
  const original = await readFile(join(publicDir, USED_PATH));
  await store.replace(USED_PATH, { filename: "neuf.png", mimeType: "image/png", bytes: pngBytes() });
  assert.deepEqual(new Uint8Array(await readFile(join(publicDir, USED_PATH))), pngBytes(), "le chemin public porte la nouvelle version");

  // Simulation FIDÈLE d'un déploiement : le dépôt rend son fichier d'origine au chemin public.
  await writeFile(join(publicDir, USED_PATH), original);
  const healed = await store.materializeLegacyPaths();
  assert.deepEqual(healed.restored, [USED_PATH], "le média administré doit être rétabli au démarrage");
  assert.deepEqual(new Uint8Array(await readFile(join(publicDir, USED_PATH))), pngBytes());

  // Idempotence : un second démarrage ne réécrit rien.
  assert.deepEqual((await store.materializeLegacyPaths()).restored, []);

  // Et le fichier public purement supprimé est rétabli aussi.
  await rm(join(publicDir, USED_PATH));
  assert.deepEqual((await store.materializeLegacyPaths()).restored, [USED_PATH]);
  assert.deepEqual(new Uint8Array(await readFile(join(publicDir, USED_PATH))), pngBytes());
  await rm(base, { recursive: true, force: true });
});

// --- 4 ---------------------------------------------------------------------------------------
test("sauvegarde / restauration : la version précédente vit dans le stockage, la restauration est exacte", async () => {
  const { store, publicDir, storage, base } = await makeStore();
  const before = await store.get(USED_PATH);
  const original = await readFile(join(publicDir, USED_PATH));
  assert.ok(before?.provenance, "la provenance d'origine vient du registre");

  const replaced = await store.replace(USED_PATH, { filename: "neuf.png", mimeType: "image/png", bytes: pngBytes() });
  const backupKey = replaced.history?.[0]?.storageKey;
  assert.ok(backupKey, "la version remplacée doit être sauvegardée dans le stockage");
  assert.deepEqual(new Uint8Array((await storage.read(backupKey!))!.bytes), new Uint8Array(original), "la sauvegarde est l'original à l'octet près");
  assert.equal(replaced.history?.[0]?.provenance?.note, before.provenance!.note, "la provenance d'origine n'est jamais perdue");
  assert.equal(replaced.provenance?.note, "Fourni par Real3DRender / Super Admin");
  assert.deepEqual(replaced.usages, before.usages, "les usages ne changent pas : c'est le même emplacement");

  const restored = await store.restore(USED_PATH);
  assert.deepEqual(await readFile(join(publicDir, USED_PATH)), original, "la version d'origine revient à l'octet près");
  assert.equal(restored.provenance?.note, before.provenance!.note);
  assert.equal(restored.storageKey, null, "revenu à l'origine, le média n'occupe plus le stockage");
  assert.equal(restored.replacedAt, undefined);
  assert.equal(await storage.exists(backupKey!), false, "aucun objet orphelin ne reste dans le stockage");
  assert.equal(await storage.exists(replaced.storageKey!), false);
  await rm(base, { recursive: true, force: true });
});

// --- 5 ---------------------------------------------------------------------------------------
test("suppression avec dépendances, et compatibilité des identités existantes", async () => {
  const { store, storage, base } = await makeStore();

  // Compatibilité : l'ancienne identité (chemin public) désigne toujours le même média que le
  // mediaId — aucun appel déjà écrit ne casse.
  const byPath = await store.get(USED_PATH);
  const byId = await store.get(mediaIdForPath(USED_PATH));
  assert.equal(byPath?.id, byId?.id);
  assert.equal(byPath?.url, `/${USED_PATH}`, "l'URL publique historique est inchangée");
  assert.ok((byPath?.usages.length ?? 0) > 0, "les usages réels du média livré restent lus dans le code");

  // Un média livré n'est jamais supprimable, même sans usage : un déploiement le remettrait.
  await assert.rejects(() => store.remove(USED_PATH), /MEDIA_IN_USE|livré/);

  const added = await store.upload({ filename: "libre.png", mimeType: "image/png", bytes: pngBytes() });
  await store.assign(added.id, USED_PATH);
  assert.equal((await store.get(added.id))?.deletable, false, "utilisé, il n'est plus supprimable");
  await assert.rejects(() => store.remove(added.id), /MEDIA_IN_USE|Utilisé/);

  await store.restore(USED_PATH);
  const freed = await store.get(added.id);
  assert.equal(freed?.deletable, true, "libéré, il redevient supprimable");
  const keys = [freed!.storageKey!, ...(freed!.history ?? []).map((entry) => entry.storageKey)].filter(Boolean) as string[];
  await store.remove(added.id);
  assert.equal(await store.get(added.id), null);
  for (const key of keys) assert.equal(await storage.exists(key), false, `objet non supprimé du stockage : ${key}`);

  // Migration v1 → v2 : rien n'est perdu, le chemin qui servait de clé devient une propriété.
  const migrated = migrateMediaDocument({ version: 1, records: { [USED_PATH]: { origin: "code", title: "Saisons", createdAt: "2026-01-01T00:00:00.000Z", provenance: { note: "Pexels", url: null, license: "Licence Pexels", section: "outils" }, history: [{ at: "2026-01-02T00:00:00.000Z" }] } } });
  const record = migrated.records[mediaIdForPath(USED_PATH)];
  assert.equal(migrated.version, 2);
  assert.equal(record?.legacyPath, USED_PATH);
  assert.equal(record?.title, "Saisons");
  assert.equal(record?.provenance?.license, "Licence Pexels");
  assert.equal(record?.history?.length, 1);
  assert.equal(record?.createdAt, "2026-01-01T00:00:00.000Z");
  await rm(base, { recursive: true, force: true });
});
