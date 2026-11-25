import assert from "node:assert/strict";
import test from "node:test";
import { latestUsablePhotoVersion, photoFramingIssue, activeImageFor, previousVersionId, downloadFileNameFor } from "../src/lib/photo-redesign/photo-redesign-history.ts";
import type { PhotoRedesignProposal } from "../src/lib/projects/project-types.ts";

function proposal(id: string, image: string): PhotoRedesignProposal {
  return { id, image, prompt: `prompt ${id}`, createdAt: new Date().toISOString() };
}

const ORIGINAL = "data:image/jpeg;base64,original";
const V1 = proposal("v1", "data:image/png;base64,v1");
const V2 = proposal("v2", "data:image/png;base64,v2");

// --- activeImageFor : la base envoyée à la PROCHAINE génération (étape "Photo Studio V1") -------

test("activeImageFor renvoie l'originale quand aucune version n'est active (activeProposalId null)", () => {
  assert.equal(activeImageFor(ORIGINAL, [], null), ORIGINAL);
  assert.equal(activeImageFor(ORIGINAL, [V1, V2], null), ORIGINAL);
});

test("activeImageFor renvoie l'image de la version active — édition progressive, pas toujours l'originale", () => {
  assert.equal(activeImageFor(ORIGINAL, [V1, V2], "v1"), V1.image);
  assert.equal(activeImageFor(ORIGINAL, [V1, V2], "v2"), V2.image);
});

test("activeImageFor renvoie l'originale si l'id actif ne correspond à aucune version connue (jamais une exception)", () => {
  assert.equal(activeImageFor(ORIGINAL, [V1], "id-inconnu"), ORIGINAL);
});

test("activeImageFor renvoie null si aucune photo n'a encore été choisie", () => {
  assert.equal(activeImageFor(null, [], null), null);
});

// --- previousVersionId : "Annuler" au niveau des versions, jamais destructif ----------------------

test("previousVersionId : rien à annuler quand la version active est déjà l'originale (activeProposalId null)", () => {
  assert.equal(previousVersionId([V1, V2], null), undefined);
  assert.equal(previousVersionId([], null), undefined);
});

test("previousVersionId : revient à l'originale (null) quand la version active est la toute première de l'historique", () => {
  assert.equal(previousVersionId([V1, V2], "v1"), null);
});

test("previousVersionId : revient à la version précédente dans l'ordre de génération", () => {
  assert.equal(previousVersionId([V1, V2], "v2"), "v1");
});

test("previousVersionId : un id actif inconnu de l'historique ne casse rien (index -1 traité comme 'première version')", () => {
  assert.equal(previousVersionId([V1, V2], "id-inconnu"), null);
});

test("previousVersionId ne modifie jamais le tableau `proposals` reçu (historique non destructif)", () => {
  const proposals = [V1, V2];
  const before = [...proposals];
  previousVersionId(proposals, "v2");
  assert.deepEqual(proposals, before);
});

// --- downloadFileNameFor : bouton "Télécharger" ---------------------------------------------------

test("downloadFileNameFor déduit l'extension du type MIME réel de la data URI", () => {
  assert.equal(downloadFileNameFor("data:image/png;base64,aaa", "photo"), "photo.png");
  assert.equal(downloadFileNameFor("data:image/webp;base64,aaa", "photo"), "photo.webp");
});

test("downloadFileNameFor normalise jpeg en .jpg", () => {
  assert.equal(downloadFileNameFor("data:image/jpeg;base64,aaa", "photo"), "photo.jpg");
});

test("downloadFileNameFor retombe sur .jpg pour un type inattendu, jamais une exception", () => {
  assert.equal(downloadFileNameFor("data:application/octet-stream;base64,aaa", "photo"), "photo.jpg");
  assert.equal(downloadFileNameFor("pas-une-data-uri", "photo"), "photo.jpg");
});

test("bad framing follows version lineage, while reopening chooses a sound original or version", () => {
 const bad = {...V1,framingChanged:{source:"1000x667",result:"864x1184"}};
 const child = {...V2,basedOn:V1.id};
 assert.equal(photoFramingIssue([bad,child],child.id),bad.framingChanged);
 assert.equal(latestUsablePhotoVersion([bad,child]),null);
 assert.equal(latestUsablePhotoVersion([bad,child,proposal("good","image")]),"good");
 assert.equal(photoFramingIssue([{...V1,basedOn:V2.id},{...V2,basedOn:V1.id}],V1.id),undefined);
});
