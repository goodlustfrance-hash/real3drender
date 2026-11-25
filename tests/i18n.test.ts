import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { createTranslator, resolveLocale } from "../src/lib/i18n/translate.ts";
import { HELP_SECTIONS } from "../src/lib/help-content.ts";
import { GRAPHIC_TOOLS } from "../src/lib/workspace/graphic-tools.ts";
import { WORKSHOP_ENTRY_POINTS } from "../src/lib/object-workshop/entry-points.ts";
import { TOOL_CATALOG, filterTools } from "../src/lib/workspace/tool-catalog.ts";
import { englishCertaintyGap, englishCoverageSentence } from "../src/lib/i18n/plan-summary.ts";

test("French is the default, including unsupported or malformed preferences", () => {
  for (const value of [undefined, null, "", "fr", "de", "en-US", "EN", "<script>"]) assert.equal(resolveLocale(value), "fr");
  assert.equal(resolveLocale("en"), "en");
  assert.equal(createTranslator("fr")("Rendu réaliste"), "Rendu réaliste");
});

test("English UI vocabulary preserves architectural meaning", () => {
  const en = createTranslator("en");
  assert.equal(en("Cotes"), "Dimensions");
  assert.equal(en("Rendu"), "Render");
  assert.equal(en("Pièce"), "Room");
  assert.equal(en("Allège"), "Sill height");
  assert.equal(en("Annuler"), "Cancel");
  assert.equal(en("Annuler l’action"), "Undo");
  // This is the account-deletion confirmation token checked by the server, not a button label.
  assert.equal(en("SUPPRIMER"), "SUPPRIMER");
  assert.equal(en("CONFIRMATION DU MOT DE PASSE"), "CONFIRM PASSWORD");
});

test("interpolation preserves user values, numbers and markup as plain text", () => {
  const en = createTranslator("en");
  assert.equal(en("Bienvenue, {0}", "Rendu"), "Welcome, Rendu");
  assert.equal(en("Bienvenue, {0}", "Villa <Oasis> $&"), "Welcome, Villa <Oasis> $&");
  assert.equal(en("-{0} cm", 12.5), "-12.5 cm");
  assert.equal(en("Un libellé inconnu"), "Un libellé inconnu");
  assert.equal(en(null), null);
  assert.equal(en(false), false);
  assert.equal(en("3.5 Mo"), "3.5 MB");
  assert.equal(createTranslator("fr")("3.5 Mo"), "3.5 Mo");
});

test("tool search finds English labels while preserving French family identifiers", () => {
  const translate = createTranslator("en");
  assert.ok(filterTools(TOOL_CATALOG, { query: "furniture", translate }).some(tool => tool.id === "furniture"));
  assert.ok(filterTools(TOOL_CATALOG, { family: "Architecture", query: "roof", translate }).some(tool => tool.id === "roof"));
  assert.equal(filterTools(TOOL_CATALOG, { family: "Vidéo", query: "roof", translate }).length, 0);
});

test("English architecture summaries retain the measured counts and uncertainty", () => {
  assert.equal(englishCertaintyGap({ percent: 98, covers: ["murs", "ouvertures"], missing: ["pièces"], absent: ["aucune pièce"] }), "This plan has no rooms: the percentage shown applies only to walls and openings.");
  assert.equal(englishCoverageSentence({ grade: "partielle", covered: 3, documented: 8, partial: 2, pending: 1, absent: 2, excluded: 4, mentionsOnly: 1 }), "3 of 8 documented elements reconstructed. 2 partially reconstructed. 1 awaiting confirmation. 2 not found in the reconstruction. 4 intentionally unmodelled and excluded from this total. 1 mention in the documents has no associated geometry and is excluded here.");
});

test("every static interface message has an English catalogue entry", () => {
  const dictionary = JSON.parse(readFileSync(new URL("../src/lib/i18n/en.json", import.meta.url), "utf8")) as Record<string, string>;
  const missing: string[] = [];
  const root = new URL("../src/", import.meta.url).pathname;
  function visit(directory: string) {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const file = join(directory, entry.name);
      if (entry.isDirectory()) { visit(file); continue; }
      if (!/\.[jt]sx$/.test(file)) continue;
      const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      function walk(node: ts.Node) {
        if (ts.isJsxElement(node) && node.openingElement.tagName.getText(source) === "option" && /\bui\(/.test(node.getText(source))) {
          assert.ok(node.openingElement.attributes.properties.some(attribute => ts.isJsxAttribute(attribute) && attribute.name.getText(source) === "value"), `Translated option must retain its source value: ${file}`);
        }
        // JSX marketing pages and conditional/fallback labels use the same catalogue.
        function checkLiteral(expression: ts.Expression) {
          if (ts.isStringLiteral(expression) || ts.isNoSubstitutionTemplateLiteral(expression)) {
            const key = expression.text.trim().replace(/\s+/g, " ");
            if (/[A-Za-zÀ-ÿ]{2}/.test(key) && !Object.hasOwn(dictionary, key)) missing.push(`${file.slice(root.length)}: ${key}`);
          } else if (ts.isConditionalExpression(expression)) {
            checkLiteral(expression.whenTrue); checkLiteral(expression.whenFalse);
          } else if (ts.isParenthesizedExpression(expression)) checkLiteral(expression.expression);
          else if (ts.isBinaryExpression(expression) && [ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken].includes(expression.operatorToken.kind)) checkLiteral(expression.right);
        }
        if (ts.isCallExpression(node) && node.expression.getText(source) === "ui" && node.arguments[0]) checkLiteral(node.arguments[0]);
        // Feature descriptions are data, then translated by ui(item.copy/title/cta).
        if (file.includes("/components/marketing/") && ts.isPropertyAssignment(node) && ["title", "copy", "cta", "description"].includes(node.name.getText(source))) checkLiteral(node.initializer);
        ts.forEachChild(node, walk);
      }
      walk(source);
    }
  }
  visit(join(root, "app")); visit(join(root, "components"));
  assert.deepEqual(missing, []);
  for (const [fr, en] of Object.entries(dictionary)) {
    assert.ok(en.trim(), `Empty translation: ${fr}`);
    assert.doesNotMatch(en, /[▁\uFFFD\u3400-\u9fff]/, `Translation artefact: ${fr}`);
    const sourceParams = new Set(fr.match(/\{\d+\}/g) ?? []);
    for (const parameter of en.match(/\{\d+\}/g) ?? []) assert.ok(sourceParams.has(parameter), `Unknown parameter ${parameter}: ${fr}`);
  }
});


test("workshop discovery cards and entry instructions have complete English copy", () => {
  const dictionary = JSON.parse(readFileSync(new URL("../src/lib/i18n/en.json", import.meta.url), "utf8")) as Record<string, string>;
  const messages: string[] = [...Object.values(WORKSHOP_ENTRY_POINTS)];
  for (const tool of GRAPHIC_TOOLS) {
    for (const message of [tool.label, tool.cta, tool.description, tool.detail, tool.guide.cost, tool.guide.benefit, tool.guide.audience, ...tool.guide.steps]) {
      if (message) messages.push(message);
    }
  }
  for (const message of messages) assert.ok(Object.hasOwn(dictionary, message.trim().replace(/\s+/g, " ")), `Missing workshop copy: ${message}`);
});


test("help questions, answers and links are translated in English", () => {
  const dictionary = JSON.parse(readFileSync(new URL("../src/lib/i18n/en.json", import.meta.url), "utf8")) as Record<string, string>;
  for (const section of HELP_SECTIONS) {
    const messages = [section.title, ...section.questions.flatMap(item => [item.question, item.answer, item.link?.label])];
    for (const message of messages) if (message) assert.ok(Object.hasOwn(dictionary, message.trim().replace(/\s+/g, " ")), `Missing help copy: ${message}`);
  }
});
