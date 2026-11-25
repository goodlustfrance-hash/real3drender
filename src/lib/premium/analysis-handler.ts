import { clientAiAccessResponse } from '../ai-guard/client-ai-policy.ts';
import { AuthError, EmailNotVerifiedError } from "../auth/errors.ts";
import type { AuthenticatedUser } from "../auth/users.ts";
import { PLAN_MAX_BYTES, PlanAnalysisError } from "../plan-analysis-service.ts";
import type { PlanAnalysisRequest } from "../plan-analysis-service.ts";
import type { ProjectPlan } from "../../types";
import type { RateLimiter } from "../ai-guard/rate-limiter.ts";
import type { PremiumLicenseStore } from "./license-store.ts";
import { PREMIUM_ANALYSIS_MODEL } from "./license.ts";

export interface PremiumAnalysisDeps {
  requireUser: () => Promise<AuthenticatedUser>;
  licenses: PremiumLicenseStore;
  configured: () => boolean;
  analyze: (request: PlanAnalysisRequest) => Promise<ProjectPlan>;
  save: (input: { userId: string; name: string; plan: ProjectPlan; file: File; page: number }) => Promise<string>;
  limiter: RateLimiter;
  quota?: (userId: string) => Promise<boolean>;
}
const failure = (code: string, status: number) => Response.json({ error: code }, { status });

export function createPremiumAnalysisHandler(deps: PremiumAnalysisDeps) {
  return async (request: Request) => {
    let reservation: { userId: string; requestId: string } | undefined;
    let release: (() => void) | undefined;
    let savedProjectId: string | undefined;
    try {
      const { userId } = await deps.requireUser();
      if (request.method === "GET") {
        const view = await deps.licenses.get(userId);
        // Internal operator identity is not part of the customer's entitlement view.
        const license = view.license && { label: view.license.label, expiresAt: view.license.expiresAt, monthlyAnalyses: view.license.monthlyAnalyses };
        return Response.json({ ...view, license, configured: deps.configured(), model: PREMIUM_ANALYSIS_MODEL }, { headers: { "Cache-Control": "no-store" } });
      }
      if (request.method !== "POST") return failure("METHOD_NOT_ALLOWED", 405);
      const accessDenied = clientAiAccessResponse(userId, 'platform');
      if (accessDenied) return accessDenied;
      const access = await deps.licenses.get(userId);
      if (access.status !== "active") return failure("LICENSE_REQUIRED", 403);
      if (!deps.configured()) return failure("NOT_CONFIGURED", 503);
      if (Number(request.headers.get("content-length")) > PLAN_MAX_BYTES + 64_000) return failure("FILE_TOO_LARGE", 413);
      const form = await request.formData().catch(() => null);
      if (!form) return failure("INVALID_INPUT", 400);
      if (form.get("confirmed") !== "true") return failure("CONFIRMATION_REQUIRED", 400);
      const requestId = form.get("requestId");
      const file = form.get("file");
      const page = Number(form.get("page") || 1);
      const name = String(form.get("name") || "Analyse Premium").trim().slice(0, 120);
      if (typeof requestId !== "string" || !/^[a-zA-Z0-9_-]{16,96}$/.test(requestId) || !Number.isInteger(page) || page < 1 || page > 500 || !name) return failure("INVALID_INPUT", 400);
      if (!(file instanceof File) || !file.size) return failure("MISSING_FILE", 400);
      if (file.size > PLAN_MAX_BYTES) return failure("FILE_TOO_LARGE", 413);
      const decision = deps.limiter.rateLimit({ userId, key: "premium-plan", limit: 3, window: 600_000, maxConcurrent: 1 });
      if (!decision.allowed) return failure("RATE_LIMITED", 429);
      release = decision.release;
      const held = await deps.licenses.reserve(userId, requestId);
      if (!held.ok) return failure(held.reason, held.reason === "LICENSE_REQUIRED" ? 403 : 409);
      reservation = { userId, requestId };
      if (deps.quota && !(await deps.quota(userId))) {
        await deps.licenses.settle(userId, requestId, false); reservation = undefined;
        return Response.json({ error: "Quota mensuel d’analyse atteint. Contactez votre administrateur.", code: "QUOTA_EXCEEDED" }, { status: 429 });
      }
      const plan = await deps.analyze({ userId, file, page });
      if (plan.walls.length < 3) throw new PlanAnalysisError("INVALID_RESULT", "Lecture géométrique insuffisante.");
      savedProjectId = await deps.save({ userId, name, plan, file, page });
      const view = await deps.licenses.settle(userId, requestId, true);
      return Response.json({ projectId: savedProjectId, remaining: view.remaining }, { status: 201 });
    } catch (error) {
      if (savedProjectId) {
        // A saved result is never rerun because quota finalisation failed.
        return Response.json({ projectId: savedProjectId, quotaPending: true }, { status: 201 });
      }
      if (reservation) {
        try { await deps.licenses.settle(reservation.userId, reservation.requestId, false); }
        catch { return failure("QUOTA_PENDING", 503); }
      }
      if (error instanceof EmailNotVerifiedError) return failure("EMAIL_NOT_VERIFIED", 403);
      if (error instanceof AuthError) return failure("UNAUTHENTICATED", 401);
      if (error instanceof PlanAnalysisError) return failure(error.code, ["MISSING_FILE", "UNSUPPORTED_TYPE", "FILE_TOO_LARGE", "INVALID_SIGNATURE"].includes(error.code) ? 400 : 502);
      return failure("UNAVAILABLE", 503);
    } finally { release?.(); }
  };
}
