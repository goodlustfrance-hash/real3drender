import assert from "node:assert/strict";
import test from "node:test";
import { createInFlightGuard, messageForAnalysisResponse, resolveSaveStatus } from "../src/components/projects/use-plan-analysis.ts";

test("createInFlightGuard refuse une seconde entrée tant que la première n'est pas sortie (double soumission)", () => {
  const guard = createInFlightGuard();
  assert.equal(guard.tryEnter(), true);
  assert.equal(guard.tryEnter(), false);
  assert.equal(guard.tryEnter(), false);
});

test("createInFlightGuard autorise une nouvelle entrée après exit()", () => {
  const guard = createInFlightGuard();
  assert.equal(guard.tryEnter(), true);
  guard.exit();
  assert.equal(guard.tryEnter(), true);
});

test("createInFlightGuard : deux instances sont indépendantes l'une de l'autre", () => {
  const first = createInFlightGuard();
  const second = createInFlightGuard();
  assert.equal(first.tryEnter(), true);
  assert.equal(second.tryEnter(), true);
});

test("messageForAnalysisResponse traduit 401 sans exposer le corps brut de la réponse", () => {
  const message = messageForAnalysisResponse(401, "UNAUTHENTICATED", "détail serveur brut à ne jamais afficher");
  assert.equal(message.includes("détail serveur brut"), false);
  assert.match(message, /connecté/);
});

test("messageForAnalysisResponse traduit 429 en message de quota, sans détail interne", () => {
  const message = messageForAnalysisResponse(429, "RATE_LIMITED", "détail serveur brut à ne jamais afficher");
  assert.equal(message.includes("détail serveur brut"), false);
  assert.match(message, /quelques minutes/);
});

test("messageForAnalysisResponse traduit PROVIDER_NOT_CONFIGURED sans jamais dire que l'analyse est disponible", () => {
  const message = messageForAnalysisResponse(503, "PROVIDER_NOT_CONFIGURED", "Analyse IA non configurée.");
  assert.match(message, /pas encore configurée/);
});

test("messageForAnalysisResponse retombe sur le message métier fourni pour les autres codes", () => {
  assert.equal(messageForAnalysisResponse(413, "FILE_TOO_LARGE", "Le fichier doit peser moins de 20 MB."), "Le fichier doit peser moins de 20 MB.");
  assert.equal(messageForAnalysisResponse(415, "UNSUPPORTED_TYPE", "Format refusé."), "Format refusé.");
});

test("messageForAnalysisResponse traduit INVALID_RESULT (échec après les retries Phase A) en message simple, sans code technique", () => {
  const message = messageForAnalysisResponse(502, "INVALID_RESULT", "PLAN_SCHEMA_INVALID: raw provider detail");
  assert.equal(message.includes("PLAN_SCHEMA_INVALID"), false);
  assert.equal(message.includes("502"), false);
  assert.match(message, /réessayer ou utiliser un autre fichier/i);
});

test("messageForAnalysisResponse traduit PROVIDER_FAILED et PROVIDER_TIMEOUT avec le même message simple", () => {
  assert.match(messageForAnalysisResponse(502, "PROVIDER_FAILED", "détail brut"), /réessayer ou utiliser un autre fichier/i);
  assert.match(messageForAnalysisResponse(504, "PROVIDER_TIMEOUT", "détail brut"), /réessayer ou utiliser un autre fichier/i);
});

test("messageForAnalysisResponse retombe sur le message simple pour tout statut serveur inattendu (>=500), même un code inconnu", () => {
  const message = messageForAnalysisResponse(500, "UNKNOWN_ERROR", "TypeError: Cannot read properties of null");
  assert.equal(message.includes("TypeError"), false);
  assert.equal(message.includes("500"), false);
  assert.match(message, /réessayer ou utiliser un autre fichier/i);
});

test("resolveSaveStatus reste 'idle' quand aucun projectId n'a été transmis pour cet appel, quelle que soit la réponse serveur", () => {
  assert.equal(resolveSaveStatus(false, true), "idle");
  assert.equal(resolveSaveStatus(false, false), "idle");
  assert.equal(resolveSaveStatus(false, undefined), "idle");
});

test("resolveSaveStatus devient 'saved' uniquement si un projectId a été transmis ET que le serveur confirme saved=true", () => {
  assert.equal(resolveSaveStatus(true, true), "saved");
});

test("resolveSaveStatus devient 'failed' si un projectId a été transmis mais que le serveur répond saved=false ou l'omet", () => {
  assert.equal(resolveSaveStatus(true, false), "failed");
  assert.equal(resolveSaveStatus(true, undefined), "failed");
});
