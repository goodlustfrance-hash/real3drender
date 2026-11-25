// Routes des crédits (ticket « CRÉDITS + ESTIMATION DU COÛT IA ») — même principe que les autres
// handlers : aucune dépendance next/headers, testable en Node nu, les route.ts n'assemblent que les
// implémentations réelles.
import { AuthError, ForbiddenError } from "../auth/errors.ts";
import type { AuthenticatedUser } from "../auth/users.ts";
import type { CreditStore } from "./credit-store.ts";
import type { CreditSnapshot, CreditSelection } from "./credit-service.ts";
import { parseAiKeySelection, isRenderSelectionError } from "../render/render-key-selection.ts";

export interface AccountCreditsDependencies {
  requireUser: () => Promise<AuthenticatedUser>;
  snapshot: (userId: string, selection?: CreditSelection) => Promise<CreditSnapshot>;
}

/** GET /api/account/credits : solde, historique, et pour chaque capacité le coût estimé, le modèle
 *  réellement utilisé, la présence d'une clé personnelle et le quota anti-abus. C'est la seule
 *  source des montants affichés avant un clic — l'interface n'en calcule aucun. */
export function createAccountCreditsHandler(deps: AccountCreditsDependencies) {
  return async function GET(request: Request): Promise<Response> {
    try {
      const user = await deps.requireUser();
      const params = request ? new URL(request.url).searchParams : null;
      let selection: CreditSelection | undefined;
      if (params?.has("capability")) {
        const capability = params.get("capability");
        if (capability !== "image-render" && capability !== "photo-redesign" && capability !== "video") return Response.json({ error: "Cette estimation ne prend pas en charge ce choix IA.", code: "CREDIT_SELECTION_INVALID" }, { status: 400 });
        const parsed = parseAiKeySelection({ provider: params.get("provider"), model: params.get("model"), source: params.get("source") }, capability === "video" ? "video-generation" : capability, "CREDIT_SELECTION");
        if (isRenderSelectionError(parsed)) return Response.json({ error: parsed.message, code: parsed.code }, { status: 400 });
        selection = { ...parsed, capability };
      }
      return Response.json(await deps.snapshot(user.userId, selection));
    } catch (error) {
      if (error instanceof AuthError) return Response.json({ error: "Authentification requise.", code: "UNAUTHENTICATED" }, { status: 401 });
      return Response.json({ error: "Impossible de lire vos crédits.", code: "CREDITS_READ_FAILED" }, { status: 500 });
    }
  };
}

export interface AdminCreditsDependencies {
  requireAdmin: () => Promise<AuthenticatedUser>;
  credits: Pick<CreditStore, "get" | "grant" | "adjust" | "listUserIds">;
  /** Adresse d'un compte, pour que l'écran d'administration montre des personnes et non des UUID. */
  emailFor: (userId: string) => Promise<string | null>;
}

export const MAX_CREDIT_NOTE_LENGTH = 160;
/** Plafond d'un mouvement UNIQUE, pas d'un solde : il empêche une faute de frappe d'attribuer un
 *  million de crédits d'un coup, sans interdire d'en attribuer beaucoup en plusieurs fois. */
export const MAX_CREDIT_MOVEMENT = 100_000;

function unauthorized(error: unknown): Response | null {
  if (error instanceof ForbiddenError) return Response.json({ error: "Réservé aux administrateurs.", code: "FORBIDDEN" }, { status: 403 });
  if (error instanceof AuthError) return Response.json({ error: "Authentification requise.", code: "UNAUTHENTICATED" }, { status: 401 });
  return null;
}

/** GET /api/admin/credits : le ledger, vu par le Super Admin. `?userId=` détaille un compte ;
 *  sans paramètre, la liste des comptes qui ont un solde ou un historique. */
export function createAdminCreditsListHandler(deps: AdminCreditsDependencies) {
  return async function GET(request: Request): Promise<Response> {
    try {
      await deps.requireAdmin();
      const userId = new URL(request.url).searchParams.get("userId");
      if (userId) {
        const account = await deps.credits.get(userId);
        return Response.json({ userId, email: await deps.emailFor(userId), balance: account.balance, held: account.held, entries: account.entries });
      }
      const ids = await deps.credits.listUserIds();
      const accounts = await Promise.all(ids.map(async (id) => {
        const account = await deps.credits.get(id);
        return { userId: id, email: await deps.emailFor(id), balance: account.balance, held: account.held, entries: account.entries.length };
      }));
      return Response.json({ accounts: accounts.sort((a, b) => b.balance - a.balance) });
    } catch (error) {
      return unauthorized(error) ?? Response.json({ error: "Lecture impossible.", code: "ADMIN_CREDITS_LIST_FAILED" }, { status: 500 });
    }
  };
}

interface AdminCreditsBody { userId?: unknown; credits?: unknown; note?: unknown }

/** POST /api/admin/credits : attribuer (positif) ou retirer (négatif) des crédits. Le mouvement est
 *  toujours inscrit dans l'historique du compte avec l'identifiant de l'administrateur qui l'a
 *  effectué — un solde ne bouge jamais sans trace. */
export function createAdminCreditsSetHandler(deps: AdminCreditsDependencies) {
  return async function POST(request: Request): Promise<Response> {
    try {
      const admin = await deps.requireAdmin();
      const body = (await request.json().catch(() => null)) as AdminCreditsBody | null;
      const userId = typeof body?.userId === "string" ? body.userId.trim() : "";
      const credits = typeof body?.credits === "number" && Number.isFinite(body.credits) ? Math.round(body.credits) : NaN;
      if (!userId || Number.isNaN(credits) || credits === 0) return Response.json({ error: "Indiquez un compte et un nombre de crédits non nul.", code: "ADMIN_CREDITS_INVALID" }, { status: 400 });
      if (Math.abs(credits) > MAX_CREDIT_MOVEMENT) return Response.json({ error: `Un mouvement ne peut pas dépasser ${MAX_CREDIT_MOVEMENT} crédits.`, code: "ADMIN_CREDITS_INVALID" }, { status: 400 });
      if (!(await deps.emailFor(userId))) return Response.json({ error: "Compte introuvable.", code: "ADMIN_CREDITS_USER_NOT_FOUND" }, { status: 404 });
      const note = typeof body?.note === "string" && body.note.trim().length > 0 ? body.note.trim().slice(0, MAX_CREDIT_NOTE_LENGTH) : undefined;
      const account = credits > 0
        ? await deps.credits.grant(userId, credits, { actor: admin.userId, ...(note ? { note } : {}) })
        : await deps.credits.adjust(userId, credits, { actor: admin.userId, ...(note ? { note } : {}) });
      return Response.json({ ok: true, balance: account.balance });
    } catch (error) {
      return unauthorized(error) ?? Response.json({ error: "Mouvement impossible.", code: "ADMIN_CREDITS_SET_FAILED" }, { status: 500 });
    }
  };
}
