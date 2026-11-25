import { readFileSync } from 'node:fs';
import { mkdir, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { withAccountLock } from '../credits/account-lock.ts';
import { QUOTA_CAPABILITIES, type QuotaCapability } from '../quota/quota-types.ts';

export interface ClientAiPolicy {
  platformAllowed: boolean;
  personalAllowed: boolean;
  limits: Partial<Record<QuotaCapability, number>>;
}
export interface ClientAiPolicyRecord extends ClientAiPolicy { updatedAt?: string; updatedBy?: string }
export const DEFAULT_CLIENT_AI_POLICY: ClientAiPolicy = { platformAllowed: true, personalAllowed: true, limits: {} };
export function validClientId(id: string): boolean { return /^[a-zA-Z0-9_-]{1,96}$/.test(id); }
export function parseClientAiPolicy(value: unknown): ClientAiPolicy | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const body = value as Record<string, unknown>;
  if (Object.keys(body).some(key => !['platformAllowed', 'personalAllowed', 'limits'].includes(key))) return null;
  if (typeof body.platformAllowed !== 'boolean' || typeof body.personalAllowed !== 'boolean' || !body.limits || typeof body.limits !== 'object' || Array.isArray(body.limits)) return null;
  const limits: ClientAiPolicy['limits'] = {};
  for (const [key, value] of Object.entries(body.limits)) {
    if (!QUOTA_CAPABILITIES.includes(key as QuotaCapability) || typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 100000) return null;
    limits[key as QuotaCapability] = value;
  }
  return { platformAllowed: body.platformAllowed, personalAllowed: body.personalAllowed, limits };
}
export function createClientAiPolicyStore(directory: string) {
  function file(id: string) { if (!validClientId(id)) throw new Error('Invalid account'); return join(directory, `${id}.json`); }
  function get(id: string): ClientAiPolicyRecord {
    try {
      const raw = JSON.parse(readFileSync(file(id), 'utf8'));
      const policy = parseClientAiPolicy({ platformAllowed: raw.platformAllowed, personalAllowed: raw.personalAllowed, limits: raw.limits });
      if (!policy) throw new Error('Invalid policy');
      return { ...policy, updatedAt: raw.updatedAt, updatedBy: raw.updatedBy };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { ...DEFAULT_CLIENT_AI_POLICY, limits: {} };
      throw error; // An unreadable policy must never restore access silently.
    }
  }
  async function set(id: string, policy: ClientAiPolicy, actor: string) {
    const path = file(id), validated = parseClientAiPolicy(policy);
    if (!validated || !validClientId(actor)) throw new Error('Invalid policy');
    return withAccountLock(`${path}.lock`, async () => {
      const record = { ...validated, updatedAt: new Date().toISOString(), updatedBy: actor };
      await mkdir(directory, { recursive: true });
      const temporary = `${path}.${randomUUID()}.tmp`;
      await writeFile(temporary, JSON.stringify(record), { mode: 0o600 });
      await rename(temporary, path);
      return record;
    });
  }
  return { get, set };
}
export const clientAiPolicyStore = createClientAiPolicyStore(join(process.env.APP_DATA_DIR || join(process.cwd(), 'data'), 'ai-access'));
export function clientAiAccessResponse(userId: string, source: 'personal' | 'platform', store: Pick<ReturnType<typeof createClientAiPolicyStore>, 'get'> = clientAiPolicyStore): Response | null {
  const policy = store.get(userId);
  if (source === 'personal' ? policy.personalAllowed : policy.platformAllowed) return null;
  return Response.json({ code: 'AI_ACCESS_DISABLED', error: source === 'personal' ? 'Les clés personnelles sont désactivées pour votre compte. Contactez votre administrateur.' : 'L’accès aux clés IA de l’application est désactivé pour votre compte. Contactez votre administrateur.' }, { status: 403 });
}
