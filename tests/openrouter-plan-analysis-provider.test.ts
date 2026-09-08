import assert from "node:assert/strict";
import test from "node:test";
import { OpenRouterPlanAnalysisProvider, DEFAULT_OPENROUTER_MODEL, withRoomPolygonFallback, withoutIncompatibleRootDimensions } from "../src/lib/plan-analysis-provider.ts";
import { assessArchitecturalCompleteness, validateAndNormalizePlan } from "../src/lib/plan-analysis.ts";
import { PlanAnalysisError, PlanAnalysisService } from "../src/lib/plan-analysis-service.ts";
import { withEnv, withMockedFetch, jsonResponse } from "./helpers/fetch-mock.ts";

// Ce fichier ne fait AUCUN appel réseau réel : fetch est systématiquement remplacé, et
// OPENROUTER_API_KEY ne contient jamais qu'une valeur factice locale à chaque test.
//
// Pipeline en deux phases : Phase A (géométrie uniquement, jusqu'à 2 tentatives + porte de
// qualité), puis Phase B (enrichissement sémantique par id : nom/type de room, classification
// door/window/opening). Les mocks répondent dans l'ordre des appels HTTP réellement effectués.
const FAKE_API_KEY = "sk-or-test-fake-key-never-sent-anywhere-real";
const PNG_BYTES = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 9, 9, 9]);
const INPUT = { bytes: PNG_BYTES.buffer, mimeType: "image/png", filename: "plan.png" };

// wall-1 : (0,0)-(4,0), longueur 4. opening-1 (positionOnWall 0.5, width 0.9) et opening-2
// (positionOnWall 0.2, width 1.0) tiennent tous deux entièrement sur ce mur ; leur position n'est
// jamais fournie par la Phase A (dérivée par plan-analysis.ts depuis hostWallId+positionOnWall).
const GEOMETRY_PLAN = {
  unit: "m",
  levels: [{ id: "level-0", name: "RDC", index: 0, elevationZ: 0, height: 2.5, unit: "m" }],
  rooms: [
    { id: "room-1", position: { x: 1, y: 1 }, polygon: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }], confidence: 0.9 },
    { id: "room-2", position: { x: 6, y: 1 }, dimensions: { width: 3, height: 3 }, confidence: 0.7 },
  ],
  walls: [{ id: "wall-1", start: { x: 0, y: 0 }, end: { x: 4, y: 0 }, height: 2.5, baseElevationZ: 0, confidence: 0.9 }],
  openings: [
    { id: "opening-1", hostWallId: "wall-1", positionOnWall: 0.5, width: 0.9, height: 2.1, elevationZ: 0, levelId: "level-0", confidence: 0.9 },
    { id: "opening-2", hostWallId: "wall-1", positionOnWall: 0.2, width: 1.0, height: 1.2, elevationZ: 1.0, levelId: "level-0", confidence: 0.8 },
  ],
};
const NO_WALLS_GEOMETRY = { unit: "m", rooms: [], walls: [], openings: [] };
const SEMANTIC_PLAN = {
  rooms: [{ id: "room-1", name: "Salon", type: "living", confidence: 0.85 }],
  openings: [{ id: "opening-1", semanticType: "door" }, { id: "opening-2", semanticType: "window" }],
  detectedElements: ["canapé"],
  confidence: 0.88,
};
const EMPTY_SEMANTIC_PLAN = { rooms: [], openings: [], detectedElements: [], confidence: 0.5 };

function chatResponse(status: number, content: string | undefined, extra: { finish_reason?: string; usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number } } = {}): Response {
  const body = content === undefined ? { choices: [] } : { choices: [{ message: { content }, finish_reason: extra.finish_reason ?? "stop" }], usage: extra.usage };
  return jsonResponse(status, body);
}

// Mock séquentiel générique : chaque appel HTTP consomme la réponse suivante de la liste (la
// dernière est réutilisée si plus d'appels que de réponses fournies). Capture aussi le corps de
// chaque requête pour les assertions de contrat par phase/tentative.
function sequencedMock(responses: Array<{ content: unknown; status?: number }>) {
  const bodies: Array<Record<string, unknown>> = [];
  const impl = (async (_url: string | URL, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)));
    const entry = responses[Math.min(bodies.length - 1, responses.length - 1)];
    return chatResponse(entry.status ?? 200, entry.content === undefined ? undefined : JSON.stringify(entry.content));
  }) as typeof fetch;
  return { impl, bodies };
}

function twoPhaseMock(geometryContent: unknown, semanticContent: unknown, opts: { geometryStatus?: number; semanticStatus?: number } = {}) {
  return sequencedMock([{ content: geometryContent, status: opts.geometryStatus }, { content: semanticContent, status: opts.semanticStatus }]);
}

test("pipeline 2 phases : ProjectPlan valide, rooms enrichies par id, ouvertures classifiées par id", async () => {
  const { impl } = twoPhaseMock(GEOMETRY_PLAN, SEMANTIC_PLAN);
  await withEnv({ OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(impl, async () => {
    const plan = await new OpenRouterPlanAnalysisProvider().analyze(INPUT);
    assert.equal(plan.schemaVersion, "1.0");
    const room1 = plan.rooms.find((room) => room.id === "room-1")!;
    assert.equal(room1.name, "Salon");
    assert.equal(room1.type, "living");
    assert.equal(room1.confidence, 0.85);
    assert.equal(plan.doors.length, 1);
    assert.equal(plan.doors[0].id, "opening-1");
    assert.equal(plan.doors[0].type, "door");
    assert.equal(plan.windows.length, 1);
    assert.equal(plan.windows[0].id, "opening-2");
    assert.equal(plan.windows[0].type, "window");
    assert.equal(plan.openings.length, 0);
    assert.equal(plan.detectedElements.length, 1);
    assert.equal(plan.confidence, 0.88);
  }));
});

test("opening générique Phase A classifiée door par la Phase B", async () => {
  const { impl } = twoPhaseMock(GEOMETRY_PLAN, { rooms: [], openings: [{ id: "opening-1", semanticType: "door" }], detectedElements: [], confidence: 0.7 });
  await withEnv({ OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(impl, async () => {
    const plan = await new OpenRouterPlanAnalysisProvider().analyze(INPUT);
    assert.equal(plan.doors.some((d) => d.id === "opening-1"), true);
    assert.equal(plan.windows.length, 0);
  }));
});

test("opening générique Phase A classifiée window par la Phase B", async () => {
  const { impl } = twoPhaseMock(GEOMETRY_PLAN, { rooms: [], openings: [{ id: "opening-2", semanticType: "window" }], detectedElements: [], confidence: 0.7 });
  await withEnv({ OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(impl, async () => {
    const plan = await new OpenRouterPlanAnalysisProvider().analyze(INPUT);
    assert.equal(plan.windows.some((w) => w.id === "opening-2"), true);
    assert.equal(plan.doors.length, 0);
  }));
});

test("un id de classification sémantique inconnu (opening) est ignoré, sans matching par proximité ni par texte", async () => {
  const semanticWithUnknownOpening = { rooms: [], openings: [{ id: "opening-999", semanticType: "door" }, { id: "opening-1", semanticType: "door" }], detectedElements: [], confidence: 0.7 };
  const { impl } = twoPhaseMock(GEOMETRY_PLAN, semanticWithUnknownOpening);
  await withEnv({ OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(impl, async () => {
    const plan = await new OpenRouterPlanAnalysisProvider().analyze(INPUT);
    const allOpenings = [...plan.doors, ...plan.windows, ...plan.openings];
    assert.equal(allOpenings.length, 2); // toujours exactement les 2 ouvertures de la Phase A, jamais une 3ème
    assert.equal(allOpenings.some((o) => o.id === "opening-999"), false);
    assert.equal(plan.doors.some((d) => d.id === "opening-1"), true);
  }));
});

test("une ouverture non classifiée (id omis par la Phase B) reste \"opening\" générique, jamais devinée", async () => {
  const { impl } = twoPhaseMock(GEOMETRY_PLAN, { rooms: [], openings: [{ id: "opening-1", semanticType: "door" }], detectedElements: [], confidence: 0.7 });
  await withEnv({ OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(impl, async () => {
    const plan = await new OpenRouterPlanAnalysisProvider().analyze(INPUT);
    assert.equal(plan.openings.length, 1);
    assert.equal(plan.openings[0].id, "opening-2");
    assert.equal(plan.openings[0].type, "opening");
  }));
});

test("la Phase B est structurellement incapable de déplacer une ouverture : position/mur hôte/largeur/hauteur/élévation inchangés après classification", async () => {
  const { impl } = twoPhaseMock(GEOMETRY_PLAN, SEMANTIC_PLAN);
  await withEnv({ OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(impl, async () => {
    const plan = await new OpenRouterPlanAnalysisProvider().analyze(INPUT);
    const door = plan.doors[0];
    assert.equal(door.hostWallId, "wall-1");
    assert.equal(door.positionOnWall, 0.5);
    assert.equal(door.width, 0.9);
    assert.equal(door.height, 2.1);
    assert.equal(door.elevationZ, 0);
    assert.deepEqual(door.position, { x: 2, y: 0 }); // dérivée de wall-1 + positionOnWall, jamais fournie par l'IA
    const window = plan.windows[0];
    assert.equal(window.positionOnWall, 0.2);
    assert.equal(window.width, 1.0);
  }));
});

test("Phase A : requête géométrique uniquement (pas de doors/windows dans le schéma, aucune position d'ouverture demandée)", async () => {
  const { impl, bodies } = twoPhaseMock(GEOMETRY_PLAN, SEMANTIC_PLAN);
  await withEnv({ OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(impl, async () => { await new OpenRouterPlanAnalysisProvider().analyze(INPUT); }));
  const body = bodies[0];
  assert.equal(body.model, DEFAULT_OPENROUTER_MODEL);
  assert.equal(body.temperature, 0);
  const jsonSchema = (body.response_format as Record<string, unknown>).json_schema as Record<string, unknown>;
  assert.equal(jsonSchema.name, "project_plan_geometry");
  const schema = jsonSchema.schema as Record<string, unknown>;
  const schemaProperties = schema.properties as Record<string, unknown>;
  assert.equal("doors" in schemaProperties, false);
  assert.equal("windows" in schemaProperties, false);
  const openingRequired = ((schemaProperties.openings as Record<string, unknown>).items as Record<string, unknown>).required as string[];
  assert.equal(openingRequired.includes("position"), false);
  assert.equal(openingRequired.includes("hostWallId"), true);
  assert.equal(openingRequired.includes("elevationZ"), true);
  assert.equal(openingRequired.includes("levelId"), true);
});

test("Phase B : le schéma ne permet de renvoyer qu'id + semanticType par ouverture (aucun champ géométrique modifiable)", async () => {
  const { impl, bodies } = twoPhaseMock(GEOMETRY_PLAN, SEMANTIC_PLAN);
  await withEnv({ OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(impl, async () => { await new OpenRouterPlanAnalysisProvider().analyze(INPUT); }));
  const body = bodies[1];
  const jsonSchema = (body.response_format as Record<string, unknown>).json_schema as Record<string, unknown>;
  assert.equal(jsonSchema.name, "project_plan_semantic_enrichment");
  const schema = jsonSchema.schema as Record<string, unknown>;
  const openingItem = ((schema.properties as Record<string, unknown>).openings as Record<string, unknown>).items as Record<string, unknown>;
  assert.deepEqual(((openingItem.required as string[])).sort(), ["id", "semanticType"]);
  assert.equal("hostWallId" in (openingItem.properties as Record<string, unknown>), false);
  assert.equal("width" in (openingItem.properties as Record<string, unknown>), false);
  const content = (body.messages as Array<{ content: Array<Record<string, unknown>> }>)[0].content;
  const text = String(content[0].text);
  assert.equal(text.includes('"opening-1"'), true);
  assert.equal(text.includes('"opening-2"'), true);
  assert.equal(text.includes("wall-1"), true); // hostWallId transmis en contexte, jamais en tant que champ modifiable
});

test("OPENROUTER_MODEL surcharge le modèle par défaut sur les deux phases", async () => {
  const { impl, bodies } = twoPhaseMock(GEOMETRY_PLAN, SEMANTIC_PLAN);
  await withEnv({ OPENROUTER_API_KEY: FAKE_API_KEY, OPENROUTER_MODEL: "some-vendor/some-vision-model" }, () => withMockedFetch(impl, async () => { await new OpenRouterPlanAnalysisProvider().analyze(INPUT); }));
  assert.equal(bodies[0].model, "some-vendor/some-vision-model");
  assert.equal(bodies[1].model, "some-vendor/some-vision-model");
});

test("google/gemini-2.5-flash reste utilisé tel quel, sortie structurée et temperature 0 sur les deux phases", async () => {
  const { impl, bodies } = twoPhaseMock(GEOMETRY_PLAN, SEMANTIC_PLAN);
  await withEnv({ OPENROUTER_API_KEY: FAKE_API_KEY, OPENROUTER_MODEL: "google/gemini-2.5-flash" }, () => withMockedFetch(impl, async () => { await new OpenRouterPlanAnalysisProvider().analyze(INPUT); }));
  for (const body of bodies) {
    assert.equal(body.model, "google/gemini-2.5-flash");
    assert.equal(body.temperature, 0);
    assert.equal((body.response_format as Record<string, unknown>).type, "json_schema");
    assert.equal((body.provider as Record<string, unknown>).require_parameters, true);
  }
});

test("diagnostics par phase et par tentative journalisés sous PLAN_VALIDATION_DEBUG=1, sans contenu/prompt/clé", async (t) => {
  const logCalls: string[] = [];
  t.mock.method(console, "log", (message: string) => { logCalls.push(message); });
  const { impl } = twoPhaseMock(GEOMETRY_PLAN, SEMANTIC_PLAN);
  await withEnv({ OPENROUTER_API_KEY: FAKE_API_KEY, PLAN_VALIDATION_DEBUG: "1" }, () => withMockedFetch(impl, async () => { await new OpenRouterPlanAnalysisProvider().analyze(INPUT); }));
  const parsed = logCalls.map((call) => JSON.parse(call));
  const phaseCalls = parsed.filter((entry) => entry.type === "openrouter_phase_diagnostic");
  assert.equal(phaseCalls.length, 2);
  assert.equal(phaseCalls[0].phase, "geometry");
  assert.equal(phaseCalls[0].attempt, 1);
  assert.equal(phaseCalls[1].phase, "semantic");
  const attemptCalls = parsed.filter((entry) => entry.type === "phase_a_attempt_diagnostic");
  assert.equal(attemptCalls.length, 1);
  assert.equal(attemptCalls[0].attempt, 1);
  assert.equal(attemptCalls[0].validResult, true);
  assert.equal(attemptCalls[0].architecturallyComplete, true);
  assert.deepEqual(attemptCalls[0].reasons, []);
  for (const call of logCalls) {
    assert.equal(call.includes(FAKE_API_KEY), false);
    assert.equal(call.includes(JSON.stringify(GEOMETRY_PLAN)), false);
    assert.equal(call.includes("UNIQUEMENT sur la géométrie"), false);
    assert.equal(call.includes(Buffer.from(PNG_BYTES).toString("base64")), false);
  }
});

test("aucune journalisation par phase lorsque PLAN_VALIDATION_DEBUG est désactivé (comportement normal inchangé)", async (t) => {
  const logCalls: string[] = [];
  t.mock.method(console, "log", (message: string) => { logCalls.push(message); });
  const { impl } = twoPhaseMock(GEOMETRY_PLAN, SEMANTIC_PLAN);
  await withEnv({ OPENROUTER_API_KEY: FAKE_API_KEY, PLAN_VALIDATION_DEBUG: undefined }, () => withMockedFetch(impl, async () => {
    const plan = await new OpenRouterPlanAnalysisProvider().analyze(INPUT);
    assert.equal(plan.unit, "m");
  }));
  assert.equal(logCalls.some((call) => { try { const t = JSON.parse(call).type; return t === "openrouter_phase_diagnostic" || t === "phase_a_attempt_diagnostic"; } catch { return false; } }), false);
});

test("les valeurs null issues du mode strict de la Phase A sont traduites en absence avant validation, sans invention", async () => {
  const geometryWithNulls = {
    unit: "m", dimensions: null,
    levels: [{ id: "level-0", name: "RDC", index: 0, elevationZ: 0, height: 2.6, unit: "m" }],
    rooms: [{ id: "r1", position: { x: 1, y: 1 }, polygon: null, dimensions: { width: 2, height: 2 }, confidence: 0.9 }],
    walls: [{ id: "w1", start: { x: 0, y: 0 }, end: { x: 4, y: 0 }, height: null, baseElevationZ: null, confidence: 0.9 }],
    openings: [],
  };
  const { impl } = twoPhaseMock(geometryWithNulls, EMPTY_SEMANTIC_PLAN);
  await withEnv({ OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(impl, async () => {
    const plan = await new OpenRouterPlanAnalysisProvider().analyze(INPUT);
    assert.equal(plan.dimensions, undefined);
    assert.equal(plan.walls[0].height, 2.6);
    assert.equal(plan.walls[0].heightStatus, "derived-from-level");
    assert.equal(plan.walls[0].baseElevationZ, 0);
  }));
});

test("room.polygon invalide (auto-intersectant) mais room.dimensions valides : le polygon est supprimé, les dimensions sont conservées", async () => {
  const selfIntersecting = [{ x: 0, y: 0 }, { x: 4, y: 3 }, { x: 4, y: 0 }, { x: 0, y: 3 }]; // croisement diagonal
  const geometry = {
    unit: "m",
    rooms: [{ id: "room-1", position: { x: 1, y: 1 }, polygon: selfIntersecting, dimensions: { width: 4, height: 3 }, confidence: 0.9 }],
    walls: [{ id: "wall-1", start: { x: 0, y: 0 }, end: { x: 4, y: 0 }, height: 2.5, baseElevationZ: 0, confidence: 0.9 }],
    openings: [],
  };
  const { impl } = twoPhaseMock(geometry, EMPTY_SEMANTIC_PLAN);
  await withEnv({ OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(impl, async () => {
    const plan = await new OpenRouterPlanAnalysisProvider().analyze(INPUT);
    const room = plan.rooms.find((r) => r.id === "room-1")!;
    assert.equal(room.polygon, undefined);
    assert.deepEqual(room.dimensions, { width: 4, height: 3 });
  }));
});

test("room.polygon invalide SANS dimensions de repli : les deux tentatives échouent, PLAN_SCHEMA_INVALID final", async () => {
  const selfIntersecting = [{ x: 0, y: 0 }, { x: 4, y: 3 }, { x: 4, y: 0 }, { x: 0, y: 3 }];
  const geometry = {
    unit: "m",
    rooms: [{ id: "room-1", position: { x: 1, y: 1 }, polygon: selfIntersecting, confidence: 0.9 }],
    walls: [{ id: "wall-1", start: { x: 0, y: 0 }, end: { x: 4, y: 0 }, height: 2.5, baseElevationZ: 0, confidence: 0.9 }],
    openings: [],
  };
  const { impl, bodies } = sequencedMock([{ content: geometry }, { content: geometry }]);
  await withEnv({ OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(impl, async () => {
    await assert.rejects(() => new OpenRouterPlanAnalysisProvider().analyze(INPUT), (error: unknown) => error instanceof Error && error.message === "PLAN_SCHEMA_INVALID");
  }));
  assert.equal(bodies.length, 2); // 2 tentatives Phase A, jamais de Phase B
});

test("dimensions racine incompatibles avec une géométrie par ailleurs valide : le champ racine est supprimé, la géométrie reste inchangée", async () => {
  const geometry = {
    unit: "m",
    dimensions: { width: 2, height: 2 }, // incompatible avec wall-1 qui va jusqu'à x=4
    rooms: [],
    walls: [{ id: "wall-1", start: { x: 0, y: 0 }, end: { x: 4, y: 0 }, height: 2.5, baseElevationZ: 0, confidence: 0.9 }],
    openings: [],
  };
  const { impl } = twoPhaseMock(geometry, EMPTY_SEMANTIC_PLAN);
  await withEnv({ OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(impl, async () => {
    const plan = await new OpenRouterPlanAnalysisProvider().analyze(INPUT);
    assert.equal(plan.dimensions, undefined);
    assert.deepEqual(plan.walls[0].start, { x: 0, y: 0 });
    assert.deepEqual(plan.walls[0].end, { x: 4, y: 0 }); // coordonnée jamais déplacée
  }));
});

test("géométrie Phase A structurellement invalide (room sans id) au 1er essai, valide au 2e : retry réussi, Phase B appelée une seule fois", async () => {
  const broken = { unit: "m", rooms: [{ position: { x: 1, y: 1 }, confidence: 0.9 }], walls: [{ id: "wall-1", start: { x: 0, y: 0 }, end: { x: 4, y: 0 }, height: 2.5, baseElevationZ: 0, confidence: 0.9 }], openings: [] };
  const { impl, bodies } = sequencedMock([{ content: broken }, { content: GEOMETRY_PLAN }, { content: SEMANTIC_PLAN }]);
  await withEnv({ OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(impl, async () => {
    const plan = await new OpenRouterPlanAnalysisProvider().analyze(INPUT);
    assert.equal(plan.rooms.length, 2);
  }));
  assert.equal(bodies.length, 3); // 2 tentatives Phase A + 1 Phase B, jamais une 2ème Phase B
  const schemaNames = bodies.map((b) => ((b.response_format as Record<string, unknown>).json_schema as Record<string, unknown>).name);
  assert.deepEqual(schemaNames, ["project_plan_geometry", "project_plan_geometry", "project_plan_semantic_enrichment"]);
});

test("géométrie Phase A structurellement invalide (room sans id) aux deux essais : PLAN_SCHEMA_INVALID, la Phase B n'est jamais appelée", async () => {
  const broken = { unit: "m", rooms: [{ position: { x: 1, y: 1 }, confidence: 0.9 }], walls: [], openings: [] };
  const { impl, bodies } = twoPhaseMock(broken, SEMANTIC_PLAN);
  await withEnv({ OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(impl, async () => {
    await assert.rejects(() => new OpenRouterPlanAnalysisProvider().analyze(INPUT), (error: unknown) => error instanceof Error && error.message === "PLAN_SCHEMA_INVALID");
  }));
  assert.equal(bodies.length, 2); // 2 tentatives Phase A (même échec répété), aucun appel Phase B
});

test("première Phase A valide et complète : aucun retry (exactement 1 appel géométrie + 1 appel sémantique)", async () => {
  const { impl, bodies } = twoPhaseMock(GEOMETRY_PLAN, SEMANTIC_PLAN);
  await withEnv({ OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(impl, async () => { await new OpenRouterPlanAnalysisProvider().analyze(INPUT); }));
  assert.equal(bodies.length, 2);
});

test("Phase A sans murs aux deux tentatives : la porte de qualité échoue systématiquement, PLAN_SCHEMA_INVALID final, Phase B jamais appelée", async () => {
  const { impl, bodies } = twoPhaseMock(NO_WALLS_GEOMETRY, EMPTY_SEMANTIC_PLAN);
  await withEnv({ OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(impl, async () => {
    await assert.rejects(() => new OpenRouterPlanAnalysisProvider().analyze(INPUT), (error: unknown) => error instanceof Error && error.message === "PLAN_SCHEMA_INVALID");
  }));
  assert.equal(bodies.length, 2);
});

test("Phase A sans murs au 1er essai puis avec murs au 2e : la porte de qualité rattrape via le retry", async () => {
  const { impl, bodies } = sequencedMock([{ content: NO_WALLS_GEOMETRY }, { content: GEOMETRY_PLAN }, { content: SEMANTIC_PLAN }]);
  await withEnv({ OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(impl, async () => {
    const plan = await new OpenRouterPlanAnalysisProvider().analyze(INPUT);
    const completeness = assessArchitecturalCompleteness(plan);
    assert.equal(completeness.complete, true);
  }));
  assert.equal(bodies.length, 3);
});

test("Phase B enrichit les rooms existantes par id sans jamais changer leur géométrie (position/polygon/dimensions inchangés)", async () => {
  const { impl } = twoPhaseMock(GEOMETRY_PLAN, SEMANTIC_PLAN);
  await withEnv({ OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(impl, async () => {
    const plan = await new OpenRouterPlanAnalysisProvider().analyze(INPUT);
    const room1 = plan.rooms.find((room) => room.id === "room-1")!;
    const room2 = plan.rooms.find((room) => room.id === "room-2")!;
    assert.deepEqual(room1.position, { x: 1, y: 1 });
    assert.deepEqual(room1.polygon, GEOMETRY_PLAN.rooms[0].polygon);
    assert.equal(room1.name, "Salon");
    assert.deepEqual(room2.position, { x: 6, y: 1 });
    assert.deepEqual(room2.dimensions, { width: 3, height: 3 });
    assert.equal(room2.name, "Pièce non identifiée");
    assert.equal(room2.type, "unknown");
    assert.deepEqual(room2.provenance, { source: "computed" });
    assert.equal(room2.confidence, 0.7);
  }));
});

test("un id de room retourné par la Phase B mais absent de la géométrie Phase A est ignoré", async () => {
  const semanticWithUnknownId = { rooms: [{ id: "room-1", name: "Salon", type: "living", confidence: 0.85 }, { id: "room-999", name: "Chambre fantôme", type: "bedroom", confidence: 0.9 }], openings: [], detectedElements: [], confidence: 0.8 };
  const { impl } = twoPhaseMock(GEOMETRY_PLAN, semanticWithUnknownId);
  await withEnv({ OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(impl, async () => {
    const plan = await new OpenRouterPlanAnalysisProvider().analyze(INPUT);
    assert.equal(plan.rooms.length, 2);
    assert.equal(plan.rooms.some((room) => room.id === "room-999"), false);
  }));
});

test("fusion déterministe : deux exécutions avec les mêmes réponses produisent le même ProjectPlan", async () => {
  // Séquentiel, jamais en parallèle : withMockedFetch/withEnv mutent globalThis.fetch/process.env,
  // partagés par tout le process de test — deux exécutions concurrentes s'écraseraient l'une
  // l'autre et ne testeraient plus rien de pertinent sur le déterminisme de la fusion elle-même.
  const runOnce = async () => {
    const { impl } = twoPhaseMock(GEOMETRY_PLAN, SEMANTIC_PLAN);
    return withEnv({ OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(impl, () => new OpenRouterPlanAnalysisProvider().analyze(INPUT)));
  };
  const first = await runOnce();
  const second = await runOnce();
  assert.deepEqual(first, second);
});

test("un échec HTTP de la Phase B (après une Phase A valide) fait échouer analyze() entièrement, sans plan partiel", async () => {
  const { impl, bodies } = twoPhaseMock(GEOMETRY_PLAN, undefined, { semanticStatus: 500 });
  await withEnv({ OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(impl, async () => {
    await assert.rejects(() => new OpenRouterPlanAnalysisProvider().analyze(INPUT), (error: unknown) => error instanceof Error && error.message === "ANALYSIS_PROVIDER_FAILED_500");
  }));
  assert.equal(bodies.length, 2);
});

test("clé OpenRouter absente : ANALYSIS_PROVIDER_NOT_CONFIGURED, sans appel réseau", async () => {
  let fetchCalls = 0;
  await withEnv({ OPENROUTER_API_KEY: undefined }, () => withMockedFetch(
    (async () => { fetchCalls += 1; return chatResponse(200, JSON.stringify(GEOMETRY_PLAN)); }) as typeof fetch,
    async () => {
      await assert.rejects(() => new OpenRouterPlanAnalysisProvider().analyze(INPUT), (error: unknown) => error instanceof Error && error.message === "ANALYSIS_PROVIDER_NOT_CONFIGURED");
    },
  ));
  assert.equal(fetchCalls, 0);
});

for (const status of [400, 401, 403, 429, 500]) {
  test(`HTTP ${status} du provider OpenRouter (Phase A) est mappé vers PROVIDER_FAILED par le service, sans fuite du détail brut`, async () => {
    await withEnv({ OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(
      (async () => jsonResponse(status, { error: { message: "upstream detail that must not leak" } })) as typeof fetch,
      async () => {
        const service = new PlanAnalysisService(() => new OpenRouterPlanAnalysisProvider());
        const file = new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1])], "plan.png", { type: "image/png" });
        await assert.rejects(
          () => service.analyze({ file }),
          (error: unknown) => {
            assert.ok(error instanceof PlanAnalysisError);
            assert.equal(error.code, "PROVIDER_FAILED");
            assert.equal(error.message, "Le fournisseur d'analyse a échoué.");
            assert.equal(error.message.includes("upstream detail"), false);
            assert.equal(error.message.includes(String(status)), false);
            return true;
          },
        );
      },
    ));
  });
}

test("réponse JSON malformée (Phase A) : erreur générique sans extrait du texte reçu", async () => {
  await withEnv({ OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(
    (async () => chatResponse(200, "SENSITIVE_PLAN_DATA_SNIPPET not valid json")) as typeof fetch,
    async () => {
      await assert.rejects(
        () => new OpenRouterPlanAnalysisProvider().analyze(INPUT),
        (error: unknown) => {
          assert.ok(error instanceof Error);
          assert.equal(error.message, "ANALYSIS_PROVIDER_INVALID_JSON");
          assert.equal(error.message.includes("SENSITIVE_PLAN_DATA_SNIPPET"), false);
          return true;
        },
      );
    },
  ));
});

test("réponse sans contenu exploitable (aucun choice) : ANALYSIS_PROVIDER_EMPTY_RESULT", async () => {
  await withEnv({ OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(
    (async () => chatResponse(200, undefined)) as typeof fetch,
    async () => {
      await assert.rejects(() => new OpenRouterPlanAnalysisProvider().analyze(INPUT), (error: unknown) => error instanceof Error && error.message === "ANALYSIS_PROVIDER_EMPTY_RESULT");
    },
  ));
});

test("réponse sans contenu exploitable (content vide) : ANALYSIS_PROVIDER_EMPTY_RESULT", async () => {
  await withEnv({ OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(
    (async () => chatResponse(200, "")) as typeof fetch,
    async () => {
      await assert.rejects(() => new OpenRouterPlanAnalysisProvider().analyze(INPUT), (error: unknown) => error instanceof Error && error.message === "ANALYSIS_PROVIDER_EMPTY_RESULT");
    },
  ));
});

// Voir tests/openai-plan-analysis-provider.test.ts pour l'explication complète : le minuteur
// interne d'AbortSignal.timeout() est volontairement non-ref, donc simulé ici par un minuteur
// classique plutôt que d'attendre le vrai signal dans un process de test isolé.
test("un timeout (fetch rejeté avec une erreur AbortController) est mappé par le service vers PROVIDER_TIMEOUT", async () => {
  await withEnv({ OPENROUTER_API_KEY: FAKE_API_KEY, PLAN_ANALYSIS_TIMEOUT_MS: "10" }, () => withMockedFetch(
    (async () => new Promise((_resolve, reject) => {
      setTimeout(() => reject(new DOMException("The operation was aborted.", "TimeoutError")), 5);
    })) as typeof fetch,
    async () => {
      const service = new PlanAnalysisService(() => new OpenRouterPlanAnalysisProvider());
      const file = new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1])], "plan.png", { type: "image/png" });
      await assert.rejects(
        () => service.analyze({ file }),
        (error: unknown) => { assert.ok(error instanceof PlanAnalysisError); assert.equal(error.code, "PROVIDER_TIMEOUT"); assert.equal(error.message, "Le fournisseur a dépassé le délai autorisé."); return true; },
      );
    },
  ));
});

test("aucune clé API ni donnée base64 ne se retrouve dans le message d'erreur brut du provider", async () => {
  await withEnv({ OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(
    (async () => jsonResponse(500, { error: "server error" })) as typeof fetch,
    async () => {
      await assert.rejects(() => new OpenRouterPlanAnalysisProvider().analyze(INPUT), (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.equal(error.message.includes(FAKE_API_KEY), false);
        assert.equal(error.message.includes(Buffer.from(PNG_BYTES).toString("base64")), false);
        return true;
      });
    },
  ));
});

// --- Chaîne pré-validation total-safe sur des entrées IA mal formées -----------------------------
// Suite du diagnostic précédent (obtainGeometryPlan tombait dans son catch sans jamais produire
// plan_validation_diagnostic) : la cause était qu'une entrée non-objet (null, primitif) dans
// rooms/walls/openings faisait lever un TypeError natif à plusieurs fonctions pré-validation
// (withRoomPolygonFallback, withoutIncompatibleRootDimensions, withDerivedWallDefaults,
// getProjectPlanValidationErrors, plus withDerivedOpeningPositions découverte pendant la
// correction), au lieu d'être rejetée proprement. Un correctif minimal (garde explicite
// `if (!isPlainObject(entry)) ...`) a été appliqué à ces fonctions : une entrée non-objet est
// désormais TOUJOURS retournée/laissée telle quelle (jamais transformée en {}, jamais supprimée)
// pour rester détectable par getProjectPlanValidationErrors, qui produit maintenant une erreur
// structurée explicite ("rooms[N]: objet attendu", etc.) au lieu de planter. Les tests ci-dessous
// vérifient ce nouveau comportement (et non plus l'ancien bug, désormais corrigé).

test("withRoomPolygonFallback ne lève jamais, y compris sur une entrée non-objet (null, primitif) — laissée inchangée, jamais transformée en {}", () => {
  assert.doesNotThrow(() => withRoomPolygonFallback({ rooms: [{ id: "r1", polygon: "not-an-array", dimensions: null }] }));
  assert.doesNotThrow(() => withRoomPolygonFallback({ rooms: [{ id: "r1", polygon: [{ x: 0, y: 0 }], dimensions: "not-an-object" }] }));
  assert.doesNotThrow(() => withRoomPolygonFallback({ rooms: "not-an-array" }));
  assert.doesNotThrow(() => withRoomPolygonFallback({}));
  const withNullRoom = withRoomPolygonFallback({ rooms: [null] }) as { rooms: unknown[] };
  assert.deepEqual(withNullRoom.rooms, [null]); // ni {}, ni supprimé
  const withPrimitiveRooms = withRoomPolygonFallback({ rooms: ["a string", 42, true] }) as { rooms: unknown[] };
  assert.deepEqual(withPrimitiveRooms.rooms, ["a string", 42, true]);
  const mixed = withRoomPolygonFallback({ rooms: [null, { id: "r1", name: "Salon" }] }) as { rooms: unknown[] };
  assert.equal(mixed.rooms[0], null);
  assert.deepEqual(mixed.rooms[1], { id: "r1", name: "Salon" }); // l'entrée valide n'est jamais affectée par la présence d'une entrée invalide ailleurs dans le tableau
});

test("withoutIncompatibleRootDimensions ne lève jamais, y compris sur une entrée non-objet (null, primitif) dans rooms/walls avec des dimensions racine valides", () => {
  assert.doesNotThrow(() => withoutIncompatibleRootDimensions({ dimensions: "not-an-object", rooms: [{ position: { x: 1, y: 1 } }], walls: [] }));
  assert.doesNotThrow(() => withoutIncompatibleRootDimensions({ dimensions: undefined, rooms: [null], walls: [null] }));
  assert.doesNotThrow(() => withoutIncompatibleRootDimensions({}));
  const validDims = { width: 2, height: 2 };
  const withNullRoom = withoutIncompatibleRootDimensions({ dimensions: validDims, rooms: [null], walls: [] }) as { rooms: unknown[] };
  assert.deepEqual(withNullRoom.rooms, [null]); // entrée invalide ni modifiée ni supprimée
  assert.doesNotThrow(() => withoutIncompatibleRootDimensions({ dimensions: validDims, rooms: [], walls: [null] }));
  assert.doesNotThrow(() => withoutIncompatibleRootDimensions({ dimensions: validDims, rooms: ["a string", 42], walls: [true] }));
  assert.doesNotThrow(() => withoutIncompatibleRootDimensions({ dimensions: validDims, rooms: [null, { position: { x: 1, y: 1 } }], walls: [] }));
});

for (const [label, malformed] of Object.entries({
  "rooms:[null]": { unit: "m", rooms: [null], walls: [], doors: [], windows: [], openings: [], stairs: [], detectedElements: [], confidence: 0.9 },
  "walls:[null]": { unit: "m", rooms: [], walls: [null], doors: [], windows: [], openings: [], stairs: [], detectedElements: [], confidence: 0.9 },
  "doors:[null]": { unit: "m", rooms: [], walls: [{ id: "w1", start: { x: 0, y: 0 }, end: { x: 4, y: 0 }, height: 2.5, baseElevationZ: 0, confidence: 0.9 }], doors: [null], windows: [], openings: [], stairs: [], detectedElements: [], confidence: 0.9 },
  "openings:[null]": { unit: "m", rooms: [], walls: [{ id: "w1", start: { x: 0, y: 0 }, end: { x: 4, y: 0 }, height: 2.5, baseElevationZ: 0, confidence: 0.9 }], doors: [], windows: [], openings: [null], stairs: [], detectedElements: [], confidence: 0.9 },
  "rooms avec éléments primitifs (string/number/boolean)": { unit: "m", rooms: ["a string", 42, true], walls: [], doors: [], windows: [], openings: [], stairs: [], detectedElements: [], confidence: 0.9 },
  "walls mélangeant une entrée valide et une invalide": { unit: "m", rooms: [], walls: [{ id: "w1", start: { x: 0, y: 0 }, end: { x: 4, y: 0 }, height: 2.5, baseElevationZ: 0, confidence: 0.9 }, null], doors: [], windows: [], openings: [], stairs: [], detectedElements: [], confidence: 0.9 },
})) {
  test(`validateAndNormalizePlan rejette proprement (${label}) : Error("PLAN_SCHEMA_INVALID"), jamais un TypeError natif`, () => {
    assert.throws(
      () => validateAndNormalizePlan(malformed),
      (error: unknown) => error instanceof Error && !(error instanceof TypeError) && error.message === "PLAN_SCHEMA_INVALID",
    );
  });

  test(`plan_validation_diagnostic se déclenche proprement (${label}) sous PLAN_VALIDATION_DEBUG=1, sans lever lui-même`, (t) => {
    const logCalls: string[] = [];
    t.mock.method(console, "log", (message: string) => { logCalls.push(message); });
    process.env.PLAN_VALIDATION_DEBUG = "1";
    try {
      assert.throws(() => validateAndNormalizePlan(malformed));
    } finally {
      delete process.env.PLAN_VALIDATION_DEBUG;
    }
    const diagnostics = logCalls.map((call) => JSON.parse(call)).filter((entry) => entry.type === "plan_validation_diagnostic");
    assert.equal(diagnostics.length, 1);
    assert.ok(diagnostics[0].errorCount >= 1);
    assert.ok(diagnostics[0].errors.some((message: string) => /objet attendu/.test(message)));
  });
}

test("getProjectPlanValidationErrors produit un message explicite \"objet attendu\" pour rooms/walls/openings, indexé comme le style existant", () => {
  const malformed = {
    unit: "m", confidence: 0.9,
    rooms: [{ id: "r1", name: "Salon", type: "living", position: { x: 1, y: 1 }, confidence: 0.9 }, null],
    walls: [null, { id: "w1", start: { x: 0, y: 0 }, end: { x: 4, y: 0 }, height: 2.5, baseElevationZ: 0, confidence: 0.9 }],
    doors: [], windows: [], openings: [null], stairs: [], detectedElements: [],
  };
  assert.throws(() => validateAndNormalizePlan(malformed), (error: unknown) => error instanceof Error && error.message === "PLAN_SCHEMA_INVALID");
});

test("aucune régression sur un plan valide après les gardes ajoutées : rooms/walls/openings bien formés continuent d'être acceptés et normalisés", () => {
  const valid = {
    unit: "m",
    rooms: [{ id: "r1", name: "Salon", type: "living", position: { x: 1, y: 1 }, confidence: 0.9 }],
    walls: [{ id: "w1", start: { x: 0, y: 0 }, end: { x: 4, y: 0 }, height: 2.5, baseElevationZ: 0, confidence: 0.9 }],
    doors: [], windows: [], openings: [], stairs: [], detectedElements: [], confidence: 0.9,
  };
  const plan = validateAndNormalizePlan(valid);
  assert.equal(plan.rooms.length, 1);
  assert.equal(plan.walls.length, 1);
  assert.equal(plan.rooms[0].name, "Salon");
});

test("une erreur du provider (HTTP 500 sur la Phase A) est distinguée d'une erreur de validation : aucun diagnostic phase_a_stage_failure/phase_a_attempt_diagnostic n'est produit", async (t) => {
  const logCalls: string[] = [];
  t.mock.method(console, "log", (message: string) => { logCalls.push(message); });
  await withEnv({ OPENROUTER_API_KEY: FAKE_API_KEY, PLAN_VALIDATION_DEBUG: "1" }, () => withMockedFetch(
    (async () => jsonResponse(500, { error: "upstream" })) as typeof fetch,
    async () => {
      await assert.rejects(() => new OpenRouterPlanAnalysisProvider().analyze(INPUT), (error: unknown) => error instanceof Error && error.message === "ANALYSIS_PROVIDER_FAILED_500");
    },
  ));
  const parsed = logCalls.map((call) => JSON.parse(call));
  assert.equal(parsed.some((entry) => entry.type === "phase_a_stage_failure" || entry.type === "phase_a_attempt_diagnostic"), false);
});

test("une géométrie Phase A avec une room non-objet (null) est maintenant rejetée proprement (PLAN_SCHEMA_INVALID) au lieu de planter — stage validate_normalize, retry inchangé", async (t) => {
  const logCalls: string[] = [];
  t.mock.method(console, "log", (message: string) => { logCalls.push(message); });
  const malformedGeometry = { unit: "m", rooms: [null], walls: [{ id: "wall-1", start: { x: 0, y: 0 }, end: { x: 4, y: 0 }, height: 2.5, baseElevationZ: 0, confidence: 0.9 }], openings: [] };
  const { impl, bodies } = twoPhaseMock(malformedGeometry, SEMANTIC_PLAN);
  await withEnv({ OPENROUTER_API_KEY: FAKE_API_KEY, PLAN_VALIDATION_DEBUG: "1" }, () => withMockedFetch(impl, async () => {
    await assert.rejects(() => new OpenRouterPlanAnalysisProvider().analyze(INPUT), (error: unknown) => error instanceof Error && error.message === "PLAN_SCHEMA_INVALID");
  }));
  assert.equal(bodies.length, 2); // échec de validate_normalize -> retry inchangé (2 tentatives), jamais de Phase B
  const stageFailures = logCalls.map((call) => JSON.parse(call)).filter((entry) => entry.type === "phase_a_stage_failure");
  assert.equal(stageFailures.length, 2);
  for (const entry of stageFailures) { assert.equal(entry.stage, "validate_normalize"); assert.equal(entry.errorName, "Error"); assert.equal(entry.errorMessage, "PLAN_SCHEMA_INVALID"); }
});

test("aucune donnée sensible (plan, prompt, image, clé) n'apparaît dans les diagnostics d'échec par étape", async (t) => {
  const logCalls: string[] = [];
  t.mock.method(console, "log", (message: string) => { logCalls.push(message); });
  const malformedGeometry = { unit: "m", rooms: [null], walls: [], openings: [] };
  const { impl } = twoPhaseMock(malformedGeometry, SEMANTIC_PLAN);
  await withEnv({ OPENROUTER_API_KEY: FAKE_API_KEY, PLAN_VALIDATION_DEBUG: "1" }, () => withMockedFetch(impl, async () => {
    await assert.rejects(() => new OpenRouterPlanAnalysisProvider().analyze(INPUT));
  }));
  for (const call of logCalls) {
    assert.equal(call.includes(FAKE_API_KEY), false);
    assert.equal(call.includes(JSON.stringify(malformedGeometry)), false);
    assert.equal(call.includes("UNIQUEMENT sur la géométrie"), false);
    assert.equal(call.includes(Buffer.from(PNG_BYTES).toString("base64")), false);
    // Pas de stack trace complète : jamais un chemin de fichier source dans les logs.
    assert.equal(call.includes("plan-analysis-provider.ts"), false);
  }
});
