import assert from "node:assert/strict";
import test from "node:test";
import { assembledPlanFindings, geometryFindings, openingsAgainstElevationsFindings, reliabilityOf, unresolvedScaleFindings, BLOCKING_CEILING } from "../src/lib/projects/plan-plausibility.ts";
import { assembleMultiLevelPlan } from "../src/lib/projects/multi-level-plan.ts";
import { crossCheckVerticalConstraints, appliedHeight } from "../src/lib/architecture/vertical-constraints.ts";
import { parseElevationReading } from "../src/lib/architecture/section-reading-provider.ts";
import { OpenRouterPlanAnalysisProvider } from "../src/lib/plan-analysis-provider.ts";
import { withEnv, withMockedFetch, jsonResponse } from "./helpers/fetch-mock.ts";
import type { ProjectPlan, Room, Wall } from "../src/types";

// Ticket « RECONSTRUCTION 3D FAUSSE SUR DOSSIER ARCHITECTURAL RÉEL ».
//
// Aucun appel réseau réel : la seule classe qui parle au réseau (Phase A/B) est testée avec fetch
// remplacé. Tout le reste est du calcul pur sur des géométries.

const wall = (id: string, x1: number, y1: number, x2: number, y2: number, levelId = "level-0"): Wall =>
  ({ id, start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, height: 2.5, heightStatus: "preview-default", thicknessStatus: "unknown", baseElevationZ: 0, levelId, confidence: 0.9 });
const room = (id: string, x: number, y: number, levelId = "level-0"): Room =>
  ({ id, name: "Pièce", type: "unknown", position: { x, y }, levelId, confidence: 0.9 });

/** Une maison ordinaire, correctement relevée : murs de façade à l'échelle du bâtiment, cloisons
 *  intérieures, longueurs variées, ouvertures présentes. Sert de témoin : le contrôle ne doit RIEN
 *  reprocher à une géométrie plausible. */
const SOUND_WALLS = [
  wall("w1", 0, 0, 10, 0), wall("w2", 10, 0, 10, 8), wall("w3", 10, 8, 0, 8), wall("w4", 0, 8, 0, 0),
  wall("w5", 4, 0, 4, 8), wall("w6", 4, 4, 10, 4), wall("w7", 0, 4, 4, 4), wall("w8", 7, 4, 7, 8),
];
const SOUND_PLAN = {
  walls: SOUND_WALLS,
  rooms: [room("r1", 2, 2), room("r2", 7, 2)],
  doors: [{ id: "d1", type: "door" as const, hostWallId: "w1", positionOnWall: 0.5, width: 0.9, position: { x: 5, y: 0 }, confidence: 0.9 }],
  windows: [{ id: "win1", type: "window" as const, hostWallId: "w2", positionOnWall: 0.5, width: 1.2, position: { x: 10, y: 4 }, confidence: 0.9 }],
  openings: [],
};

test("le dossier réel qui a motivé le ticket n'est plus présenté comme fiable : 85 % → 20 %", () => {
  // Chiffres RELEVÉS sur le plan réellement enregistré en production pour « Plan — 6 septembre
  // 2026 » (projet 7bac9c31…), reproduits ici à l'identique : RDC de 60 murs tous compris entre
  // 0,77 et 1,20 m sur une emprise de 16,25 m ; étage dont les seuls « murs » sont la chaîne de
  // cotation du dessin (33,06 × 14,42 m) ; aucune ouverture sur aucun niveau ; quatre façades
  // lues qui, elles, rapportent 22 ouvertures.
  const rdcWalls = Array.from({ length: 60 }, (_, index) => {
    const x = (index % 15) * 1.1 + 1.35, y = Math.floor(index / 15) * 2.8 + 2.52;
    return wall(`rdc-${index}`, x, y, x + 1.1, y);
  });
  const etageWalls = [
    wall("et-1", -7.05, -0.42, 26.01, -0.42, "level-1"), wall("et-2", 26.01, -0.42, 26.01, 14.0, "level-1"),
    wall("et-3", 26.01, 14.0, -7.05, 14.0, "level-1"), wall("et-4", -7.05, 14.0, -7.05, -0.42, "level-1"),
  ];
  const plan = {
    walls: [...rdcWalls, ...etageWalls],
    rooms: [...Array.from({ length: 15 }, (_, index) => room(`rdc-r${index}`, 2 + index, 4)), ...Array.from({ length: 14 }, (_, index) => room(`et-r${index}`, 2 + index, 4, "level-1"))],
    doors: [], windows: [], openings: [],
    levels: [
      { id: "level-0", name: "RDC", index: 0, elevationZ: 0, height: 2.5, unit: "m" as const },
      { id: "level-1", name: "Étage 1", index: 1, elevationZ: 2.75, height: 2.7, unit: "m" as const },
    ],
  };
  const perLevel = plan.levels.flatMap((level) => geometryFindings({
    walls: plan.walls.filter((item) => item.levelId === level.id),
    rooms: plan.rooms.filter((item) => item.levelId === level.id),
    doors: [], windows: [], openings: [],
  }, { levelId: level.id }));
  const findings = [
    ...perLevel,
    ...assembledPlanFindings(plan),
    // Les quatre façades du dossier, telles qu'elles ont été réellement lues.
    ...openingsAgainstElevationsFindings(plan, [
      { documentName: "facade principale.png", openings: [{ level: "0", count: 4 }, { level: "1", count: 1 }] },
      { documentName: "facade arriere.png", openings: [{ level: "0", count: 5 }, { level: "1", count: 3 }] },
      { documentName: "facade laterale gauche.png", openings: [{ level: "0", count: 1 }, { level: "1", count: 1 }] },
      { documentName: "facade arriere.png", openings: [{ level: "0", count: 5 }, { level: "1", count: 2 }] },
    ]),
  ];
  const codes = new Set(findings.map((finding) => finding.code));
  assert.ok(codes.has("NO_PERIMETER_WALL"), "le RDC n'a aucun mur à l'échelle du bâtiment");
  assert.ok(codes.has("NO_OPENING"), "aucune ouverture n'a été résolue");
  assert.ok(codes.has("LEVEL_SCALE_MISMATCH"), "le RDC et l'étage ne sont pas à la même échelle");
  assert.ok(codes.has("OPENINGS_CONTRADICT_ELEVATION"), "les façades montrent des ouvertures que le plan n'a pas");

  const reliability = reliabilityOf(findings);
  assert.equal(reliability.trustworthy, false);
  // 0,85 était la confiance affichée en production. Elle ne peut plus survivre au contrôle.
  assert.equal(Math.min(0.85, reliability.ceiling), BLOCKING_CEILING);
  // Le constat de contradiction porte exactement la phrase demandée par le ticket.
  assert.ok(findings.some((finding) => finding.message.includes("les ouvertures des plans/façades n'ont pas été correctement résolues")));
  // Chaque constat porte sa mesure : jamais un jugement sans sa preuve.
  assert.ok(findings.every((finding) => finding.measured.length > 0));
});

test("une trame de murs tous identiques est reconnue comme fabriquée, pas comme un relevé", () => {
  // Signature exacte d'une lecture réelle du pipeline sur `plan rdc.png` : 56 murs mesurant TOUS
  // 3,00 m, et 56 ouvertures larges TOUTES de 0,90 m.
  const grid = Array.from({ length: 56 }, (_, index) => wall(`g${index}`, (index % 8) * 3, Math.floor(index / 8) * 3, (index % 8) * 3 + 3, Math.floor(index / 8) * 3));
  const findings = geometryFindings({
    walls: grid,
    rooms: [room("r1", 2, 2), room("r2", 8, 2)],
    doors: [], windows: [],
    openings: grid.slice(0, 56).map((item, index) => ({ id: `o${index}`, type: "opening" as const, hostWallId: item.id, positionOnWall: 0.5, width: 0.9, position: { x: 0, y: 0 }, confidence: 0.9 })),
  });
  const grid_finding = findings.find((finding) => finding.code === "FABRICATED_GRID");
  assert.ok(grid_finding, "une trame régulière doit être détectée");
  assert.equal(grid_finding.severity, "blocking");
  assert.match(grid_finding.measured, /56 murs sur 56 \(100 %\) mesurent exactement 3\.00 m/);
});

test("une géométrie plausible n'est jamais pénalisée : aucun constat, confiance intacte", () => {
  const findings = geometryFindings(SOUND_PLAN);
  assert.deepEqual(findings, [], "le contrôle ne doit rien reprocher à une maison correctement relevée");
  const reliability = reliabilityOf(findings);
  assert.equal(reliability.trustworthy, true);
  assert.equal(reliability.ceiling, 1);
  // Deux niveaux d'emprises DIFFÉRENTES mais compatibles (étage en retrait) : c'est exactement ce
  // que le ticket exige de préserver — un décrochement n'est pas une incohérence.
  const setback = [wall("s1", 2, 2, 8, 2, "level-1"), wall("s2", 8, 2, 8, 6, "level-1"), wall("s3", 8, 6, 2, 6, "level-1"), wall("s4", 2, 6, 2, 2, "level-1")];
  assert.deepEqual(assembledPlanFindings({
    walls: [...SOUND_WALLS, ...setback],
    levels: [
      { id: "level-0", name: "RDC", index: 0, elevationZ: 0, height: 2.5, unit: "m" },
      { id: "level-1", name: "Étage 1", index: 1, elevationZ: 2.75, height: 2.7, unit: "m" },
    ],
  }), []);
});

test("Phase A retente une lecture invraisemblable et retient la seconde", async () => {
  const FAKE_API_KEY = "sk-or-test-fake-key-never-sent-anywhere-real";
  const INPUT = { bytes: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 9, 9, 9]).buffer, mimeType: "image/png", filename: "plan.png" };
  // Tentative 1 : trame fabriquée (12 murs de 3,00 m, aucune ouverture). Tentative 2 : la maison
  // témoin. La Phase B ne doit être appelée qu'APRÈS avoir obtenu une géométrie vraisemblable.
  const fabricated = {
    unit: "m",
    levels: [{ id: "level-0", name: "RDC", index: 0, elevationZ: 0, height: 2.5, unit: "m" }],
    rooms: [{ id: "room-1", position: { x: 1, y: 1 }, dimensions: { width: 2, height: 2 }, confidence: 0.9 }, { id: "room-2", position: { x: 5, y: 1 }, dimensions: { width: 2, height: 2 }, confidence: 0.9 }],
    walls: Array.from({ length: 12 }, (_, index) => ({ id: `w${index}`, start: { x: (index % 4) * 3, y: Math.floor(index / 4) * 3 }, end: { x: (index % 4) * 3 + 3, y: Math.floor(index / 4) * 3 }, height: 2.5, baseElevationZ: 0, confidence: 0.9 })),
    openings: [],
  };
  const sound = {
    unit: "m",
    levels: [{ id: "level-0", name: "RDC", index: 0, elevationZ: 0, height: 2.5, unit: "m" }],
    rooms: [{ id: "room-1", position: { x: 2, y: 2 }, dimensions: { width: 3, height: 3 }, confidence: 0.9 }, { id: "room-2", position: { x: 7, y: 2 }, dimensions: { width: 3, height: 3 }, confidence: 0.9 }],
    walls: SOUND_WALLS.map((item) => ({ id: item.id, start: item.start, end: item.end, height: 2.5, baseElevationZ: 0, confidence: 0.9 })),
    openings: [{ id: "opening-1", hostWallId: "w1", positionOnWall: 0.5, width: 0.9, height: 2.1, elevationZ: 0, levelId: "level-0", confidence: 0.9 }],
  };
  const semantic = { rooms: [], openings: [{ id: "opening-1", semanticType: "door" }], detectedElements: [], confidence: 0.9 };

  const payloads: Array<Record<string, unknown>> = [];
  const responses = [fabricated, sound, semantic];
  const impl = (async (_url: string | URL, init?: RequestInit) => {
    payloads.push(JSON.parse(String(init?.body)));
    return jsonResponse(200, { choices: [{ message: { content: JSON.stringify(responses[Math.min(payloads.length - 1, responses.length - 1)]) }, finish_reason: "stop" }] });
  }) as typeof fetch;

  await withEnv({ OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(impl, async () => {
    const plan = await new OpenRouterPlanAnalysisProvider().analyze(INPUT);
    // Trois appels : géométrie ratée, géométrie reprise, puis sémantique — jamais la sémantique
    // sur une géométrie fabriquée.
    assert.equal(payloads.length, 3);
    const names = payloads.map((payload) => ((payload.response_format as { json_schema?: { name?: string } })?.json_schema?.name));
    assert.deepEqual(names, ["project_plan_geometry", "project_plan_geometry", "project_plan_semantic_enrichment"]);
    // C'est bien la SECONDE géométrie qui est retenue, et rien ne la pénalise.
    assert.equal(plan.walls.length, SOUND_WALLS.length);
    assert.equal(plan.doors.length, 1);
    assert.equal(plan.reliability?.trustworthy, true);
    assert.equal(plan.confidence, 0.9);
  }));
});

test("une façade cotée contraint réellement la hauteur des niveaux et de leurs murs", () => {
  // Une façade porte ses repères d'altitude (« Niveau dalle +4.65m ») : elle doit pouvoir corriger
  // une hauteur de niveau, sans jamais créer de niveau. Le dossier réel n'obtenait aucune
  // contrainte de hauteur — `levelHeights` restait vide — parce qu'une façade n'était lue que
  // comme un contrôle du nombre d'étages.
  const elevation = parseElevationReading(
    { orientation: "sud", floorCount: 2, levels: [{ level: "0", ceilingHeight: 4.45, floorElevation: 0.2 }, { level: "1", ceilingHeight: 3.45 }, { level: "9", ceilingHeight: 3 }], openings: [{ level: "0", sillHeight: 0.9, height: 1.8, count: 4 }], totalHeight: 8.5, confidence: 0.9 },
    { documentId: "doc-facade", documentName: "facade principale.png", allowedLevels: new Set(["0", "1"]) },
  );
  assert.equal(elevation.levels?.length, 2, "un niveau absent du dossier est écarté : une façade ne crée jamais un niveau");

  const constraints = crossCheckVerticalConstraints({
    levels: [
      { level: "0", name: "RDC", height: 2.5, heightKnown: false, habitable: true },
      { level: "1", name: "Étage 1", height: 2.7, heightKnown: false, habitable: true },
    ],
    sections: [],
    elevations: [elevation],
  });
  assert.equal(constraints.levelHeights["0"]?.value, 4.45);
  assert.equal(constraints.levelHeights["0"]?.origin, "elevation");
  assert.equal(constraints.floorElevations["0"]?.value, 0.2);
  assert.equal(appliedHeight(constraints, "0")?.value, 4.45);
  // Une cote de façade pour un niveau qui n'existe pas dans les plans est écartée ET dite : une
  // façade ne crée jamais un niveau. (Ici la lecture est construite directement : le parseur
  // ci-dessus filtre déjà sur les niveaux autorisés, cette garde est la seconde barrière.)
  const orphan = crossCheckVerticalConstraints({
    levels: [{ level: "0", name: "RDC", height: 2.5, heightKnown: false, habitable: true }],
    sections: [],
    elevations: [{ ...elevation, levels: [{ level: "2", ceilingHeight: 3 }] }],
  });
  assert.equal(orphan.levelHeights["2"], undefined);
  assert.ok(orphan.ignored.some((entry) => entry.level === "2" && entry.reason.includes("une façade ne crée jamais un niveau")));

  // La cote descend jusqu'aux MURS : sans cela la façade n'aurait influencé que des métadonnées.
  const source = (levelId: string, height: number): ProjectPlan => ({
    schemaVersion: "1.0", unit: "m",
    coordinateSystem: { unit: "m", origin: { x: 0, y: 0 }, axisX: { x: 1, y: 0 }, axisY: { x: 0, y: 1 }, positiveX: "right", positiveY: "up", documentOrientation: "landscape" },
    levels: [{ id: levelId, name: levelId, index: 0, elevationZ: 0, height, heightStatus: "preview-default", unit: "m" }],
    rooms: [], walls: SOUND_WALLS.map((item) => ({ ...item, levelId: undefined })), doors: [], windows: [], openings: [], stairs: [], detectedElements: [], confidence: 0.9,
  });
  const assembled = assembleMultiLevelPlan(
    [{ level: 0, name: "RDC", plan: source("level-0", 2.5) }, { level: 1, name: "Étage 1", plan: source("level-1", 2.7) }],
    { constraints },
  );
  assert.equal(assembled.levels[0].height, 4.45);
  assert.equal(assembled.levels[0].provenance?.provider, "elevation-cross-check");
  assert.equal(assembled.verticalSources[0].heightFrom, "elevation");
  assert.ok(assembled.plan.walls.filter((item) => item.levelId === "level-0").every((item) => item.height === 4.45), "les murs du RDC portent la hauteur lue sur la façade");
  // L'étage est empilé au-dessus de la hauteur RÉELLE du RDC, jamais de la valeur par défaut.
  assert.equal(assembled.levels[1].elevationZ, 4.45 + 0.25);
});

test("le croisement plan ↔ façade sur les ouvertures ne parle que quand il y a vraiment contradiction", () => {
  const elevations = [
    { documentName: "facade principale.png", openings: [{ level: "0", count: 4 }] },
    { documentName: "facade arriere.png", openings: [{ level: "0", sillHeight: 0.9 }] },
  ];
  // Plan sans aucune ouverture, façades qui en montrent : contradiction.
  const contradiction = openingsAgainstElevationsFindings({ doors: [], windows: [], openings: [] }, elevations);
  assert.equal(contradiction.length, 1);
  assert.equal(contradiction[0].code, "OPENINGS_CONTRADICT_ELEVATION");
  assert.equal(contradiction[0].severity, "blocking");
  assert.match(contradiction[0].measured, /2 façade\(s\) montrent 5 ouverture\(s\)/);

  // Le plan a résolu ses ouvertures : plus rien à signaler.
  assert.deepEqual(openingsAgainstElevationsFindings(SOUND_PLAN, elevations), []);
  // Aucune façade lue, ou des façades qui ne montrent rien : le contrôle se tait plutôt que
  // d'accuser un dossier qui ne contient simplement pas de façade.
  assert.deepEqual(openingsAgainstElevationsFindings({ doors: [], windows: [], openings: [] }, []), []);
  assert.deepEqual(openingsAgainstElevationsFindings({ doors: [], windows: [], openings: [] }, [{ documentName: "facade.png", openings: [] }]), []);
});

test("une échelle de planche impossible est signalée sans jamais bloquer la lecture", () => {
  const scaleUnresolved = {
    id: "level-0-scale-unresolved-p2", type: "other" as const,
    name: "Échelle à confirmer", position: { x: 0, y: 0 }, confidence: 1,
    metadata: { status: "requires_user_resolution", kind: "page-scale", page: 2, statedDenominator: 50, minimumDenominator: 55, printedSurfaceM2: 376, sheetSurfaceM2: 311.9 },
  };
  const findings = unresolvedScaleFindings([scaleUnresolved]);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].code, "PAGE_SCALE_UNCONFIRMED");
  // JAMAIS bloquant : ce qui a été mesuré reste mesuré, et seule l'échelle est à confirmer.
  assert.equal(findings[0].severity, "warning");
  assert.equal(reliabilityOf(findings).trustworthy, true);
  assert.match(findings[0].measured, /1\/50/);
  assert.match(findings[0].measured, /au moins 1\/55/);
  // Un candidat de résolution d'une AUTRE nature (profondeur de bassin) ne devient pas un
  // constat d'échelle, et une piscine confirmée n'en produit aucun.
  assert.deepEqual(unresolvedScaleFindings([{ ...scaleUnresolved, metadata: { status: "requires_user_resolution", page: 2 } }]), []);
  assert.deepEqual(unresolvedScaleFindings([{ ...scaleUnresolved, metadata: { ...scaleUnresolved.metadata, status: "user_resolved" } }]), []);
});
