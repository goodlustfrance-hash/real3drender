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

Galerie du preview : **http://localhost:3012/revue-atelier/index.html** (captures avant/après et
mesures brutes). Le port 3002 est resté occupé par le preview path tracing précédent, qui n'a pas
été arrêté.

| Critère | Mesure |
|---|---|
| Choisir une pièce | 6 pièces proposées, RDC et Étage 1 |
| « Intérieur » RDC | œil (42,42 ; 1,60 ; 23,88) **dans `level-0:room-1`**, 1,60 m au-dessus du sol |
| « Intérieur » Étage 1 | œil (31,23 ; 6,05 ; 22,19) **dans `level-1:room-3`**, 1,60 m au-dessus du plancher |
| Catalogue | 62 objets, 13 catégories, visible au clic sur « Ajouter » |
| Canapé posé | (40,05 ; 21,34), `roomId = level-0:room-1` |
| Déplacement à la souris | **1,90 m**, sélection conservée (« Canapé 2 places ») |
| Rotation à la souris | −5° puis 65° et 80° sur les essais précédents, même geste |
| Taille | échelle X 1 → 1,25 |
| Finition | module de cuisine « Bleu nuit et bois » ; menuiserie en anthracite |
| Fenêtre existante du dossier | 4,10 m → 4,00 m, finition `#39434b`, retour à la pièce possible |
| Cuisine | « Cuisine droite », 5 modules, tous rattachés à la pièce |
| Annuler / Refaire | `blue` → `null` → `blue` |
| Enregistrer / recharger | éditions **identiques**, plan **identique**, pièce rouverte |
| Changer de pièce, changer d'étage | Pièce 2 vide, Étage 1 vide, premier aménagement intact |
| GLB personnel | importé, posé dans la pièce, conservé après rechargement |
| Rectangle / L | atelier, intérieur, catalogue, drag (1,75 m / 2,05 m), cuisine, save/reload |
| DWG | `accept=".pdf,.png,.jpg,.jpeg,.webp,.svg,.dxf,.dwg,.ifc"`, DWG annoncé à l'écran |

Zéro erreur console, page ou HTTP sur le parcours complet.

Voir `browser/parcours-preuve.json`, `browser/non-regression-preuve.json`,
`browser/dwg-et-L-preuve.json`, `browser/objet-personnel-preuve.json`,
`browser/tactile-preuve.json` et les captures `browser/parcours-*.png`.

## Limites conservées

- Le catalogue GLTF actuel ne porte **aucune variante de couleur** : la finition se change sur les
  modules de cuisine et sur les menuiseries, pas sur un canapé GLTF. Rien n'a été inventé pour le
  masquer.
- Le cadrage intérieur choisit un point de vue dégagé ; sur une petite pièce il reste proche d'un
  angle. `roomCamera` n'a pas été retouché.
- Les réserves architecturales du dossier Mimoun (10 éléments à confirmer) restent des réserves.
- **Tactile : non prouvé ici.** L'atelier, le sélecteur de pièces, le catalogue et le placement
  sont vérifiés à 390 px avec émulation tactile, et les poignées de manipulation sont bien présentes
  en vue intérieure sur mobile (`browser/mobile-03-ajout.png`) — ce qui était impossible avant ce
  ticket. Le glisser d'une poignée AU DOIGT n'a pas été reproduit par le harnais : dans le
  navigateur sans GPU du serveur, les gestes synthétisés atteignent la caméra et non la flèche de
  ~10 px. À rejouer sur un vrai téléphone.
- Un objet peut être envoyé à 999 m du plan par le champ « Position X » sans aucun message. Défaut
  **antérieur** à ce ticket, hors périmètre : `validateFurnitureEdit` ne borne pas la position au
  plan. Le chevauchement d'un mur, lui, est bien annoncé (« Mur proche 1 : −77 cm · chevauchement »).
- `tests/plan-analysis.test.ts` échoue sur 7 assertions **sur le commit de base lui-même**
  (`85 !== 78` : le catalogue commun réel contient plus de produits que le compte figé dans le
  test). Vérifié à l'identique dans `/var/www/real3drender` sans aucune de ces modifications.
- Le path tracing n'a pas été touché.
