"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export function RoomDimensionsForm({ onBack }: { onBack: () => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return <section className="form-card card">
    <h1>Créer une pièce par ses cotes</h1>
    <p>Dimensions intérieures en mètres. Ajoutez ensuite portes, fenêtres et mobilier dans le Studio. Ces cotes sont vos choix de conception.</p>
    <form onSubmit={async event => {
      event.preventDefault();
      if (busy) return;
      const data = new FormData(event.currentTarget);
      setBusy(true); setError("");
      try {
        const response = await fetch("/api/projects", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: String(data.get("name") || "Ma pièce"), sourceType: "room", roomDimensions: Object.fromEntries(["width", "length", "height", "thickness"].map(key => [key, Number(data.get(key))])) }) });
        const body = await response.json();
        if (!response.ok || !body.project?.id) throw new Error(body.error || "La création a échoué.");
        router.push(`/projets/${body.project.id}`);
      } catch (e) { setError(e instanceof Error ? e.message : "La création a échoué."); setBusy(false); }
    }}>
      <label className="field">Nom du projet<input name="name" defaultValue="Ma pièce" required maxLength={120} /></label>
      {([{ key: "width", label: "Largeur intérieure", value: 4, min: 1, max: 50 }, { key: "length", label: "Longueur intérieure", value: 5, min: 1, max: 50 }, { key: "height", label: "Hauteur sous plafond", value: 2.7, min: 2, max: 10 }, { key: "thickness", label: "Épaisseur des murs", value: 0.2, min: 0.05, max: 1 }]).map(field => <label className="field" key={field.key}>{field.label} (m)<input name={field.key} type="number" required min={field.min} max={field.max} step="0.01" defaultValue={field.value} /></label>)}
      {error && <p role="alert">{error}</p>}
      <button type="submit" className="button button-primary" disabled={busy}>{busy ? "Création…" : "Créer et aménager"}</button>
      <button type="button" className="button button-secondary" disabled={busy} onClick={onBack}>Changer de parcours</button>
    </form>
  </section>;
}
