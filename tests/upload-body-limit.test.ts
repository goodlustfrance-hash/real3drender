import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { MAX_DOCUMENT_BYTES } from "../src/lib/projects/document-limits.ts";

// Ticket « FINIR UPLOAD VILLA OASIS ». Le 413 de nginx corrigé, un SECOND plafond restait, invisible
// depuis l'application : dès qu'un middleware matche une route, Next.js clone le corps de la requête
// (next-server.ts → getCloneableBody) et ce clone est plafonné par défaut à 10 Mo. Au-delà, Next
// ferme à la fois le flux du middleware ET le flux tamponné qui REMPLACE le corps original : le
// handler recevait un multipart amputé de son boundary final. Ces trois tests verrouillent la
// correction, la raison pour laquelle elle est nécessaire, et le comportement en cas de troncature.

/** Même conversion que le paquet `bytes` utilisé par Next pour lire cette option : « mb » = 2^20. */
function parseSize(value: string | number): number {
  if (typeof value === "number") return value;
  const match = /^(\d+(?:\.\d+)?)\s*(b|kb|mb|gb)$/i.exec(value.trim());
  assert.ok(match, `valeur de taille illisible : ${value}`);
  const units: Record<string, number> = { b: 1, kb: 1024, mb: 1024 ** 2, gb: 1024 ** 3 };
  return Number(match![1]) * units[match![2].toLowerCase()];
}

test("le plafond de clonage Next.js n'est jamais plus strict que la limite produit", async () => {
  const loaded = await import("../next.config.ts");
  const config = loaded.default as { experimental?: { proxyClientMaxBodySize?: string | number } };
  const declared = config.experimental?.proxyClientMaxBodySize;
  assert.ok(declared !== undefined, "experimental.proxyClientMaxBodySize doit être déclaré : sans lui Next tronque à 10 Mo");

  const limit = parseSize(declared!);
  // La limite produit (25 Mo) porte sur le FICHIER ; ce plafond-ci porte sur le corps multipart
  // complet — boundaries, entêtes de parties et champs annexes s'y ajoutent. Un plafond égal à la
  // limite produit refuserait donc un fichier de 25 Mo pourtant conforme.
  assert.ok(limit > MAX_DOCUMENT_BYTES, `plafond ${limit} ≤ limite produit ${MAX_DOCUMENT_BYTES} : un fichier conforme serait tronqué`);
  assert.ok(limit - MAX_DOCUMENT_BYTES >= 1024 * 1024, "il faut au moins 1 Mo de marge pour l'enveloppe multipart");
  // Et jamais plus permissif que nginx (client_max_body_size 30m) : au-delà, le proxy refuserait
  // en 413 des requêtes que l'application se croirait capable d'accepter.
  assert.ok(limit <= 30 * 1024 * 1024, `plafond ${limit} au-dessus de client_max_body_size 30m côté nginx`);
});

test("le plafond est obligatoire tant que le middleware matche la route d'upload", async () => {
  const source = await readFile(new URL("../src/middleware.ts", import.meta.url), "utf8");
  const matcher = source.slice(source.indexOf("matcher:"));
  const coversUploads = /"\/api\/projects\/:path\*"/.test(matcher);
  // C'est CE matcher qui déclenche le clonage du corps : /api/projects/[id]/documents en dépend
  // pour le contrôle d'email vérifié. Tant qu'il est là, le plafond doit l'être aussi — les deux
  // ne peuvent pas être modifiés indépendamment sans réintroduire la troncature silencieuse.
  assert.ok(coversUploads, "le middleware ne couvre plus /api/projects : la garde d'email vérifié serait perdue");
  const loaded = await import("../next.config.ts");
  const config = loaded.default as { experimental?: { proxyClientMaxBodySize?: string | number } };
  assert.ok(config.experimental?.proxyClientMaxBodySize !== undefined,
    "le middleware couvre l'upload mais aucun proxyClientMaxBodySize n'est déclaré : les corps > 10 Mo seront tronqués");
});

test("le corps reconstitué après clonage arrive intact au handler, et une troncature ne persiste rien", async () => {
  const { Readable } = await import("node:stream");
  // Le mécanisme RÉEL de Next.js, pas une imitation : c'est cette fonction que next-server.ts
  // applique à toute requête dont le chemin est couvert par le middleware.
  const { getCloneableBody } = await import("next/dist/server/body-streams.js") as {
    getCloneableBody: (readable: unknown, sizeLimit?: number) => {
      cloneBodyStream(): AsyncIterable<Buffer>;
      finalize(): Promise<void>;
    };
  };
  const { createUploadDocumentsHandler } = await import("../src/lib/projects/project-document-handler.ts");

  const boundary = "----r3dOasisBoundary";
  const head = Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="documents"; filename="oasis.pdf"\r\nContent-Type: application/pdf\r\n\r\n`, "utf8");
  const payload = Buffer.alloc(12 * 1024 * 1024, 0x41); // > 10 Mo : au-delà du défaut de Next
  const multipart = Buffer.concat([head, payload, Buffer.from(`\r\n--${boundary}--\r\n`, "utf8")]);

  /** Rejoue le trajet complet : clonage pour le middleware, drainage du clone, puis lecture par le
   *  handler du corps TAMPONNÉ qui a remplacé l'original — exactement l'ordre de production. */
  async function upload(sizeLimit: number) {
    const stored: { id: string; bytes: number }[] = [];
    const handler = createUploadDocumentsHandler({
      requireUser: async () => ({ userId: "u1", email: "qa@real3drender.test" }),
      getProject: async () => ({ id: "p1", documents: [] }),
      saveDocuments: async (_id: string, _userId: string, documents: unknown[]) => ({ documents }),
      putFile: async ({ documentId, bytes }: { documentId: string; bytes: Buffer }) => { stored.push({ id: documentId, bytes: bytes.length }); },
      removeFile: async () => {},
      newId: () => "doc1",
      now: () => "2026-09-07T00:00:00.000Z",
    } as unknown as Parameters<typeof createUploadDocumentsHandler>[0]);

    const readable = Readable.from([multipart]) as unknown as { url?: string };
    readable.url = "/api/projects/p1/documents";
    const cloneable = getCloneableBody(readable, sizeLimit);
    let drained = 0;
    for await (const chunk of cloneable.cloneBodyStream()) drained += chunk.length; // le middleware draine le clone
    assert.ok(drained >= 0);
    await cloneable.finalize();

    const chunks: Buffer[] = [];
    for await (const chunk of readable as unknown as AsyncIterable<Buffer>) chunks.push(chunk);
    const response = await handler(
      new Request("https://real3drender.com/api/projects/p1/documents", {
        method: "POST",
        headers: { "content-type": `multipart/form-data; boundary=${boundary}` },
        body: Buffer.concat(chunks),
      }),
      { params: Promise.resolve({ id: "p1" }) },
    );
    return { response, stored };
  }

  // Le défaut de Next (10 Mo) : c'est la panne observée en production sur Villa Oasis. Le corps
  // remplacé est vidé, le multipart n'a plus son boundary de fermeture — et surtout, RIEN n'est
  // écrit : jamais de document à moitié reçu dans le dossier du projet.
  const before = await upload(10 * 1024 * 1024);
  assert.equal(before.response.status, 500);
  assert.equal((await before.response.json()).code, "DOCUMENTS_UPLOAD_FAILED");
  assert.deepEqual(before.stored, []);

  // La valeur réellement configurée : le fichier traverse le clonage sans perdre un octet.
  const loaded = await import("../next.config.ts");
  const configured = parseSize((loaded.default as { experimental: { proxyClientMaxBodySize: string } }).experimental.proxyClientMaxBodySize);
  const after = await upload(configured);
  assert.equal(after.response.status, 201);
  assert.deepEqual(after.stored, [{ id: "doc1", bytes: payload.length }]);
});
