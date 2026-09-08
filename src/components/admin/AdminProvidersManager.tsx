"use client";
import { useState } from "react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import type { ProviderCapability, ProviderConfigStatus, ProviderConfigStatusEntry, ProviderAuditEntry } from "@/lib/ai-guard/provider-config-store";

type StatusWithProviders = ProviderConfigStatus & { providers?: Array<{ id: string; name: string }> };

const CAPABILITY_LABELS: Record<ProviderCapability, string> = { "plan-analysis": "Analyse de plan", "image-render": "Rendu photoréaliste", "photo-redesign": "Photo Studio (redesign)", "design-suggestion": "Imagine", "video-generation": "Vidéo (Video Studio)", email: "Envoi d'emails" };
// La liste des fournisseurs vient désormais de la route (providersForCapability, catalogue réel) et
// n'est plus recopiée ici : la copie locale était figée sur OpenRouter et masquait les trois
// fournisseurs directs (Google, Replicate, fal.ai) réellement supportés pour le rendu d'image.
const FALLBACK_PROVIDERS: Array<{ id: string; name: string }> = [{ id: "openrouter", name: "OpenRouter" }];

const AUDIT_ACTION_LABEL: Record<string, string> = { set: "a configuré", clear: "a supprimé" };
const DATE_FORMATTER = new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

type TestResult = { ok: boolean; message: string } | null;

/** Le journal couvre désormais aussi les réglages plateforme non secrets (scope "settings", ticket
 *  « SUPER ADMIN CONFIGURATION ÉDITABLE »), qui ne portent pas de capacité de fournisseur. */
function describeAuditEntry(entry: ProviderAuditEntry): string {
  if (entry.scope === "settings") return `a modifié la configuration plateforme${entry.detail ? ` — ${entry.detail}` : ""}`;
  const capability = entry.capability ? CAPABILITY_LABELS[entry.capability] : "une capacité inconnue";
  return `${AUDIT_ACTION_LABEL[entry.action] ?? entry.action} la clé ${entry.scope === "platform" ? "plateforme" : "personnelle"} de ${capability}${entry.provider ? ` (${entry.provider})` : ""}`;
}

function ScopeRow({ capability, scope, entry, providers, onSaved }: { capability: ProviderCapability; scope: "platform" | "personal"; entry: ProviderConfigStatusEntry; providers: Array<{ id: string; name: string }>; onSaved: () => void }) {
  const [provider, setProvider] = useState(entry.provider ?? providers[0]?.id ?? "openrouter");
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [testResult, setTestResult] = useState<TestResult>(null);

  async function save() {
    if (!apiKey.trim()) { setError("Renseignez une clé API."); return; }
    setBusy(true); setError(""); setTestResult(null);
    try {
      const response = await fetch(`/api/admin/providers/${capability}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ scope, provider, apiKey }) });
      if (!response.ok) { setError("Impossible d'enregistrer cette clé."); return; }
      setApiKey("");
      onSaved();
    } catch {
      setError("Impossible d'enregistrer cette clé.");
    } finally {
      setBusy(false);
    }
  }

  async function clear() {
    setBusy(true); setError(""); setTestResult(null);
    try {
      const response = await fetch(`/api/admin/providers/${capability}?scope=${scope}`, { method: "DELETE" });
      if (!response.ok) { setError("Impossible de supprimer cette clé."); return; }
      onSaved();
    } catch {
      setError("Impossible de supprimer cette clé.");
    } finally {
      setBusy(false);
    }
  }

  async function test() {
    if (!apiKey.trim()) { setError("Renseignez une clé API à tester."); return; }
    setBusy(true); setError(""); setTestResult(null);
    try {
      const response = await fetch("/api/admin/providers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ provider, apiKey }) });
      const payload = await response.json().catch(() => ({})) as TestResult;
      setTestResult(payload ?? { ok: false, message: "Test impossible." });
    } catch {
      setTestResult({ ok: false, message: "Test impossible." });
    } finally {
      setBusy(false);
    }
  }

  return <div className="provider-scope-row">
    <div className="provider-scope-head">
      <span className="provider-scope-label">{scope === "platform" ? "Clé plateforme" : "Ma clé personnelle"}</span>
      {entry.configured ? <span className="provider-status is-configured">Configurée · {entry.provider} · {entry.maskedKey}{entry.updatedAt ? ` · ${DATE_FORMATTER.format(new Date(entry.updatedAt))}` : ""}</span> : <span className="provider-status">Non configurée</span>}
    </div>
    <div className="provider-scope-form">
      <select value={provider} onChange={(event) => setProvider(event.target.value)} disabled={busy}>
        {providers.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
      </select>
      <input type="password" placeholder="Nouvelle clé API…" value={apiKey} onChange={(event) => setApiKey(event.target.value)} disabled={busy} autoComplete="off" />
      <Button type="button" variant="secondary" onClick={test} disabled={busy}>Tester</Button>
      <Button type="button" onClick={save} disabled={busy}>Enregistrer</Button>
      {entry.configured && <Button type="button" variant="quiet" onClick={clear} disabled={busy}>Supprimer</Button>}
    </div>
    {testResult && <p className={testResult.ok ? "provider-test-ok" : "upload-error"}>{testResult.message}</p>}
    {error && <p className="upload-error">{error}</p>}
  </div>;
}

/** Console de configuration des fournisseurs IA (étape "PASSE PRODUIT MAJEURE", point 1A/1B) —
 *  résolution réelle : clé personnelle de l'admin courant > clé plateforme > .env (voir
 *  provider-config-store.ts, resolveProviderKey). Aucune clé n'est jamais relue en clair : chaque
 *  champ repart toujours vide, seul un masque (4 derniers caractères) indique qu'une clé existe déjà. */
export function AdminProvidersManager({ initialStatuses, initialAudit }: { initialStatuses: StatusWithProviders[]; initialAudit: ProviderAuditEntry[]; currentUserId: string }) {
  const [statuses, setStatuses] = useState(initialStatuses);
  const [audit, setAudit] = useState(initialAudit);

  async function refresh() {
    const response = await fetch("/api/admin/providers");
    if (!response.ok) return;
    const payload = await response.json() as { statuses: StatusWithProviders[]; audit: ProviderAuditEntry[] };
    setStatuses(payload.statuses);
    setAudit(payload.audit);
  }

  return <>
    <div className="settings-list">
      {statuses.map((status) => <Card className="provider-card" key={status.capability}>
        <h3>{CAPABILITY_LABELS[status.capability]}</h3>
        <ScopeRow capability={status.capability} scope="platform" entry={status.platform} providers={status.providers ?? FALLBACK_PROVIDERS} onSaved={refresh} />
        <ScopeRow capability={status.capability} scope="personal" entry={status.personal} providers={status.providers ?? FALLBACK_PROVIDERS} onSaved={refresh} />
      </Card>)}
    </div>
    {audit.length > 0 && <div style={{ marginTop: 30 }}>
      <p className="eyebrow">Historique des modifications</p>
      <ul className="provider-audit-list">
        {audit.map((entry) => <li key={entry.id}>{DATE_FORMATTER.format(new Date(entry.at))} · {entry.actor} {describeAuditEntry(entry)}</li>)}
      </ul>
    </div>}
    <p className="page-description" style={{ marginTop: 24, maxWidth: 680 }}>Une clé API n&apos;est jamais affichée en clair après son enregistrement, ni exposée côté navigateur lors des appels réels — seul le serveur la déchiffre au moment d&apos;appeler le fournisseur. La suppression d&apos;une clé fait retomber la capacité concernée sur la configuration suivante dans l&apos;ordre de priorité (clé personnelle → clé plateforme → variables d&apos;environnement du serveur).</p>
  </>;
}
