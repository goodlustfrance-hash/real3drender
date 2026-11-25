/** Scoped editorial replacement requested on 2026-10-27. Dry-run by default.
 * Uses the existing portfolio store; backs up every target before writing.
 * --data-dir=/absolute/path permits a rehearsal with isolated copies of the published items.
 */
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { createFilePortfolioStore } from "../src/lib/portfolio/portfolio-store.ts";

interface Replacement {
  id: string; title: string; description: string; source: string; poster?: string;
  expectedUpdatedAt: string; expectedMediaFile: string;
}
const root = process.cwd();
const dataArgument = process.argv.find(arg => arg.startsWith("--data-dir="));
const dataDir = resolve(dataArgument?.slice("--data-dir=".length) ?? join(root, "data/portfolio"));
const store = createFilePortfolioStore(dataDir);
const plan: Replacement[] = JSON.parse(await readFile(join(root, "docs/evidence/portfolio-premium/replacement-plan.json"), "utf8"));
const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

// Preflight every file and record before the first mutation; never overwrite a newer admin edit.
const prepared = await Promise.all(plan.map(async spec => {
  const item = await store.getById(spec.id);
  if (!item || !item.published || item.updatedAt !== spec.expectedUpdatedAt || item.mediaFile !== spec.expectedMediaFile)
    throw new Error(`Portfolio changed since review: ${spec.id}`);
  const bytes = await readFile(resolve(root, spec.source));
  const poster = spec.poster ? await readFile(resolve(root, spec.poster)) : undefined;
  return { spec, item, bytes, poster };
}));
console.log(JSON.stringify({mode: process.argv.includes("--apply") ? "apply" : "dry-run", dataDir,
  replacements: prepared.map(({spec,bytes}) => ({id:spec.id,title:spec.title,bytes:bytes.length,sha256:hash(bytes)}))}, null, 2));
if (process.argv.includes("--apply")) {
  const backupDir = join(root, "backups", `portfolio-premium-${Date.now()}`);
  await mkdir(backupDir, {recursive:true});
  for (const {spec} of prepared) await cp(join(dataDir,spec.id),join(backupDir,spec.id),{recursive:true});
  await writeFile(join(backupDir,"replacement-plan.json"),JSON.stringify(plan,null,2));
  const modified: string[] = [];
  try {
    for (const {spec,item,bytes,poster} of prepared) {
      const current = await store.getById(spec.id);
      if (current?.updatedAt !== item.updatedAt) throw new Error(`Concurrent edit: ${spec.id}`);
      modified.push(spec.id);
      await store.saveMediaFile(spec.id,"media",{mimeType:spec.source.endsWith(".mp4")?"video/mp4":"image/webp",bytes});
      if (poster) await store.saveMediaFile(spec.id,"poster",{mimeType:"image/webp",bytes:poster});
      await store.update(spec.id,{title:spec.title,description:spec.description,isDemo:true});
      const saved=await store.readMediaFile(spec.id,"media");
      if (!saved || hash(saved.bytes)!==hash(bytes)) throw new Error(`Media verification failed: ${spec.id}`);
    }
    await writeFile(join(backupDir,"applied.json"),JSON.stringify({completedAt:new Date().toISOString(),ids:modified},null,2));
    console.log(JSON.stringify({replaced:modified.length,backupDir}));
  } catch (error) {
    for (const id of modified) await cp(join(backupDir,id),join(dataDir,id),{recursive:true,force:true});
    throw error;
  }
}
