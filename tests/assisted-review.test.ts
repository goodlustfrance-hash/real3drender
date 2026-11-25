import assert from "node:assert/strict";
import test from "node:test";
import {
  assistedQuestions, remainingQuestions, applyAssistedDecision, undoLastAssistedDecision,
  reapplyAssistedDecisions, storedDecisions, limitSignature,
  ASSISTED_ANSWERS, ASSISTED_ANSWER_LABELS, MAX_ASSISTED_QUESTIONS, UNCERTAIN_BELOW,
} from "../src/lib/architecture/assisted-review.ts";
import type { ProjectPlan, Wall, Room, Opening } from "../src/types/index.ts";

function wall(id: string, x1: number, y1: number, x2: number, y2: number, confidence = 0.5): Wall {
  return { id, start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 0.2, thicknessStatus: "known", height: 2.5, baseElevationZ: 0, confidence };
}
function opening(id: string, x: number, y: number, type: Opening["type"] = "opening", confidence = 0.5, width = 0.9): Opening {
  return { id, type, position: { x, y }, width, confidence };
}
function room(id: string, x: number, y: number, confidence = 0.5): Room {
  return { id, name: "Espace", type: "room", position: { x, y }, confidence, estimatedArea: 12 };
}
function plan(over: Partial<ProjectPlan> = {}): ProjectPlan {
  return {
    schemaVersion: "1.0",
    coordinateSystem: { unit: "m", origin: { x: 0, y: 0 }, axisX: { x: 1, y: 0 }, axisY: { x: 0, y: 1 }, positiveX: "right", positiveY: "down", documentOrientation: "landscape" },
    unit: "m",
    levels: [], rooms: [], walls: [], doors: [], windows: [], openings: [], stairs: [], detectedElements: [], confidence: 1, ...over,
  } as ProjectPlan;
}
/** Un carré fermé de murs SÛRS, pour que les traits incertains aient à quoi se rattacher. */
const frame: Wall[] = [
  wall("f1", 0, 0, 10, 0, 1), wall("f2", 10, 0, 10, 10, 1), wall("f3", 10, 10, 0, 10, 1), wall("f4", 0, 10, 0, 0, 1),
];

// --- CE QUI EST DEMANDÉ, ET SURTOUT CE QUI NE L'EST PAS -------------------------------------------

test("un mur SÛR n'est jamais une question : on ne demande pas ce que le moteur sait", () => {
  assert.deepEqual(assistedQuestions(plan({ walls: [...frame, wall("w", 0, 5, 10, 5, 0.95)] })), []);
});

test("le seuil d'incertitude est celui du produit, pas un seuil de plus", () => {
  const juste = assistedQuestions(plan({ walls: [...frame, wall("w", 0, 5, 10, 5, UNCERTAIN_BELOW)] }));
  const dessous = assistedQuestions(plan({ walls: [...frame, wall("w", 0, 5, 10, 5, UNCERTAIN_BELOW - 0.01)] }));
  assert.equal(juste.length, 0, "au seuil exact, la donnée est réputée fiable");
  assert.equal(dessous.length, 1);
});

test("un segment ISOLÉ n'est pas structurant : il ne ferme rien et n'est donc pas demandé", () => {
  assert.deepEqual(assistedQuestions(plan({ walls: [wall("seul", 50, 50, 53, 50, 0.4)] })), []);
});

test("un trait trop court n'est pas demandé, même rattaché au dessin", () => {
  assert.deepEqual(assistedQuestions(plan({ walls: [...frame, wall("court", 0, 0, 0.3, 0, 0.4)] })), []);
});

test("un élément DÉJÀ tranché par l'utilisateur sort du parcours, quel que soit le score du moteur", () => {
  const tranche = { ...wall("w", 0, 5, 10, 5, 0.2), provenance: { source: "user" as const } };
  assert.deepEqual(assistedQuestions(plan({ walls: [...frame, tranche] })), []);
});

// --- REGROUPEMENT : LA DIFFÉRENCE ENTRE 2 DÉCISIONS ET 57 SEGMENTS --------------------------------

test("un même trait coupé en morceaux ne fait QU'UNE question", () => {
  const morceaux = [wall("a", 0, 5, 3, 5, 0.4), wall("b", 3, 5, 6, 5, 0.4), wall("c", 6, 5, 10, 5, 0.4)];
  const questions = assistedQuestions(plan({ walls: [...frame, ...morceaux] }));
  assert.equal(questions.length, 1, "trois segments alignés et contigus sont un seul trait");
  assert.equal(questions[0].covers, 3);
  assert.equal(questions[0].targetIds.length, 3, "la décision tranchera bien les trois");
});

test("deux traits PERPENDICULAIRES ne sont jamais fondus en un seul", () => {
  const questions = assistedQuestions(plan({ walls: [...frame, wall("h", 0, 5, 10, 5, 0.4), wall("v", 5, 0, 5, 10, 0.4)] }));
  assert.equal(questions.length, 2);
});

test("le nombre de questions posées d'un coup est plafonné, et le reste reste COMPTÉ", () => {
  // Cadre assez HAUT pour que les vingt cloisons y soient réellement rattachées : rattachées à rien,
  // elles ne seraient pas structurantes et le plafond ne serait jamais atteint.
  const tall: Wall[] = [wall("t1", 0, 0, 10, 0, 1), wall("t2", 10, 0, 10, 30, 1), wall("t3", 10, 30, 0, 30, 1), wall("t4", 0, 30, 0, 0, 1)];
  const many = Array.from({ length: MAX_ASSISTED_QUESTIONS + 8 }, (_, i) => wall(`w${i}`, 0, i + 0.5, 10, i + 0.5, 0.4));
  const p = plan({ walls: [...tall, ...many] });
  assert.equal(assistedQuestions(p).length, MAX_ASSISTED_QUESTIONS);
  assert.ok(remainingQuestions(p).length > MAX_ASSISTED_QUESTIONS, "le total réel doit rester connaissable");
});

// --- OUVERTURES ET ZONES --------------------------------------------------------------------------

test("un trou dont le dossier ne dit ni porte ni fenêtre EST la question, même bien détecté", () => {
  const questions = assistedQuestions(plan({ openings: [opening("o", 2, 0, "opening", 0.99)] }));
  assert.equal(questions.length, 1);
  assert.equal(questions[0].kind, "opening");
});

test("une porte bien identifiée n'est pas redemandée", () => {
  assert.deepEqual(assistedQuestions(plan({ doors: [{ ...opening("d", 2, 0, "door", 0.95), type: "door" }] as ProjectPlan["doors"] })), []);
});

test("une ouverture trop étroite n'est pas une ouverture structurante", () => {
  assert.deepEqual(assistedQuestions(plan({ openings: [opening("o", 2, 0, "opening", 0.3, 0.2)] })), []);
});

test("une zone incertaine est demandée, une zone sûre non", () => {
  assert.equal(assistedQuestions(plan({ rooms: [room("r", 5, 5, 0.4)] })).length, 1);
  assert.equal(assistedQuestions(plan({ rooms: [room("r", 5, 5, 0.95)] })).length, 0);
});

// --- AUCUN JARGON ---------------------------------------------------------------------------------

test("aucune question ni réponse ne contient de vocabulaire d'architecte ou de diagnostic", () => {
  const interdits = ["altitude", "surface porteuse", "canonical", "segment", "masque", "seuil", "confiance", "id"];
  const p = plan({ walls: [...frame, wall("w", 0, 5, 10, 5, 0.4)], openings: [opening("o", 2, 0)], rooms: [room("r", 5, 5)] });
  const textes = [...assistedQuestions(p).map((q) => q.label), ...Object.values(ASSISTED_ANSWER_LABELS)];
  for (const texte of textes) {
    for (const mot of interdits) {
      assert.ok(!texte.toLowerCase().includes(mot), `« ${texte} » contient « ${mot} »`);
    }
  }
});

// --- APPLIQUER, ANNULER ---------------------------------------------------------------------------

test("« Pas un mur » retire TOUS les segments du trait, pas seulement le premier", () => {
  const p = plan({ walls: [...frame, wall("a", 0, 5, 5, 5, 0.4), wall("b", 5, 5, 10, 5, 0.4)] });
  const question = assistedQuestions(p)[0];
  const after = applyAssistedDecision(p, question, "not-wall", "u", "2026-01-01T00:00:00Z");
  assert.deepEqual(after.walls.map((w) => w.id).sort(), ["f1", "f2", "f3", "f4"]);
});

test("« Mur » confirme le trait et le fait SORTIR des questions suivantes", () => {
  const p = plan({ walls: [...frame, wall("a", 0, 5, 10, 5, 0.4)] });
  const after = applyAssistedDecision(p, assistedQuestions(p)[0], "wall", "u", "2026-01-01T00:00:00Z");
  const confirmedWall = after.walls.find((w) => w.id === "a");
  assert.equal(confirmedWall?.confidence, 1);
  assert.equal(confirmedWall?.provenance?.source, "user");
  assert.deepEqual(assistedQuestions(after, storedDecisions(after)), [], "une question tranchée ne se repose pas");
});

test("« Porte » déplace réellement l'élément dans la bonne liste — sinon la 3D ne verra pas une porte", () => {
  const p = plan({ openings: [opening("o", 2, 0)] });
  const after = applyAssistedDecision(p, assistedQuestions(p)[0], "door", "u", "2026-01-01T00:00:00Z");
  assert.equal(after.openings.length, 0);
  assert.equal(after.doors.length, 1);
  assert.equal(after.doors[0].type, "door");
  assert.equal(after.doors[0].provenance?.source, "user");
});

test("annuler un changement de type restaure l'ouverture sans laisser une porte ou fenêtre en double", () => {
  for (const originalType of ["opening", "door", "window"] as const) {
    for (const answer of ["door", "window", "not-opening", "unknown"] as const) {
      const original = { ...opening("target", 2, 0, originalType), height: 1.7, elevationZ: .45 };
      const p = plan({
        openings: originalType === "opening" ? [original] : [],
        doors: originalType === "door" ? [{ ...original, type: "door" }] : [],
        windows: originalType === "window" ? [{ ...original, type: "window" }] : [],
      });
      // An unrelated opening must survive, including its documentary dimensions.
      p.openings.push({ ...opening("untouched", 8, 0, "opening", 1), height: 2.2 });
      const question = assistedQuestions(p).find(item => item.targetIds.includes("target"))!;
      const after = applyAssistedDecision(p, question, answer, "u", "2026-10-06T00:00:00Z");
      const restored = undoLastAssistedDecision(after);
      const sorted = (items: Opening[]) => [...items].sort((a, b) => a.id.localeCompare(b.id));
      for (const family of ["doors", "windows", "openings"] as const) {
        assert.deepEqual(sorted(restored[family]), sorted(p[family]), `${originalType} → ${answer} → undo: ${family}`);
      }
      assert.equal(storedDecisions(restored).length, 0);
    }
  }
});

test("« Je ne sais pas » ne touche PAS au plan, mais retire la question", () => {
  const p = plan({ walls: [...frame, wall("a", 0, 5, 10, 5, 0.4)] });
  const after = applyAssistedDecision(p, assistedQuestions(p)[0], "unknown", "u", "2026-01-01T00:00:00Z");
  assert.deepEqual(after.walls.map((w) => w.id), p.walls.map((w) => w.id), "le résultat automatique est conservé tel quel");
  assert.equal(storedDecisions(after).length, 1);
  assert.deepEqual(assistedQuestions(after, storedDecisions(after)), [], "on cesse de redemander");
});

test("une réponse qui n'appartient pas à la question est REFUSÉE, même forgée côté serveur", () => {
  const p = plan({ rooms: [room("r", 5, 5)] });
  const question = assistedQuestions(p)[0];
  assert.throws(() => applyAssistedDecision(p, question, "door", "u", "2026-01-01T00:00:00Z"), /ANSWER_NOT_ALLOWED_FOR_QUESTION/);
  for (const answer of ASSISTED_ANSWERS.zone) {
    assert.doesNotThrow(() => applyAssistedDecision(p, question, answer, "u", "2026-01-01T00:00:00Z"));
  }
});

test("la même question ne peut pas être tranchée deux fois", () => {
  const p = plan({ walls: [...frame, wall("a", 0, 5, 10, 5, 0.4)] });
  const question = assistedQuestions(p)[0];
  const after = applyAssistedDecision(p, question, "wall", "u", "2026-01-01T00:00:00Z");
  assert.throws(() => applyAssistedDecision(after, question, "not-wall", "u", "2026-01-01T00:00:01Z"), /ALREADY_DECIDED/);
});

test("annuler rend EXACTEMENT le plan d'avant, et la question revient", () => {
  const p = plan({ walls: [...frame, wall("a", 0, 5, 5, 5, 0.4), wall("b", 5, 5, 10, 5, 0.4)] });
  const question = assistedQuestions(p)[0];
  const after = applyAssistedDecision(p, question, "not-wall", "u", "2026-01-01T00:00:00Z");
  const back = undoLastAssistedDecision(after);
  assert.deepEqual([...back.walls].map((w) => w.id).sort(), [...p.walls].map((w) => w.id).sort());
  assert.equal(storedDecisions(back).length, 0);
  assert.equal(assistedQuestions(back, storedDecisions(back)).length, 1, "la question est de nouveau posée");
});

test("annuler sans rien à annuler ne lève jamais : un clic de trop n'est pas une erreur", () => {
  const p = plan({ walls: frame });
  assert.equal(undoLastAssistedDecision(p), p);
});

// --- LE POINT QUI COMPTE : SURVIVRE À UNE RECONSTRUCTION ------------------------------------------

test("une décision est retrouvée après reconstruction, alors que TOUS les identifiants ont changé", () => {
  const avant = plan({ walls: [...frame, wall("ancien-id", 0, 5, 10, 5, 0.4)] });
  const question = assistedQuestions(avant)[0];
  const decide = applyAssistedDecision(avant, question, "not-wall", "u", "2026-01-01T00:00:00Z");

  // Reconstruction : même géométrie, identifiants tous neufs, décisions absentes du plan reconstruit.
  const reconstruit = plan({ walls: [...frame.map((w, i) => ({ ...w, id: `neuf-f${i}` })), wall("neuf-xyz", 0, 5, 10, 5, 0.4)] });
  const rejoue = reapplyAssistedDecisions(reconstruit, storedDecisions(decide));

  assert.equal(rejoue.walls.some((w) => w.start.y === 5 && w.end.y === 5), false, "le trait refusé ne doit pas revenir");
  assert.equal(storedDecisions(rejoue).length, 1, "la décision reste attachée au projet");
});

test("la signature ignore le SENS du tracé : le même mur retrouve sa décision", () => {
  assert.equal(limitSignature([{ x: 0, y: 5 }, { x: 10, y: 5 }]), limitSignature([{ x: 10, y: 5 }, { x: 0, y: 5 }]));
});

test("une décision dont l'élément a disparu est CONSERVÉE, jamais effacée en silence", () => {
  const avant = plan({ walls: [...frame, wall("a", 0, 5, 10, 5, 0.4)] });
  const decide = applyAssistedDecision(avant, assistedQuestions(avant)[0], "wall", "u", "2026-01-01T00:00:00Z");
  const sansElement = plan({ walls: frame });
  const rejoue = reapplyAssistedDecisions(sansElement, storedDecisions(decide));
  assert.equal(storedDecisions(rejoue).length, 1);
});

// --- §8 : EXISTENCE ≠ COTE COMPLÈTE --------------------------------------------------------------
//
// Sur le dossier Nighty Nine, 5 ouvertures sur 15 étaient absentes de la 3D pour une seule raison :
// leur hauteur n'est pas écrite sur le plan. Position, mur porteur et largeur y sont. La géométrie a
// raison de les écarter — elle ne doit rien inventer (tests/opening-height-safety.test.ts) — mais
// personne ne le disait, et un élément documenté disparaissait en silence.

test("une ouverture sans hauteur est DEMANDÉE, et signalée comme non représentée", () => {
  const p = plan({ openings: [{ ...opening("o", 2, 0), height: undefined }] });
  const [question] = assistedQuestions(p);
  assert.equal(question.heightUndocumented, true);
});

test("une ouverture sans hauteur passe AVANT une ouverture déjà visible : c'est elle qui manque au dessin", () => {
  const p = plan({ openings: [
    { ...opening("visible", 2, 0), height: 2.1 },
    { ...opening("absente", 8, 0), height: undefined },
  ] });
  assert.equal(assistedQuestions(p)[0].targetIds[0], "absente");
});

test("répondre « Fenêtre » fait EXISTER l'ouverture, avec une cote marquée non relevée", () => {
  const p = plan({ openings: [{ ...opening("o", 2, 0), height: undefined }] });
  const after = applyAssistedDecision(p, assistedQuestions(p)[0], "window", "u", "2026-01-01T00:00:00Z");
  const w = after.windows[0];
  assert.ok(typeof w.height === "number" && w.height > 0, "sans hauteur, rien ne peut la dessiner");
  assert.equal(w.heightStatus, "preview-default", "jamais présentée comme une cote relevée sur le plan");
  assert.equal(w.provenance?.source, "user", "c'est l'utilisateur qui l'a confirmée, pas le moteur");
});

test("une hauteur DOCUMENTÉE n'est jamais écrasée par une cote d'usage", () => {
  const p = plan({ openings: [{ ...opening("o", 2, 0), height: 2.35, elevationZ: 0.4 }] });
  const after = applyAssistedDecision(p, assistedQuestions(p)[0], "window", "u", "2026-01-01T00:00:00Z");
  assert.equal(after.windows[0].height, 2.35);
  assert.equal(after.windows[0].elevationZ, 0.4);
  assert.notEqual(after.windows[0].heightStatus, "preview-default");
});

test("une allège relevée survit à la confirmation, seule la hauteur manquante est complétée", () => {
  const p = plan({ openings: [{ ...opening("o", 2, 0), height: undefined, elevationZ: 1.1 }] });
  const after = applyAssistedDecision(p, assistedQuestions(p)[0], "window", "u", "2026-01-01T00:00:00Z");
  assert.equal(after.windows[0].elevationZ, 1.1, "1,10 m est relevé : il reste 1,10 m");
});
