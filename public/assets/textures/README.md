# Textures PBR

Textures de matériaux (`MaterialDefinition.textures`, voir `src/lib/3d/types.ts` —
`MaterialTextureSet`), réellement chargées par `customMaterial()`
(`src/components/3d/materials.ts`) et servies via `MaterialPickerPanel` (murs et sols).

6 matériaux texturés réels sont versionnés ici (un par catégorie majeure : Bois, Pierre,
Carrelage, Béton, Métal, Tissu), sources CC0 ambientCG — voir `MEDIA-SOURCES.md` à la
racine du projet pour la provenance et la licence de chaque dossier.

## Ce qu'il faudra fournir, par matériau

| Carte | Rôle | Espace couleur |
|---|---|---|
| `colorMapRef` | Couleur de base (albedo) | sRGB |
| `normalMapRef` | Relief de surface | Linéaire (jamais sRGB) |
| `roughnessMapRef` | Rugosité | Linéaire |
| `metalnessMapRef` | Metallique | Linéaire |
| `aoMapRef` | Occlusion ambiante (facultatif) | Linéaire |

- Résolution : 2048×2048px maximum, JPG ou PNG (WebP accepté).
- Tuileable (seamless) si le matériau doit se répéter sur une grande surface (mur, sol).
- Références locales uniquement (`/assets/textures/...`), jamais une URL externe —
  même contrainte que les modèles GLB (`isLocalModelRef`).
- Licence claire (achetée avec droits d'usage commercial, ou CC0/domaine public) :
  aucune texture ne sera ajoutée sans confirmation explicite de sa provenance.
