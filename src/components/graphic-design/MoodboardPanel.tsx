"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useMoodboard } from "./MoodboardContext";
import {
  COLOR_SYSTEMS,
  importPalette,
  readPalette,
  type ColorSystem,
  type ImportedPalette,
} from "@/lib/color/palettes";
import { colorHarmonies, nearestColors } from "@/lib/color/harmonies";
import { DEFAULT_TEXTURE } from "@/lib/object-workshop/graphics";
import styles from "../object-workshop/ObjectWorkshop.module.css";
const STORAGE = "real3d-authorized-color-palette-v1";
const subscribePalette = (callback: () => void) => {
  window.addEventListener("storage", callback);
  window.addEventListener("real3d-palette", callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener("real3d-palette", callback);
  };
};
const paletteSnapshot = () => {
  try {
    return localStorage.getItem(STORAGE);
  } catch {
    return null;
  }
};
const serverSnapshot = () => null;

export function MoodboardPanel() {
  const ui = useTranslations();
  const { design, selectedId, select, update, disabled } = useMoodboard(),
    canvas = useRef<HTMLCanvasElement>(null);
  const part = design.parts.find((p) => p.id === selectedId) ?? design.parts[0];
  const [sessionPalette, setSessionPalette] = useState<ImportedPalette | null>(
      null,
    ),
    [system, setSystem] = useState<ColorSystem>("Personnalisé"),
    [query, setQuery] = useState(""),
    [error, setError] = useState("");
  const stored = useSyncExternalStore(
    subscribePalette,
    paletteSnapshot,
    serverSnapshot,
  );
  const palette = useMemo(() => {
    if (sessionPalette) return sessionPalette;
    try {
      return stored ? readPalette(JSON.parse(stored)) : null;
    } catch {
      return null;
    }
  }, [stored, sessionPalette]);
  useEffect(() => {
    const c = canvas.current,
      ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    c.height = Math.ceil(design.parts.length / 2) * 132;
    ctx.fillStyle = "#f8f6ef";
    ctx.fillRect(0, 0, c.width, c.height);
    design.parts.forEach((p, i) => {
      const x = (i % 2) * 220 + 10,
        y = Math.floor(i / 2) * 132 + 10;
      ctx.fillStyle = p.color;
      ctx.fillRect(x, y, 200, 78);
      ctx.strokeStyle = p.id === part.id ? "#223e30" : "#c1c8ba";
      ctx.lineWidth = p.id === part.id ? 4 : 1;
      ctx.strokeRect(x, y, 200, 78);
      ctx.fillStyle = "#223e30";
      ctx.font = "16px sans-serif";
      ctx.fillText(p.name.slice(0, 22), x, y + 102, 200);
      ctx.font = "12px sans-serif";
      ctx.fillText(p.color.toUpperCase(), x, y + 118);
    });
  }, [design.parts, part.id]);
  const matches = useMemo(
    () =>
      !palette
        ? []
        : query.trim()
          ? palette.colors
              .filter((c) =>
                `${c.code} ${c.name}`
                  .toLowerCase()
                  .includes(query.toLowerCase()),
              )
              .slice(0, 30)
          : nearestColors(part.color, palette.colors),
    [palette, part.color, query],
  );
  const upload = async (file: File) => {
    setError("");
    try {
      if (file.size > 2_000_000) throw Error("Nuancier limité à 2 Mo.");
      const next = importPalette(await file.text(), file.name, system);
      setSessionPalette(next);
      try {
        localStorage.setItem(STORAGE, JSON.stringify(next));
        window.dispatchEvent(new Event("real3d-palette"));
      } catch {
        setError(
          "Nuancier utilisable pour cette session ; le stockage local est plein.",
        );
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Import impossible.");
    }
  };
  return (
    <section
      className={`${styles.panel} ${styles.moodboard}`}
      aria-label="Planche de couleurs"
    >
      <h2>{ui("Ma planche de couleurs")}</h2>
      <p className={styles.hint}>{ui("Choisissez une vignette. Sa couleur et son motif changent immédiatement sur le meuble.")}</p>
      <canvas
        width={440}
        ref={canvas}
        aria-label={ui("Nuances des éléments du meuble")}
        onClick={(e) => {
          if (disabled) return;
          const r = e.currentTarget.getBoundingClientRect(),
            i =
              Math.floor(
                (((e.clientY - r.top) / r.height) * e.currentTarget.height) /
                  132,
              ) *
                2 +
              Math.min(1, Math.floor(((e.clientX - r.left) / r.width) * 2));
          if (design.parts[i]) select(design.parts[i].id);
        }}
      />
      <fieldset disabled={disabled}>
        <label>{ui("Élément de la planche")}<select value={part.id} onChange={(e) => select(e.target.value)}>
            {design.parts.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label>{ui("Couleur HEX")}<input
            key={`${part.id}:${part.color}`}
            defaultValue={part.color}
            maxLength={7}
            onBlur={(e) => {
              if (/^#[0-9a-f]{6}$/i.test(e.target.value)) {
                update(part.id, {
                  color: e.target.value,
                  colorReference: undefined,
                });
                setError("");
              } else setError("La couleur doit être au format #RRGGBB.");
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
          />
        </label>
        <label>{ui("Nuance")}<input
            type="color"
            value={part.color}
            onChange={(e) =>
              update(part.id, {
                color: e.target.value,
                colorReference: undefined,
              })
            }
          />
        </label>
        <label>{ui("Motif lié")}<select
            value={part.texture?.assetId ?? ""}
            onChange={(e) =>
              update(part.id, {
                texture: e.target.value
                  ? { assetId: e.target.value, ...DEFAULT_TEXTURE }
                  : undefined,
              })
            }
          >
            <option value="">{ui("Sans motif")}</option>
            {Object.values(design.graphics ?? {}).map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
        <h3>{ui("Harmonies")}</h3>
        {Object.entries(colorHarmonies(part.color)).map(([key, colors]) => (
          <div key={key}>
            <p>
              {
                {
                  complementary: "Complémentaire",
                  triadic: "Triadique",
                  analogous: "Analogues",
                }[key]
              }
            </p>
            <div className={styles.actions}>
              {colors.map((hex, i) => (
                <button
                  key={i}
                  title={hex}
                  aria-label={`Appliquer ${hex}`}
                  onClick={() =>
                    update(part.id, { color: hex, colorReference: undefined })
                  }
                >
                  <span
                    className={styles.swatch}
                    style={{ display: "inline-block", background: hex }}
                  />{" "}
                  {hex}
                </button>
              ))}
            </div>
          </div>
        ))}
        <details>
          <summary>{ui("Importer mon nuancier Pantone, RAL ou NCS")}</summary>
          <p className={styles.hint}>{ui("Importez vos données numériques autorisées. CSV : code, hex, name ; JSON : liste avec ces mêmes champs. Les valeurs affichées sont des approximations écran.")}</p>
          <label>{ui("Système de couleurs")}<select
              value={system}
              onChange={(e) => setSystem(e.target.value as ColorSystem)}
            >
              {COLOR_SYSTEMS.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label>{ui("Fichier du nuancier")}<input
              type="file"
              accept=".csv,.json,text/csv,application/json"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void upload(f);
              }}
            />
          </label>
        </details>
        {palette && (
          <>
            <p>
              {palette.name} · {palette.colors.length}{ui(" couleurs")}</p>
            <label>{ui("Rechercher une référence")}<input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={ui("Code ou nom")}
              />
            </label>
            <p className={styles.hint}>
              {ui(query
                ? "Références trouvées"
                : "Les références numériques les plus proches (CIELAB)")}
            </p>
            <div className={styles.parts}>
              {matches.map((c) => (
                <button
                  key={c.code}
                  onClick={() =>
                    update(part.id, { color: c.hex, colorReference: c })
                  }
                >
                  <span
                    className={styles.swatch}
                    style={{ background: c.hex }}
                  />
                  {c.system} {c.code} {c.name}
                </button>
              ))}
            </div>
            <button
              onClick={() => {
                setSessionPalette(null);
                try {
                  localStorage.removeItem(STORAGE);
                  window.dispatchEvent(new Event("real3d-palette"));
                } catch {
                  setError(
                    "Le nuancier n’a pas pu être supprimé du stockage local.",
                  );
                }
              }}
            >{ui("Retirer le nuancier local")}</button>
          </>
        )}
        {part.colorReference && (
          <p>{ui("Référence : ")}{part.colorReference.system} {part.colorReference.code}
          </p>
        )}
      </fieldset>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
