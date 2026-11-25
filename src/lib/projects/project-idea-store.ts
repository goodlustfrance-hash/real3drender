import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { MAX_PROJECT_IDEAS, validIdeaInput, type ProjectIdea } from "./project-ideas.ts";

type Scope = { userId: string; projectId: string };
type Input = Pick<ProjectIdea, "text" | "context" | "presetId">;
export class IdeaLimitError extends Error {}
export function createProjectIdeaStore(root: string) {
  const pending = new Map<string, Promise<unknown>>();
  const directory = ({ userId, projectId }: Scope) => {
    if (![userId, projectId].every(value => /^[a-zA-Z0-9_-]+$/.test(value))) throw new Error("INVALID_ID");
    return join(root, userId, projectId);
  };
  const list = async (scope: Scope): Promise<ProjectIdea[]> => {
    let raw: string;
    try { raw = await readFile(join(directory(scope), "ideas.json"), "utf8"); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return []; throw error; }
    const items: unknown = JSON.parse(raw);
    if (!Array.isArray(items) || !items.every(item => typeof item?.id === "string" && typeof item?.createdAt === "string" && validIdeaInput(item))) throw new Error("INVALID_IDEAS");
    return items;
  };
  const write = async (scope: Scope, items: ProjectIdea[]) => {
    const dir = directory(scope); await mkdir(dir, { recursive: true });
    const temp = join(dir, `${randomUUID()}.tmp`);
    try { await writeFile(temp, JSON.stringify(items), "utf8"); await rename(temp, join(dir, "ideas.json")); }
    finally { await rm(temp, { force: true }); }
  };
  const mutate = async (scope: Scope, change: (items: ProjectIdea[]) => ProjectIdea[]) => {
    const key = directory(scope);
    const job = (pending.get(key) ?? Promise.resolve()).catch(() => {}).then(async () => {
      const items = change(await list(scope)); await write(scope, items); return items;
    });
    pending.set(key, job);
    try { return await job; } finally { if (pending.get(key) === job) pending.delete(key); }
  };
  return {
    list,
    add: (scope: Scope, input: Input) => mutate(scope, items => {
      if (!validIdeaInput(input)) throw new Error("INVALID_IDEA");
      const text = input.text.trim();
      if (items.some(item => item.text === text && item.context === input.context && item.presetId === input.presetId)) return items;
      if (items.length >= MAX_PROJECT_IDEAS) throw new IdeaLimitError();
      return [...items, { id: randomUUID(), text, context: input.context, ...(input.presetId ? { presetId: input.presetId } : {}), createdAt: new Date().toISOString() }];
    }),
    remove: (scope: Scope, id: string) => mutate(scope, items => items.filter(item => item.id !== id)),
    removeProject: async (scope: Scope) => { await rm(directory(scope), { recursive: true, force: true }); },
    copy: async (scope: Scope, targetProjectId: string) => {
      const items = await list(scope);
      if (items.length) await write({ ...scope, projectId: targetProjectId }, items);
    },
  };
}
export type ProjectIdeaStore = ReturnType<typeof createProjectIdeaStore>;
export const projectIdeaStore = createProjectIdeaStore(join(process.env.APP_DATA_DIR || join(process.cwd(), "data"), "project-prompts"));
