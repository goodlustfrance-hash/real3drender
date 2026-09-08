import assert from "node:assert/strict";
import test from "node:test";
import { describeConfiguredAutodeskDwgProvider, AutodeskDwgConversionProvider, getAutodeskDwgConversionProvider } from "../src/lib/plan-import/autodesk-dwg-conversion-provider.ts";
import { withEnv, withMockedFetch, jsonResponse } from "./helpers/fetch-mock.ts";

// Aucun appel réseau réel : fetch est systématiquement remplacé (même principe que
// video-generation-provider.test.ts). Les identifiants ci-dessous sont des valeurs factices
// locales, jamais envoyées à un vrai service.
const FAKE_CLIENT_ID = "fake-client-id-never-real";
const FAKE_CLIENT_SECRET = "fake-client-secret-never-real";
const FAST_ENV = { DWG_CONVERSION_PROVIDER: "autodesk", AUTODESK_CLIENT_ID: FAKE_CLIENT_ID, AUTODESK_CLIENT_SECRET: FAKE_CLIENT_SECRET, AUTODESK_DWG_POLL_INTERVAL_MS: "1", AUTODESK_DWG_TIMEOUT_MS: "2000" };

const DWG_BYTES = new TextEncoder().encode("AC1032-fake-dwg-content-for-tests").buffer;

// AutodeskDwgProviderError sépare un `.message` humain (contexte HTTP/log) d'un `.code` stable
// destiné à être comparé par le reste de l'app (voir dwg-import-adapter.ts) — les assertions
// vérifient donc `.code`, jamais une regex sur le message qui peut changer librement.
function hasErrorCode(expectedCode: string) {
  return (error: unknown) => error instanceof Error && "code" in error && (error as { code: unknown }).code === expectedCode;
}

// --- Sélection du provider : activation EXPLICITE obligatoire ------------------------------------

test("describeConfiguredAutodeskDwgProvider renvoie null si DWG_CONVERSION_PROVIDER n'est pas 'autodesk'", () => withEnv({ DWG_CONVERSION_PROVIDER: undefined, AUTODESK_CLIENT_ID: FAKE_CLIENT_ID, AUTODESK_CLIENT_SECRET: FAKE_CLIENT_SECRET }, async () => {
  assert.equal(describeConfiguredAutodeskDwgProvider(), null);
}));

test("describeConfiguredAutodeskDwgProvider renvoie null si les identifiants sont absents, même avec DWG_CONVERSION_PROVIDER=autodesk", () => withEnv({ DWG_CONVERSION_PROVIDER: "autodesk", AUTODESK_CLIENT_ID: undefined, AUTODESK_CLIENT_SECRET: undefined }, async () => {
  assert.equal(describeConfiguredAutodeskDwgProvider(), null);
}));

test("describeConfiguredAutodeskDwgProvider est configuré avec l'activation explicite + les identifiants, nickname par défaut 'real3drender'", () => withEnv({ DWG_CONVERSION_PROVIDER: "autodesk", AUTODESK_CLIENT_ID: FAKE_CLIENT_ID, AUTODESK_CLIENT_SECRET: FAKE_CLIENT_SECRET, AUTODESK_NICKNAME: undefined }, async () => {
  assert.deepEqual(describeConfiguredAutodeskDwgProvider(), { provider: "autodesk", clientId: FAKE_CLIENT_ID, clientSecret: FAKE_CLIENT_SECRET, nickname: "real3drender" });
}));

test("getAutodeskDwgConversionProvider() renvoie null tant que la capacité n'est pas explicitement configurée", () => withEnv({ DWG_CONVERSION_PROVIDER: undefined }, async () => {
  assert.equal(getAutodeskDwgConversionProvider(), null);
}));

// --- convertToDxf() : cycle complet auth -> setup -> upload -> workitem -> téléchargement --------

// Patterns vérifiés du PLUS spécifique au MOINS spécifique (le premier qui matche gagne) : sans
// cet ordre, "/oss/v2/buckets" (création de bucket) matcherait aussi
// ".../buckets/x/objects/y/signeds3upload" puisque ce n'est qu'une correspondance de sous-chaîne.
function router(handlers: Array<[string, (init?: RequestInit) => Response | Promise<Response>]>) {
  const calls: Array<{ url: string; method: string }> = [];
  const fetchImpl = async (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const href = typeof url === "string" ? url : url instanceof URL ? url.href : url.url;
    const method = (init?.method ?? "GET").toUpperCase();
    calls.push({ url: href, method });
    for (const [pattern, handler] of handlers) {
      if (href.includes(pattern)) return handler(init);
    }
    throw new Error(`URL inattendue dans le test : ${method} ${href}`);
  };
  return { fetchImpl, calls };
}

function baseHandlers(overrides: Array<[string, (init?: RequestInit) => Response | Promise<Response>]> = []): Array<[string, (init?: RequestInit) => Response | Promise<Response>]> {
  let workitemPolls = 0;
  const defaults: Array<[string, (init?: RequestInit) => Response | Promise<Response>]> = [
    ["/authentication/v2/token", () => jsonResponse(200, { access_token: "fake-token", expires_in: 3600 })],
    ["/signeds3upload", (init) => (init?.method ?? "GET").toUpperCase() === "POST" ? jsonResponse(200, {}) : jsonResponse(200, { uploadKey: "upload-key-1", urls: ["https://s3.fake/upload-url"] })],
    ["https://s3.fake/upload-url", () => new Response(null, { status: 200 })],
    ["/signeds3download", () => jsonResponse(200, { url: "https://s3.fake/download-url" })],
    ["https://s3.fake/download-url", () => new Response("0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n", { status: 200 })],
    ["/da/us-east/v3/activities/DwgToDxfActivity/aliases", () => jsonResponse(200, { version: 1, id: "production" })],
    ["/da/us-east/v3/activities", () => jsonResponse(200, { id: "DwgToDxfActivity", version: 1 })],
    ["/workitems", (init) => {
      const method = (init?.method ?? "GET").toUpperCase();
      if (method === "POST") return jsonResponse(200, { id: "workitem-1", status: "pending" });
      workitemPolls += 1;
      return jsonResponse(200, { id: "workitem-1", status: workitemPolls >= 2 ? "success" : "inprogress" });
    }],
    ["/forgeapps/me", () => jsonResponse(200, { nickname: "real3drender" })],
    ["/oss/v2/buckets", () => jsonResponse(200, { bucketKey: "real3drender-dwg-test" })],
  ];
  // Les overrides remplacent le handler du MÊME pattern (jamais un doublon qui matcherait en premier
  // par accident) et restent sinon insérés avant les défauts pour prévaloir sur un pattern plus
  // générique déjà présent.
  const overriddenPatterns = new Set(overrides.map(([pattern]) => pattern));
  return [...overrides, ...defaults.filter(([pattern]) => !overriddenPatterns.has(pattern))];
}

test("convertToDxf() : succès — auth, provisioning idempotent (bucket/nickname/activity/alias), upload, workitem jusqu'à success, téléchargement du DXF, nettoyage des objets temporaires", () => withEnv(FAST_ENV, async () => {
  const { fetchImpl, calls } = router(baseHandlers());
  const result = await withMockedFetch(fetchImpl, async () => {
    const provider = new AutodeskDwgConversionProvider();
    return provider.convertToDxf({ bytes: DWG_BYTES, filename: "plan.dwg" });
  });
  assert.ok(result.dxfText.includes("ENTITIES"));
  const deletes = calls.filter((c) => c.method === "DELETE");
  assert.equal(deletes.length, 2, "les 2 objets temporaires (input + output) doivent être nettoyés");
  const authCalls = calls.filter((c) => c.url.includes("/authentication/v2/token"));
  assert.equal(authCalls.length, 1, "le token doit être mis en cache, pas ré-authentifié à chaque appel HTTP");
}));

test("convertToDxf() : échoue proprement si l'authentification Autodesk échoue (DWG_PROVIDER_AUTH_FAILED)", () => withEnv({ ...FAST_ENV, AUTODESK_CLIENT_ID: "fake-client-id-auth-failure-case" }, async () => {
  // Client ID DIFFÉRENT des autres tests : le cache de token est désormais keyé par clientId
  // (voir autodesk-dwg-conversion-provider.ts) — réutiliser le même clientId ici retomberait sur
  // le token déjà mis en cache par le test de succès précédent, sans jamais rappeler /token.
  const { fetchImpl } = router([["/authentication/v2/token", () => new Response("unauthorized", { status: 401 })]]);
  await assert.rejects(
    withMockedFetch(fetchImpl, () => new AutodeskDwgConversionProvider().convertToDxf({ bytes: DWG_BYTES, filename: "plan.dwg" })),
    hasErrorCode("DWG_PROVIDER_AUTH_FAILED"),
  );
}));

test("convertToDxf() : échoue proprement si l'upload S3 échoue (DWG_PROVIDER_UPLOAD_FAILED)", () => withEnv(FAST_ENV, async () => {
  const { fetchImpl } = router(baseHandlers([["https://s3.fake/upload-url", () => new Response("boom", { status: 500 })]]));
  await assert.rejects(
    withMockedFetch(fetchImpl, () => new AutodeskDwgConversionProvider().convertToDxf({ bytes: DWG_BYTES, filename: "plan.dwg" })),
    hasErrorCode("DWG_PROVIDER_UPLOAD_FAILED"),
  );
}));

test("convertToDxf() : la conversion Autodesk échoue (statut 'failed') -> DWG_PROVIDER_CONVERSION_FAILED, jamais un DXF vide silencieusement accepté", () => withEnv(FAST_ENV, async () => {
  const { fetchImpl } = router(baseHandlers([["/workitems", (init) => {
    const method = (init?.method ?? "GET").toUpperCase();
    if (method === "POST") return jsonResponse(200, { id: "workitem-1", status: "pending" });
    return jsonResponse(200, { id: "workitem-1", status: "failed", reportUrl: "https://fake/report" });
  }]]));
  await assert.rejects(
    withMockedFetch(fetchImpl, () => new AutodeskDwgConversionProvider().convertToDxf({ bytes: DWG_BYTES, filename: "plan.dwg" })),
    hasErrorCode("DWG_PROVIDER_CONVERSION_FAILED"),
  );
}));

test("convertToDxf() : dépassement du délai -> DWG_PROVIDER_TIMEOUT si le WorkItem ne termine jamais", () => withEnv({ ...FAST_ENV, AUTODESK_DWG_TIMEOUT_MS: "20", AUTODESK_DWG_POLL_INTERVAL_MS: "5" }, async () => {
  const { fetchImpl } = router(baseHandlers([["/workitems", (init) => {
    const method = (init?.method ?? "GET").toUpperCase();
    if (method === "POST") return jsonResponse(200, { id: "workitem-1", status: "pending" });
    return jsonResponse(200, { id: "workitem-1", status: "inprogress" });
  }]]));
  await assert.rejects(
    withMockedFetch(fetchImpl, () => new AutodeskDwgConversionProvider().convertToDxf({ bytes: DWG_BYTES, filename: "plan.dwg" })),
    hasErrorCode("DWG_PROVIDER_TIMEOUT"),
  );
}));

test("convertToDxf() : un DXF résultat vide est rejeté (DWG_PROVIDER_INVALID_RESULT), jamais accepté silencieusement", () => withEnv(FAST_ENV, async () => {
  const { fetchImpl } = router(baseHandlers([["https://s3.fake/download-url", () => new Response("", { status: 200 })]]));
  await assert.rejects(
    withMockedFetch(fetchImpl, () => new AutodeskDwgConversionProvider().convertToDxf({ bytes: DWG_BYTES, filename: "plan.dwg" })),
    hasErrorCode("DWG_PROVIDER_INVALID_RESULT"),
  );
}));
