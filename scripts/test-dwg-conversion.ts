// Test réel fixture.dwg -> DXF -> géométrie -> ProjectPlan (étape "DWG EST MAINTENANT UNE PRIORITÉ
// PRODUIT BLOQUANTE", demande explicite : "Une fois les credentials disponibles, fais un vrai
// test"). Nécessite DWG_CONVERSION_PROVIDER=autodesk + AUTODESK_CLIENT_ID/SECRET déjà renseignés
// dans .env (chargés automatiquement par Next.js en dev/prod, mais PAS par un script Node isolé :
// voir le chargement manuel ci-dessous).
//
// Usage : node --experimental-strip-types scripts/test-dwg-conversion.ts chemin/vers/fixture.dwg
//
// N'affiche/n'écrit JAMAIS "actif" tout seul dans architecture-formats.ts : ce script imprime
// uniquement le résultat réel, la décision d'activer l'affichage public reste manuelle (voir le
// rapport de cette passe).
import { readFile, writeFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

// Chargement minimal de .env (ce script tourne hors Next.js, qui charge .env automatiquement) :
// mêmes clés que .env.example, jamais un parseur dotenv ajouté pour ce seul script.
function loadDotEnv(): void {
  const path = join(process.cwd(), ".env");
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim();
    if (value && !(key in process.env)) process.env[key] = value;
  }
}
loadDotEnv();

const { dwgImportAdapter } = await import("../src/lib/plan-import/dwg-import-adapter.ts");

const fixturePath = process.argv[2];
if (!fixturePath) {
  console.error("Usage: node --experimental-strip-types scripts/test-dwg-conversion.ts chemin/vers/fixture.dwg");
  process.exit(1);
}
if (process.env.DWG_CONVERSION_PROVIDER !== "autodesk" || !process.env.AUTODESK_CLIENT_ID || !process.env.AUTODESK_CLIENT_SECRET) {
  console.error("DWG_CONVERSION_PROVIDER=autodesk, AUTODESK_CLIENT_ID et AUTODESK_CLIENT_SECRET doivent être renseignés dans .env avant de lancer ce test.");
  process.exit(1);
}

console.log(`Lecture de ${fixturePath}...`);
const bytes = await readFile(fixturePath);

console.log("Conversion DWG -> DXF (Autodesk Platform Services) puis DXF -> géométrie Real3DRender...");
const startedAt = Date.now();
try {
  const result = await dwgImportAdapter.convert({ bytes: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), filename: fixturePath.split("/").pop() ?? "fixture.dwg" });
  const elapsedS = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log(`\n✓ SUCCÈS en ${elapsedS}s`);
  console.log(`  Murs extraits : ${result.plan.walls.length}`);
  console.log(`  Avertissements : ${result.warnings.length > 0 ? result.warnings.join(" | ") : "aucun"}`);
  const outPath = join(process.cwd(), "dwg-test-result.json");
  await writeFile(outPath, JSON.stringify(result, null, 2));
  console.log(`  Résultat complet écrit dans ${outPath}`);
  console.log("\nSi ce résultat est satisfaisant, l'entrée DWG peut être ajoutée à architecture-formats.ts (status: \"disponible\") — voir le rapport.");
} catch (error) {
  const elapsedS = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.error(`\n✗ ÉCHEC après ${elapsedS}s`);
  console.error(error);
  process.exit(1);
}
