import assert from "node:assert/strict";
import test from "node:test";
import { PHOTO_STUDIO_ACTIONS, PHOTO_INSPIRATIONS, appendPromptFragment, composePhotoPrompt, findPhotoStudioAction } from "../src/lib/photo-redesign/photo-redesign-actions.ts";

// Liste redéfinie à l'étape "CONSOLIDATION PRODUIT", point 9 : ce sont les GRANDES actions
// visuelles qui remplacent le textarea comme point d'entrée du Photo Studio. La 10e action de
// l'étape ("Utiliser mes produits") n'est pas une consigne texte mais l'ouverture du sélecteur
// catalogue : elle n'a donc rien à faire dans cette liste de fragments de prompt.
const REQUIRED_ACTION_LABELS = ["Ajouter du mobilier", "Remplacer un meuble", "Supprimer un objet", "Changer le sol", "Changer les murs", "Ajouter des luminaires", "Ajouter de la décoration", "Ajouter des plantes", "Redesign complet"];

test("PHOTO_STUDIO_ACTIONS couvre exactement les actions visuelles demandées pour le Photo Studio", () => {
  assert.deepEqual([...PHOTO_STUDIO_ACTIONS.map((action) => action.label)].sort(), [...REQUIRED_ACTION_LABELS].sort());
});

test("chaque action a un id stable et unique, une icône, un indice et une phrase de prompt réelle (jamais vide)", () => {
  const ids = PHOTO_STUDIO_ACTIONS.map((action) => action.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const action of PHOTO_STUDIO_ACTIONS) {
    assert.ok(action.promptFragment.trim().length > 0, `promptFragment vide pour ${action.id}`);
    assert.ok(action.icon.length > 0, `icône manquante pour ${action.id}`);
    assert.ok(action.hint.trim().length > 0, `indice manquant pour ${action.id}`);
  }
});

test("findPhotoStudioAction retrouve une action par son id, et rien pour un id inconnu", () => {
  assert.equal(findPhotoStudioAction("floor")?.label, "Changer le sol");
  assert.equal(findPhotoStudioAction("inexistant"), undefined);
});

test("PHOTO_INSPIRATIONS couvre exactement les inspirations demandées", () => {
  // Deux directions ajoutées au ticket « PARCOURS DESIGNER » : « Moderne chaleureux » et
  // « Extérieur paysagé ». La liste reste vérifiée à l'identique — c'est elle qui doit correspondre
  // aux cartes de style du tableau de bord (voir designer-journey.test.ts).
  assert.deepEqual(PHOTO_INSPIRATIONS, ["Contemporain", "Japandi", "Minimaliste", "Méditerranéen", "Scandinave", "Luxe", "Moderne chaleureux", "Extérieur paysagé"]);
});

// --- composePhotoPrompt : la demande RÉELLEMENT envoyée au fournisseur ---------------------------

test("aucune action, aucun style, aucun texte : demande vide — c'est alors la seule sélection de produits qui exprime l'intention", () => {
  assert.equal(composePhotoPrompt([], null, ""), "");
  assert.equal(composePhotoPrompt([], null, "   "), "");
});

test("une action cochée suffit à produire une demande complète, sans que l'utilisateur écrive quoi que ce soit", () => {
  assert.equal(composePhotoPrompt(["floor"], null, ""), "change le revêtement de sol");
});

test("plusieurs actions : composées dans l'ordre du catalogue, jamais dans l'ordre des clics", () => {
  const clickedInOneOrder = composePhotoPrompt(["add-plants", "add-furniture"], null, "");
  const clickedInAnother = composePhotoPrompt(["add-furniture", "add-plants"], null, "");
  assert.equal(clickedInOneOrder, clickedInAnother);
  assert.ok(clickedInOneOrder.indexOf("mobilier") < clickedInOneOrder.indexOf("plantes"));
});

test("un style d'inspiration est ajouté après les actions, en minuscules", () => {
  assert.equal(composePhotoPrompt(["floor"], "Japandi", ""), "change le revêtement de sol, dans un style japandi");
});

test("le texte libre vient toujours en dernier et n'est jamais réécrit", () => {
  assert.equal(composePhotoPrompt(["floor"], null, "parquet chêne clair"), "change le revêtement de sol, parquet chêne clair");
  assert.equal(composePhotoPrompt([], null, "  parquet chêne clair  "), "parquet chêne clair");
});

test("un id d'action inconnu est ignoré, jamais transformé en consigne inventée", () => {
  assert.equal(composePhotoPrompt(["inexistant"], null, ""), "");
});

// --- appendPromptFragment --------------------------------------------------------------------------

test("appendPromptFragment renvoie la phrase telle quelle quand le champ est vide", () => {
  assert.equal(appendPromptFragment("", "ajoute un meuble adapté à cet espace"), "ajoute un meuble adapté à cet espace");
  assert.equal(appendPromptFragment("   ", "change la couleur des murs"), "change la couleur des murs");
});

test("appendPromptFragment ajoute la phrase à la suite du texte déjà écrit, séparée par une virgule", () => {
  assert.equal(appendPromptFragment("salon chaleureux", "change la couleur des murs"), "salon chaleureux, change la couleur des murs");
});

test("appendPromptFragment n'ajoute jamais deux fois la même phrase (insensible à la casse)", () => {
  assert.equal(appendPromptFragment("Change la couleur des murs", "change la couleur des murs"), "Change la couleur des murs");
});

test("appendPromptFragment ne modifie jamais ce que l'utilisateur a déjà écrit, seulement complète", () => {
  const result = appendPromptFragment("Transforme cette pièce en salon japandi", "ajoute des éléments de décoration");
  assert.ok(result.startsWith("Transforme cette pièce en salon japandi"));
  assert.ok(result.includes("ajoute des éléments de décoration"));
});
