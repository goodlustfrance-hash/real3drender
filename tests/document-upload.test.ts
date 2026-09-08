// Ticket « UPLOAD PDF 17 Mo REFUSÉ ALORS QUE LIMITE UI = 25 Mo ».
//
// CE QUI A ÉTÉ MESURÉ EN PRODUCTION, et que ces tests tiennent :
//
//   • une requête de 17 200 000 octets vers /api/projects/<id>/documents recevait
//     « HTTP 413 Request Entity Too Large », corps HTML signé nginx/1.24.0, 0 octet transmis, en
//     28 ms — le proxy refusait AVANT Next.js, sa limite valant 15 Mo quand l'interface en promet
//     25. La même requête réduite à 1 Ko recevait bien le 401 JSON de l'application : le chemin
//     fonctionnait, seule la taille bloquait ;
//   • côté navigateur, le corps HTML du 413 était passé à `response.json()` AVANT toute lecture du
//     statut. L'exception tombait dans un `catch` qui affichait « vérifiez votre connexion » —
//     alors que le serveur avait parfaitement répondu.
//
// Le dépôt ne LIT jamais le PDF : un fichier de 33 pages raster se stocke exactement comme un
// dessin vectoriel. Stockage et analyse sont deux étapes distinctes.
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createUploadDocumentsHandler, createListDocumentsHandler } from "../src/lib/projects/project-document-handler.ts";
import { createProjectDocumentFileStore } from "../src/lib/projects/project-document-store.ts";
import { MAX_DOCUMENT_BYTES } from "../src/lib/projects/document-limits.ts";
import { uploadErrorMessage, formatUploadProgress, uploadPercent, MAX_DOCUMENT_MB } from "../src/lib/projects/upload-errors.ts";
import type { ProjectDocument } from "../src/lib/projects/project-document.ts";

const USER = "user-oasis";
const PROJECT = "projet-oasis";

/** Un dépôt RÉEL : le fichier part sur le disque, les métadonnées sont enregistrées, et la liste
 *  est relue depuis ce qui a été écrit — jamais depuis la réponse du dépôt. */
async function harness() {
  const root = await mkdtemp(join(tmpdir(), "r3d-upload-"));
  const files = createProjectDocumentFileStore(root);
  let stored: ProjectDocument[] = [];
  let counter = 0;
  const deps = {
    requireUser: async () => ({ userId: USER, email: "x@y.z" }),
    getProject: async () => ({ id: PROJECT, documents: stored }),
    saveDocuments: async (_id: string, _user: string, documents: ProjectDocument[]) => { stored = documents; return { documents }; },
    putFile: (params: { userId: string; projectId: string; documentId: string; bytes: Buffer }) => files.put(params),
    removeFile: (params: { userId: string; projectId: string; documentId: string }) => files.remove(params),
    newId: () => `doc${(counter += 1)}`,
    now: () => "2026-09-07T00:00:00.000Z",
  };
  const post = createUploadDocumentsHandler(deps);
  const list = createListDocumentsHandler(deps);
  const send = async (name: string, bytes: number) => {
    const form = new FormData();
    form.append("documents", new File([new Uint8Array(bytes)], name, { type: "application/pdf" }));
    return post(new Request("http://x", { method: "POST", body: form }), { params: Promise.resolve({ id: PROJECT }) });
  };
  return { root, files, send, list, stored: () => stored, cleanup: () => rm(root, { recursive: true, force: true }) };
}

test("un petit PDF est déposé et réellement écrit sur le disque", async () => {
  const h = await harness();
  try {
    const response = await h.send("plan.pdf", 900 * 1024);
    assert.equal(response.status, 201);
    const body = await response.json();
    assert.equal(body.added, 1);
    const written = await stat(join(h.root, USER, PROJECT, "doc1"));
    assert.equal(written.size, 900 * 1024, "le fichier doit peser exactement ce qui a été envoyé");
  } finally { await h.cleanup(); }
});

test("un PDF de 17,2 Mo passe — c'est la taille exacte du dossier Villa Oasis refusé en production", async () => {
  // 17 200 000 octets : la charge que nginx renvoyait en 413. Le dépôt ne lit jamais le contenu du
  // PDF (33 pages raster ou vectorielles, cela lui est indifférent) : ce que ce test prouve, c'est
  // que l'APPLICATION et le STOCKAGE acceptent et persistent ce volume. La couche qui refusait est
  // le proxy, hors du code — voir le rapport et client_max_body_size.
  const h = await harness();
  try {
    const size = 17_200_000;
    assert.ok(size < MAX_DOCUMENT_BYTES, "17,2 Mo est bien SOUS la limite produit de 25 Mo");
    const response = await h.send("Compressée Villa Oasis(Type 1)(4).pdf", size);
    assert.equal(response.status, 201, `statut ${response.status}`);
    const written = await stat(join(h.root, USER, PROJECT, "doc1"));
    assert.equal(written.size, size);
    assert.equal(h.stored()[0].byteSize, size);
    assert.equal(h.stored()[0].filename, "Compressée Villa Oasis(Type 1)(4).pdf");
  } finally { await h.cleanup(); }
});

test("un fichier juste sous 25 Mo passe, un fichier au-dessus est refusé en 413 nommant la limite", async () => {
  const h = await harness();
  try {
    const justUnder = await h.send("gros.pdf", MAX_DOCUMENT_BYTES - 1024);
    assert.equal(justUnder.status, 201, "la limite annoncée doit être réellement atteignable");

    const tooBig = await h.send("enorme.pdf", MAX_DOCUMENT_BYTES + 1);
    // 413, pas 400 : le même statut que le proxy, pour que le client n'ait qu'une règle.
    assert.equal(tooBig.status, 413);
    const body = await tooBig.json();
    assert.equal(body.code, "DOCUMENT_TOO_LARGE");
    assert.match(body.error, /25 Mo/);
    // Le fichier refusé n'est pas écrit : un seul document sur le disque.
    assert.equal(await h.files.count({ userId: USER, projectId: PROJECT }), 1);
  } finally { await h.cleanup(); }
});

test("un refus du serveur n'est JAMAIS présenté comme un problème de connexion", () => {
  // LE DÉFAUT EXACT : nginx répond 413 avec une page HTML. Aucun JSON, donc aucun message serveur —
  // et c'est précisément ce cas qui accusait le réseau.
  const nginx = uploadErrorMessage({ kind: "http", status: 413, serverMessage: null, filename: "enorme.pdf", fileBytes: MAX_DOCUMENT_BYTES + 1 });
  assert.match(nginx, /trop volumineux/i);
  assert.match(nginx, new RegExp(`${MAX_DOCUMENT_MB} Mo`), "un 413 doit dire la taille maximale");
  // ET LE CAS RÉEL DE VILLA OASIS : 17,2 Mo refusés par un proxy trop serré. Dire « maximum 25 Mo »
  // à quelqu'un dont le fichier fait 17,2 Mo l'enverrait compresser un fichier déjà conforme.
  const undersized = uploadErrorMessage({ kind: "http", status: 413, serverMessage: null, filename: "Compressée Villa Oasis(Type 1)(4).pdf", fileBytes: 17_200_000 });
  assert.match(undersized, /17,2 Mo/);
  assert.match(undersized, /trop restrictive/);
  assert.doesNotMatch(undersized, /Fichier trop volumineux/);
  for (const message of [nginx, undersized,
    uploadErrorMessage({ kind: "http", status: 415 }),
    uploadErrorMessage({ kind: "http", status: 500 }),
    uploadErrorMessage({ kind: "http", status: 507 }),
  ]) assert.doesNotMatch(message, /connexion/i, `« ${message} » accuse le réseau alors que le serveur a répondu`);

  assert.equal(uploadErrorMessage({ kind: "http", status: 415 }), "Format non pris en charge.");
  assert.equal(uploadErrorMessage({ kind: "http", status: 500 }), "Le serveur a refusé le fichier.");
  assert.equal(uploadErrorMessage({ kind: "http", status: 507 }), "Espace de stockage indisponible.");
  // Le réseau n'est mis en cause QUE lorsqu'il n'y a eu aucune réponse.
  assert.match(uploadErrorMessage({ kind: "network" }), /interrompu/i);
  // Le message précis de l'application l'emporte sur le libellé générique.
  assert.equal(uploadErrorMessage({ kind: "http", status: 400, serverMessage: "« a.pdf » dépasse 25 Mo." }), "« a.pdf » dépasse 25 Mo.");

  // Progression : des octets réels, et AUCUN pourcentage quand ils ne sont pas mesurables.
  // Exactement ce que l'utilisateur voit dans son gestionnaire de fichiers : 17,2 Mo.
  assert.equal(formatUploadProgress(8_400_000, 17_200_000), "Envoi du document… 8,4 / 17,2 Mo");
  assert.equal(uploadPercent(8_600_000, 17_200_000), 50);
  assert.equal(uploadPercent(1000, null), null, "aucun faux pourcentage sans total mesurable");
  assert.match(formatUploadProgress(1000, null), /envoyés/);
});

test("après rechargement, le document déposé est toujours là avec son contenu", async () => {
  const h = await harness();
  try {
    await h.send("Compressée Villa Oasis(Type 1)(4).pdf", 17_200_000);
    // Rechargement : on relit par le handler de liste, puis le CONTENU par le magasin de fichiers.
    const listed = await h.list(new Request("http://x"), { params: Promise.resolve({ id: PROJECT }) });
    assert.equal(listed.status, 200);
    const body = await listed.json();
    assert.equal(body.documents.length, 1);
    assert.equal(body.documents[0].filename, "Compressée Villa Oasis(Type 1)(4).pdf");
    assert.equal(body.documents[0].byteSize, 17_200_000);
    const bytes = await h.files.get({ userId: USER, projectId: PROJECT, documentId: body.documents[0].id });
    assert.ok(bytes, "le contenu doit être relisible après coup");
    assert.equal(bytes.byteLength, 17_200_000);
  } finally { await h.cleanup(); }
});
