"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import type { ObjectDesign, ObjectPart } from "@/lib/object-workshop/design";
import { DEFAULT_TEXTURE } from "@/lib/object-workshop/graphics";
import styles from "./ObjectWorkshop.module.css";

export interface BrandingTool {
  active: boolean;
  assetId: string;
  widthCm: number;
  rotation: number;
  editingId?: string;
}
export function GraphicTools({
  design,
  part,
  onPart,
  onImport,
  onCrop,
  branding,
  onBranding,
  initiallyOpen = false,
}: {
  design: ObjectDesign;
  part: ObjectPart;
  onPart: (patch: Partial<ObjectPart>) => void;
  onImport: (file: File) => void;
  onCrop: (id:string) => void;
  branding: BrandingTool;
  onBranding: (tool: BrandingTool) => void;
  initiallyOpen?: boolean;
}) {
  const ui = useTranslations();
  const assets = Object.values(design.graphics ?? {}),
    texture = part.texture;
  const selectedLogo = part.decals?.find(decal => decal.id === branding.editingId);
  const edge = Math.max(part.width, part.height, part.depth);
  const asset = design.graphics?.[selectedLogo?.assetId??branding.assetId];
  const aspect = asset ? asset.width / asset.height : 1;
  const n=selectedLogo?.normal.map((v,i)=>Math.abs(v/[part.width,part.height,part.depth][i]));
  const axis=n?n.indexOf(Math.max(...n)):2;
  const [faceW,faceH]=axis===0?[part.depth,part.height]:axis===1?[part.width,part.depth]:[part.width,part.height];
  const maxFor=(rotation:number)=>{const cs=Math.abs(Math.cos(rotation)),sn=Math.abs(Math.sin(rotation));return selectedLogo?Math.max(.5,Math.floor(Math.min(faceW/(cs+sn/aspect),faceH/(sn+cs/aspect))*.92*2)/2):edge;};
  const maxWidth=maxFor(branding.rotation);
  const changeLogo = (patch: Partial<BrandingTool>) => {
    const next = {...branding, ...patch};
    next.widthCm=Math.min(next.widthCm,maxFor(next.rotation));
    onBranding(next);
    if (!selectedLogo) return;
    const asset = design.graphics?.[selectedLogo.assetId];
    onPart({decals: part.decals!.map(decal => decal.id === selectedLogo.id ? {
      ...decal, rotation: next.rotation,
      size: [next.widthCm / edge, next.widthCm / edge * (asset?.height ?? 1) / (asset?.width ?? 1), decal.size[2]],
    } : decal)});
  };
  const range = (
    label: string,
    value: number,
    min: number,
    max: number,
    step: number,
    onChange: (value: number) => void,
  ) => (
    <label>
      {label} <output>{Number(value.toFixed(2))}</output>
      <input
        type="range"
        aria-label={label}
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
  return (
    <details id="atelier-motifs" style={{ scrollMarginTop: 100 }} open={initiallyOpen} className={styles.details} data-workshop="graphics">
      <summary>{ui("Motifs vectoriels & logos")}</summary>
      <label>{ui("Importer un motif ou logo (SVG, PNG, JPG, WebP)")}<input
          type="file"
          accept="image/svg+xml,image/png,image/jpeg,image/webp,.svg"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) onImport(file);
          }}
        />
      </label>
      <p className={styles.hint}>{ui("Les SVG sont dessinés localement jusqu’à 2 048 px. Huit visuels maximum ; aucun appel IA.")}</p>
      <details className={styles.details}><summary>{ui("Motif répété sur toute la matière")}</summary><p className={styles.hint}>{ui("Un motif tapisse la surface. Pour voir votre image entière et la déplacer, utilisez « Logo / image entière » ci-dessous.")}</p><label>{ui("Motif de ")}{part.name}
        <select
          value={texture?.assetId ?? ""}
          onChange={(e) =>
            onPart({
              texture: e.target.value
                ? { assetId: e.target.value, ...DEFAULT_TEXTURE }
                : undefined,
            })
          }
        >
          <option value="">{ui("Sans motif")}</option>
          {assets.map((a) => (
            <option value={a.id} key={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </label>
      {texture && (
        <>
          {range(
            "Répétition horizontale",
            texture.repeat[0],
            0.1,
            20,
            0.1,
            (n) =>
              onPart({
                texture: { ...texture, repeat: [n, texture.repeat[1]] },
              }),
          )}
          {range("Répétition verticale", texture.repeat[1], 0.1, 20, 0.1, (n) =>
            onPart({ texture: { ...texture, repeat: [texture.repeat[0], n] } }),
          )}
          {range(
            "Rotation du motif (°)",
            (texture.rotation * 180) / Math.PI,
            -180,
            180,
            1,
            (n) =>
              onPart({
                texture: { ...texture, rotation: (n * Math.PI) / 180 },
              }),
          )}
          {range("Décalage horizontal", texture.offset[0], -1, 1, 0.01, (n) =>
            onPart({ texture: { ...texture, offset: [n, texture.offset[1]] } }),
          )}
          {range("Décalage vertical", texture.offset[1], -1, 1, 0.01, (n) =>
            onPart({ texture: { ...texture, offset: [texture.offset[0], n] } }),
          )}
        </>
      )}
      {texture&&<button type="button" onClick={()=>{onPart({texture:undefined});onBranding({...branding,assetId:texture.assetId,editingId:undefined,active:true});}}>{ui("Utiliser ce motif comme image entière")}</button>}
      </details>
      <h3>{ui("Logo / image entière")}</h3>
      {branding.assetId&&<button type="button" onClick={()=>onCrop(branding.assetId)}>{ui("Retirer les marges transparentes")}</button>}
      <p className={styles.hint}>{ui("Posez le visuel, puis glissez son cadre bleu pour le déplacer. Tirez un coin pour l’agrandir ou le réduire. Vous pouvez aussi régler les curseurs.")}</p>
      {!!part.decals?.length&&<label>{ui("Visuel à modifier")}<select aria-label={ui("Visuel à modifier")} value={branding.editingId??''} onChange={e=>{
        const decal=part.decals?.find(d=>d.id===e.target.value);
        onBranding({...branding,editingId:decal?.id,active:false,...(decal?{assetId:decal.assetId,widthCm:decal.size[0]*edge,rotation:decal.rotation}:{})});
      }}><option value="">{ui("Nouveau visuel")}</option>{part.decals.map((decal,i)=><option key={decal.id} value={decal.id}>{i+1} · {design.graphics?.[decal.assetId]?.name??ui('Image')}</option>)}</select></label>}
      <label>
        Logo
        <select
          value={branding.assetId}
          onChange={(e) =>
            onBranding({ ...branding, assetId: e.target.value, editingId: undefined, active: false })
          }
        >
          <option value="">{ui("Choisir un visuel")}</option>
          {assets.map((a) => (
            <option value={a.id} key={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </label>
      {range("Largeur du logo (cm)", Math.min(branding.widthCm,maxWidth), 0.5, maxWidth, 0.5, (n) =>
        changeLogo({ widthCm: n }),
      )}
      <p className={styles.hint}>{ui("La largeur maximale suit la surface choisie. Pour un visuel plus grand, choisissez une face plus large.")}</p>
      {range(
        "Rotation du logo (°)",
        (branding.rotation * 180) / Math.PI,
        -180,
        180,
        1,
        (n) => changeLogo({ rotation: (n * Math.PI) / 180 }),
      )}
      <button
        type="button"
        aria-pressed={branding.active}
        disabled={!branding.assetId}
        onClick={() => onBranding({ ...branding, active: !branding.active })}
      >
        {branding.active
          ? ui("Terminer la pose des logos")
          : selectedLogo ? ui("Déplacer ce visuel sur la 3D") : ui("Placer le logo sur la 3D")}
      </button>
      {branding.active && (
        <p role="status">{ui("Cliquez au nouvel emplacement sur le meuble. Le visuel sélectionné est déplacé ; il ne sera pas dupliqué.")}</p>
      )}
      {selectedLogo&&<button type="button" onClick={()=>onBranding({...branding,editingId:undefined,active:true})}>{ui("Ajouter un autre visuel")}</button>}
      {selectedLogo && (
        <button
          type="button"
          onClick={() => {onPart({ decals: part.decals!.filter(d=>d.id!==selectedLogo.id) });onBranding({...branding,editingId:undefined,active:false});}}
        >{ui("Retirer le visuel sélectionné")}</button>
      )}
    </details>
  );
}
