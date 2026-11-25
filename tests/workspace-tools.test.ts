// Étape "CONSOLIDATION PRODUIT", points 6/7/35/39 : bibliothèque d'outils et inspirations. La règle
// centrale vérifiée ici : une entrée affichée doit toujours mener à une destination RÉELLE de
// l'application — jamais une carte décorative, jamais un lien mort.
import assert from "node:assert/strict";
import test from "node:test";
import { readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { TOOL_CATALOG, TOOL_FAMILIES, filterTools, toolsByFamily, resolveToolAction, findTool } from "../src/lib/workspace/tool-catalog.ts";
import { INSPIRATION_SPACES, INSPIRATION_STYLES } from "../src/lib/workspace/inspirations.ts";
import { PHOTO_INSPIRATIONS } from "../src/lib/photo-redesign/photo-redesign-actions.ts";

/** Routes réellement servies par l'application, lues sur le disque (src/app/**\/page.tsx) plutôt
 *  que recopiées ici : le jour où une page est renommée ou supprimée, ce test échoue au lieu de
 *  laisser un lien mort dans la navigation. */
function existingRoutes(): Set<string> {
  const routes = new Set<string>(["/"]);
  const walk = (dir: string, prefix: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name === "api") continue;
      const path = join(dir, entry.name);
      const segment = entry.name.startsWith("(") ? prefix : `${prefix}/${entry.name}`;
      if (existsSync(join(path, "page.tsx"))) routes.add(segment);
      walk(path, segment);
    }
  };
  walk(join(process.cwd(), "src", "app"), "");
  return routes;
}

const ROUTES = existingRoutes();

function routeOf(href: string): string {
  const path = href.split("?")[0];
  // Une route dynamique (/projets/[id]) est représentée par son segment [id] sur disque.
  return path.replace(/\/[0-9a-f-]{8,}$/, "/[id]");
}

test("chaque outil pointe vers une page qui existe réellement sur disque", () => {
  for (const tool of TOOL_CATALOG) {
    assert.ok(ROUTES.has(routeOf(tool.href)), `${tool.id} pointe vers ${tool.href}, qui n'existe pas`);
  }
});

test("chaque outil a un identifiant unique, une icône, une description et des mots-clés réels", () => {
  const ids = TOOL_CATALOG.map((tool) => tool.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const tool of TOOL_CATALOG) {
    assert.ok(tool.icon.length > 0, `${tool.id} sans icône`);
    assert.ok(tool.description.trim().length > 15, `${tool.id} sans description utile`);
    assert.ok(tool.keywords.length > 0, `${tool.id} sans mots-clés`);
  }
});

test("les six familles annoncées contiennent chacune de vrais outils", () => {
  for (const family of TOOL_FAMILIES) {
    assert.ok(toolsByFamily(family).length >= 4, `${family} devrait proposer au moins quatre outils`);
  }
});

test("filterTools : recherche insensible à la casse ET aux accents", () => {
  assert.ok(filterTools(TOOL_CATALOG, { query: "PISCINE" }).some((tool) => tool.id === "pool"));
  assert.ok(filterTools(TOOL_CATALOG, { query: "exterieur" }).length > 0, "sans accent");
  assert.ok(filterTools(TOOL_CATALOG, { query: "extérieur" }).length > 0, "avec accent");
});

test("filterTools : la recherche porte aussi sur les mots-clés, jamais seulement sur le libellé", () => {
  assert.ok(filterTools(TOOL_CATALOG, { query: "autocad" }).some((tool) => tool.id === "dxf"));
  assert.ok(filterTools(TOOL_CATALOG, { query: "pelouse" }).some((tool) => tool.id === "grass"));
});

test("filterTools : `family: null` signifie « toutes les familles », jamais « aucun résultat »", () => {
  assert.equal(filterTools(TOOL_CATALOG, { family: null }).length, TOOL_CATALOG.length);
  assert.equal(filterTools(TOOL_CATALOG, {}).length, TOOL_CATALOG.length);
  assert.equal(filterTools(TOOL_CATALOG, { query: "zzzz-inexistant" }).length, 0);
});

// --- Parcours en deux clics (point 39) -----------------------------------------------------------

test("les six parcours clés sont atteignables par une URL directe de l'application", () => {
  const required = ["/projets/nouveau", "/bibliotheque", "/rendus", "/videos", "/outils", "/inspirations"];
  for (const route of required) assert.ok(ROUTES.has(route), `${route} devrait exister`);
});

// --- Inspirations (point 35) ---------------------------------------------------------------------

test("chaque direction de style correspond EXACTEMENT à un style que le Photo Studio sait cocher", () => {
  for (const style of INSPIRATION_STYLES) {
    assert.ok(PHOTO_INSPIRATIONS.includes(style.label), `« ${style.label} » n'existe pas dans PHOTO_INSPIRATIONS : la case ne s'allumerait jamais`);
  }
});

test("chaque direction de style a un identifiant unique, une description et une vraie photo sur le disque", () => {
  const ids = INSPIRATION_STYLES.map((style) => style.id);
  assert.equal(new Set(ids).size, ids.length);
  const seen = new Set<string>();
  for (const style of INSPIRATION_STYLES) {
    assert.ok(style.description.trim().length > 10);
    // Le fichier doit EXISTER : une carte qui promet un style et affiche un cadre vide est pire
    // que l'aplat de couleur qu'elle remplace.
    const file = join(process.cwd(), "public", style.image);
    assert.ok(existsSync(file), `${style.id} référence ${style.image}, absent du disque`);
    // Et il doit être PROPRE à ce style : deux directions illustrées par la même photo ne
    // montreraient plus rien.
    assert.ok(!seen.has(style.image), `${style.image} illustre déjà une autre direction de style`);
    seen.add(style.image);
  }
});

test("chaque outil a une fiche : explication courte, action nommée, et jamais un retour vers /outils", () => {
  // Passe « PATCH PRODUIT COURT », point 3. La carte ouvre /outils/<id> ; c'est le bouton de cette
  // fiche qui mène à l'outil. Une fiche sans explication ou dont le bouton reboucle sur la liste
  // des outils ne servirait à rien.
  for (const tool of TOOL_CATALOG) {
    assert.ok(tool.detail.trim().length > 60, `${tool.id} : explication trop courte`);
    assert.ok(tool.cta.trim().length > 3, `${tool.id} : bouton sans libellé`);
    // A standalone tool can live under /outils/<id>; only the catalogue itself is a loop.
    assert.notEqual(tool.href.split("?")[0], "/outils", `${tool.id} reboucle vers /outils`);
  }
});

test("un outil qui vit dans un projet ouvre un panneau réel du Studio", () => {
  // `action` finit dans l'URL (/projets/<id>?outil=…) et doit être reconnue par resolveToolAction,
  // sinon le Studio s'ouvrirait sur rien.
  for (const tool of TOOL_CATALOG) {
    if (!tool.action) continue;
    assert.equal(resolveToolAction(tool.action), tool.action, `${tool.id} : action ${tool.action} non résolue`);
  }
  assert.equal(resolveToolAction("inconnu"), null);
  assert.equal(resolveToolAction(undefined), null);
});

test("la route de détail d'un outil existe et findTool couvre tout le catalogue", () => {
  assert.ok(ROUTES.has("/outils/[slug]"), "/outils/[slug] devrait exister sur disque");
  for (const tool of TOOL_CATALOG) assert.equal(findTool(tool.id)?.id, tool.id);
  assert.equal(findTool("outil-qui-nexiste-pas"), undefined);
});

test("chaque aperçu d'outil pointe vers un fichier réellement présent", () => {
  // Passe « PATCH MÉDIAS PREMIUM » : plusieurs aperçus ont changé de fichier. Une carte d'outil qui
  // référence une image disparue affiche un trou — exactement l'impression amateur qu'on corrige.
  for (const tool of TOOL_CATALOG) {
    if (!tool.preview) continue;
    assert.ok(existsSync(join(process.cwd(), "public", tool.preview)), `${tool.id} référence ${tool.preview}, absent du disque`);
  }
});

test("chaque espace d'inspiration mène à une page réelle", () => {
  for (const space of INSPIRATION_SPACES) {
    assert.ok(ROUTES.has(routeOf(space.href)), `${space.id} pointe vers ${space.href}, qui n'existe pas`);
  }
});
