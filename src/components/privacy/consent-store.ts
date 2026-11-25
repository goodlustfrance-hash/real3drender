"use client";

import { CONSENT_STORAGE_KEY, makeConsent, readConsent, type ConsentChoice } from "@/lib/privacy/consent";
import { CONSENT_POLICY } from "@/lib/privacy/tracking-config";

// When storage is disabled, retain the choice for this document; a new visit fails closed.
let memory: string | null = null;
let memoryOnly = false;
const CHANGE_EVENT = "real3d:cookie-consent";

function readRaw(): string | null {
  if (memoryOnly) return memory;
  try { return window.localStorage.getItem(CONSENT_STORAGE_KEY); }
  catch { return memory; }
}

export function consentSnapshot(): ConsentChoice | "unset" {
  return readConsent(readRaw(), CONSENT_POLICY)?.choice ?? "unset";
}

export function saveConsent(choice: ConsentChoice): void {
  memory = JSON.stringify(makeConsent(choice, CONSENT_POLICY));
  try {
    window.localStorage.setItem(CONSENT_STORAGE_KEY, memory);
    memoryOnly = false;
  } catch {
    memoryOnly = true;
    // A full store can still allow reads/removals. Never resurrect an old acceptance
    // on reload after the visitor has refused but saving the new choice failed.
    try { window.localStorage.removeItem(CONSENT_STORAGE_KEY); } catch { /* Storage disabled. */ }
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/** Recheck across tabs, restored pages and long-lived editor sessions, including expiry. */
export function subscribeConsent(notify: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  function refresh() {
    clearTimeout(timer);
    notify();
    const record = readConsent(readRaw(), CONSENT_POLICY);
    if (record) timer = setTimeout(refresh, Math.min(Math.max(record.expiresAt - Date.now(), 1), 2_147_483_647));
  }
  function storage(event: StorageEvent) {
    if (event.storageArea === window.localStorage && (event.key === CONSENT_STORAGE_KEY || event.key === null)) {
      memoryOnly = false;
      memory = null;
      refresh();
    }
  }
  window.addEventListener(CHANGE_EVENT, refresh);
  window.addEventListener("storage", storage);
  window.addEventListener("pageshow", refresh);
  document.addEventListener("visibilitychange", refresh);
  refresh();
  return () => {
    clearTimeout(timer);
    window.removeEventListener(CHANGE_EVENT, refresh);
    window.removeEventListener("storage", storage);
    window.removeEventListener("pageshow", refresh);
    document.removeEventListener("visibilitychange", refresh);
  };
}
