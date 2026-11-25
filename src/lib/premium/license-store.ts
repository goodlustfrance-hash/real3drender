import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { withAccountLock } from "../credits/account-lock.ts";
import { validateLicenseTerms, type PremiumLicense, type PremiumLicenseTerms, type PremiumLicenseView } from "./license.ts";

type Operation = { id: string; period: string; state: "reserved" | "completed" | "released"; at: number };
type RecordFile = { license: PremiumLicense | null; operations: Operation[] };
const HOLD_MS = 20 * 60_000;
export type PremiumReservation = { ok: true } | { ok: false; reason: "LICENSE_REQUIRED" | "LIMIT_REACHED" | "BUSY" | "DUPLICATE" };

export function createPremiumLicenseStore(root: string, now = () => Date.now()) {
  const pathFor = (userId: string) => join(root, `${createHash("sha256").update(userId).digest("hex")}.json`);
  const read = async (path: string): Promise<RecordFile> => {
    try {
      const data = JSON.parse(await readFile(path, "utf8")) as RecordFile;
      if (!data || !Array.isArray(data.operations) || (data.license && (!validateLicenseTerms(data.license, 0) || typeof data.license.revoked !== "boolean"))) throw new Error("PREMIUM_STORE_INVALID");
      if (data.operations.some(op => !op || typeof op.id !== "string" || !/^\d{4}-\d{2}$/.test(op.period) || !["reserved", "completed", "released"].includes(op.state) || !Number.isFinite(op.at))) throw new Error("PREMIUM_STORE_INVALID");
      return data;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return { license: null, operations: [] };
      throw error; // A damaged quota ledger must never reset an allowance.
    }
  };
  const persist = async (path: string, data: RecordFile) => {
    await mkdir(root, { recursive: true });
    const temp = `${path}.${randomUUID()}.tmp`;
    await writeFile(temp, JSON.stringify(data), { mode: 0o600 });
    await rename(temp, path);
  };
  const view = (data: RecordFile, time: number): PremiumLicenseView => {
    const period = new Date(time).toISOString().slice(0, 7);
    const status = !data.license ? "none" : data.license.revoked ? "revoked" : Date.parse(data.license.expiresAt) <= time ? "expired" : "active";
    const current = data.operations.filter(op => op.period === period);
    const used = current.filter(op => op.state === "completed").length;
    const reserved = current.filter(op => op.state === "reserved" && time - op.at < HOLD_MS).length;
    return { license: data.license, status, period, used, reserved, remaining: status === "active" ? Math.max(0, data.license!.monthlyAnalyses - used - reserved) : 0 };
  };
  const update = <T>(userId: string, fn: (data: RecordFile, time: number) => T) => {
    const path = pathFor(userId);
    return withAccountLock(`${path}.lock`, async () => {
      const data = await read(path); const time = now();
      const result = fn(data, time);
      await persist(path, data);
      return result;
    });
  };
  return {
    async get(userId: string) { return view(await read(pathFor(userId)), now()); },
    async grant(userId: string, terms: PremiumLicenseTerms, actor: string) {
      return update(userId, (data, time) => {
        const valid = validateLicenseTerms(terms, time);
        if (!valid) throw new Error("INVALID_LICENSE");
        data.license = { ...valid, revoked: false, updatedAt: new Date(time).toISOString(), updatedBy: actor };
        // Editing/renewing a licence preserves consumption in the current calendar month.
        return view(data, time);
      });
    },
    async revoke(userId: string, actor: string) {
      return update(userId, (data, time) => {
        if (data.license) data.license = { ...data.license, revoked: true, updatedAt: new Date(time).toISOString(), updatedBy: actor };
        return view(data, time);
      });
    },
    async reserve(userId: string, requestId: string): Promise<PremiumReservation> {
      if (!/^[a-zA-Z0-9_-]{16,96}$/.test(requestId)) throw new Error("INVALID_REQUEST_ID");
      return update(userId, (data, time) => {
        const snapshot = view(data, time);
        if (snapshot.status !== "active") return { ok: false, reason: "LICENSE_REQUIRED" };
        if (data.operations.some(op => op.id === requestId)) return { ok: false, reason: "DUPLICATE" };
        if (data.operations.some(op => op.state === "reserved" && time - op.at < HOLD_MS)) return { ok: false, reason: "BUSY" };
        if (snapshot.remaining < 1) return { ok: false, reason: "LIMIT_REACHED" };
        data.operations.push({ id: requestId, period: snapshot.period, state: "reserved", at: time });
        return { ok: true };
      });
    },
    async settle(userId: string, requestId: string, success: boolean) {
      return update(userId, (data, time) => {
        const op = data.operations.find(entry => entry.id === requestId);
        if (!op) throw new Error("PREMIUM_RESERVATION_NOT_FOUND");
        if (op.state === "reserved") op.state = success ? "completed" : "released";
        return view(data, time);
      });
    },
  };
}

export type PremiumLicenseStore = ReturnType<typeof createPremiumLicenseStore>;
export const premiumLicenseStore = createPremiumLicenseStore(join(process.env.APP_DATA_DIR || join(process.cwd(), "data"), "premium-licenses"));
