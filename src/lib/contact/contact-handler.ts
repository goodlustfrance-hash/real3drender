// Logique de la route POST /api/contact (étape "PASSE FONCTIONNELLE UX", page 14) — aucune
// dépendance next/headers, testable en Node nu (même principe que les autres *-handler.ts).
// Formulaire PUBLIC (aucune session requise) : le rate limit se fait par IP, pas par userId — voir
// clientIp() ci-dessous.
import type { EmailSender } from "../email/email-sender.ts";
import type { RateLimitDecision, RateLimitParams } from "../ai-guard/rate-limiter.ts";

export type ContactSubject = "general" | "support" | "account" | "seller" | "professional" | "partnership";

export const CONTACT_SUBJECT_LABELS: Record<ContactSubject, string> = {
  general: "Question générale",
  support: "Support technique",
  account: "Compte / accès",
  seller: "Vendeur / marque",
  professional: "Architecte / professionnel",
  partnership: "Partenariat",
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_NAME_LENGTH = 120;
const MIN_MESSAGE_LENGTH = 10;
const MAX_MESSAGE_LENGTH = 4000;

// Anti-abus volontairement prudent pour un formulaire public non authentifié : 5 messages par
// heure et par IP, largement suffisant pour un usage légitime, sans ouvrir la porte à un envoi de
// masse via /api/contact vers contact@real3drender.com.
export const CONTACT_RATE_LIMIT = 5;
export const CONTACT_RATE_WINDOW_MS = 60 * 60 * 1000;

export interface ContactRouteDependencies {
  rateLimit: (params: RateLimitParams) => RateLimitDecision;
  sender: EmailSender;
  /** Adresse de destination réelle (contact@real3drender.com) — injectée plutôt que codée en dur
   *  dans la logique, pour rester testable sans dépendre d'une constante globale. */
  contactAddress: string;
}

// Derrière le reverse proxy (Nginx, non modifiable ici) : x-forwarded-for est la seule source
// disponible pour l'IP réelle du visiteur. À défaut d'en-tête, une clé générique partagée évite une
// exception — au prix, rare, d'un rate limit partagé entre visiteurs sans cet en-tête.
function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  return forwarded?.split(",")[0]?.trim() || "unknown";
}

export function createContactHandler(deps: ContactRouteDependencies): (request: Request) => Promise<Response> {
  return async function POST(request: Request) {
    const decision = deps.rateLimit({ userId: clientIp(request), key: "contact-form", limit: CONTACT_RATE_LIMIT, window: CONTACT_RATE_WINDOW_MS });
    if (!decision.allowed) return Response.json({ error: "Trop de messages envoyés récemment. Réessayez plus tard.", code: "RATE_LIMITED" }, { status: 429 });

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    const email = typeof body?.email === "string" ? body.email.trim() : "";
    const subjectKey = typeof body?.subject === "string" ? body.subject : "";
    const subject = (Object.keys(CONTACT_SUBJECT_LABELS) as ContactSubject[]).includes(subjectKey as ContactSubject) ? (subjectKey as ContactSubject) : null;
    const message = typeof body?.message === "string" ? body.message.trim() : "";
    // Honeypot : champ masqué en CSS côté formulaire, jamais rempli par un humain — un bot qui
    // remplit tous les champs le déclenche. Réponse IDENTIQUE à un succès réel (anti-énumération de
    // la détection, même principe que le reset password) : aucun email n'est réellement envoyé.
    const honeypot = typeof body?.website === "string" ? body.website.trim() : "";

    if (!name || name.length > MAX_NAME_LENGTH) return Response.json({ error: "Nom invalide.", code: "INVALID_NAME" }, { status: 400 });
    if (!EMAIL_PATTERN.test(email)) return Response.json({ error: "Adresse email invalide.", code: "INVALID_EMAIL" }, { status: 400 });
    if (!subject) return Response.json({ error: "Sujet invalide.", code: "INVALID_SUBJECT" }, { status: 400 });
    if (message.length < MIN_MESSAGE_LENGTH || message.length > MAX_MESSAGE_LENGTH) return Response.json({ error: "Message invalide (entre 10 et 4000 caractères).", code: "INVALID_MESSAGE" }, { status: 400 });

    if (honeypot) return Response.json({ sent: true });

    const contact = { name, email, subject: CONTACT_SUBJECT_LABELS[subject], message };
    const result = await deps.sender.send({ to: deps.contactAddress, template: "contact-message", contact });
    if (!result.ok) return Response.json({ error: "L'envoi du message a échoué. Réessayez plus tard ou écrivez-nous directement à contact@real3drender.com.", code: "SEND_FAILED" }, { status: 502 });

    // Confirmation à l'expéditeur : un BONUS, jamais bloquant — son échec ne doit jamais faire
    // croire que le message principal (déjà envoyé avec succès ci-dessus) n'est pas parti.
    await deps.sender.send({ to: email, template: "contact-confirmation", contact }).catch(() => undefined);

    return Response.json({ sent: true });
  };
}
