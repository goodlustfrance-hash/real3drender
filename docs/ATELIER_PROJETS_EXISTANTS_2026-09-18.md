# Atelier par pièce sur les projets déjà importés — 18 septembre 2026

**Preview uniquement. Aucun déploiement, aucun appel IA, aucune écriture dans les données de
production.** Base `d34a74c`, branche `fix/atelier-projets-existants`, worktree
`/tmp/real3d-atelier-integration`, preview `127.0.0.1:3012`.

## Le constat, mesuré avant correction

Sur une **copie** de Villa Mimoun créée par la duplication du produit, le parcours « Aménager →
Intérieur » donnait :

- **Aménager** ouvrait DÉCORER (champ de génération IA, ambiances) sur le bâtiment entier ;
- **Intérieur** laissait la caméra en **(88,1 ; 32,6 ; 98,4)**, visant le centre du terrain : à
  ~95 m du bâtiment, dehors, dans **aucune pièce** ;
- l'atelier restait derrière un `<details>` replié, « Atelier par pièce », coincé entre les boutons
  d'export et le sélecteur de niveaux.

La preuve est `browser/before-3-interieur.png` et la vue caméra enregistrée par le produit
lui-même au moment du clic.

## Cause exacte

Ce n'est pas la caméra de pièce qui était fausse — `roomCamera` place correctement l'œil dans
chacune des six pièces de Mimoun. **Aucune pièce n'était jamais active**, et chaque commande
dégradait silencieusement :

1. **`workshopRoomId` n'avait qu'un seul point d'entrée** : un `<select>` dans un `<details>`
   replié. Ni « Aménager », ni « Intérieur », ni un clic dans la scène ne l'alimentaient.
2. **`focusSelectedRoom` retombait sur `setPresentation(interior)`** quand aucune pièce n'était
   active : le mode présentation change l'éclairage, pas la caméra. Sur un projet importé qui porte
   une **vue caméra enregistrée** (Mimoun : `activeCameraViewId = "axonometric"`), c'est cette vue
   extérieure qui restait en place. Les projets de démonstration n'ont pas de vue enregistrée : le
   défaut y était invisible.
3. **« Intérieur » activait le mode présentation**, qui coupe la sélection et les poignées de
   manipulation : même entré dans la pièce, plus rien n'était attrapable.
4. **L'inspecteur n'avait pas de sortie** : une fenêtre sélectionnée occupait tout le panneau, et
   « Ajouter » était une bascule qui y ramenait au second clic.
5. **`room.position` n'est pas un centre.** Selon la provenance du plan c'est le centroïde (zones
   manuelles) ou **le coin bas-gauche de l'englobant** (plans analysés — les pièces du RDC de
   Mimoun ont pour `position` un sommet de leur polygone). Le canapé déjà présent dans le projet
   réel était posé en (24,655 ; 27,054), **hors de toute pièce**, sans `roomId`.
6. **Les identifiants de pièce sont des rangs.** `reconstructBuilding` numérote
   `${level.id}:room-${index + 1}` : confirmer une cloison ou ignorer une cellule décale toute la
   numérotation d'un niveau, et un `roomId` enregistré auparavant devient orphelin.

## Correction, générale et rétro-compatible

Aucun correctif « si Villa Mimoun ». Aucun moteur réécrit, aucune IA relancée, aucun réimport.

- `src/lib/3d/workshop-room.ts` — **identité stable d'une pièce**. La référence enregistrée porte
  l'identifiant, le niveau **et un point d'ancrage réellement intérieur** ; `resolveWorkshopRoom`
  retrouve la pièce par sa géométrie quand son rang a changé, et rend `null` plutôt que de
  désigner une voisine quand elle a disparu. `roomAnchor` fournit le point intérieur qui manquait
  (centroïde s'il est dedans, sinon balayage). `furnitureInRoom` rattache un meuble au `roomId`
  quand il désigne une pièce existante, à sa position quand il est orphelin.
- `SceneEdits.workshop` (facultatif, sans migration) — la pièce ouverte vit dans les éditions du
  projet : rouvrir le projet rouvre la pièce. Opération `workshop-room`, annulable comme les
  autres. Un document enregistré avant ce ticket n'a pas ce champ et s'ouvre comme avant.
- `RoomChooser` — « Choisissez la pièce à aménager » : les pièces réelles du niveau, avec nom,
  surface et une miniature tirée des polygones du plan. C'est ce que « Aménager » et « Intérieur »
  affichent quand aucune pièce n'est active, au lieu de basculer dehors.
- `WorkshopBar` — projet / niveau / pièce en permanence, avec « Changer de pièce » et « Toute la
  maison ». Le `<details>` replié n'est plus le chemin principal ; il reste accessible dans le
  sélecteur pour créer une pièce cotée ou délimiter une zone.
- **`Intérieur` n'est plus le mode présentation.** `roomView` (`top`/`cut`/`interior`) pilote la
  vue de travail ; `presentation` reste réservé à l'export et au rendu. On édite donc réellement
  depuis l'intérieur de la pièce.
- **`Ajouter` est un aller simple vers le catalogue**, et une barre « ← *Pièce* / Catalogue » reste
  affichée tant qu'une pièce est ouverte : une fenêtre sélectionnée ne piège plus l'inspecteur.
- **`addFurniture` pose au point intérieur** de la pièce active et lui attache le meuble.

## Vérifié au navigateur, sur une copie de Villa Mimoun

Voir `browser/parcours-preuve.json`, `browser/non-regression-preuve.json`,
`browser/objet-personnel-preuve.json` et les captures `browser/parcours-*.png`.

## Limites conservées

- Le catalogue GLTF actuel ne porte **aucune variante de couleur** : la finition se change sur les
  modules de cuisine et sur les menuiseries, pas sur un canapé GLTF. Rien n'a été inventé pour le
  masquer.
- Le cadrage intérieur choisit un point de vue dégagé ; sur une petite pièce il reste proche d'un
  angle. `roomCamera` n'a pas été retouché.
- Les réserves architecturales du dossier Mimoun (10 éléments à confirmer) restent des réserves.
- Le path tracing n'a pas été touché.
