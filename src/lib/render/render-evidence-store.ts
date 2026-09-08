import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile, link, unlink } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import type { ImageRenderInput, ImageRenderResult } from "./types.ts";
import type { ArchitectureValidation } from "./shadow-validation.ts";

export interface RenderJobScope { userId: string; projectId: string; jobId: string }
export interface RenderJobSource {
  version: 1;
  jobId: string;
  requestId: string;
  capturedAt: string;
  sourceRgb: string;
  sourceResolution: { width: number; height: number };
  camera: ImageRenderInput["snapshot"]["camera"];
  input: Omit<ImageRenderInput, "referenceImage">;
  selection: { source: string; provider: string; model?: string };
}
export interface RenderJobEvidence { source: RenderJobSource; sourceHash: string; output?: ImageRenderResult; comparison?: ArchitectureValidation }
export interface RenderEvidenceStore {
  begin(scope: Omit<RenderJobScope, "jobId">, requestId: string, input: ImageRenderInput, selection: RenderJobSource["selection"]): Promise<RenderJobEvidence>;
  read(scope: RenderJobScope): Promise<RenderJobEvidence>;
  output(scope: RenderJobScope, output: ImageRenderResult): Promise<void>;
  comparison(scope: RenderJobScope, comparison: ArchitectureValidation): Promise<void>;
}
const digest = (text: string) => createHash("sha256").update(text).digest("hex");
export function inputFromEvidence(evidence: RenderJobEvidence): ImageRenderInput {
  return structuredClone({ ...evidence.source.input, referenceImage: evidence.source.sourceRgb });
}
export function createRenderEvidenceStore(root: string): RenderEvidenceStore {
  const directory = ({ userId, projectId, jobId }: RenderJobScope) => {
    if (![userId, projectId, jobId].every(value => /^[a-zA-Z0-9_-]{1,100}$/.test(value))) throw new Error("RENDER_JOB_ID_INVALID");
    // Lives under the existing render storage: account/project deletion and storage accounting
    // include it, but the successful-render history does not list this hidden directory.
    return join(root, userId, projectId, ".jobs", jobId);
  };
  const exclusive = async (path: string, value: unknown) => {
    const tmp = `${path}.${randomUUID()}.tmp`;
    try {
      await writeFile(tmp, JSON.stringify(value), { flag: "wx", mode: 0o400 });
      await link(tmp, path); // Publish a complete file atomically; never overwrite an existing job.
    } finally { await unlink(tmp).catch(() => undefined); }
  };
  return {
    async begin(scope, requestId, input, selection) {
      const jobId = digest(requestId);
      const dir = directory({ ...scope, jobId }); await mkdir(dir, { recursive: true });
      const { referenceImage, ...rest } = structuredClone(input);
      const meta = await sharp(Buffer.from(referenceImage.split(",")[1], "base64"), { limitInputPixels: 20_000_000 }).metadata();
      if (!meta.width || !meta.height) throw new Error("RENDER_INVALID_INPUT");
      const source: RenderJobSource = JSON.parse(JSON.stringify({ version: 1, jobId, requestId, capturedAt: new Date().toISOString(), sourceRgb: referenceImage, sourceResolution: { width: meta.width, height: meta.height }, camera: rest.snapshot.camera, input: rest, selection }));
      const evidence = { source, sourceHash: digest(JSON.stringify(source)) };
      await exclusive(join(dir, "source.json"), evidence);
      return evidence;
    },
    async read(scope) {
      const dir = directory(scope);
      const evidence = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as RenderJobEvidence;
      if (evidence.source.jobId !== scope.jobId || digest(JSON.stringify(evidence.source)) !== evidence.sourceHash) throw new Error("RENDER_SOURCE_INTEGRITY_FAILED");
      const optional = async (name: string) => {
        try { return JSON.parse(await readFile(join(dir, name), "utf8")); }
        catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined; throw error; }
      };
      return { ...evidence, output: await optional("output.json"), comparison: await optional("comparison.json") };
    },
    async output(scope, output) { await exclusive(join(directory(scope), "output.json"), output); },
    async comparison(scope, comparison) { await exclusive(join(directory(scope), "comparison.json"), comparison); },
  };
}
