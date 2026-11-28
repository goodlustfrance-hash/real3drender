// UNE PAGE N'EST LUE QU'UNE FOIS entre la vérification du dossier et la reconstruction.
// Tests synthétiques : aucun fichier client, les lecteurs sont des doublures qui comptent leurs appels.
import test from "node:test";
import assert from "node:assert/strict";
import { createPageReadingMemo, keptImagePlanReader, keptPdfPageReader } from "../src/lib/projects/page-reading-memo.ts";

const bytesOf = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer;

class Refusal extends Error {}

test("même page, mêmes options : une seule lecture, et chacun reçoit sa copie", async () => {
  const memo = createPageReadingMemo();
  let reads = 0;
  const read = async () => { reads += 1; return { walls: [1, 2, 3] }; };
  const first = await memo.read("pdf-page", bytesOf("plan A"), { pageNumber: 2, levelId: "level-0" }, read);
  // L'ordre d'écriture des options ne fait pas une autre page.
  const second = await memo.read("pdf-page", bytesOf("plan A"), { levelId: "level-0", pageNumber: 2 }, read);
  assert.equal(reads, 1);
  assert.deepEqual(second, { walls: [1, 2, 3] });
  first.walls.push(4);
  const third = await memo.read("pdf-page", bytesOf("plan A"), { pageNumber: 2, levelId: "level-0" }, read);
  assert.deepEqual(third.walls, [1, 2, 3], "modifier sa copie ne change pas la lecture gardée");
});

test("un autre contenu, une autre page ou une autre échelle sont relus", async () => {
  const memo = createPageReadingMemo();
  let reads = 0;
  const read = async () => { reads += 1; return reads; };
  await memo.read("pdf-page", bytesOf("plan A"), { pageNumber: 1 }, read);
  await memo.read("pdf-page", bytesOf("plan B"), { pageNumber: 1 }, read);
  await memo.read("pdf-page", bytesOf("plan A"), { pageNumber: 2 }, read);
  await memo.read("pdf-page", bytesOf("plan A"), { pageNumber: 1, scaleDenominator: 50 }, read);
  await memo.read("image-plan", bytesOf("plan A"), { pageNumber: 1 }, read);
  assert.equal(reads, 5);
});

test("deux demandes simultanées de la même page ne lancent qu'une lecture", async () => {
  const memo = createPageReadingMemo();
  let reads = 0;
  const read = async () => { reads += 1; await new Promise((resolve) => setTimeout(resolve, 5)); return "lu"; };
  const [a, b] = await Promise.all([memo.read("pdf-page", bytesOf("plan"), {}, read), memo.read("pdf-page", bytesOf("plan"), {}, read)]);
  assert.equal(reads, 1);
  assert.equal(a, "lu");
  assert.equal(b, "lu");
});

test("un refus qui est un constat est gardé ; une panne est retentée", async () => {
  const memo = createPageReadingMemo({ keepRefusal: (error) => error instanceof Refusal });
  let refusals = 0;
  const refuse = async () => { refusals += 1; throw new Refusal("Aucune échelle lisible"); };
  await assert.rejects(memo.read("pdf-page", bytesOf("sans échelle"), {}, refuse), Refusal);
  await assert.rejects(memo.read("pdf-page", bytesOf("sans échelle"), {}, refuse), (error: unknown) => error instanceof Refusal && error.message === "Aucune échelle lisible");
  assert.equal(refusals, 1, "le même constat n'est pas recalculé");
  assert.equal(await memo.kept("pdf-page", bytesOf("sans échelle"), {}), undefined, "un refus n'est pas une lecture");

  let attempts = 0;
  const flaky = async () => { attempts += 1; if (attempts === 1) throw new Error("rendu interrompu"); return "lu"; };
  await assert.rejects(memo.read("pdf-page", bytesOf("page"), {}, flaky), /rendu interrompu/);
  assert.equal(await memo.read("pdf-page", bytesOf("page"), {}, flaky), "lu", "une panne n'apprend rien sur la page : l'essai suivant relit");
  assert.equal(attempts, 2);
});

test("une lecture trop ancienne est refaite, et la mémoire reste bornée", async () => {
  let clock = 0;
  const memo = createPageReadingMemo({ now: () => clock, ttlMs: 1000, maxEntries: 2 });
  let reads = 0;
  const read = async () => { reads += 1; return reads; };
  await memo.read("pdf-page", bytesOf("a"), {}, read);
  clock = 500;
  await memo.read("pdf-page", bytesOf("a"), {}, read);
  assert.equal(reads, 1);
  clock = 1600;
  await memo.read("pdf-page", bytesOf("a"), {}, read);
  assert.equal(reads, 2, "au-delà du délai, la page est relue");
  await memo.read("pdf-page", bytesOf("b"), {}, read);
  await memo.read("pdf-page", bytesOf("c"), {}, read);
  assert.ok(memo.size() <= 2);
  assert.equal(await memo.kept("pdf-page", bytesOf("a"), {}), undefined, "la plus ancienne est sortie la première");
  assert.notEqual(await memo.kept("pdf-page", bytesOf("c"), {}), undefined);
});

// La doublure imite le lecteur réel : la compréhension n'est appelée que si la page est raster.
interface PageInput { bytes: ArrayBuffer; pageNumber: number; understand?: () => Promise<string | null> }
const pageReader = (raster: boolean) => {
  const calls: Array<{ understood: string | null }> = [];
  const read = async (input: PageInput) => {
    const understood = raster && input.understand ? await input.understand() : null;
    calls.push({ understood });
    return { page: input.pageNumber, understood };
  };
  return { calls, read };
};

test("page vectorielle : la reconstruction reprend la lecture de la vérification, même avec la compréhension payante permise", async () => {
  const { calls, read } = pageReader(false);
  const reader = keptPdfPageReader(createPageReadingMemo(), read);
  const checked = await reader({ bytes: bytesOf("vectoriel"), pageNumber: 3 });
  let paid = 0;
  const rebuilt = await reader({ bytes: bytesOf("vectoriel"), pageNumber: 3, understand: async () => { paid += 1; return "vision"; } });
  assert.equal(calls.length, 1, "la page n'est lue qu'une fois");
  assert.equal(paid, 0, "aucun appel payant pour une page qui n'en demande pas");
  assert.deepEqual(rebuilt, checked);
});

test("page raster : jamais une lecture locale à la place d'une lecture enrichie", async () => {
  const { calls, read } = pageReader(true);
  const reader = keptPdfPageReader(createPageReadingMemo(), read);
  const checked = await reader({ bytes: bytesOf("scan"), pageNumber: 1 });
  assert.equal(checked.understood, null, "la vérification ne paie rien");
  let paid = 0;
  const rebuilt = await reader({ bytes: bytesOf("scan"), pageNumber: 1, understand: async () => { paid += 1; return "vision"; } });
  assert.equal(paid, 1);
  assert.equal(rebuilt.understood, "vision");
  assert.equal(calls.length, 2);
  // Sans compréhension permise, la reconstruction reprend bien la lecture locale.
  await reader({ bytes: bytesOf("scan"), pageNumber: 1 });
  assert.equal(calls.length, 2);
});

test("sans vérification préalable, la reconstruction avec compréhension lit normalement", async () => {
  const { calls, read } = pageReader(true);
  const reader = keptPdfPageReader(createPageReadingMemo(), read);
  const rebuilt = await reader({ bytes: bytesOf("scan"), pageNumber: 1, understand: async () => "vision" });
  assert.equal(rebuilt.understood, "vision");
  assert.equal(calls.length, 1);
});

test("plan image : gardé seul, jamais quand son échelle vient des autres niveaux", async () => {
  let reads = 0;
  const reader = keptImagePlanReader(createPageReadingMemo(), async (input: { bytes: ArrayBuffer; levelId: string; estimate?: { factor: number } }) => {
    reads += 1;
    return { level: input.levelId, factor: input.estimate?.factor ?? 1 };
  });
  await reader({ bytes: bytesOf("image"), levelId: "level-0" });
  await reader({ bytes: bytesOf("image"), levelId: "level-0" });
  assert.equal(reads, 1);
  const harmonised = await reader({ bytes: bytesOf("image"), levelId: "level-0", estimate: { factor: 1.2 } });
  assert.equal(harmonised.factor, 1.2);
  await reader({ bytes: bytesOf("image"), levelId: "level-0", estimate: { factor: 1.2 } });
  assert.equal(reads, 3, "une échelle imposée dépend du reste du bâtiment : toujours relue");
});
