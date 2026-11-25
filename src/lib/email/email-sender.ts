// Abstraction d'envoi d'email (étape "LAUNCH READY") + implémentation réelle Resend (étape
// "FINAL BLOCKER — brancher Resend"). Un seul appel `fetch` vers l'API HTTP de Resend, aucune
// dépendance ajoutée (pas de SDK) : cohérent avec "sans ajouter une grosse dépendance si fetch
// suffit". Variables attendues dans .env (voir .env.example, jamais écrites dans .env réel par ce
// changement) :
//   EMAIL_PROVIDER=resend
//   RESEND_API_KEY=
//   EMAIL_FROM=
//   APP_URL=https://real3drender.com   (voir src/lib/auth/users.ts, resolveAppUrl — construit les
//                                        liens de vérification/reset ; retombe déjà sur ce domaine
//                                        par défaut si absent, jamais une autre origine)
// Tant que EMAIL_PROVIDER n'est pas "resend", ou que RESEND_API_KEY/EMAIL_FROM manquent, l'envoi
// échoue proprement (`ok: false`) — jamais un succès simulé (voir createNullEmailSender). Une
// réponse 2xx de Resend dont le corps n'a pas la forme attendue (`{ id: string }`) est elle aussi
// traitée comme un échec (`INVALID_RESPONSE`), jamais comme un succès présumé.
import { platformCapabilityOverride, resolvePlatformProviderKey } from "../ai-guard/provider-config-store.ts";

export type EmailTemplate = "verify-email" | "password-reset" | "contact-message" | "contact-confirmation" | "client-signup";

export interface SignupEmailPayload { firstName: string; lastName: string; company: string; phone: string; email: string; accountType: string; verified: boolean; }

// Contenu d'un message envoyé depuis /contact (étape "PASSE FONCTIONNELLE UX", page 14) — toujours
// injecté dans le HTML via escapeHtml() (voir renderEmail ci-dessous) : ne jamais accepter le HTML
// arbitraire d'un visiteur comme contenu exécutable de l'email envoyé à contact@real3drender.com.
export interface ContactEmailPayload { name: string; email: string; subject: string; message: string; }

export type EmailMessage =
  | {
      to: string;
      template: "verify-email" | "password-reset";
      /** Lien signé (contient le token) — n'est JAMAIS journalisé, y compris par l'implémentation
       *  ci-dessous : voir la règle "ne jamais logger le token / le lien complet". */
      actionUrl: string;
    }
  | { to: string; template: "contact-message" | "contact-confirmation"; contact: ContactEmailPayload }
  | { to: string; template: "client-signup"; signup: SignupEmailPayload };

export type EmailSendFailureReason =
  | "NO_PROVIDER_CONFIGURED"
  | "MISSING_CONFIG"
  | "RATE_LIMITED"
  | "PROVIDER_ERROR"
  | "INVALID_RESPONSE"
  | "TIMEOUT"
  | "NETWORK_ERROR";

export interface EmailSendResult {
  ok: boolean;
  reason?: EmailSendFailureReason;
}

export interface EmailSender {
  send(message: EmailMessage): Promise<EmailSendResult>;
}

// Aucun fournisseur configuré : journalise uniquement le TYPE d'email tenté (jamais le
// destinataire, jamais le lien/token) pour rester observable en opération, et renvoie
// systématiquement `ok: false` — ne jamais simuler un envoi réussi.
function createNullEmailSender(): EmailSender {
  return {
    async send(message) {
      console.warn(`[email] Aucun fournisseur configuré (EMAIL_PROVIDER absent) — email "${message.template}" non envoyé.`);
      return { ok: false, reason: "NO_PROVIDER_CONFIGURED" };
    },
  };
}

const BRAND = { bg: "#f4f1ec", card: "#ffffff", text: "#17191f", muted: "#6b6560", accent: "#a98a80" };

// Logo des emails (étape "REFONTE VISUELLE", point 14). URL ABSOLUE et codée en dur : un client de
// messagerie n'a aucune notion du domaine de l'application, et l'email peut être relu des mois plus
// tard — une URL relative ou dérivée d'APP_URL (qui peut valoir localhost en développement)
// afficherait une image cassée chez le destinataire.
// Le logo v3 est CARRÉ (1254 × 1254) : `width` seul est déclaré, `height:auto` complète — c'est la
// seule façon fiable de conserver le ratio dans un client mail, dont beaucoup ignorent le CSS
// moderne. La version TRANSPARENTE est utilisée : posée sur l'aplat sombre de l'en-tête, elle se
// fond dedans, et reste lisible chez les clients mail qui forcent un fond clair.
const EMAIL_LOGO_URL = "https://real3drender.com/brand/real3drender-logo-v3-transparent.png";

function emailShell(title: string, bodyHtml: string, footer = "Si vous n’êtes pas à l’origine de cette demande, ignorez simplement cet email."): string {
  return `<!doctype html><html><body style="margin:0;padding:32px 16px;background:${BRAND.bg};font-family:Helvetica,Arial,sans-serif;">
<table role="presentation" width="100%" style="max-width:480px;margin:0 auto;background:${BRAND.card};border-radius:12px;overflow:hidden;">
<tr><td style="padding:26px 32px;background:#17191f;text-align:center;">
<img src="${EMAIL_LOGO_URL}" alt="Real3DRender" width="128" style="display:block;width:128px;max-width:100%;height:auto;margin:0 auto;border:0;" />
</td></tr>
<tr><td style="padding:32px;">
<h1 style="margin:0 0 16px;font-size:22px;color:${BRAND.text};">${title}</h1>
${bodyHtml}
<p style="margin:32px 0 0;font-size:12px;color:${BRAND.muted};">${footer}</p>
</td></tr>
</table>
</body></html>`;
}

function actionButton(url: string, label: string): string {
  return `<a href="${url}" style="display:inline-block;margin-top:8px;padding:13px 24px;background:${BRAND.accent};color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:700;">${label}</a>`;
}

// Un message de contact vient d'un VISITEUR ANONYME, jamais d'un compte authentifié : name/email/
// subject/message ne doivent JAMAIS être injectés tels quels dans le HTML envoyé — voir "ne jamais
// accepter du HTML arbitraire comme contenu exécutable" (étape "PASSE FONCTIONNELLE UX", page 14).
function escapeHtml(input: string): string {
  return input.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function renderEmail(message: EmailMessage): { subject: string; html: string; text: string } {
  if ("signup" in message) {
    const s = message.signup;
    const rows = [["Nom", s.lastName], ["Prénom", s.firstName], ["Entreprise", s.company || "Non renseignée"], ["Email", s.email], ["Téléphone", s.phone || "Non renseigné"], ["Type de compte", s.accountType], ["Vérification email", s.verified ? "Vérifié par Google" : "En attente de confirmation"]];
    return {
      subject: "Nouveau client inscrit — Real3DRender",
      html: emailShell("Nouvelle inscription client", `<p>Un client vient de créer son compte.</p><dl>${rows.map(([label, value]) => `<dt><strong>${label}</strong></dt><dd style="margin:4px 0 16px">${escapeHtml(value)}</dd>`).join("")}</dl><p>Le type de compte décrit l’usage du client et ne lui accorde aucun droit administrateur.</p>`, "Notification destinée à l’équipe Real3DRender."),
      text: `Nouvelle inscription client\n\n${rows.map(([label, value]) => `${label} : ${value}`).join("\n")}\n\nNotification destinée à l’équipe Real3DRender.`,
    };
  }
  // Narrowing par présence de propriété ("contact" in message) plutôt que par littéral de
  // `template` seul : fiable quel que soit la façon dont TypeScript infère les deux variantes de
  // l'union EmailMessage (voir ContactEmailPayload ci-dessus).
  if ("contact" in message) {
    const { name, email, subject, message: body } = message.contact;
    if (message.template === "contact-message") {
      return {
        subject: `[Contact] ${subject} — ${name}`,
        html: emailShell("Nouveau message de contact", `<p style="margin:0 0 4px;font-size:14px;color:${BRAND.text};"><strong>${escapeHtml(name)}</strong> — ${escapeHtml(email)}</p><p style="margin:0 0 20px;font-size:12px;color:${BRAND.muted};">Sujet : ${escapeHtml(subject)}</p><p style="margin:0;font-size:14px;line-height:1.6;color:${BRAND.text};white-space:pre-wrap;">${escapeHtml(body)}</p>`),
        text: `Nouveau message de contact\nDe : ${name} <${email}>\nSujet : ${subject}\n\n${body}`,
      };
    }
    return {
      subject: "Nous avons bien reçu votre message — Real3DRender",
      html: emailShell("Message bien reçu", `<p style="margin:0 0 14px;font-size:14px;color:${BRAND.text};">Bonjour ${escapeHtml(name)},</p><p style="margin:0;font-size:14px;line-height:1.6;color:${BRAND.text};">Nous avons bien reçu votre message (sujet : ${escapeHtml(subject)}) et reviendrons vers vous rapidement.</p>`),
      text: `Bonjour ${name},\n\nNous avons bien reçu votre message (sujet : ${subject}) et reviendrons vers vous rapidement.\n\nReal3DRender`,
    };
  }
  if (message.template === "verify-email") {
    return {
      subject: "Confirmez votre adresse email — Real3DRender",
      html: emailShell("Confirmez votre adresse email", `<p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:${BRAND.text};">Cliquez sur le lien ci-dessous pour confirmer votre adresse et activer toutes les fonctionnalités de votre compte Real3DRender.</p>${actionButton(message.actionUrl, "Confirmer mon email")}<p style="margin:20px 0 0;font-size:12px;color:${BRAND.muted};">Ce lien expire dans 24 heures.</p>`),
      text: `Confirmez votre adresse email Real3DRender en ouvrant ce lien (valable 24 heures) :\n${message.actionUrl}\n\nSi vous n'êtes pas à l'origine de cette demande, ignorez cet email.`,
    };
  }
  return {
    subject: "Réinitialisez votre mot de passe — Real3DRender",
    html: emailShell("Réinitialisez votre mot de passe", `<p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:${BRAND.text};">Une réinitialisation de mot de passe a été demandée pour ce compte. Cliquez sur le lien ci-dessous pour choisir un nouveau mot de passe.</p>${actionButton(message.actionUrl, "Réinitialiser mon mot de passe")}<p style="margin:20px 0 0;font-size:12px;color:${BRAND.muted};">Ce lien expire dans 1 heure.</p>`),
    text: `Réinitialisez votre mot de passe Real3DRender en ouvrant ce lien (valable 1 heure) :\n${message.actionUrl}\n\nSi vous n'êtes pas à l'origine de cette demande, ignorez cet email.`,
  };
}

const RESEND_TIMEOUT_MS = 10_000;

// `fetchImpl` injectable (défaut : `fetch` global) uniquement pour permettre aux tests de
// remplacer le réseau par un faux — AUCUN test n'effectue de véritable appel HTTP (voir
// tests/email-sender.test.ts).
function createResendEmailSender(env: Record<string, string | undefined>, fetchImpl: typeof fetch): EmailSender {
  return {
    async send(message) {
      const apiKey = env.RESEND_API_KEY;
      const from = env.EMAIL_FROM;
      if (!apiKey || !from) {
        console.warn(`[email] EMAIL_PROVIDER=resend mais RESEND_API_KEY/EMAIL_FROM manquant — email "${message.template}" non envoyé.`);
        return { ok: false, reason: "MISSING_CONFIG" };
      }
      const { subject, html, text } = renderEmail(message);
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), RESEND_TIMEOUT_MS);
      try {
        const response = await fetchImpl("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({ from, to: message.to, subject, html, text }),
          signal: controller.signal,
        });
        if (response.ok) {
          // Une réponse 2xx dont le corps n'est pas la forme attendue par Resend (`{ id: string }`)
          // n'est jamais traitée comme un succès silencieux — voir "gestion obligatoire : réponse
          // Resend invalide". Le corps n'est jamais journalisé (peut échoïr le contenu envoyé).
          let body: unknown;
          try { body = await response.json(); }
          catch {
            console.warn(`[email] Resend : réponse 2xx illisible (JSON invalide) pour un email "${message.template}".`);
            return { ok: false, reason: "INVALID_RESPONSE" };
          }
          const hasId = typeof body === "object" && body !== null && typeof (body as Record<string, unknown>).id === "string";
          if (!hasId) {
            console.warn(`[email] Resend : réponse 2xx de forme inattendue pour un email "${message.template}".`);
            return { ok: false, reason: "INVALID_RESPONSE" };
          }
          return { ok: true };
        }
        if (response.status === 429) {
          console.warn(`[email] Resend : limite de débit atteinte (429) pour un email "${message.template}".`);
          return { ok: false, reason: "RATE_LIMITED" };
        }
        // Statut/erreur uniquement — jamais le corps de la réponse (pourrait échoïr `to`/le contenu).
        console.warn(`[email] Resend a refusé l'envoi d'un email "${message.template}" (statut ${response.status}).`);
        return { ok: false, reason: "PROVIDER_ERROR" };
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") {
          console.warn(`[email] Délai dépassé (${RESEND_TIMEOUT_MS}ms) lors de l'envoi d'un email "${message.template}" via Resend.`);
          return { ok: false, reason: "TIMEOUT" };
        }
        console.warn(`[email] Échec réseau lors de l'envoi d'un email "${message.template}" via Resend.`);
        return { ok: false, reason: "NETWORK_ERROR" };
      } finally {
        clearTimeout(timeoutId);
      }
    },
  };
}

export function platformEmailEnvironment(env: Record<string, string | undefined>, enabled: boolean, key: { provider: string; apiKey: string } | null): Record<string, string | undefined> {
  if (!enabled) return { ...env, EMAIL_PROVIDER: "" };
  return key ? { ...env, EMAIL_PROVIDER: key.provider, RESEND_API_KEY: key.provider === "resend" ? key.apiKey : undefined } : env;
}
function configuredEmailEnvironment(env: Record<string, string | undefined>) {
  // Transactional mail belongs to the platform, never to a client's personal API key.
  return env === process.env ? platformEmailEnvironment(env, platformCapabilityOverride("email").enabled, resolvePlatformProviderKey("email")) : env;
}
export function createEmailSender(env: Record<string, string | undefined> = process.env, fetchImpl: typeof fetch = fetch): EmailSender {
  env = configuredEmailEnvironment(env);
  if (env.EMAIL_PROVIDER === "resend") return createResendEmailSender(env, fetchImpl);
  return createNullEmailSender();
}

// Utilisée UNIQUEMENT pour afficher/masquer honnêtement le disclaimer statique de
// /mot-de-passe-oublie (voir CLAUDE.md : jamais présenter une fonctionnalité comme indisponible
// alors qu'elle l'est réellement, ni l'inverse) — ne déclenche jamais d'appel réseau.
export function isEmailProviderConfigured(env: Record<string, string | undefined> = process.env): boolean {
  env = configuredEmailEnvironment(env);
  return env.EMAIL_PROVIDER === "resend" && Boolean(env.RESEND_API_KEY) && Boolean(env.EMAIL_FROM);
}

// Resolve on each send so changes made in administration apply without restarting the server.
export const emailSender: EmailSender = { send: message => createEmailSender().send(message) };
