"use client";

import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { useTranslations } from "@/components/i18n/LanguageProvider";
import type { ConsentChoice } from "@/lib/privacy/consent";
import { OPTIONAL_TRACKING } from "@/lib/privacy/tracking-config";
import { consentSnapshot, saveConsent, subscribeConsent } from "./consent-store";
import styles from "./CookieConsent.module.css";

type ConsentState = ConsentChoice | "unset" | "loading";
const ConsentContext = createContext<ConsentState>("unset");
const serverSnapshot = (): ConsentState => "loading";
export function useCookieConsent() { return useContext(ConsentContext); }

/** Delete only declared optional trackers' storage, never the login or language cookies. */
function clearTrackingStorage() {
  const prefixes = OPTIONAL_TRACKING.flatMap(script => [...(script.cookiePrefixes ?? [])]);
  const domains = location.hostname.split(".").map((_, i, parts) => parts.slice(i).join("."));
  const paths = ["/", ...location.pathname.split("/").slice(1).map((_, i, parts) => `/${parts.slice(0, i + 1).join("/")}`)];
  for (const cookie of document.cookie.split(";")) {
    const name = cookie.split("=")[0].trim();
    if (!name || !prefixes.some(prefix => prefix.length > 0 && name.startsWith(prefix))) continue;
    for (const path of paths) {
      document.cookie = `${name}=; Max-Age=0; Path=${path}; SameSite=Lax`;
      for (const domain of domains) document.cookie = `${name}=; Max-Age=0; Path=${path}; Domain=${domain}; SameSite=Lax`;
    }
  }
  for (const script of OPTIONAL_TRACKING) for (const key of script.storageKeys ?? []) {
    try { localStorage.removeItem(key); sessionStorage.removeItem(key); } catch { /* Storage may be disabled. */ }
  }
}

export function CookieConsentProvider({ children }: { children: ReactNode }) {
  const ui = useTranslations();
  const consent = useSyncExternalStore<ConsentState>(subscribeConsent, consentSnapshot, serverSnapshot);
  const [reviewing, setReviewing] = useState(false);
  const previous = useRef<ConsentState>("loading");
  const heading = useRef<HTMLHeadingElement>(null);
  const manage = useRef<HTMLButtonElement>(null);
  const open = consent === "unset" || reviewing;

  useEffect(() => {
    const hadConsent = previous.current === "accepted";
    previous.current = consent;
    if (consent !== "loading" && consent !== "accepted") clearTrackingStorage();
    if (hadConsent && consent !== "accepted" && OPTIONAL_TRACKING.length) {
      // Removing a script tag cannot stop an already executed SDK. A fresh document can.
      // Also covers withdrawal in another tab, expiry, and browser back/forward restoration.
      window.location.reload();
    }
  }, [consent]);

  function choose(choice: ConsentChoice) {
    saveConsent(choice);
    setReviewing(false);
    requestAnimationFrame(() => manage.current?.focus({ preventScroll: true }));
  }

  return <ConsentContext.Provider value={consent}>
    {children}
    {open && <section id="cookie-consent" className={styles.banner} role="region" aria-labelledby="cookie-consent-title" aria-describedby="cookie-consent-description">
      <div className={styles.copy}>
        <span className={styles.eyebrow}>{ui("VOTRE CONFIDENTIALITÉ")}</span>
        <h2 id="cookie-consent-title" ref={heading} tabIndex={-1}>{ui("Vos cookies, votre choix.")}</h2>
        <p id="cookie-consent-description">{ui("Les cookies nécessaires assurent la connexion, la sécurité et votre langue. Les outils de mesure d’audience optionnels restent bloqués tant que vous ne les acceptez pas.")}</p>
        <p className={styles.detail}>{ui("Accepter ou refuser ne change pas votre accès au site. Votre choix est conservé six mois et peut être modifié à tout moment.")}</p>
        {!!OPTIONAL_TRACKING.length && <p className={styles.detail}>{ui("Outils concernés : ")}{OPTIONAL_TRACKING.map(script => `${script.provider} — ${ui(script.purpose)}`).join(" · ")}</p>}
        {!OPTIONAL_TRACKING.length && <p className={styles.detail}>{ui("Aucun outil de mesure d’audience n’est actuellement configuré.")}</p>}
        <Link href="/politique-confidentialite#cookies" className={styles.policy}>{ui("En savoir plus sur les cookies")}</Link>
      </div>
      <div className={styles.actions}>
        <button type="button" onClick={() => choose("accepted")}>{ui("Accepter tout")}</button>
        <button type="button" onClick={() => choose("rejected")}>{ui("Refuser tout")}</button>
      </div>
    </section>}
    {!open && consent !== "loading" && <button ref={manage} type="button" className={styles.manage} aria-controls="cookie-consent" aria-expanded={false} onClick={() => {
      setReviewing(true);
      requestAnimationFrame(() => heading.current?.focus({ preventScroll: true }));
    }}>{ui("Gérer mes cookies")}</button>}
  </ConsentContext.Provider>;
}
