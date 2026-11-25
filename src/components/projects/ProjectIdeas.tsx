"use client";
import Image from "next/image";
import { useEffect, useId, useState } from "react";
import { useTranslations } from "@/components/i18n/LanguageProvider";
import { findIdeaPreset, MAX_IDEA_LENGTH, projectIdeaPresets, type IdeaAudience, type IdeaContext, type IdeaPreset, type ProjectIdea } from "@/lib/projects/project-ideas";
import styles from "./ProjectIdeas.module.css";

export function ProjectIdeaSteps({ photo, idea, result }: { photo: boolean; idea: boolean; result: boolean }) {
  const en = useTranslations().locale === "en";
  const current = result ? 2 : photo ? 1 : 0;
  return <ol className={styles.steps} aria-label={en ? "Your project in 3 steps" : "Votre projet en 3 étapes"}>
    {[(en ? "My photo" : "Ma photo"), (en ? "My idea" : "Mon idée"), (en ? "Before / After" : "Avant / Après")].map((label, index) => <li key={label} aria-current={index === current ? "step" : undefined} data-done={index === 0 ? photo : index === 1 ? idea : result}><span>{(index === 0 ? photo : index === 1 ? idea : result) ? "✓" : index + 1}</span>{label}</li>)}
  </ol>;
}

export function ProjectIdeas({ projectId, context, value, onChange, onPreset, initialAudience = "home", disabled = false }: {
  projectId?: string; context: IdeaContext; value: string; onChange: (value: string) => void;
  onPreset?: (preset: IdeaPreset) => void; initialAudience?: IdeaAudience; disabled?: boolean;
}) {
  const ui = useTranslations(), en = ui.locale === "en", field = useId();
  const [audience, setAudience] = useState(initialAudience);
  const [presetId, setPresetId] = useState<string>();
  const [ideas, setIdeas] = useState<ProjectIdea[]>([]);
  const [loading, setLoading] = useState(!!projectId);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    if (!projectId) return;
    setLoading(true); setError(""); setIdeas([]); setNotice("");
    fetch(`/api/projects/${projectId}/ideas`, { cache: "no-store", signal: controller.signal })
      .then(async response => { if (!response.ok) throw new Error(); const payload = await response.json(); if (!controller.signal.aborted) setIdeas(payload.ideas); })
      .catch(() => { if (!controller.signal.aborted) setError(en ? "Your saved ideas could not be loaded." : "Vos idées enregistrées n’ont pas pu être chargées."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [projectId, reload, en]);
  const choose = (text: string, preset?: IdeaPreset) => {
    if (preset) onPreset?.(preset);
    setPresetId(preset?.id); onChange(text); setNotice(en ? "Idea added. Make it yours below." : "Idée ajoutée. Personnalisez-la ci-dessous.");
  };
  async function persist(method: "POST" | "DELETE", id?: string) {
    if (!projectId || saving) return;
    setSaving(true); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/projects/${projectId}/ideas`, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(method === "POST" ? { text: value, context, presetId } : { id }) });
      const payload = await response.json();
      if (!response.ok) throw new Error(en ? response.status === 409 ? "This project already has 20 ideas. Remove one to add another." : "Your idea could not be saved. Try again." : payload.error);
      setIdeas(payload.ideas); setNotice(method === "POST" ? (en ? "Saved in this project." : "Enregistrée dans ce projet.") : (en ? "Idea removed." : "Idée retirée."));
    } catch (error) { setError(error instanceof Error ? error.message : (en ? "Please try again." : "Veuillez réessayer.")); }
    finally { setSaving(false); }
  }
  const saved = ideas.filter(item => item.context === context);
  return <section className={styles.notebook} data-project-ideas>
    <header><span className={styles.kicker}>{en ? "A LITTLE INSPIRATION" : "UN PEU D’INSPIRATION"}</span><h3>{en ? "What would you like to try?" : "Qu’aimeriez-vous essayer ?"}</h3><p>{en ? "Pick an idea, then add your own words." : "Choisissez une idée, puis ajoutez vos mots."}</p></header>
    <div className={styles.audiences} role="group" aria-label={en ? "Ideas for" : "Des idées pour"}>
      {(["home", "seller"] as const).map(item => <button type="button" key={item} aria-pressed={audience === item} onClick={() => setAudience(item)}>{item === "home" ? (en ? "My home" : "Mon intérieur") : (en ? "My furniture" : "Mes meubles")}</button>)}
    </div>
    <div className={styles.presets}>
      {projectIdeaPresets(context).filter(item => item.audience === audience).map(item => <button type="button" key={item.id} data-idea={item.id} aria-pressed={presetId === item.id} disabled={disabled} onClick={() => choose(en ? item.textEn : item.text, item)}>
        <Image src={item.image} alt="" width={140} height={100} /><span><strong>{en ? item.titleEn : item.title}</strong><small>{en ? item.hintEn : item.hint}</small></span><b aria-hidden="true">{presetId === item.id ? "✓" : "+"}</b>
      </button>)}
    </div>
    <label className={styles.label} htmlFor={field}>{en ? "Your idea, in your words" : "Votre idée, avec vos mots"}<span>{en ? "Prompt · editable" : "Prompt · modifiable"}</span></label>
    <textarea id={field} data-idea-prompt rows={4} maxLength={MAX_IDEA_LENGTH} value={value} disabled={disabled} onChange={event => { onChange(event.target.value); setNotice(""); }} placeholder={en ? "For example: a cosy room with light wood, keeping the windows and layout…" : "Par exemple : une pièce chaleureuse, du bois clair, en gardant les fenêtres et les volumes…"} />
    <div className={styles.saveRow}><small>{value.length}/{MAX_IDEA_LENGTH}</small><button type="button" disabled={disabled || saving || loading || !projectId || !value.trim()} onClick={() => void persist("POST")}>{saving ? (en ? "Saving…" : "Enregistrement…") : (en ? "Save this idea" : "Garder cette idée")}</button></div>
    {!projectId && <p className={styles.help}>{en ? "Add your photo or save your project to keep your ideas here." : "Ajoutez votre photo ou enregistrez le projet pour y garder vos idées."}</p>}
    <p className={styles.help}>{en ? "Choosing or saving an idea does not start a generation." : "Choisir ou enregistrer une idée ne lance pas de génération."}</p>
    {notice && <p className={styles.notice} role="status">{notice}</p>}
    {error && <p className={styles.error} role="alert">{error} <button type="button" onClick={() => setReload(n => n + 1)}>{en ? "Reload" : "Recharger"}</button></p>}
    {projectId && <details className={styles.saved} open={saved.length > 0 || undefined}><summary>{en ? "My saved ideas" : "Mes idées enregistrées"} <span>{saved.length}</span></summary>
      {loading ? <p role="status">{en ? "Loading…" : "Chargement…"}</p> : saved.length === 0 ? <p>{en ? "Keep the ideas you want to try in this project." : "Gardez ici les idées que vous voulez essayer dans ce projet."}</p> : <ul>{saved.map(item => <li key={item.id}><p>{item.text}</p><div><button type="button" disabled={disabled} onClick={() => choose(item.text, findIdeaPreset(context, item.presetId))}>{en ? "Use this idea" : "Utiliser cette idée"}</button><button type="button" disabled={disabled || saving} onClick={() => void persist("DELETE", item.id)}>{en ? "Remove" : "Retirer"}</button></div></li>)}</ul>}
    </details>}
  </section>;
}
