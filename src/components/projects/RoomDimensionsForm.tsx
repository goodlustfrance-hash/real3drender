"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function RoomDimensionsForm({ onBack }: { onBack: () => void }) {
  const ui = useTranslations();

  const router = useRouter();
  const [values, setValues] = useState<Record<string, number>>({width:4,length:5,height:2.7,thickness:.2,notchWidth:2,notchDepth:2});
  const [shape, setShape] = useState("rectangle");
  const [unit, setUnit] = useState("m");
  const factor = unit === "cm" ? 100 : unit === "mm" ? 1000 : 1;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return <section className="form-card card">
    <h1>{ui("Créer une pièce par ses cotes")}</h1>
    <p>{ui("Dimensions intérieures. Ajoutez ensuite portes, fenêtres et mobilier dans le Studio. Ces cotes sont vos choix de conception.")}</p>
    <form onSubmit={async event => {
      event.preventDefault();
      if (busy) return;
      const data = new FormData(event.currentTarget);
      setBusy(true); setError("");
      try {
        const response = await fetch("/api/projects", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: String(data.get("name") || "Ma pièce"), sourceType: "room", roomDimensions: { shape, unit, ...Object.fromEntries(["width", "length", "height", "thickness", ...(shape === "l" ? ["notchWidth", "notchDepth"] : [])].map(key => [key, Number(data.get(key))])) } }) });
        const body = await response.json();
        if (!response.ok || !body.project?.id) throw new Error(body.error || "La création a échoué.");
        router.push(`/projets/${body.project.id}`);
      } catch (e) { setError(e instanceof Error ? e.message : "La création a échoué."); setBusy(false); }
    }}>
      <label className="field">{ui("Nom du projet")}<input name="name" defaultValue="Ma pièce" required maxLength={120} /></label>
      <label className="field">{ui("Forme")}<select value={shape} onChange={e => setShape(e.target.value)}><option value="rectangle">{ui("Rectangulaire")}</option><option value="l">{ui("Pièce en L")}</option></select></label>
      <label className="field">{ui("Unités")}<select value={unit} onChange={e => setUnit(e.target.value)}><option value="m">{ui("Mètres")}</option><option value="cm">{ui("Centimètres")}</option><option value="mm">{ui("Millimètres")}</option></select></label>
      {shape === "l" && <p>{ui("Le retrait est situé en haut à droite du plan. Chaque branche conserve au moins 1 m de largeur. La surface exclut ce retrait.")}</p>}
      {([{ key: "width", label: "Largeur intérieure", value: 4, min: 1, max: 50 }, { key: "length", label: "Longueur intérieure", value: 5, min: 1, max: 50 }, { key: "height", label: "Hauteur sous plafond", value: 2.7, min: 2, max: 10 }, { key: "thickness", label: "Épaisseur des murs", value: 0.2, min: 0.05, max: 1 }, ...(shape === "l" ? [{ key: "notchWidth", label: "Largeur du retrait", value: 2, min: .5, max: 49 }, { key: "notchDepth", label: "Profondeur du retrait", value: 2, min: .5, max: 49 }] : [])]).map(field => <label className="field" key={`${field.key}-${unit}`}>{ui(field.label)} ({ui(unit)})<input name={field.key} type="number" required min={field.min * factor} max={field.max * factor} step={.01 * factor} value={values[field.key] * factor} onChange={e=>setValues({...values,[field.key]:Number(e.target.value)/factor})} /></label>)}
      <p>{ui("Surface intérieure nette : ")}{ui((values.width * values.length - (shape === "l" ? values.notchWidth * values.notchDepth : 0)).toFixed(2))} m².</p>
      {error && <p role="alert">{ui(error)}</p>}
      <button type="submit" className="button button-primary" disabled={busy}>{ui(busy ? "Création…" : "Créer et aménager")}</button>
      <button type="button" className="button button-secondary" disabled={busy} onClick={onBack}>{ui("Changer de parcours")}</button>
    </form>
  </section>;
}
