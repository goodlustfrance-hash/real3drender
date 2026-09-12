import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Le tableau de bord est un composant SERVEUR qui lit la session et le disque : il ne se monte pas
// dans un test unitaire. On contrôle donc sa SOURCE, comme le fait déjà start-cards-media.test.ts —
// c'est suffisant ici, parce que la règle porte sur la composition de la liste, pas sur un rendu.
const source = readFileSync(join(import.meta.dirname, "..", "src", "app", "dashboard", "page.tsx"), "utf8");

test("l'accueil distingue les PORTES D'ENTRÉE des suites d'un projet", () => {
  assert.match(source, /const entryCards = \[/, "les trois portes d'entrée doivent être une liste nommée");
  assert.match(source, /const continuationCards = \[/, "les suites doivent être une liste nommée à part");
});

test("les trois portes d'entrée sont bien celles du produit : plan, photo, produit", () => {
  const entry = source.slice(source.indexOf("const entryCards = ["), source.indexOf("const continuationCards = ["));
  assert.deepEqual([...entry.matchAll(/\bid: "([a-z]+)"/g)].map((m) => m[1]), ["plan", "photo", "product"]);
});

test("les suites ne sont proposées QUE lorsqu'un projet existe — sinon trois promesses, une seule page", () => {
  assert.match(source, /\[\.\.\.entryCards, \.\.\.\(openProject \? continuationCards : \[\]\)\]/,
    "sans projet à reprendre, les cartes de suite ne doivent pas être ajoutées à la grille");
});

test("chaque carte de SUITE retombe sur le projet ouvert : c'est ce qui justifie de la conditionner", () => {
  const continuation = source.slice(source.indexOf("const continuationCards = ["));
  const block = continuation.slice(0, continuation.indexOf("];") + 2);
  const hrefs = [...block.matchAll(/href: ([^,]+),/g)].map((m) => m[1].trim());
  assert.equal(hrefs.length, 3);
  for (const href of hrefs) {
    assert.match(href, /^openProject \?\?/, `une carte de suite pointe ailleurs que sur le projet ouvert : ${href}`);
  }
});

test("aucun outil n'est perdu : les trois suites restent listées ailleurs dans le produit", () => {
  // /outils existe et reste atteignable depuis l'accueil — la condition ci-dessus masque une carte
  // de raccourci, jamais une fonctionnalité.
  assert.match(source, /href="\/outils"/, "le catalogue d'outils doit rester accessible depuis l'accueil");
});

test("les trois portes d'entrée mènent à trois destinations DIFFÉRENTES, jamais deux promesses pour une page", () => {
  const entry = source.slice(source.indexOf("const entryCards = ["), source.indexOf("const continuationCards = ["));
  const hrefs = [...entry.matchAll(/href: "([^"]+)"/g)].map((m) => m[1]);
  assert.equal(hrefs.length, 3);
  assert.equal(new Set(hrefs).size, 3, `deux portes d'entrée partagent une destination : ${hrefs.join(" · ")}`);
});
