import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { materialCatalog, MATERIAL_CATEGORIES, materialsByCategory, findMaterialDefinition } from "../src/lib/3d/material-catalog.ts";

// Étape "FINAL PRODUCT PASS", point 13. Ce test est le garde-fou qui empêche le catalogue de
// promettre une matière qu'il ne sait pas afficher : CHAQUE carte référencée doit exister
// réellement sous public/assets/textures/. Une entrée qui pointe vers un fichier absent rend un
// matériau blanc sans texture — exactement le genre de « fausse fonctionnalité » à ne jamais livrer.
const PUBLIC_DIR = join(process.cwd(), "public");

test("chaque texture référencée par le catalogue existe RÉELLEMENT sur le disque", () => {
  const missing: string[] = [];
  for (const material of materialCatalog) {
    const textures = material.textures;
    if (!textures) continue;
    for (const [field, ref] of Object.entries(textures)) {
      if (typeof ref !== "string") continue;
      if (!existsSync(join(PUBLIC_DIR, ref))) missing.push(`${material.id}.${field} -> ${ref}`);
    }
  }
  assert.deepEqual(missing, [], `textures référencées mais absentes du disque :\n${missing.join("\n")}`);
});

test("toute référence de texture est locale : jamais une URL externe", () => {
  for (const material of materialCatalog) {
    for (const ref of Object.values(material.textures ?? {})) {
      if (typeof ref !== "string") continue;
      assert.ok(ref.startsWith("/assets/textures/"), `${material.id} référence ${ref}`);
    }
  }
});

test("les identifiants et les noms de matériaux sont uniques", () => {
  assert.equal(new Set(materialCatalog.map((material) => material.id)).size, materialCatalog.length);
  assert.equal(new Set(materialCatalog.map((material) => material.name)).size, materialCatalog.length);
});

test("chaque catégorie annoncée contient au moins un matériau réel", () => {
  for (const category of MATERIAL_CATEGORIES) {
    assert.ok(materialsByCategory(category).length > 0, `la catégorie « ${category} » est annoncée mais vide`);
  }
});

// Les familles explicitement demandées au point 13 : le catalogue doit réellement les couvrir.
test("les familles de matériaux demandées sont réellement présentes", () => {
  const byName = (fragment: string) => materialCatalog.some((material) => material.name.toLowerCase().includes(fragment));
  for (const family of ["parquet", "marbre", "zellige", "terrazzo", "onyx", "travertin", "brique", "carreau", "béton", "gazon", "gravier", "dallage", "pavés", "terre", "noyer", "pierre"]) {
    assert.ok(byName(family), `aucun matériau ne couvre « ${family} »`);
  }
});

test("seules les matières dont la couleur est un vrai paramètre sont recolorables", () => {
  // Peintures et zellige : oui. Marbre, bois, terrazzo : non — les recolorier fabriquerait une
  // matière qui n'existe pas.
  assert.equal(findMaterialDefinition("paint-sage-green")?.tintable, true);
  assert.equal(findMaterialDefinition("zellige-glazed")?.tintable, true);
  for (const id of ["stone-marble-white", "wood-walnut", "terrazzo-classic", "onyx-honey", "outdoor-grass-natural"]) {
    assert.notEqual(findMaterialDefinition(id)?.tintable, true, `${id} ne devrait pas être recolorable`);
  }
});

// Correction de rendu (étape "FINAL PRODUCT PASS") : `baseColor` d'un matériau TEXTURÉ n'est plus
// qu'un repli. Un gazon dont la texture est déjà verte ne doit pas être multiplié par un vert
// saturé — c'est ce qui rendait les jardins noirs. Ce test verrouille l'intention côté catalogue :
// une matière texturée garde une couleur de repli plausible, mais c'est materials.ts qui neutralise
// le multiplicateur (voir customMaterial).
test("chaque matériau porte une couleur de repli valide", () => {
  for (const material of materialCatalog) {
    assert.match(material.baseColor, /^#[0-9a-f]{6}$/i, `${material.id} : couleur de repli invalide`);
    if (material.roughness !== undefined) assert.ok(material.roughness >= 0 && material.roughness <= 1, `${material.id} : rugosité hors bornes`);
    if (material.metallic !== undefined) assert.ok(material.metallic >= 0 && material.metallic <= 1, `${material.id} : métallicité hors bornes`);
  }
});
