import assert from "node:assert/strict";
import test from "node:test";
import { dwgImportAdapter } from "../src/lib/plan-import/dwg-import-adapter.ts";
import { ArchitectureImportError } from "../src/lib/plan-import/architecture-import-adapter.ts";
import { withEnv } from "./helpers/fetch-mock.ts";

function bytesOf(text: string): ArrayBuffer { return new TextEncoder().encode(text).buffer as ArrayBuffer; }

// Même DXF minimal RÉEL que architecture-import-adapters.test.ts (VALID_DXF) : réutilisé ici comme
// résultat SIMULÉ du provider de conversion, pour vérifier que dwgImportAdapter délègue
// intégralement à dxfImportAdapter (même géométrie, mêmes garanties) — jamais une seconde logique
// de parsing dupliquée.
const CONVERTED_DXF = `0
SECTION
2
HEADER
9
$INSUNITS
70
6
0
ENDSEC
0
SECTION
2
ENTITIES
0
LINE
8
Murs
10
0
20
0
11
5
21
0
0
LINE
8
Murs
10
5
20
0
11
5
21
4
0
ENDSEC
0
EOF
`;

// Signature DWG réelle (tag de version ASCII "AC10xx" en tête de fichier, voir dwg-import-adapter.ts).
const FAKE_DWG_BYTES = new TextEncoder().encode("AC1032" + "\0".repeat(100)).buffer as ArrayBuffer;

test("dwgImportAdapter.supports reconnaît le mimeType ET l'extension .dwg", () => {
  assert.equal(dwgImportAdapter.supports({ mimeType: "application/acad", filename: "plan.dwg" }), true);
  assert.equal(dwgImportAdapter.supports({ mimeType: "", filename: "PLAN.DWG" }), true);
  assert.equal(dwgImportAdapter.supports({ mimeType: "application/dxf", filename: "plan.dxf" }), false);
});

test("dwgImportAdapter.convert rejette un fichier sans signature DWG valide (PARSE_FAILED), même avec l'extension .dwg", async () => {
  await assert.rejects(
    dwgImportAdapter.convert({ bytes: bytesOf("PK\x03\x04-pas-un-dwg"), filename: "plan.dwg" }),
    (error: unknown) => error instanceof ArchitectureImportError && error.code === "PARSE_FAILED",
  );
});

test("dwgImportAdapter.convert échoue proprement (UNSUPPORTED_FORMAT) tant qu'aucun DWG_CONVERSION_PROVIDER n'est configuré — jamais une conversion simulée", () => withEnv({ DWG_CONVERSION_PROVIDER: undefined }, async () => {
  await assert.rejects(
    dwgImportAdapter.convert({ bytes: FAKE_DWG_BYTES, filename: "plan.dwg" }),
    (error: unknown) => error instanceof ArchitectureImportError && error.code === "UNSUPPORTED_FORMAT",
  );
}));

test("dwgImportAdapter.convert : une fois converti en DXF, délègue à dxfImportAdapter (mêmes murs, avertissement supplémentaire sur la provenance DWG)", () => withEnv({ DWG_CONVERSION_PROVIDER: "autodesk", AUTODESK_CLIENT_ID: "fake", AUTODESK_CLIENT_SECRET: "fake", AUTODESK_DWG_POLL_INTERVAL_MS: "1" }, async () => {
  const originalFetch = globalThis.fetch;
  // Mock minimal : seul convertToDxf() doit produire CONVERTED_DXF, le détail de l'appel Autodesk
  // est déjà couvert par autodesk-dwg-conversion-provider.test.ts — ici on vérifie uniquement
  // l'INTÉGRATION avec dxfImportAdapter, pas le protocole HTTP Autodesk.
  globalThis.fetch = (async (url: string | URL | Request) => {
    const href = typeof url === "string" ? url : url instanceof URL ? url.href : url.url;
    if (href.includes("/authentication/v2/token")) return new Response(JSON.stringify({ access_token: "t", expires_in: 3600 }), { status: 200, headers: { "content-type": "application/json" } });
    if (href.includes("/signeds3upload")) return new Response(JSON.stringify({ uploadKey: "k", urls: ["https://s3.fake/up"] }), { status: 200, headers: { "content-type": "application/json" } });
    if (href === "https://s3.fake/up") return new Response(null, { status: 200 });
    if (href.includes("/workitems")) return new Response(JSON.stringify({ id: "w1", status: "success" }), { status: 200, headers: { "content-type": "application/json" } });
    if (href.includes("/signeds3download")) return new Response(JSON.stringify({ url: "https://s3.fake/down" }), { status: 200, headers: { "content-type": "application/json" } });
    if (href === "https://s3.fake/down") return new Response(CONVERTED_DXF, { status: 200 });
    return new Response(JSON.stringify({}), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  try {
    const result = await dwgImportAdapter.convert({ bytes: FAKE_DWG_BYTES, filename: "plan.dwg" });
    assert.equal(result.plan.walls.length, 2);
    assert.ok(result.warnings.some((w) => w.includes("Autodesk")));
  } finally {
    globalThis.fetch = originalFetch;
  }
}));
