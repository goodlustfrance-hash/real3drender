import assert from "node:assert/strict";
import test from "node:test";
import { instruction, planAnalysisJsonSchema } from "../src/lib/plan-analysis-provider.ts";

// Mini-validateur JSON Schema local, limité au sous-ensemble de mots-clés utilisé par
// planAnalysisJsonSchema (type, properties, required, additionalProperties, items, minItems, enum,
// anyOf, minimum, maximum, exclusiveMinimum, minLength) : suffisant pour vérifier la cohérence du
// schéma dans ces tests sans ajouter de dépendance (ajv, etc.) juste pour cela. Aucun appel réseau.
type JsonSchema = Record<string, unknown>;
function validateAgainstSchema(schema: JsonSchema, value: unknown, path = "$"): string[] {
  if (schema.anyOf) { const branches = schema.anyOf as JsonSchema[]; return branches.some((branch) => validateAgainstSchema(branch, value, path).length === 0) ? [] : [`${path}: aucune branche anyOf ne correspond`]; }
  const type = schema.type as string | undefined;
  if (type === "null") return value === null ? [] : [`${path}: null attendu`];
  if (type === "string") { if (typeof value !== "string") return [`${path}: string attendu`]; const errors: string[] = []; if (typeof schema.minLength === "number" && value.length < schema.minLength) errors.push(`${path}: minLength`); if (Array.isArray(schema.enum) && !schema.enum.includes(value)) errors.push(`${path}: hors enum`); return errors; }
  if (type === "number" || type === "integer") { if (typeof value !== "number" || !Number.isFinite(value)) return [`${path}: number attendu`]; if (type === "integer" && !Number.isInteger(value)) return [`${path}: integer attendu`]; const errors: string[] = []; if (typeof schema.minimum === "number" && value < schema.minimum) errors.push(`${path}: < minimum`); if (typeof schema.maximum === "number" && value > schema.maximum) errors.push(`${path}: > maximum`); if (typeof schema.exclusiveMinimum === "number" && value <= schema.exclusiveMinimum) errors.push(`${path}: <= exclusiveMinimum`); return errors; }
  if (type === "array") { if (!Array.isArray(value)) return [`${path}: array attendu`]; const errors: string[] = []; if (typeof schema.minItems === "number" && value.length < schema.minItems) errors.push(`${path}: minItems`); const items = schema.items as JsonSchema | undefined; if (items) errors.push(...value.flatMap((item, index) => validateAgainstSchema(items, item, `${path}[${index}]`))); return errors; }
  if (type === "object") { if (!value || typeof value !== "object" || Array.isArray(value)) return [`${path}: object attendu`]; const obj = value as Record<string, unknown>; const errors: string[] = []; const required = (schema.required as string[] | undefined) || []; for (const key of required) if (!(key in obj)) errors.push(`${path}.${key}: requis mais absent`); const properties = (schema.properties as Record<string, JsonSchema> | undefined) || {}; if (schema.additionalProperties === false) for (const key of Object.keys(obj)) if (!(key in properties)) errors.push(`${path}.${key}: propriété non déclarée (additionalProperties: false)`); for (const [key, propSchema] of Object.entries(properties)) if (key in obj) errors.push(...validateAgainstSchema(propSchema, obj[key], `${path}.${key}`)); return errors; }
  return [];
}

function embeddedExample(): Record<string, unknown> {
  const match = instruction.match(/Exemple minimal conforme[^\n]*\n(\{[^\n]+\})/);
  assert.ok(match, "aucun exemple JSON trouvé dans le prompt");
  return JSON.parse(match![1]);
}

test("planAnalysisJsonSchema respecte la convention strict : tout champ déclaré est requis, additionalProperties: false partout", () => {
  const walk = (schema: JsonSchema) => {
    if (schema.type === "object" && schema.properties) {
      const properties = schema.properties as Record<string, JsonSchema>;
      const required = new Set((schema.required as string[] | undefined) || []);
      for (const key of Object.keys(properties)) assert.ok(required.has(key), `${key} doit être listé dans required (mode strict)`);
      assert.equal(schema.additionalProperties, false);
      for (const value of Object.values(properties)) walk(value);
    }
    if (schema.type === "array" && schema.items) walk(schema.items as JsonSchema);
    if (schema.anyOf) (schema.anyOf as JsonSchema[]).forEach(walk);
  };
  walk(planAnalysisJsonSchema as unknown as JsonSchema);
});

test("planAnalysisJsonSchema contraint rooms[].name/type non vides, une position {x,y} positive et confidence 0-1", () => {
  const rooms = (planAnalysisJsonSchema.properties as Record<string, JsonSchema>).rooms as JsonSchema;
  const item = rooms.items as JsonSchema;
  assert.deepEqual(item.required, ["id", "name", "type", "position", "polygon", "dimensions", "confidence"]);
  const properties = item.properties as Record<string, JsonSchema>;
  assert.equal(properties.name.minLength, 1);
  assert.equal(properties.type.minLength, 1);
  const position = properties.position as JsonSchema;
  assert.deepEqual(position.required, ["x", "y"]);
  const positionProps = position.properties as Record<string, JsonSchema>;
  assert.equal(positionProps.x.minimum, 0);
  assert.equal(positionProps.y.minimum, 0);
  assert.equal(properties.confidence.minimum, 0);
  assert.equal(properties.confidence.maximum, 1);
});

test("planAnalysisJsonSchema autorise room.polygon (≥3 sommets) et room.dimensions comme deux alternatives nullable, sans imposer les deux à la fois", () => {
  const rooms = (planAnalysisJsonSchema.properties as Record<string, JsonSchema>).rooms as JsonSchema;
  const properties = (rooms.items as JsonSchema).properties as Record<string, JsonSchema>;
  assert.ok(Array.isArray(properties.polygon.anyOf), "polygon doit être nullable : ne jamais l'exiger");
  assert.ok(Array.isArray(properties.dimensions.anyOf), "dimensions doit être nullable : ne jamais l'exiger");
  const polygonArraySchema = (properties.polygon.anyOf as JsonSchema[]).find((branch) => branch.type === "array")!;
  assert.equal(polygonArraySchema.minItems, 3);
  assert.deepEqual((polygonArraySchema.items as JsonSchema).required, ["x", "y"]);
  const dimensionsObjectSchema = (properties.dimensions.anyOf as JsonSchema[]).find((branch) => branch.type === "object")!;
  assert.deepEqual(dimensionsObjectSchema.required, ["width", "height"]);
  const dimensionsProps = dimensionsObjectSchema.properties as Record<string, JsonSchema>;
  assert.equal(dimensionsProps.width.exclusiveMinimum, 0);
  assert.equal(dimensionsProps.height.exclusiveMinimum, 0);
});

test("un payload de room avec un polygon valide (≥3 sommets, sans dimensions) satisfait le schéma", () => {
  const room = { id: "r1", name: "Salon", type: "living", position: { x: 1, y: 1 }, polygon: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }], dimensions: null, confidence: .9 };
  const rooms = (planAnalysisJsonSchema.properties as Record<string, JsonSchema>).rooms as JsonSchema;
  assert.deepEqual(validateAgainstSchema(rooms.items as JsonSchema, room), []);
});

test("un payload de room avec des dimensions valides (sans polygon) satisfait le schéma", () => {
  const room = { id: "r1", name: "Salon", type: "living", position: { x: 1, y: 1 }, polygon: null, dimensions: { width: 4, height: 3 }, confidence: .9 };
  const rooms = (planAnalysisJsonSchema.properties as Record<string, JsonSchema>).rooms as JsonSchema;
  assert.deepEqual(validateAgainstSchema(rooms.items as JsonSchema, room), []);
});

test("un payload de room sans polygon ni dimensions (les deux null) reste conforme au schéma (aucune des deux n'est obligatoire)", () => {
  const room = { id: "r1", name: "Salon", type: "living", position: { x: 1, y: 1 }, polygon: null, dimensions: null, confidence: .9 };
  const rooms = (planAnalysisJsonSchema.properties as Record<string, JsonSchema>).rooms as JsonSchema;
  assert.deepEqual(validateAgainstSchema(rooms.items as JsonSchema, room), []);
});

test("un polygon avec moins de 3 sommets est rejeté par le schéma", () => {
  const room = { id: "r1", name: "Salon", type: "living", position: { x: 1, y: 1 }, polygon: [{ x: 0, y: 0 }, { x: 1, y: 1 }], dimensions: null, confidence: .9 };
  const rooms = (planAnalysisJsonSchema.properties as Record<string, JsonSchema>).rooms as JsonSchema;
  assert.notDeepEqual(validateAgainstSchema(rooms.items as JsonSchema, room), []);
});

test("des dimensions non strictement positives sont rejetées par le schéma", () => {
  const room = { id: "r1", name: "Salon", type: "living", position: { x: 1, y: 1 }, polygon: null, dimensions: { width: 0, height: 3 }, confidence: .9 };
  const rooms = (planAnalysisJsonSchema.properties as Record<string, JsonSchema>).rooms as JsonSchema;
  assert.notDeepEqual(validateAgainstSchema(rooms.items as JsonSchema, room), []);
});

test("planAnalysisJsonSchema contraint walls[].start/end et laisse height/baseElevationZ nullable (dérivation métier déjà validée, jamais d'invention côté schéma)", () => {
  const walls = (planAnalysisJsonSchema.properties as Record<string, JsonSchema>).walls as JsonSchema;
  const item = walls.items as JsonSchema;
  assert.deepEqual(item.required, ["id", "start", "end", "height", "baseElevationZ", "confidence"]);
  const properties = item.properties as Record<string, JsonSchema>;
  assert.deepEqual((properties.start as JsonSchema).required, ["x", "y"]);
  assert.deepEqual((properties.end as JsonSchema).required, ["x", "y"]);
  assert.ok(Array.isArray(properties.height.anyOf), "height doit être nullable, jamais obligatoirement inventée");
  assert.ok(Array.isArray(properties.baseElevationZ.anyOf), "baseElevationZ doit être nullable");
});

test("planAnalysisJsonSchema contraint les ouvertures (doors/windows/openings) à une position conforme et un hostWallId/positionOnWall nullable", () => {
  const properties = planAnalysisJsonSchema.properties as Record<string, JsonSchema>;
  for (const key of ["doors", "windows", "openings"]) {
    const item = (properties[key] as JsonSchema).items as JsonSchema;
    assert.ok((item.required as string[]).includes("position"));
    const itemProperties = item.properties as Record<string, JsonSchema>;
    assert.deepEqual((itemProperties.position as JsonSchema).required, ["x", "y"]);
    assert.ok(Array.isArray(itemProperties.hostWallId.anyOf));
    assert.ok(Array.isArray(itemProperties.positionOnWall.anyOf));
  }
});

test("planAnalysisJsonSchema contraint levels[] (id/name/index/elevationZ/height/unit) et reste nullable au niveau racine", () => {
  const levels = (planAnalysisJsonSchema.properties as Record<string, JsonSchema>).levels as JsonSchema;
  assert.ok(Array.isArray(levels.anyOf), "levels doit rester nullable : un tableau vide forcé casserait le regroupement par niveau côté 3D");
  const arraySchema = (levels.anyOf as JsonSchema[]).find((branch) => branch.type === "array")!;
  const item = arraySchema.items as JsonSchema;
  assert.deepEqual(item.required, ["id", "name", "index", "elevationZ", "height", "unit"]);
});

test("l'exemple minimal du prompt satisfait intégralement planAnalysisJsonSchema", () => {
  const example = embeddedExample();
  const errors = validateAgainstSchema(planAnalysisJsonSchema as unknown as JsonSchema, example);
  assert.deepEqual(errors, []);
});

test("un payload avec un champ obligatoire manquant (room sans name) est rejeté par le schéma", () => {
  const example = embeddedExample();
  const rooms = example.rooms as Array<Record<string, unknown>>;
  const { name, ...roomWithoutName } = rooms[0];
  void name;
  const broken = { ...example, rooms: [roomWithoutName] };
  const errors = validateAgainstSchema(planAnalysisJsonSchema as unknown as JsonSchema, broken);
  assert.ok(errors.some((error) => error.includes("name")));
});

test("un payload avec une propriété non déclarée est rejeté (additionalProperties: false)", () => {
  const example = embeddedExample();
  const broken = { ...example, extraChampNonPrevu: true };
  const errors = validateAgainstSchema(planAnalysisJsonSchema as unknown as JsonSchema, broken);
  assert.ok(errors.some((error) => error.includes("extraChampNonPrevu")));
});
