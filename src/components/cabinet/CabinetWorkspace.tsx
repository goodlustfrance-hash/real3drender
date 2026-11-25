"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useState } from "react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { OperationProgress } from "@/components/ui/OperationProgress";
import { PIPELINE_STEPS } from "@/lib/ui/operation-progress";
import { CABINET_LIMITS, type CabinetIdentity } from "@/lib/cabinet/cabinet-identity";
import type { DatVersionRecord } from "@/lib/dat/dat-store";

// Rubrique « Cabinet d'architecture » (ticket « COUPES / FAÇADES + DAT PDF », point 5 et section
// identité). Deux choses, et rien d'autre : l'identité qui SERA reprise dans les documents produits,
// et la production du DAT lui-même, projet par projet, avec son historique de versions.

export interface CabinetProjectSummary { id: string; name: string; updatedAt: string; hasPlan: boolean }

interface Props {
  initialIdentity: CabinetIdentity;
  projects: CabinetProjectSummary[];
  initialVersions: DatVersionRecord[];
}

const FIELDS: Array<{ key: keyof CabinetIdentity; label: string; placeholder: string; max: number; multiline?: boolean }> = [
  { key: "name", label: "Nom du cabinet", placeholder: "Atelier Aurore Architecture", max: CABINET_LIMITS.name },
  { key: "address", label: "Adresse", placeholder: "12 rue des Ateliers, 69003 Lyon", max: CABINET_LIMITS.address },
  { key: "email", label: "Email", placeholder: "contact@cabinet.fr", max: CABINET_LIMITS.email },
  { key: "phone", label: "Téléphone", placeholder: "04 00 00 00 00", max: CABINET_LIMITS.phone },
  { key: "website", label: "Site web", placeholder: "cabinet.fr", max: CABINET_LIMITS.website },
  { key: "legalInfo", label: "Informations professionnelles", placeholder: "N° d'ordre, SIRET, assurance — recopiés tels quels dans le cartouche", max: CABINET_LIMITS.legalInfo, multiline: true },
];

export function CabinetWorkspace({ initialIdentity, projects, initialVersions }: Props) {
  const ui = useTranslations();

  const [identity, setIdentity] = useState(initialIdentity);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [identityError, setIdentityError] = useState<string | null>(null);
  const [logoToken, setLogoToken] = useState(() => Date.now());

  const [projectId, setProjectId] = useState(projects.find((project) => project.hasPlan)?.id ?? "");
  const [meta, setMeta] = useState({ client: "", address: "", description: "", destination: "", revision: "" });
  const [generating, setGenerating] = useState(false);
  const [datError, setDatError] = useState<string | null>(null);
  const [versions, setVersions] = useState(initialVersions);

  // Mise à jour FONCTIONNELLE : deux frappes rapprochées dans deux champs différents partiraient
  // sinon du même état capturé au rendu, et la seconde effacerait la première.
  const updateField = (key: keyof CabinetIdentity, value: string) => { setIdentity((current) => ({ ...current, [key]: value })); };
  const updateMeta = (key: string, value: string) => { setMeta((current) => ({ ...current, [key]: value })); };

  async function saveIdentity() {
    setSaving(true);
    setIdentityError(null);
    try {
      const response = await fetch("/api/account/cabinet", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(identity) });
      if (!response.ok) throw new Error("SAVE_FAILED");
      const payload = (await response.json()) as { identity: CabinetIdentity };
      setIdentity(payload.identity);
      setSavedAt(new Date().toLocaleTimeString("fr-FR"));
    } catch { setIdentityError("L'enregistrement a échoué."); }
    finally { setSaving(false); }
  }


  async function uploadLogo(file: File) {
    setIdentityError(null);
    const body = new FormData();
    body.append("logo", file);
    const response = await fetch("/api/account/cabinet/logo", { method: "POST", body });
    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as { error?: string } | null;
      setIdentityError(payload?.error ?? "Le logo n'a pas pu être enregistré.");
      return;
    }
    const payload = (await response.json()) as { identity: CabinetIdentity };
    // SEUL le logo est repris de la réponse : recopier l'identité entière écraserait les champs que
    // l'utilisateur est en train de saisir mais n'a pas encore enregistrés — déposer un logo ferait
    // alors perdre le texte tapé juste avant.
    setIdentity((current) => ({ ...current, logo: payload.identity.logo }));
    setLogoToken(Date.now());
  }

  async function deleteLogo() {
    const response = await fetch("/api/account/cabinet/logo", { method: "DELETE" });
    if (!response.ok) { setIdentityError("La suppression a échoué."); return; }
    setIdentity((current) => ({ ...current, logo: null }));
    setLogoToken(Date.now());
  }

  async function generateDat() {
    if (!projectId) return;
    setGenerating(true);
    setDatError(null);
    try {
      const response = await fetch(`/api/projects/${projectId}/dat`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(meta) });
      const payload = (await response.json().catch(() => null)) as { record?: DatVersionRecord; downloadUrl?: string; error?: string } | null;
      if (!response.ok || !payload?.record) throw new Error(payload?.error ?? "DAT_FAILED");
      setVersions([payload.record, ...versions]);
      // Le PDF est ouvert immédiatement : le bouton doit produire un fichier, pas une promesse.
      if (payload.downloadUrl) window.location.href = payload.downloadUrl;
    } catch (error) { setDatError(error instanceof Error && error.message !== "DAT_FAILED" ? error.message : "La génération du DAT a échoué."); }
    finally { setGenerating(false); }
  }

  const projectVersions = versions.filter((version) => !projectId || version.projectId === projectId);
  const selected = projects.find((project) => project.id === projectId) ?? null;

  return <>
    <Card className="setting-row" style={{ flexDirection: "column", alignItems: "stretch" }} data-section="cabinet-identity">
      <h2 style={{ marginBottom: 6 }}>{ui("Identité du cabinet")}</h2>
      <p className="page-description">{ui("Ces informations et ce logo sont repris automatiquement sur la couverture et dans le cartouche de chaque DAT que vous générez. Sans logo, le DAT porte discrètement l'identité Real3DRender — aucun logo n'est jamais inventé.")}</p>

      <div className="cabinet-logo-row">
        <div className="cabinet-logo-preview" data-field="logo-preview">
          {identity.logo
            /* Le logo vit derrière une route AUTHENTIFIÉE, propre à ce compte : l'optimiseur
               d'images de Next le chargerait côté serveur, sans les cookies de session, et
               n'obtiendrait qu'un 404. Une balise <img> est donc le bon outil ici, pas un
               contournement de règle. */
            /* eslint-disable-next-line @next/next/no-img-element */
            ? <img src={`/api/account/cabinet/logo?v=${logoToken}`} alt={ui("Logo {0}", identity.name || "du cabinet")} />
            : <span>{ui("Aucun logo")}</span>}
        </div>
        <div className="cabinet-logo-actions">
          <label className="panel-action" data-action="upload-logo">
            <Icon name="plan" size={15} /> {ui(identity.logo ? "Remplacer le logo" : "Déposer un logo")}
            <input type="file" accept="image/png,image/jpeg,image/webp" style={{ display: "none" }} data-field="logo-input"
              onChange={(event) => { const file = event.target.files?.[0]; if (file) void uploadLogo(file); event.target.value = ""; }} />
          </label>
          {identity.logo && <button type="button" className="text-link" data-action="delete-logo" onClick={() => void deleteLogo()}>{ui("Supprimer le logo")}</button>}
          <small>{ui("PNG, JPG ou WEBP — 4 Mo maximum.")}</small>
        </div>
      </div>

      <div className="cabinet-fields">
        {FIELDS.map((field) => <label key={field.key} className="panel-field">{ui(field.label)}
          {field.multiline
            ? <textarea rows={3} maxLength={field.max} placeholder={ui(field.placeholder)} data-field={field.key} value={String(identity[field.key] ?? "")}
                onChange={(event) => updateField(field.key, event.target.value)} />
            : <input maxLength={field.max} placeholder={ui(field.placeholder)} data-field={field.key} value={String(identity[field.key] ?? "")}
                onChange={(event) => updateField(field.key, event.target.value)} />}
        </label>)}
      </div>
      {identityError && <p className="upload-error">{ui(identityError)}</p>}
      <div className="cabinet-actions">
        <Button type="button" onClick={() => void saveIdentity()} disabled={saving} data-action="save-identity">{ui(saving ? "Enregistrement…" : "Enregistrer l'identité")}</Button>
        {savedAt && <small data-field="saved-at">{ui("Enregistré à ")}{ui(savedAt)}</small>}
      </div>
    </Card>

    <Card className="setting-row" style={{ flexDirection: "column", alignItems: "stretch" }} data-section="dat">
      <h2 style={{ marginBottom: 6 }}>{ui("Document Architecture Technique — DAT")}</h2>
      <p className="page-description">{ui("Un PDF multipage produit à partir du projet réel : plans par niveau, coupes et façades dérivées du modèle, tableau des surfaces, matériaux, rendus disponibles et notes techniques. Chaque génération crée une nouvelle version — aucune n'est écrasée.")}</p>

      <label className="panel-field">{ui("Projet")}<select value={projectId} data-field="dat-project" onChange={(event) => setProjectId(event.target.value)}>
          <option value="">{ui("Choisir un projet…")}</option>
          {projects.map((project) => <option key={project.id} value={project.id} disabled={!project.hasPlan}>{project.name}{ui(project.hasPlan ? "" : " — pas encore de plan analysé")}</option>)}
        </select>
      </label>

      <div className="cabinet-fields">
        <label className="panel-field">{ui("Maître d'ouvrage")}<input value={meta.client} data-field="dat-client" placeholder={ui("Non renseigné")} onChange={(event) => updateMeta("client", event.target.value)} /></label>
        <label className="panel-field">{ui("Adresse du projet")}<input value={meta.address} data-field="dat-address" placeholder={ui("Non renseignée")} onChange={(event) => updateMeta("address", event.target.value)} /></label>
        <label className="panel-field">{ui("Destination")}<input value={meta.destination} data-field="dat-destination" placeholder={ui("Maison individuelle, logement collectif…")} onChange={(event) => updateMeta("destination", event.target.value)} /></label>
        <label className="panel-field">{ui("Révision")}<input value={meta.revision} data-field="dat-revision" placeholder="A, B, C…" onChange={(event) => updateMeta("revision", event.target.value)} /></label>
        <label className="panel-field" style={{ gridColumn: "1 / -1" }}>{ui("Description du projet")}<textarea rows={3} value={meta.description} data-field="dat-description" placeholder={ui("Texte repris sur la couverture et la page de présentation.")} onChange={(event) => updateMeta("description", event.target.value)} /></label>
      </div>
      <p className="panel-hint">{ui("Les champs laissés vides sont simplement absents du document : rien n'est complété à votre place. Le DAT ne porte ni signature, ni tampon, ni numéro officiel.")}</p>
      {datError && <p className="upload-error" data-field="dat-error">{ui(datError)}</p>}
      {/* Le DAT est composé et écrit en une seule requête : aucun avancement chiffré n'existe, on
         montre donc le temps écoulé et les étapes réelles (ticket « PROGRESSION RÉELLE »). */}
      {generating && <OperationProgress label={ui("Génération du document technique")} steps={PIPELINE_STEPS.dat} note="Le PDF se télécharge automatiquement dès qu'il est prêt." compact />}
      <div className="cabinet-actions">
        <Button type="button" onClick={() => void generateDat()} disabled={generating || !selected?.hasPlan} data-action="generate-dat">{ui(generating ? "Génération du PDF…" : "Générer le DAT")}</Button>
        {selected && !selected.hasPlan && <small>{ui("Ce projet n'a pas encore de plan analysé.")}</small>}
      </div>
    </Card>

    <Card className="setting-row" style={{ flexDirection: "column", alignItems: "stretch" }} data-section="dat-history">
      <h2 style={{ marginBottom: 6 }}>{ui("Versions générées")}</h2>
      {projectVersions.length === 0
        ? <p className="page-description">{ui("Aucun DAT généré pour l'instant.")}</p>
        : <ul className="dat-versions">
          {projectVersions.map((version) => <li key={`${version.projectId}-${version.version}`} data-dat-version={version.version}>
            <div>
              <strong>{version.projectName} {ui(" — DAT v")}{version.version}</strong>
              <small>{ui(new Date(version.createdAt).toLocaleString(ui.formatLocale, { dateStyle: "medium", timeStyle: "short" }))} · {version.pages} {ui(" pages · ")}{ui(version.author)} · {ui(version.reference)}</small>
            </div>
            <a className="text-link" href={`/api/projects/${version.projectId}/dat/${version.version}`} data-action="download-dat">{ui("Télécharger")}</a>
          </li>)}
        </ul>}
    </Card>
  </>;
}
