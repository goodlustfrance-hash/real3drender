// Chronologie de l'écran d'intro — 3 tests ciblés. Ticket « PERFORMANCE MOBILE DE LA HOMEPAGE » :
// l'intro ne masque plus le hero pendant 4,5 s ; elle tient en 0,8–1,2 s, une seule phrase.
//
// Ces tests ne comparent PAS des chaînes de caractères : ils reconstruisent la chronologie réelle
// à partir des animations déclarées (délai, durée, étapes des keyframes) et vérifient des DURÉES.
// C'est la seule façon de vérifier ce que le ticket demande vraiment — une intro BORNÉE, qui rend
// la page au visiteur — plutôt que la présence d'un chiffre dans le fichier.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// La source vérifiée est celle de CE dépôt (un worktree de preview ne doit pas lire la production).
const ROOT = join(import.meta.dirname, "..");
const css = readFileSync(join(ROOT, "src/app/globals.css"), "utf8");
const block = css.slice(css.indexOf(".brand-intro {"), css.indexOf("/* ---- Bandeaux visuels du parcours Designer"));
const REDUCED_AT = block.indexOf("@media (prefers-reduced-motion: reduce)");
const NORMAL = block.slice(0, REDUCED_AT);
const REDUCED = block.slice(REDUCED_AT);

/** Retire les commentaires : ils décrivent la chronologie, ils ne la définissent pas. */
function code(source: string): string { return source.replace(/\/\*[\s\S]*?\*\//g, ""); }

/** Lit la propriété `animation` d'un sélecteur : nom, durée et délai (0 si aucun n'est déclaré —
 *  le logo, par exemple, démarre immédiatement). Les fonctions d'accélération sont retirées avant
 *  la lecture des durées, sinon leurs nombres seraient confondus avec elles. */
function animation(scope: string, selector: string): { name: string; duration: number; delay: number } | null {
  // Le même sélecteur apparaît plusieurs fois (`html[data-intro="seen"] .brand-intro { display:
  // none }` précède la vraie règle) : on retient la première qui porte réellement une animation.
  const rules = [...code(scope).matchAll(new RegExp(`\\${selector}\\s*\\{([^}]*)\\}`, "g"))];
  const value = rules.map((rule) => /animation:\s*([^;]+);/.exec(rule[1])?.[1]).find(Boolean);
  if (!value) return null;
  const flat = value.replace(/[a-z-]+\([^)]*\)/g, " ");
  const name = /^\s*([a-z][a-z0-9-]*)/.exec(value)?.[1];
  const times = [...flat.matchAll(/([\d.]+)s/g)].map((match) => Number(match[1]));
  return name && times.length > 0 ? { name, duration: times[0], delay: times[1] ?? 0 } : null;
}

/** Corps d'un @keyframes, extrait par équilibrage des accolades — les blocs tiennent parfois sur
 *  une seule ligne (bloc « mouvement réduit »), parfois sur plusieurs. */
function keyframes(name: string): string {
  const start = code(css).indexOf(`@keyframes ${name} {`);
  assert.ok(start >= 0, `@keyframes ${name} introuvable`);
  const source = code(css);
  let depth = 0;
  for (let index = start; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") { depth -= 1; if (depth === 0) return source.slice(start, index + 1); }
  }
  throw new Error(`@keyframes ${name} non refermé`);
}

/** Fenêtre d'opacité pleine d'une animation : [début, fin] en secondes absolues. `null` en fin de
 *  fenêtre = l'élément reste opaque jusqu'au retrait de l'écran (animation-fill-mode: both). */
function fullOpacityWindow(name: string, delay: number, duration: number): { from: number; to: number | null } {
  const body = keyframes(name);
  const steps = [...body.matchAll(/(from|to|[\d.]+%)\s*\{([^}]*)\}/g)]
    .map((match) => ({
      at: match[1] === "from" ? 0 : match[1] === "to" ? 1 : Number(match[1].slice(0, -1)) / 100,
      opacity: Number(/opacity:\s*([\d.]+)/.exec(match[2])?.[1] ?? "1"),
    }))
    .sort((a, b) => a.at - b.at);
  const opaque = steps.filter((step) => step.opacity === 1);
  assert.ok(opaque.length > 0, `${name} n'atteint jamais l'opacité pleine`);
  const last = steps[steps.length - 1];
  return {
    from: delay + opaque[0].at * duration,
    to: last.opacity === 1 ? null : delay + opaque[opaque.length - 1].at * duration,
  };
}

/** Instant où l'écran a totalement disparu. */
function totalDuration(scope: string): number {
  const out = animation(scope, ".brand-intro");
  assert.ok(out && out.name === "brand-intro-out", "l'écran doit se retirer par brand-intro-out");
  return out.delay + out.duration;
}

// --- 1 ---------------------------------------------------------------------------------------
test("séquence complète : 0,8–1,2 s, le logo puis la signature, tout visible avant le fondu", () => {
  const total = totalDuration(NORMAL);
  assert.ok(total >= 0.8 && total <= 1.2, `durée totale ${total}s, attendue 0,8–1,2 s`);
  const out = animation(NORMAL, ".brand-intro")!;
  assert.ok(out.duration >= 0.3, `fondu de sortie trop sec : ${out.duration}s`);

  // Apparition douce du logo, avec un zoom DISCRET, animé jusqu'au retrait.
  const logo = animation(NORMAL, ".brand-intro-logo");
  assert.ok(logo, "le logo doit être animé");
  const logoFrames = keyframes("brand-intro-in");
  const appears = Number(/([\d.]+)%\s*\{\s*opacity: 1/.exec(logoFrames)![1]) / 100 * logo!.duration;
  assert.ok(appears >= 0.2 && appears <= 0.4, `logo pleinement visible à ${appears.toFixed(2)}s, attendu ~0,3 s`);
  const scales = [...logoFrames.matchAll(/scale\(([\d.]+)\)/g)].map((match) => Number(match[1]));
  assert.ok(Math.max(...scales) <= 1.06, `zoom trop marqué : ${Math.max(...scales)}`);
  assert.ok(Math.min(...scales) >= 0.9, `apparition trop brutale : départ à ${Math.min(...scales)}`);
  assert.ok(logo!.duration >= total - 0.1, "le logo reste animé jusqu'au retrait, sans figer avant la fin");

  // La signature est pleinement lisible AVANT que l'écran ne commence à s'effacer, et le reste.
  const line = animation(NORMAL, ".brand-intro-line")!;
  const lineWindow = fullOpacityWindow(line.name, line.delay, line.duration);
  assert.equal(lineWindow.to, null, "la signature doit rester affichée jusqu'au retrait de l'écran");
  assert.ok(lineWindow.from <= out.delay - 0.2, `signature pleinement lisible à ${lineWindow.from.toFixed(2)}s, le fondu démarre à ${out.delay}s`);

  // Le reflet a fini sa passe avant la fin de la séquence.
  const sheen = /animation: brand-intro-sheen ([\d.]+)s [^;]*?\) ([\d.]+)s/.exec(code(NORMAL));
  assert.ok(sheen, "le reflet doit être animé");
  assert.ok(Number(sheen![1]) + Number(sheen![2]) <= total, "le reflet dépasse la fin de l'intro");
});

// --- 2 ---------------------------------------------------------------------------------------
test("mouvement réduit : jamais plus long, un simple fondu, aucun mouvement, la signature lisible", () => {
  const total = totalDuration(REDUCED);
  assert.ok(total >= 0.8 && total <= totalDuration(NORMAL), `durée en mouvement réduit ${total}s`);

  // Aucun mouvement : ni transform, ni zoom, ni balayage.
  assert.ok(!/transform|scale\(|translate/.test(code(REDUCED)), "aucun mouvement ne doit subsister");
  assert.ok(code(REDUCED).includes(".brand-intro-sheen { display: none; }"), "le balayage lumineux doit être retiré");
  const logo = animation(REDUCED, ".brand-intro-logo")!;
  assert.equal(logo.name, "brand-intro-fade");
  assert.ok(!/scale|translate/.test(keyframes("brand-intro-fade")), "le logo doit apparaître par simple fondu");

  // La signature reste affichée : « mouvement réduit » veut dire pas de mouvement, pas moins de contenu.
  const line = animation(REDUCED, ".brand-intro-line")!;
  assert.equal(line.name, "brand-intro-fade");
  const lineWindow = fullOpacityWindow(line.name, line.delay, line.duration);
  assert.equal(lineWindow.to, null, "la signature reste jusqu'au retrait");
  assert.ok(total - lineWindow.from >= 0.5, `signature lisible ${(total - lineWindow.from).toFixed(2)}s seulement`);
});

// --- 3 ---------------------------------------------------------------------------------------
test("aucun clignotement, aucun fichier lourd, et l'intro ne rejoue pas", () => {
  // Rien ne clignote : aucune animation de l'intro ne se répète.
  assert.ok(!/animation:[^;]*infinite/.test(code(block)), "aucune animation de l'intro ne doit boucler");

  const intro = readFileSync(join(ROOT, "src/components/marketing/BrandIntro.tsx"), "utf8");
  // Une seule phrase : deux phrases ne se lisent pas en une seconde.
  assert.equal([...intro.matchAll(/className="brand-intro-line/g)].length, 1);
  assert.ok(intro.includes("De vos idées à l'espace réel."));

  // Le masque du reflet ne fait plus télécharger le PNG maître (2,1 Mo) : fichier alpha dédié, léger.
  assert.ok(!code(block).includes("real3drender-logo-v3-transparent.png"), "le PNG maître ne doit plus être chargé en direct par le CSS");
  const mask = /mask-image: url\("(\/brand\/[^"]+)"\)/.exec(code(block))?.[1];
  assert.ok(mask, "masque du reflet introuvable");
  const bytes = readFileSync(join(ROOT, "public", mask!)).length;
  assert.ok(bytes < 150_000, `masque du reflet trop lourd : ${bytes} octets`);
  // La seule image préchargée de la homepage est celle du hero : le logo de l'intro n'est pas `priority`.
  assert.ok(!/<Image[^>]*\bpriority\b/.test(intro), "le logo de l'intro ne doit pas concurrencer l'image du hero");

  // L'intro reste réservée à la PREMIÈRE arrivée : la marque est posée sur la racine du document,
  // hors de l'arbre React, donc elle survit aux navigations internes.
  assert.ok(intro.includes("sessionStorage") && intro.includes('d.setAttribute("data-intro","seen")'));
  assert.ok(css.includes('html[data-intro="seen"] .brand-intro { display: none; }'));

  // La marque doit AUSSI être posée à la fin de la toute première lecture : sans cela, revenir à
  // l'accueil par un lien interne remonte le composant et rejoue l'intro (défaut constaté en
  // production). Le minuteur ne doit jamais se déclencher AVANT la fin de la séquence.
  const total = totalDuration(NORMAL);
  const declared = Number(/INTRO_TOTAL_MS = (\d+)/.exec(intro)?.[1]);
  assert.equal(declared, Math.round(total * 1000), `INTRO_TOTAL_MS (${declared}) diverge de la durée CSS (${total * 1000})`);
  // Le délai est interpolé à la compilation (`${INTRO_TOTAL_MS + n}`) : on lit la marge déclarée.
  const margin = Number(/setTimeout\([\s\S]*?INTRO_TOTAL_MS \+ (\d+)\}\)/.exec(intro)?.[1]);
  assert.ok(Number.isFinite(margin), "aucun minuteur ne pose la marque après la première lecture");
  // Simple filet : il doit laisser une première peinture tardive (téléphone lent) finir son fondu —
  // c'est `animationend` qui pose la marque, sinon le fondu est coupé net par `display: none`.
  assert.ok(margin >= 3000, `le filet tombe ${margin} ms après la durée nominale : il couperait le fondu sur un téléphone lent`);
  assert.ok(/addEventListener\("animationend"[\s\S]*?brand-intro-out/.test(intro), "la marque doit suivre la fin réelle de l'animation de sortie");
});
