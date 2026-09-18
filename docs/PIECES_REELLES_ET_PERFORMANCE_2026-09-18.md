# Pièces réelles et Studio fluide — 18 septembre 2026, preview uniquement

Base `dc04522` (elle-même sur `d34a74c`), branche `fix/atelier-projets-existants`, worktree
`/tmp/real3d-atelier-integration`. Aucun déploiement, aucun appel IA, aucune écriture dans les
données de production.

## 1. Ce qui n'allait pas, mesuré

Sur une copie de Villa Mimoun créée par la duplication du produit, l'atelier proposait **six
« pièces »** : `Pièce 1, 2, 3` au rez-de-chaussée et à l'étage. Ce ne sont pas des pièces.

| Ce que l'atelier appelait pièce | Ce que c'est réellement |
|---|---|
| `level-0:room-3` — 0,89 m², large de 10 cm sur 9 m | une **épaisseur de mur** |
| `level-0:room-1` et `room-2` — 24,0 et 23,9 m² | Chambre 3 et Chambre 2, les seules refermées par hasard |
| `level-1:room-3` — 85,2 m² | le **vide sur rez-de-chaussée** et l'escalier, pas une pièce |
| Salon, Cuisine, Coin feu, Chambre 1, Dressing ×3, Personel, Suite parentale | **jamais détectés** |

### Cause 1 — le mauvais détecteur était préféré, sans jamais être comparé

Le produit a deux lectures de pièces. `roomsFromWalls` parcourt les faces du graphe planaire :
exacte, mais elle exige un graphe **fermé**. Une planche de maçonnerie interrompt ses murs à chaque
porte et à chaque baie ; le parcours n'y referme presque rien. `enclosedRoomsFromWalls` inonde une
grille et rebouche les passages : c'est elle qui trouve les pièces d'un vrai plan.

`reconstructBuilding` écrivait `exact.length > 0 ? exact : inondation`. Trois faces accidentelles
suffisaient donc à écarter l'inondation. Mesuré sur le dossier réel :

```
level-0 — 102 murs   roomsFromWalls : 3 cellules (24,0 / 23,9 / 0,9 m²)
                     inondation     : 13 cellules, puis 23 à grille fine
level-1 —  35 murs   roomsFromWalls : 0 cellule     inondation : 3 cellules
```

### Cause 2 — l'enveloppe n'était faite que de maçonnerie

Une villa contemporaine referme son séjour avec des **baies**. Le repérage menuiserie du dossier
porte `level-0-sh8` (châssis aluminium de 5,53 m) et `level-0-sv0` (3,00 m) : mesurés, documentés,
présents dans le plan sous `facadeSpans` — et absents de `walls`. L'inondation s'échappait par là.

```
level-0 murs seuls              : 23 cellules, 181 m², Salon et Coin feu introuvables
level-0 murs + baies de façade  : 25 cellules, 299 m², Salon 81,9 m², Coin feu 35,6 m²
level-1 murs + baies de façade  : Suite parentale 23,0 m² (introuvable sans elles)
```

### Cause 3 — les noms étaient lus, puis jetés

`extractPdfVectorPage` lit déjà la couche texte de la page, et `looksLikeSpaceLabel` sait
reconnaître un nom d'espace : le chemin **image** s'en sert pour nommer ses pièces
(`rasterRoomsFromWalls`), le chemin **PDF vectoriel** ne les gardait pas. La page 3 du dossier Mimoun
écrit pourtant, noir sur blanc : Salon, Cuisine, Coin feu, Chambre 1, Chambre 2, Chambre 3,
Dressing ×3, Personel ; la page 4 : Suite parentale, Dress.

### Cause 4 — le lag

Trois travaux refaits pour rien, tous mesurés et non supposés :

1. `roomCamera` comparait chaque point échantillonné à tous les autres, 36 fois : **392 à 452 ms par
   pièce**, sur le fil principal, à chaque changement de pièce.
2. `ProjectPlanScene` recalculait l'isolation de la pièce (`isolateRoomView`) **à chaque rendu**, en
   rendant des objets neufs : `LevelGroup` est mémoïsé sur sa vue, donc toute la géométrie du niveau
   était reconstruite dès qu'un état sans rapport changeait.
3. Les quatre plans de coupe de la vue de travail étaient recréés **en ligne dans le JSX** : l'effet
   qui les installe sur le renderer se rejouait à chaque rendu, avec quatre `THREE.Plane` neufs,
   pour des bornes rigoureusement identiques.

## 2. Ce qui a été fait

- **`src/lib/building/room-cells.ts`** (nouveau, pur) : un seul moteur de cellules. Les deux lectures
  sont faites, leur **surface réellement habitable** est comparée, la meilleure gagne ; à égalité le
  parcours exact l'emporte. Une cellule mérite d'être une pièce si elle a la surface (≥ 4 m²) **ou**
  un nom écrit ; dans tous les cas une largeur de passage ≥ 60 cm au contour d'inondation — ce qui
  élimine les bandes d'épaisseur de mur, les gaines et les résidus. Ce qui reste petit et sans nom
  est conservé `needs_confirmation`, jamais supprimé : un WC non nommé existe.
- **Les baies de façade documentées ferment l'enveloppe** au même titre que les murs, pour la
  détection seulement. Aucune maçonnerie n'est créée, déplacée ni modifiée.
- **`src/lib/plan-import/space-label-reader.ts`** (nouveau) : relit la **couche texte** des planches
  déjà enregistrées du projet, retient ce qui a la forme d'un nom d'espace, le replace avec le
  calage que le projet porte déjà (`architecturalSources[].offset`, `pdfEvidence.metresPerPoint`), et
  raccorde une deuxième ligne centrée dessous (« Suite » / « parentale »). Aucun trait relu, aucune
  IA, aucun PDF réimporté. Déclenché une fois à l'ouverture, quand le plan ne porte encore aucune
  fiche d'espace.
- **Priorité de nommage** : nom écrit sur le plan (`documented`) > pièce posée par l'utilisateur >
  `Pièce N` renumérotée dans l'ordre d'affichage. Un nom **inféré n'est jamais présenté comme
  documenté** : la carte porte l'étiquette « plan » uniquement quand le dossier l'écrit.
- **Un nom posé sur un ouvrage nomme l'ouvrage** : « Escalier » écrit contre l'emprise de l'escalier
  que le plan porte déjà ne rebaptise pas le séjour en « Salon / Escalier ». Deux conditions
  vérifiables — le texte reprend le nom de l'ouvrage, et il est posé contre lui.
- **Fiches d'espaces par niveau** : un étage se superpose au rez-de-chaussée ; confrontées à toutes
  les pièces, « Suite parentale » tombait dans le coin feu du dessous.
- **Sélecteur de pièces** (`RoomChooser`) : groupé par niveau, nom, surface, portes et fenêtres,
  empreinte 2D du niveau avec la pièce en évidence, « à confirmer » rangé à part, et les noms que la
  géométrie ne referme pas dits tels quels avec un bouton **Corriger la limite**.
- **Vue intérieure** : dégagement visé de 1,10 m (ramené à ce que la pièce permet) au lieu de 30 cm,
  et deux grilles bornées au lieu d'une comparaison de tous les points entre eux.
- **Fluidité** : isolation de pièce et plans de coupe mémoïsés ; côté « intérieur » d'un mur calculé
  une fois au lieu de soixante fois par seconde et par mur ; `AdaptiveDpr` + `AdaptiveEvents` avec
  `performance={{min:.55}}`, **déclenchés** par la caméra (`OrbitControls regress`) et par le gizmo
  (`onObjectChange` → `performance.regress`) — pendant un geste, la définition de rendu baisse et le
  survol cesse de lancer des rayons, la pleine définition revient 180 ms après. Posés seuls, sans
  ces deux déclencheurs, ils ne faisaient rien : c'est ce que la première mesure a montré.
  **Aucune donnée, aucun matériau, aucun export n'est dégradé** (`fullExport` reste hors du
  mécanisme).
- **Migration** : `BUILDING_RECONSTRUCTION_VERSION` 2 → 3. Seules les pièces qui portent
  l'**empreinte exacte** d'un ancien détecteur sont redéduites à l'ouverture : `{ source: "computed" }`
  sans fournisseur (parcours de faces), ou aucune provenance avec le statut `inferred` et la note
  « pièce déduite des murs qui la ferment » (ancienne inondation). Toute autre pièce — posée par
  l'utilisateur, rendue par une analyse, issue des supports CAO — traverse la reconstruction
  intacte. Une première version de cette règle, plus large, supprimait les pièces sans provenance
  d'une analyse : les tests de persistance l'ont attrapée, elle est corrigée et couverte.
- **La relecture des noms n'a lieu qu'une fois** : une lecture qui ne trouve rien est enregistrée
  comme telle (liste vide), sinon un dossier sans noms rouvrirait ses PDF à chaque ouverture.

## 3. Villa Mimoun avant / après

29 pièces au lieu de 6, dont **12 portent le nom écrit dans le dossier** :

| RDC | Étage 1 |
|---|---|
| Salon 81,9 · Coin feu 35,6 · Cuisine 22,4 · Chambre 1 20,2 · Chambre 3 19,9 · Chambre 2 19,6 · Dressing 8,8 · Dressing 8,6 · Personel 6,8 · Dressing 2,4 + 9 pièces sans nom lu (4,1 à 12,1 m²) + 6 espaces à confirmer (1,3 à 3,4 m²) | Vide sur RDC 89,8 · Suite parentale 23,0 · Dress 17,7 + 1 pièce sans nom lu |

Invariants du dossier **inchangés** : 137 murs reconstruits, 39 ouvertures, 3 FacadeSpan,
escalier intérieur + escalier extérieur documenté, 9 dalles / 5 couvertures.

Les trois « Terrasse » du RDC restent sans espace clos : elles sont **hors de l'enveloppe**, ce que
le diagnostic dit (`unresolved_geometry`) au lieu de l'inventer.

## 4. Fluidité mesurée

Serveur sans GPU (Chromium + SwiftShader, 1440 × 900) : les valeurs absolues ne sont pas celles
d'une machine utilisateur. Ce qui compte est la comparaison, faite ici sur une **scène identique** :
même copie migrée, même pièce (Salon, 81,9 m²), même canapé, ancien build `.next-atelier5` contre
build final `.next-atelier11`, en alternance, chaque passe prenant la médiane de 3 répétitions.

| | ancien code (2 passes) | nouveau code (4 passes) |
|---|---|---|
| Caméra dans la pièce | 19,1 · 19,7 fps | 29,1 · 30,5 · 30,8 · 15,0 fps |
| Repos dans la pièce | 10,1 · 11,0 fps | 11,6 · 10,7 · 11,2 · 11,4 fps |
| Glisser d'un objet | 10,6 · 31,3 fps | 22,6 · 24,8 · 21,5 · 20,6 fps |
| Changement de pièce (clic → bandeau) | 253 · 332 ms | 376 · 166 · 244 · 234 ms |

Lecture honnête : la caméra gagne nettement sur 3 passes sur 4 ; le repos ne change pas (le Studio
rend en continu, rien n'a été touché là) ; le glisser de l'ancien code varie du simple au triple
d'une passe à l'autre, **aucun gain n'y est donc prouvé** sur ce serveur. Ce qui est mesuré de façon
déterministe, hors GPU :

- cadrage d'une pièce (`roomCamera`) : **392 à 452 ms → 19 à 28 ms** par pièce (Node, dossier réel) ;
- dégagement de l'œil : Salon 2,66 m, Cuisine 1,40 m, Suite parentale 1,33 m du mur le plus proche
  (l'ancien seuil tolérait 0,30 m) ;
- catalogue : ouverture en 152 à 308 ms, aucune tâche longue au-delà de 90 ms ;
- premier chargement d'un projet migré (relecture des noms + reconstruction, une seule fois) :
  5,0 à 5,6 s, contre 3,9 à 6,5 s pour l'ancien code sans migration — dans le bruit.

La sonde `window.__studioProbe` (draw calls, triangles, meshes visibles) est présente dans le build
de preview (`NEXT_PUBLIC_STUDIO_PROBE=1`) : ouverte dans la console d'une vraie machine, elle donne
les chiffres que ce serveur ne peut pas donner. Absente de tout build sans ce drapeau.

## 5. Parcours navigateur (copie neuve, build final)

Aménager → liste RDC / Étage 1 avec les vrais noms → **Salon** → Intérieur (œil à 1,60 m) →
catalogue → canapé posé dans le Salon → déplacé de 1,69 m à la souris → Fait → **Cuisine** (œil à
1,60 m) → cuisine droite, 5 modules rattachés à la Cuisine → rechargement : éditions et plan
identiques → retour au Salon : canapé présent, à la position du geste, dans le polygone du Salon →
Étage 1 → **Suite parentale** (œil à 1,60 m du sol de l'étage). Zéro erreur console/page.

Non-régression : rectangle (glisser 1,85 m, cuisine, save/reload) ; L (glisser 2,22 m, sélection
conservée) ; DWG toujours proposé (`.dwg` dans le champ, formats affichés) ; GLB personnel importé,
posé et conservé dans le Coin feu ; fenêtre existante de la Cuisine 2,20 → 2,10 m, Annuler, Refaire ;
atelier et catalogue mobiles (390 px) ; 407 tests ciblés, 406 réussis, 1 ignoré, 0 échec.

## 6. Limites assumées

- **Glisser au doigt d'une poignée** : toujours non reproduit par l'automate tactile de ce serveur
  (déjà signalé au chantier précédent).
- Un objet peut toujours être envoyé à 999 m par le champ « Position X » sans message : défaut
  antérieur, hors de ce chantier.

- Le nommage ne vaut que pour un dossier qui **écrit** ses noms. Là où le plan ne dit rien, l'atelier
  affiche `Pièce N` — il n'invente ni « Salon » ni « Chambre ».
- « buanderie », écrit tout en minuscules sur la planche, est écarté par la règle de vocabulaire
  existante (`looksLikeSpaceLabel` : un nom de pièce commence par une majuscule). Cette règle protège
  d'autres planches des fragments de phrase ; elle n'a pas été touchée dans ce chantier.
- Les mesures de fluidité sont prises sur un serveur **sans GPU** (SwiftShader) : les valeurs
  absolues ne sont pas celles d'une machine utilisateur, seules les comparaisons avant/après le sont.
