import assert from "node:assert/strict";
import test from "node:test";
import { buildPhotoRedesignInstruction } from "../src/lib/photo-redesign/photo-redesign-instruction.ts";
import { buildZoneMask, maskAppliesTo, zoneMaskRect, MASK_COLOUR } from "../src/lib/photo-redesign/photo-mask.ts";
import { photoImageSlots } from "../src/lib/photo-redesign/types.ts";
import type { PhotoProductReference } from "../src/lib/photo-redesign/types.ts";
import { OpenRouterPhotoRedesignProvider } from "../src/lib/photo-redesign/photo-redesign-provider.ts";
import { withEnv, withMockedFetch, jsonResponse } from "./helpers/fetch-mock.ts";

// PARCOURS « REMPLACER UN CANAPÉ DANS UNE PHOTO RÉELLE ».
//
// Ce que ces tests protègent, et qui manquait : cliquer « Changer » sur une zone puis choisir un
// produit doit produire un REMPLACEMENT, pas un ajout. Le défaut mesuré était double — le verbe de
// la zone n'atteignait jamais le fournisseur dès qu'un produit était joint, et le prompt lui
// demandait au contraire de « ne rien modifier d'autre », donc de garder l'ancien canapé.

const ZONE = { x: 0.29, y: 0.55, width: 0.63, height: 0.31 };
const SOFA: PhotoProductReference = {
  image: "data:image/png;base64,AAAA", name: "Canapé Milano 3 places", category: "Canapés", source: "common",
  dimensions: { width: 220, depth: 95, height: 75, unit: "cm" },
};

test("« Changer » sur une zone AVEC produit ordonne le retrait de l'existant et la reconstruction du fond", () => {
  const instruction = buildPhotoRedesignInstruction("", ZONE, "change", [SOFA]);
  assert.match(instruction, /Retire d'abord entièrement le meuble ou l'objet qui occupe cette zone/);
  assert.match(instruction, /reconstitue le sol, la plinthe et le mur derrière lui/);
  assert.match(instruction, /ne doit plus être visible nulle part dans l'image finale/);
  // Une zone large ne doit pas se remplir de copies : le modèle en posait deux (mesuré sur photo réelle).
  assert.match(instruction, /N'en place qu'UN SEUL EXEMPLAIRE/);
  assert.match(instruction, /n'apparaît qu'une seule fois/);
  // « Supprimer » efface aussi : seul « Ajouter » n'enlève rien.
  assert.match(buildPhotoRedesignInstruction("", ZONE, "remove", [SOFA]), /Retire d'abord/);
});

test("« Ajouter » n'ordonne JAMAIS de retrait : ajouter un meuble ne détruit pas ce qui est là", () => {
  const instruction = buildPhotoRedesignInstruction("", ZONE, "add", [SOFA]);
  assert.equal(/Retire d'abord/.test(instruction), false);
  assert.equal(/ne doit plus être visible/.test(instruction), false);
  assert.match(instruction, /Place ce produit précisément dans la zone/);
});

test("l'encombrement réel du produit est transmis, jamais inventé", () => {
  assert.match(buildPhotoRedesignInstruction("", ZONE, "change", [SOFA]), /Encombrement réel : largeur 220 cm × profondeur 95 cm × hauteur 75 cm/);
  // Un produit dont le catalogue ne déclare aucune dimension n'en fabrique aucune.
  const bare: PhotoProductReference = { image: SOFA.image, name: SOFA.name, category: SOFA.category, source: SOFA.source };
  assert.equal(/Encombrement réel/.test(buildPhotoRedesignInstruction("", ZONE, "change", [bare])), false);
});

test("les vues supplémentaires sont numérotées comme les images RÉELLEMENT envoyées", () => {
  const withView: PhotoProductReference = { ...SOFA, views: ["data:image/png;base64,BBBB"] };
  // Sans masque : pièce = 1, produit = 2, sa vue = 3.
  assert.match(buildPhotoRedesignInstruction("", undefined, undefined, [withView]), /image 3/);
  // Avec masque : le masque prend l'image 2, tout se décale d'un cran.
  const shifted = buildPhotoRedesignInstruction("", ZONE, "change", [withView], { mask: true });
  assert.match(shifted, /image 3\) : un produit réel/);
  assert.match(shifted, /image 4/);
  // Et l'ordre des images envoyées suit exactement la même règle.
  const slots = photoImageSlots({ photo: "room", mask: "mask", products: [withView] });
  assert.deepEqual(slots.map((slot) => slot.role), ["room", "mask", "product", "view"]);
});

test("le paragraphe de masque n'apparaît QUE lorsqu'un masque accompagne réellement la photo", () => {
  assert.equal(/IMAGE 2 — MASQUE/.test(buildPhotoRedesignInstruction("", ZONE, "change", [SOFA])), false);
  const masked = buildPhotoRedesignInstruction("", ZONE, "change", [SOFA], { mask: true });
  assert.match(masked, /IMAGE 2 — MASQUE/);
  assert.match(masked, /Ne reproduis JAMAIS le magenta lui-même/);
});

test("le masque ne s'applique qu'aux actions qui effacent quelque chose", () => {
  assert.equal(maskAppliesTo("change"), true);
  assert.equal(maskAppliesTo("remove"), true);
  assert.equal(maskAppliesTo("add"), false);
  assert.equal(maskAppliesTo(undefined), false);
});

test("le rectangle du masque reste dans le cadre, quelles que soient les bornes", () => {
  assert.deepEqual(zoneMaskRect({ x: 0.5, y: 0.5, width: 0.5, height: 0.5 }, 1000, 800), { x: 500, y: 400, width: 500, height: 400 });
  // Une zone qui déborde de quelques millièmes (arrondi flottant) est bornée, jamais hors cadre.
  const clamped = zoneMaskRect({ x: 0.9, y: 0.9, width: 0.2, height: 0.2 }, 1000, 800);
  assert.ok(clamped.x + clamped.width <= 1000 && clamped.y + clamped.height <= 800);
});

test("le masque est une VRAIE image : la zone est peinte, le reste de la photo est intact", async () => {
  const { createCanvas, loadImage } = await import("@napi-rs/canvas");
  const source = createCanvas(200, 100);
  const context = source.getContext("2d");
  context.fillStyle = "#3366cc";
  context.fillRect(0, 0, 200, 100);
  const photo = `data:image/png;base64,${source.toBuffer("image/png").toString("base64")}`;

  const mask = await buildZoneMask(photo, { x: 0.5, y: 0, width: 0.5, height: 1 });
  assert.ok(mask?.startsWith("data:image/png;base64,"));
  const painted = await loadImage(Buffer.from(mask!.split(",")[1], "base64"));
  const check = createCanvas(painted.width, painted.height);
  check.getContext("2d").drawImage(painted, 0, 0);
  const pixel = (x: number, y: number) => Array.from(check.getContext("2d").getImageData(x, y, 1, 1).data).slice(0, 3);
  assert.deepEqual(pixel(150, 50), [255, 0, 255], `la zone porte ${MASK_COLOUR}`);
  assert.deepEqual(pixel(20, 50), [51, 102, 204], "hors zone, la photo est inchangée");
});

test("une photo illisible ne fait pas échouer la génération : pas de masque, pas d'exception", async () => {
  assert.equal(await buildZoneMask("pas-une-data-uri", ZONE), null);
  assert.equal(await buildZoneMask("data:image/png;base64,Tm9wZQ==", ZONE), null);
});

const FAKE_KEY = "sk-or-test";
const GENERATED = "data:image/png;base64,R0lGODlhAQABAAAAACw=";

test("bout en bout : le fournisseur reçoit la photo, PUIS le masque, PUIS le produit", () => withEnv({ PHOTO_REDESIGN_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_KEY }, async () => {
  const { createCanvas } = await import("@napi-rs/canvas");
  const source = createCanvas(120, 90);
  source.getContext("2d").fillRect(0, 0, 120, 90);
  const photo = `data:image/png;base64,${source.toBuffer("image/png").toString("base64")}`;
  let body: Record<string, unknown> | null = null;
  await withMockedFetch(
    async (_url, init) => { body = JSON.parse(String((init as RequestInit).body)); return jsonResponse(200, { choices: [{ message: { images: [{ image_url: { url: GENERATED } }] } }] }); },
    async () => {
      await new OpenRouterPhotoRedesignProvider().redesign({ photo, prompt: "", zone: ZONE, zoneAction: "change", products: [SOFA] });
      const content = (body!.messages as Array<{ content: Array<{ type: string; text?: string; image_url?: { url: string } }> }>)[0].content;
      const images = content.filter((part) => part.type === "image_url").map((part) => part.image_url!.url);
      assert.equal(images.length, 3, "pièce + masque + produit");
      assert.equal(images[0], photo, "image 1 = la photo intacte");
      assert.ok(images[1].startsWith("data:image/png;base64,") && images[1] !== photo, "image 2 = le masque");
      assert.equal(images[2], SOFA.image, "image 3 = le produit");
      const text = content.find((part) => part.type === "text")!.text!;
      assert.match(text, /IMAGE 2 — MASQUE/);
      assert.match(text, /Retire d'abord/);
      assert.match(text, /Encombrement réel/);
    },
  );
}));

test("bout en bout : « Ajouter » n'envoie aucun masque — rien ne doit disparaître", () => withEnv({ PHOTO_REDESIGN_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_KEY }, async () => {
  const { createCanvas } = await import("@napi-rs/canvas");
  const source = createCanvas(120, 90);
  source.getContext("2d").fillRect(0, 0, 120, 90);
  const photo = `data:image/png;base64,${source.toBuffer("image/png").toString("base64")}`;
  let body: Record<string, unknown> | null = null;
  await withMockedFetch(
    async (_url, init) => { body = JSON.parse(String((init as RequestInit).body)); return jsonResponse(200, { choices: [{ message: { images: [{ image_url: { url: GENERATED } }] } }] }); },
    async () => {
      await new OpenRouterPhotoRedesignProvider().redesign({ photo, prompt: "", zone: ZONE, zoneAction: "add", products: [SOFA] });
      const content = (body!.messages as Array<{ content: Array<{ type: string; image_url?: { url: string } }> }>)[0].content;
      assert.equal(content.filter((part) => part.type === "image_url").length, 2, "pièce + produit, aucun masque");
    },
  );
}));
