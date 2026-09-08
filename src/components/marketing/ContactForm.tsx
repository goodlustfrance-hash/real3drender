"use client";
import { useState } from "react";

const SUBJECTS: Array<[string, string]> = [
  ["general", "Question générale"],
  ["support", "Support technique"],
  ["account", "Compte / accès"],
  ["seller", "Vendeur / marque"],
  ["professional", "Architecte / professionnel"],
  ["partnership", "Partenariat"],
];

const ERROR_MESSAGES: Record<string, string> = {
  INVALID_NAME: "Merci d'indiquer votre nom.",
  INVALID_EMAIL: "Adresse email invalide.",
  INVALID_SUBJECT: "Merci de choisir un sujet.",
  INVALID_MESSAGE: "Votre message doit contenir entre 10 et 4000 caractères.",
  RATE_LIMITED: "Trop de messages envoyés récemment. Réessayez plus tard.",
  SEND_FAILED: "L'envoi a échoué. Réessayez plus tard ou écrivez-nous directement à contact@real3drender.com.",
};

// Formulaire réellement fonctionnel (étape "PASSE FONCTIONNELLE UX", page 14) : POST /api/contact,
// dont la logique (validation, anti-spam, rate limit, envoi Resend) vit dans contact-handler.ts.
// `website` : champ honeypot, masqué visuellement (voir .contact-honeypot, globals.css) et exclu de
// la navigation au clavier (tabIndex=-1, aria-hidden) — un humain ne le remplit jamais, un bot
// générique qui remplit tous les champs le déclenche.
export function ContactForm() {
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [errorCode, setErrorCode] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    if (String(data.get("website") ?? "").trim()) { setStatus("sent"); return; }

    setStatus("sending");
    setErrorCode(null);
    try {
      const response = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: data.get("name"), email: data.get("email"), subject: data.get("subject"), message: data.get("message") }),
      });
      const body = (await response.json().catch(() => ({}))) as { sent?: boolean; code?: string };
      if (response.ok && body.sent) { setStatus("sent"); form.reset(); }
      else { setStatus("error"); setErrorCode(body.code ?? null); }
    } catch {
      setStatus("error");
      setErrorCode(null);
    }
  }

  if (status === "sent") {
    return (
      <div className="contact-sent">
        <p className="auth-success">Votre message a bien été envoyé. Nous reviendrons vers vous rapidement.</p>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="contact-form">
      {status === "error" && <p className="upload-error" role="alert">{ERROR_MESSAGES[errorCode ?? ""] ?? "Une erreur est survenue. Réessayez plus tard."}</p>}
      <div className="field"><label htmlFor="contact-name">NOM</label><input id="contact-name" name="name" type="text" required maxLength={120} placeholder="Votre nom" /></div>
      <div className="field"><label htmlFor="contact-email">EMAIL</label><input id="contact-email" name="email" type="email" required placeholder="vous@entreprise.fr" /></div>
      <div className="field"><label htmlFor="contact-subject">SUJET</label>
        <select id="contact-subject" name="subject" required defaultValue="">
          <option value="" disabled>Choisissez un sujet</option>
          {SUBJECTS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>
      <div className="field"><label htmlFor="contact-message">MESSAGE</label><textarea id="contact-message" name="message" required minLength={10} maxLength={4000} rows={6} placeholder="Votre message" /></div>
      <div className="contact-honeypot" aria-hidden="true"><label htmlFor="contact-website">Site web</label><input id="contact-website" name="website" type="text" tabIndex={-1} autoComplete="off" /></div>
      <button type="submit" className="button button-primary" disabled={status === "sending"}>{status === "sending" ? "Envoi..." : "Envoyer le message ↗"}</button>
    </form>
  );
}
