import assert from "node:assert/strict";
import test from "node:test";
import {
  PHOTO_INTENTS, PHOTO_INTENT_DESCRIPTORS, photoIntentDescriptor, readPhotoIntent,
  intentForZoneAction, photoIntentSteps, photoIntentStep, type PhotoIntentState,
} from "../src/lib/photo-redesign/photo-intent.ts";
import { PHOTO_ZONE_ACTION_LABELS } from "../src/lib/photo-redesign/photo-zone.ts";
import { PHOTO_STUDIO_ACTIONS, PHOTO_ENTRY_POINTS, composePhotoPrompt } from "../src/lib/photo-redesign/photo-redesign-actions.ts";

const base: PhotoIntentState = { intent: null, hasZone: false, productCount: 0, style: null, freeText: "" };

// --- LA COUCHE D'INTENTION RESTE BRANCHÉE SUR LE MOTEUR EXISTANT ---------------------------------
//
// Ces trois tests sont les plus importants du fichier : ils interdisent que l'écran invente un
// vocabulaire que le serveur ne connaît pas. Une intention qui se traduirait en action de zone
// inexistante, ou en action rapide absente du catalogue, serait silencieusement ignorée à la
// génération — l'utilisateur cliquerait sur un bouton sans effet, exactement le défaut corrigé.

test("chaque intention se traduit en une action de zone RÉELLE du moteur, ou en aucune", () => {
  for (const intent of PHOTO_INTENTS) {
    const { zoneAction } = photoIntentDescriptor(intent);
    if (zoneAction !== null) assert.ok(zoneAction in PHOTO_ZONE_ACTION_LABELS, `${intent} → action de zone inconnue : ${zoneAction}`);
  }
});

test("chaque action rapide référencée par une intention existe réellement au catalogue", () => {
  for (const intent of PHOTO_INTENTS) {
    const { actionId } = photoIntentDescriptor(intent);
    if (actionId !== null) assert.ok(PHOTO_STUDIO_ACTIONS.some((action) => action.id === actionId), `${intent} → action rapide inconnue : ${actionId}`);
  }
});

test("seule « Redécorer toute la pièce » se passe de zone : les quatre autres en exigent une", () => {
  assert.equal(PHOTO_INTENT_DESCRIPTORS.redecorate.needsZone, false);
  assert.equal(PHOTO_INTENT_DESCRIPTORS.redecorate.zoneAction, null);
  for (const intent of PHOTO_INTENTS.filter((id) => id !== "redecorate")) {
    assert.equal(photoIntentDescriptor(intent).needsZone, true, `${intent} devrait exiger une zone`);
    assert.notEqual(photoIntentDescriptor(intent).zoneAction, null, `${intent} devrait porter une action de zone`);
  }
});

test("seules « Remplacer » et « Ajouter » réclament un produit — supprimer et modifier n'en ont aucun usage", () => {
  assert.deepEqual(PHOTO_INTENTS.filter((id) => photoIntentDescriptor(id).needsProduct), ["replace", "add"]);
});

// --- LECTURE DÉFENSIVE ---------------------------------------------------------------------------

test("readPhotoIntent accepte les cinq intentions et REFUSE tout le reste, sans rien choisir à la place", () => {
  for (const intent of PHOTO_INTENTS) assert.equal(readPhotoIntent(intent), intent);
  for (const bogus of ["", "REPLACE", "changer", null, undefined, 3, {}]) assert.equal(readPhotoIntent(bogus), null);
});

test("chaque raccourci d'entrée existant retrouve une intention, sans changer son action de zone", () => {
  for (const [key, entry] of Object.entries(PHOTO_ENTRY_POINTS)) {
    const intent = intentForZoneAction(entry.action);
    const descriptor = photoIntentDescriptor(intent);
    assert.equal(descriptor.zoneAction, entry.action, `le raccourci « ${key} » changerait d'action de zone`);
  }
});

// --- PROGRESSION : L'ÉCRAN NE DÉCIDE PLUS LUI-MÊME -----------------------------------------------

test("sans intention choisie, l'étape est la question initiale et générer est IMPOSSIBLE", () => {
  const step = photoIntentStep(base);
  assert.equal(step.id, "intent");
  assert.equal(step.canGenerate, false);
  assert.equal(step.index, null, "aucun parcours n'est encore commencé : il n'y a pas d'étape à numéroter");
  assert.ok(step.message.length > 0, "l'écran doit dire ce qui vient ensuite, jamais rester muet");
});

test("« Remplacer » demande la zone, PUIS le produit, et ne devient générable qu'avec les deux", () => {
  const intent = { ...base, intent: "replace" as const };
  const sansZone = photoIntentStep(intent);
  assert.equal(sansZone.id, "zone");
  assert.equal(sansZone.canGenerate, false);
  assert.deepEqual([sansZone.index, sansZone.total], [2, 3]);

  const avecZone = photoIntentStep({ ...intent, hasZone: true });
  assert.equal(avecZone.id, "product");
  assert.equal(avecZone.canGenerate, false);
  assert.deepEqual([avecZone.index, avecZone.total], [3, 3]);

  const complet = photoIntentStep({ ...intent, hasZone: true, productCount: 1 });
  assert.equal(complet.id, "ready");
  assert.equal(complet.canGenerate, true);
  assert.equal(complet.message, "", "rien ne manque : aucune phrase de blocage à afficher");
});

test("« Supprimer » ne réclame JAMAIS de produit : une zone suffit à générer", () => {
  const step = photoIntentStep({ ...base, intent: "remove", hasZone: true });
  assert.equal(step.canGenerate, true);
  assert.deepEqual([step.index, step.total], [2, 2]);
});

test("« Redécorer toute la pièce » ne demande aucune zone, mais exige un style", () => {
  const sansStyle = photoIntentStep({ ...base, intent: "redecorate" });
  assert.equal(sansStyle.id, "style");
  assert.equal(sansStyle.canGenerate, false);
  assert.equal(photoIntentStep({ ...base, intent: "redecorate", style: "Japandi" }).canGenerate, true);
});

test("« Redécorer » reste générable sans zone même si l'utilisateur en avait tracé une auparavant", () => {
  assert.equal(photoIntentStep({ ...base, intent: "redecorate", style: "Luxe", hasZone: true }).canGenerate, true);
});

test("« Modifier une zone » accepte un style OU une phrase libre, mais refuse le vide", () => {
  const zone = { ...base, intent: "modify" as const, hasZone: true };
  assert.equal(photoIntentStep(zone).id, "detail");
  assert.equal(photoIntentStep(zone).canGenerate, false);
  assert.equal(photoIntentStep({ ...zone, freeText: "mur beige" }).canGenerate, true);
  assert.equal(photoIntentStep({ ...zone, style: "Minimaliste" }).canGenerate, true);
  assert.equal(photoIntentStep({ ...zone, freeText: "   " }).canGenerate, false, "des espaces ne sont pas une demande");
});

test("le total affiché vient de la suite réelle des étapes, jamais d'un nombre écrit en dur", () => {
  for (const intent of PHOTO_INTENTS) {
    const steps = photoIntentSteps(intent);
    assert.equal(steps[0], "intent", `${intent} doit commencer par le choix de l'intention`);
    assert.equal(new Set(steps).size, steps.length, `${intent} répète une étape`);
    const ready = photoIntentStep({ ...base, intent, hasZone: true, productCount: 1, style: "Contemporain", freeText: "x" });
    assert.equal(ready.total, steps.length);
  }
});

// --- LE VERROU QUI COMPTE : UNE INTENTION TERMINÉE EST TOUJOURS ACCEPTÉE PAR LE MOTEUR ------------
//
// `isValidPhotoRedesignInput` (service) exige une demande NON VIDE ou un produit. Une intention que
// `photoIntentStep` déclare prête mais qui ne produirait ni l'un ni l'autre donnerait un bouton
// « Générer » actif suivi d'un refus serveur — le pire des deux mondes. Ce test l'interdit pour les
// cinq intentions, en composant la demande exactement comme l'écran le fait.

test("toute intention déclarée PRÊTE produit une demande non vide ou un produit — jamais un envoi refusé", () => {
  for (const intent of PHOTO_INTENTS) {
    const descriptor = photoIntentDescriptor(intent);
    const state: PhotoIntentState = {
      intent,
      hasZone: descriptor.needsZone,
      productCount: descriptor.needsProduct ? 1 : 0,
      style: intent === "redecorate" ? "Japandi" : null,
      freeText: intent === "modify" ? "mur beige" : "",
    };
    const step = photoIntentStep(state);
    assert.equal(step.canGenerate, true, `${intent} devrait être prête avec cet état`);

    const actionIds = descriptor.actionId ? [descriptor.actionId] : [];
    const composed = composePhotoPrompt(actionIds, state.style, state.freeText);
    assert.ok(composed.trim().length > 0 || state.productCount > 0,
      `${intent} : ni demande ni produit — le serveur refuserait cette génération`);
  }
});

test("« Supprimer » porte réellement sa phrase : sans elle, la demande partirait vide", () => {
  const composed = composePhotoPrompt([photoIntentDescriptor("remove").actionId as string], null, "");
  assert.ok(composed.trim().length > 0);
});
