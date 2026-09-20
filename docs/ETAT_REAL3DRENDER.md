## Incident du 20 septembre 2026 : 14 projets supprimés, miroir « disparu » — corbeille serveur et rail mural

**Perte de données (P0).** Entre 01:07 et 01:10 UTC, 14 projets du compte propriétaire ont été
supprimés UN PAR UN par la route produit `DELETE /api/projects/<id>` (fiche, documents, rendus et
vidéos emportés ensemble — signature de cette route, pas d'un `rm`), au rythme d'une personne
(Nighty Nine 01:07:57, « Photo — 3 septembre » 01:09:20, dernier à 01:10:23 ; ALBA2 ouvert au Studio
à 01:10:01). À 01:00:44, après la suppression du compte de contrôle du déploiement, les 27 projets
étaient présents et identiques (27/27) ; aucune commande, aucun navigateur automatisé, aucune autre
session d'agent, aucune connexion SSH, aucun cron sur le serveur entre 01:01 et 01:16. La requête
venait donc d'un client EXTERNE porteur d'une session valide du propriétaire. Qui tenait cette
session n'est lisible que dans `/var/log/nginx/access.log` (réservé à root). Le code ne contenait
aucune suppression inter-comptes ; il contenait une suppression DÉFINITIVE et SANS TRACE.

- Restauration : `scripts/restore-projects.ts` (`src/lib/ops/selective-restore.ts`) — par identifiant,
  uniquement ce qui est absent, copie exclusive, propriétaire vérifié, empreinte vérifiée, dry-run
  par défaut. 14/14 projets et 32 fichiers revenus depuis `backups/data-20260920T004122Z.tar.gz` ;
  aucun fichier préexistant modifié. État d'avant : `backups/incident-before-restore-20260920T140443Z*`.
- Garde-fou : `src/lib/projects/project-trash.ts`. Supprimer un projet (ou un compte) DÉPLACE tout
  dans `data/.trash/<horodatage>-<projectId>/` (même arborescence que `data/`, donc restaurable par
  le même outil) et l'inscrit dans `data/deletion-journal.jsonl` : acteur, propriétaire, projet,
  chemins, heure, adresse, navigateur. Propriété relue sur le disque au moment du déplacement ;
  identifiants UUID uniquement ; chemin vide, racine, parent ou voisin de même préfixe refusés ;
  dry-run. La corbeille n'est jamais purgée automatiquement (disque à surveiller).
- `deleteAccount()` refuse tout identifiant non UUID (un identifiant vide aurait visé
  `data/renders/` entier), revérifie le propriétaire de chaque projet listé et le périmètre de chaque chemin.

**Miroir qui disparaît (P1).** Il n'était pas supprimé : dans le projet réel, l'un des deux miroirs
est enregistré sur la FACE ARRIÈRE de son mur, dos au Salon. Deux causes, reproduites en test :
la flèche « gauche » (pas de 20 cm) pointait à travers une cloison de 15 cm et `mountOnNearestWall`
choisissait la face du côté du point ; au doigt, l'objet glissait sur le plan HORIZONTAL de sa
hauteur, vu par la tranche à hauteur d'œil, et le relâchement le raccrochait « au mur le plus
proche » d'un point tombé derrière le mur. Désormais un objet mural a un RAIL
(`wallMountRail`, `placeOnWallRail`, `moveWallMounted` dans `furniture-placement.ts`) : son mur (segments alignés
fusionnés), sa face, l'intervalle utile borné par les murs qui butent sur cette face ; il s'arrête
contre le tableau d'une baie et la franchit quand le doigt a passé son milieu ; une face n'est
acceptée que si elle regarde la pièce ouverte (point 30 cm devant la face — le contour réel d'une
pièce est en retrait de la face finie). Le doigt et la souris glissent sur le plan que le regard
coupe franchement (`wallDragPlane` : plan du mur de face, plan horizontal vu de dessus), un seul axe
par geste (le long du mur OU la hauteur). Un miroir déjà perdu revient dans la pièce au premier
déplacement. Preuve navigateur (390 × 844, tactile CDP, `browser/35-miroir-mobile.mjs`) : 17/17.

## Deret complet, matériaux sur toute surface, flèches qui suivent l'écran — 19 septembre 2026, preview uniquement

Le correctif « DWG fidèle » avait cessé d'extruder en murs les traits FINS des calques de murs ; il les
jetait. Or sur le plan d'étage du dossier réel, ces traits dessinent les toits du rez-de-chaussée, et
la piscine n'entrait dans aucune région. Désormais chaque géométrie est CLASSÉE, plus jamais écartée
sur sa seule épaisseur de trait : `cad-walls.ts` rend les traits vus libres (`seenInk`) ;
`cad-roofs.ts` en lit les emprises fermées — arêtiers = toit à pans (pans dessinés, pente SUPPOSÉE
30°, annoncée), « TERRASSE NON ACCESSIBLE » = toit plat, « TERRASSE » = terrasse — et les pose sur
le niveau SOUS celui qui les dessine, en refusant avec sa raison ce qui est hors du bâtiment ou trop
étroit ; `cad-site.ts` lit, dans le CADRE de planche du rez-de-chaussée et sur tous les calques
(la piscine du dossier est sur un calque « Arbre-2 »), les polygones fermés qui portent un mot :
piscine (le contour qui contient tous ses repères), margelle, bassins, terrasses, jardins ; aucune
parcelle n'est inventée. Même conversion pour le parcours par régions et le fichier entier
(`cadLevelPlan`). La fidélité est jugée en trois verdicts — structure, toiture, site — et un modèle
sans toit ou sans piscine alors que le dessin les montre échoue. Fichier réel : 8 toits (2 à pans),
piscine 38,4 × 16 m et sa margelle, 3 bassins, 5 terrasses, 4 jardins, 0 mur de plus.

Matériaux : terrain, jardins, terrasses, bassins, dalles, plafonds, couvertures et toits n'avaient
AUCUN gestionnaire de clic — dans R3F un tel maillage est transparent au pointeur, donc cliquer le
jardin sélectionnait le mur derrière, et « mettre du gazon » était impossible. Ce sont maintenant
des entités (`scene-surfaces.ts`, type `surface`), sélectionnables, nommées dans le panneau, avec
la famille « Extérieur » ouverte d'office ; une seule commande `surface-material`, souris et doigt,
enregistrée avec le projet. Sélectionner depuis « Décorer » ne referme plus le panneau.

Tactile : le glisser passe par une projection unique et testée (`pointer-drag.ts`, sept caméras,
sol et étage) ; la rotation prend son sens du côté du plan où se trouve la caméra ; et les flèches
« Déplacer » du panneau, qui suivaient les axes du PLAN (caméra retournée : « → » partait à gauche),
suivent maintenant l'ÉCRAN (`nudgeOnScreen`). Aucun déploiement, aucun appel IA.

Recette navigateur du 19/09 (preview, SwiftShader), enregistrement + rechargement compris : Deret
importé par l'interface — 8 toits (2 à pans) à z = 2,75, piscine 38,4 × 16 m et 3 bassins sous le
sol, margelle + 5 terrasses + 4 jardins, tous présents dans la scène avant et après rechargement,
trois verdicts « fidèle » ; souris 1440 × 900 — gazon, peinture de mur (maison entière et dans la
pièce), parquet du Salon appliqués, enregistrés, relus et rendus ; doigt 390 × 844 — 12 glissers
(dessus, caméra passée de l'autre côté, vue intérieure) suivent le doigt, position relue après
rechargement. Seul défaut trouvé : la grille de référence, posée à z = 0, se dessinait par-dessus
l'eau de la piscine vue de dessus ; elle n'est plus montée quand le dossier dessine un site.
Observé, non corrigé : un glisser commencé pendant que « Enregistrement… » est affiché est ignoré.

Recette rejouée sur la build finale du preview (`.next-atelier21`), projets NEUFS : Deret réimporté
par l'interface — 366 murs [92, 236, 38], exactement ceux de a365006, plus 8 toits, 4 bassins et
10 surfaces (15 contrôles verts) ; matériaux à la souris sur une copie vierge (13 verts — les 2 KO
de la passe précédente venaient d'un projet déjà peint au même endroit) ; glisser au doigt (13 verts,
refus de collision observé) et à la souris (9 verts, vue de dessus seulement).

Deux échecs de build, tous deux d'environnement et non de code. (1) Tailwind v4 parcourt tout ce que
`.gitignore` n'écarte pas : les builds isolés `.next-atelier*` et `.next-dev` (5,4 Go ici) étaient
lus à chaque compilation — worker à 6,4 Go puis tué ; ignorés, la compilation prend 50 s pour 2 Go.
(2) La génération statique dépend du dossier `data/projects` : avec les 367 Mo du bac à sable, le
tas de 2 Go du worker déborde à la page 0/111 ; avec `PROJECT_DATA_DIR` pointé sur un dossier vide
le temps du build, elle passe en 1,9 s. Constat par mesure, lecteur non identifié : trouver la page
qui charge les projets au build reste à faire — la production
(138 Mo de projets) s'en approchera en grossissant.

## DWG fidèle et Studio téléphone — 19 septembre 2026, preview uniquement

Un vrai DWG de villa (trois planches côte à côte : sous-sol, rez-de-chaussée, étage) donnait 364 murs,
47 « pièces » et une maison méconnaissable. Cinq causes, toutes dans la chaîne DWG → régions →
niveaux → murs : les titres rattachés au dessin voisin (le sous-sol pris pour une copie du
rez-de-chaussée, « plan ETAGE » sans niveau écarté en silence) ; les traits FINS des calques de murs —
jardinières, pergola, toitures vues d'en haut — extrudés en murs de 2,5 m ; le sous-sol posé au sol
et la maison montée d'un étage ; le recalage abandonné dès qu'un axe manquait ; et l'aperçu des vues
qui débordait la pile sur 200 000 points, d'où une API `/vues` en erreur et un fichier bloqué au rôle
« maquette BIM ». Corrigé : cadres de planche (chaque titre légende son cadre), épaisseurs de trait
lues dans le DXF (trait coupé ≥ 0,25 mm = mur ; trait fin libre = élément vu), rez-de-chaussée à
l'altitude 0, position de planche pour l'axe ambigu, et un JUGE (`cad-fidelity.ts`) qui mesure
chaque niveau contre ses traits coupés et refuse explicitement une reconstruction mêlée d'îlots.
Résultat sur le fichier réel : 3 niveaux, 92/236/38 murs, fidélité 91-95 %, bâtiment d'un seul tenant.
Outil : `node --experimental-strip-types scripts/cad-overlay.ts <plan.dwg> <sortie>` (régions,
source, modèle, superposition par niveau) ; test sur fichier réel : `REAL3D_REAL_DWG=… npm test`.

Téléphone : « RDC » et « Étage 1 » étaient gris de 10 px sur fond transparent, masqués dans une pièce,
sous des rangées de pastilles qui défilaient. Une seule barre au pouce (Pièce, Intérieur/Dessus,
Ajouter, Plus), niveaux sur fond plein à 44 px et 5,6-13,7:1 de contraste, volet du bas pour le
choix de pièce et le catalogue. Mesuré à 360, 390 et 412 px. Aucun déploiement, aucun appel IA.

## Finition produit : pièces d'eau, vues de pièce, téléphone — 19 septembre 2026, preview uniquement

Le dossier Villa Mimoun DESSINE ses sept pièces d'eau (cuvettes, vasques, lavabos) sans jamais les
écrire : aucune « Salle de bain » n'apparaissait. Les appareils sanitaires sont maintenant relevés
une fois sur les planches (ovales et demi-ovales mesurés, `plan.sanitaryFixtures`) et nomment
« Salle de bain » ou « WC » les pièces sans nom écrit ; les passages étroits qui desservent
plusieurs portes deviennent « Couloir ». Ces noms restent « d'après le dessin », jamais au-dessus
d'un nom écrit, et sont posés sans recalcul de géométrie ni d'identifiant.

Les « plaques » des vues intérieures étaient le fond de la scène vu par des trous : menuiseries,
plafonds et pièces voisines retirés de la vue, murs gardés par simple proximité (doublages voisins,
murs de 11 m) avec un côté intérieur indéterminé, donc parement de façade rouge à l'intérieur. La
vue de pièce garde désormais les murs qui la LONGENT (recouvrement du contour), coupe leurs
menuiseries avec eux, et la vue Intérieur montre ce qui l'entoure, son plafond et le volume en double
hauteur. La toiture de l'étage couvre enfin la suite parentale et son dressing (les baies de façade
ferment l'emprise, version de reconstruction 4). Caméra intérieure « vue d'agence », aimantation
murale par la face, objet saisi et tourné au doigt, téléphone « scène d'abord » (87 % de l'écran).
Aucun déploiement, aucun appel IA.

Diagnostic des pièces par niveau : `npm run rooms:diagnostic -- <data> <projet> <sortie>`.

## Livraison atelier : pièces, placement, objets muraux — 18 septembre 2026, preview uniquement

Les pièces déduites ont un identifiant tiré de leur géométrie (plus de rang renuméroté) et les
références d'un projet sont recalées une fois à l'ouverture ; la Suite parentale s'affiche fermée par
sa baie B-2, face intérieure neutre. Un contrat de placement unique empêche tout objet d'entrer dans
un mur (glisser ramené contre la face, saisie refusée avec sa raison, « X = 999 » refusé) et pose les
objets muraux sur la face d'un mur, à leur hauteur. Recette complète sur une copie neuve de Villa
Mimoun, zéro erreur. [Rapport](LIVRAISON_ATELIER_2026-09-18.md). Aucun déploiement.

## Pièces réelles et Studio fluide — 18 septembre 2026, preview uniquement

Sur une copie de Villa Mimoun, l'atelier proposait « Pièce 1, 2, 3 » : une épaisseur de mur de
0,89 m², deux chambres refermées par hasard, et à l'étage le vide sur rez-de-chaussée. Salon,
Cuisine, Coin feu, Chambre 1 et la Suite parentale n'étaient tout simplement pas détectés, alors que
la planche du dossier écrit leurs noms. Trois causes mesurées : la reconstruction préférait le
parcours de faces exact dès qu'il rendait une seule face, sans jamais le comparer à l'inondation de
grille ; l'enveloppe ne comptait que la maçonnerie, en ignorant les baies de façade documentées qui
ferment réellement un séjour ; et les noms lus dans le PDF étaient utilisés pour vérifier l'échelle,
puis jetés. Côté fluidité, le cadrage d'une pièce coûtait 392 à 452 ms sur le fil principal, et
l'isolation de la pièce comme les plans de coupe étaient recalculés à chaque rendu.

Résultat sur le dossier réel : **29 pièces au lieu de 6, dont 12 portant le nom écrit dans le
dossier**, invariants du dossier inchangés (137 murs, 39 ouvertures, 3 FacadeSpan, escaliers,
dalles). [Rapport, mesures et limites](PIECES_REELLES_ET_PERFORMANCE_2026-09-18.md). Aucun
déploiement, aucun appel IA, aucune écriture dans les données de production.

## Atelier sur les projets déjà importés — 18 septembre 2026, preview uniquement

Sur une copie de Villa Mimoun créée par la duplication du produit, « Aménager » ouvrait DÉCORER et
« Intérieur » laissait la caméra à ~95 m du bâtiment, dans aucune pièce : aucune pièce n'était
jamais active, et la vue caméra extérieure enregistrée du projet restait en place. La pièce ouverte
vit désormais dans les éditions (`SceneEdits.workshop`, facultatif, sans migration) et se résout par
sa géométrie quand la reconstruction renumérote les pièces ; « Aménager » et « Intérieur » ouvrent
le sélecteur de pièces au lieu de basculer dehors ; « Intérieur » n'est plus le mode présentation,
donc on édite réellement depuis l'intérieur. Parcours complet rejoué au navigateur sur la copie
Mimoun (RDC et étage, drag souris 1,90 m, fenêtre 4,10 m éditée, cuisine, GLB personnel,
save/reload identique) ; rectangle et L non régressés ; DWG toujours proposé à l'import.

[Rapport, preuves et limites](ATELIER_PROJETS_EXISTANTS_2026-09-18.md). Aucun déploiement, aucun
appel IA, aucune écriture dans les données de production.

## Reprise sur le nouvel ordinateur — clôture du micro-ticket atelier

Preview actuel **3002**, code `39372b4`, build optimisé `.next-atelier-mobile-preview`. Le cadrage automatique était déjà validé à 13:11 ; cette reprise corrige le chevauchement mobile empêchant « Fait ». Validation finale 1440/1280/390 px, gestes tactiles, export WebGL et conservation exacte du plan/des éditions réussis. Aucun déploiement ni appel payant. **Conformité exhaustive au cahier : PARTIEL.**

Voir [le rapport actualisé](ATELIER_REPRISE_2026-09-15.md) et [la galerie preview](http://localhost:3002/revue-livraison/atelier-reprise.html). Les indications historiques ci-dessous (ffdf5e7, 3013 ou cadrage encore en cours) ne décrivent plus le preview actif. Tous les anciens travaux sont conservés.

## Reprise de conformité atelier — 15 septembre 2026

Références utilisateur intégralement lues et capture examinée. Copies stables dans ce worktree : [cahier](references/atelier3d/PROMPT_CODEX_Real3DRender_Atelier3D_par_piece.md), [capture](references/atelier3d/reference_ergonomie_piece.png), [empreintes](references/atelier3d/manifest.json). Archive extraite sans écrasement dans `/tmp/real3d-atelier-references-vlf0hpxy`.

Les indications 3002 et ffdf5e7 ci-dessous décrivent la livraison historique. L’atelier plus récent était testé sur 3013, copie `/tmp/real3d-atelier-browser`, build `.next-atelier-interaction`, changements locaux sur aa2a5ed. Le recadrage précédent a été réalisé à la souris dans le Studio, enregistré puis exporté directement, sans retouche externe. La conformité finale et le recadrage automatique sont en cours de vérification ; ne pas confondre la galerie historique avec cette application.

# Livraison intégrée Real3DRender — preview uniquement

**Statut global : partiel.** Le parcours local de correction, persistance et export est démontré. La correspondance architecturale complète du DWG et la génération photoréaliste ne sont pas déclarées validées.

## Référence et environnement

- Base préservée : `3e24f20ae2c0009e36b5c579df34667f6c765127`, revue de la copie propre `d22415a84aa41565468d809a3707bc3430d8d8d0`.
- Code effectivement servi : `ffdf5e783c3c063960af2ec5f53a755ee35e83c8` (les commits ultérieurs de documentation ne changent pas ce build).
- Projet de validation : `http://localhost:3002/projets/e8a4f500-b272-48d8-817e-41fd4c2c0239`.
- Branche de travail isolée : `fix/integrated-review`, répertoire `/tmp/real3d-integrated-review`.
- Le candidat antérieur, la copie de publication et les modifications en cours du répertoire serveur ont été préservés.
- Preview : `http://localhost:3002`, écoute uniquement `127.0.0.1:3002`.
- Répertoire : `/tmp/claude-1001/-var-www-real3drender/1abed0ba-bd43-41b5-a24e-fb231105cb6e/scratchpad/preview`.
- `preview-build.txt` indique le build et le commit effectivement servis ; `browser/preview-project-url.txt` indique le projet réimporté pour cette validation.
- Tunnel existant : `ssh -N -L 3002:127.0.0.1:3002 real3d@real3drender.com`. Utiliser le compte de test déjà autorisé, sans identifiant ni secret dans ce dossier.

Aucun déploiement de production, changement de branche dans le répertoire de production, redémarrage de PM2 production, changement de Nginx ou intervention sur aidarasa. Aucun push. Les builds ont été créés dans des dossiers distincts du worktree isolé, puis copiés dans le seul preview avant arrêt du seul PID vérifié sur 3002. Configuration et données existantes du preview préservées ; les seuls projets créés ou modifiés sont ceux de la validation avec le compte de test autorisé. Le constat initial du dépôt serveur reste `6e5ef23086ee5c91ddd938d21a900a1ebd456c24`, branche `master`, avec ses modifications locales : il ne désigne pas le code du preview livré.

Démarrage du build de livraison, **dans le répertoire preview** :

```sh
DWG_LOCAL_CONVERTER=/home/real3d/libredwg/bin/dwg2dxf \
NEXT_DIST_DIR=.next-integrated-source-review \
node node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3002
```

Cette commande suppose le port preview libre. Ne pas utiliser les scripts de déploiement production. Le marqueur `.integrated-review-commit` et `preview-build.txt` permettent d'identifier le code servi.

## Corrections effectivement réalisées

1. Petites cellules CAD : suppression du seuil arbitraire de 1,5 m² ; largeur utile, limites et accès utilisés ; cellules ambiguës conservées avec localisation. La planche réelle récupère deux cellules fermées de 1,427 m².
2. Réserves des ouvertures conservées quel que soit le fournisseur. Une ambiguïté sur l'existence ou l'hôte empêche la découpe ; une dimension d'aperçu reste explicitement provisoire. La confirmation utilisateur ne devient pas une preuve documentaire.
3. Géométrie construisible, correspondance au document et complétude séparées. Une collection de traits extrudables n'est pas qualifiée de bâtiment vérifié.
4. Panneau de vérification paginé sans troncature à 40 éléments : source CAD dans le même repère, localisation 3D, dimensions/hôte/type, exclusions motivées, prévisualisation des hauteurs de fenêtres, calibration CAD et confirmation d'un arc comme axe de mur. Historique et sauvegarde communs aux éditions Studio. Les exclusions de dalles précèdent leurs diagnostics et compteurs.
5. Même contrat de toiture pour le lecteur CAD et l'import interactif : traits de toiture inconnus conservés comme preuves, sans pièce ou extrusion pleine hauteur fictive. Les niveaux CAD réutilisent la hauteur d'aperçu de leur lecteur pour éviter un décalage entre murs et planchers ; elle reste non mesurée. Les métadonnées des réserves suivent le recalage et le niveau correspondant.
6. Présentation locale : ombres, UV métriques, limites de qualité, cadrage des niveaux isolés et vue de dessus corrigés. Export WebGL à résolution finale, attente des matériaux, conversion des couleurs/exposition puis téléchargement PNG. La capture retire les outils de travail. L'export et le canvas ont été comparés sur leurs pixels, hors contours. Le matériau choisi reste visible pendant la sélection du mur, avec vérification navigateur puis rechargement exact.
7. Rendu fidèle : contrôle obligatoire avec et sans décor, caméra des guides cohérente avec la capture, résultat rejeté/non comparable exclu des rendus exploitables et des sources vidéo. Identité utilisateur et règles de débit conservées ; pas de promesse de remboursement d'un appel fournisseur terminé.
8. Défaut raster préexistant reproduit : petits fragments détachés de texte devenus murs et faussant l'échelle. Ils restent maintenant des réserves localisées. Un plan mesurable sans ouverture demeure importable avec son diagnostic, sans ouverture inventée.

## Suite intégrée après 90d3aea / 62cdfad

Le code antérieur et les modifications plus récentes ont été conservés. Les commits ajoutent les outils manquants : `e8f0096` (prévisualisation des corrections architecturales et sources), `b5b4928` (couvertures séparées, pente et vides), `7e3925f` (commandes de toiture hors du SVG, défaut constaté lors de la confirmation navigateur). `5afb161` corrige les messages de complétude et distingue confirmation/découpe ; `4756de8` expose la plage de taille de motif déjà acceptée par le moteur. `3fc2d11` conserve le revêtement sélectionné et lui permet de recevoir les ombres ; `bdf93af` active les ombres des instances GLTF sans modifier les assets source.

- **Limites** : sélection d’un mur sur la source, extrémités accrochées aux points voisins et coordonnées ajustables ; aperçu sans sauvegarde, confirmation dans l’historique commun.
- **Dimensions verticales** : hauteur et altitude par niveau, décalage des niveaux supérieurs explicite et facultatif. Les murs déjà documentés ou confirmés individuellement conservent leurs dimensions. Une nouvelle saisie du niveau peut corriger sa confirmation précédente.
- **Toiture** : contours explicites, patios/trémies conservés, parties distinctes à plusieurs altitudes, pente simple ou deux pans, prévisualisation et retour aux couvertures provisoires. Aucun mur ni niveau habitable créé par une couverture.
- **Sources** : les 15 vues déjà extraites, dont coupes, façades et toiture, se consultent depuis Vérifier ; aucun réimport du DWG. Le contrôle final a montré que les miniatures omettaient les textes : `2466a6a` ajoute une option de revue avec annotations source échappées et localisées ; `ffdf5e7` complète les métadonnées de sa fixture. Les cotes 3.200/7.450 et 9.000/10.800/0.5% sont vérifiées dans les SVG réellement affichés. Les cartes de sélection ordinaires conservent leur comportement. Les DIMENSION linéaires sans mesure mise en cache retrouvent leur valeur à partir de leurs points de définition ; aucune cote angulaire inventée.
- **Présentation et choix IA** : vignettes d’ambiance ; conservation des choix explicites de fournisseur, modèle et facturation ; lecture locale de disponibilité sans appel de catalogue.

Les coupes contiennent notamment 3.200, 6.200, 7.450, 6.050, 4.700, 1.684 et 0.150 ; le plan de toiture contient 9.000, 10.800 et 0.5%. Ce ne sont pas des informations absentes. Leur correspondance exhaustive aux planchers, allèges, murs et pans n’est pas automatiquement démontrée. L’interface permet d’examiner ces sources et de saisir une décision ; elle ne rebaptise pas cette saisie « cote extraite ». `continuation-source-evidence.json` conserve ce constat.

## Luxury villa holidays.dwg : ce qui est prouvé et ce qui reste ouvert

Le réimport interactif retrouve **15 régions** : trois plans habitables et une toiture sont utilisés ; coupes, façades et autres vues documentaires ne sont pas extrudées. `browser/region-proof.json` distingue les 15 vues du document source (16 enregistrements au total).

| Niveau | Murs architecturaux | Poteaux SOLID | Portes | Fenêtres | Autres ouvertures | Pièces | Dalles | Périmètre |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| RDC | 26 | 17 | 8 | 14 | 3 | 7 | 3 | needs_confirmation |
| Étage 1 | 23 | 12 | 11 | 10 | 6 | 9 | 2 | needs_confirmation |
| Étage 2 | 6 | 6 | 2 | 8 | 1 | 2 | 1 | résolu géométriquement |
| Toiture | 0 | 0 | 0 | 0 | 0 | 0 | 0 | rôle de couverture, pas un étage habitable |

Les altitudes d'aperçu sont 0 / 2,75 / 5,50 / 8,25 m ; les trois niveaux habitables utilisent la même hauteur provisoire de mur de 2,50 m. Ces valeurs harmonisent l'empilement, sans devenir des cotes documentaires.

Les 90 représentations affichables comprennent **55 murs et 35 poteaux**, pas 90 murs architecturaux. Les 27 anciennes représentations de murs de toiture restent des réserves source. Les 63 ouvertures sont découpables dans l'aperçu ; leurs hauteurs/allèges et certains types restent à confirmer. Les vues exportées montrent les trous réels, mais ne constituent pas une validation exhaustive de chacune des menuiseries du dossier. La sonde finale `final-plan-proof.json`, exécutée sur les éditions enregistrées, retrouve 63 identifiants de découpe distincts, zéro découpe rejetée et 49 ouvertures encore assorties de réserves après les 14 confirmations de test.

`NO_PERIMETER_WALL` subsiste au RDC et à l'étage 1 : des supports dépassent les faces fermées et certaines courbes/limites restent sémantiquement ambiguës. Le correctif ne les remplace pas par un rectangle ou une enveloppe inventée. `NO_OPENING` n'est plus émis sur les niveaux où les preuves d'ouvertures sont retenues.

**Limites concrètes :** hauteur des niveaux et dalle provisoires ; toiture réelle non résolue en pente/altitudes ; courbes pouvant désigner un mur, une rive ou un garde-corps ; traits non appariés et objets non interprétés. Les couvertures neutres visibles sont des hypothèses d'aperçu, retirables dans Structure, et ne sont pas présentées comme une toiture documentaire. Les boutons de vérification permettent de traiter ces points ; aucune décision architecturale absente du document n'a été fabriquée pour terminer le test.

## Parcours exécutés dans le navigateur

- Import neuf, vérification des régions, vues du RDC, des deux étages et du bâtiment complet.
- Consultation des réserves au-delà des 40 premières.
- Confirmation à facteur 1 de l'unité millimètre sur le projet de test.
- Prévisualisation puis confirmation groupée de 14 hauteurs de fenêtres à **1,35 m pour l'essai** ; annulation, refaire et persistance. Cette valeur n'est **pas** une cote certifiée du DWG.
- Application d'un matériau via l'interface ; sauvegarde, reload, réouverture et vérification des décisions encore visibles. Un second essai applique la brique à un mur de 9,10 m pour contrôler visuellement le résultat pendant la sélection : deux affectations de matériau sont conservées, avec rechargement exact (`browser/material-result.json`). L'égalité des éditions persistées a été contrôlée, pas seulement l'existence du canvas.
- Confirmation expérimentale d'un arc source comme axe, création de dix segments, puis annulation exacte. Cette modification ne reste pas dans le projet livré et ne prouve pas la nature architecturale de l'arc.
- Retrait réversible des couvertures pour une vue sans toiture, vue intérieure, façade, retour à l'état précédent.
- Exports desktop/laptop/mobile et téléchargement effectif du PNG, octets contrôlés. Résolution maximale demandée 2560 px desktop/laptop et 1600 px mobile ; limite générale 4096 px et 8 Mpx. Les mesures détaillées sont dans `browser/export-result.json`.
- Largeurs de viewport 1600, 1280 et 390 px ; les quatre étapes restent visibles. Il s'agit d'un navigateur Chromium sur serveur, **pas** d'une mesure de performances sur téléphone physique.

Les essais acquis de la première livraison sont conservés. La nouvelle séquence est attestée par `architecture-result.json`, `roof-parts-result.json` et `journey-result.json` dans `browser/`. Les premiers essais ont trouvé un mauvais sélecteur du script puis un vrai défaut de confirmation de toiture ; ces essais en échec ne sont pas les preuves de succès. Les répétitions après correction ne rapportent aucune erreur console/page/HTTP. Le déplacement de 2 cm, la hauteur de 2,60 m et les formes de toiture d’essai ont été retirés par l’interface. La hauteur finale de 2,50 m reste une décision de test utilisateur, pas une cote lue. Aucun mur supplémentaire ni déplacement de mur de test n’est conservé.

Le parcours continu a ajouté un seul canapé, tourné/déplacé dans le mode Simple, choisi l’ambiance Jour, puis téléchargé deux PNG et rouvert exactement les éditions enregistrées. La première vue intérieure, trop proche d’une cloison, n’est pas retenue comme démonstration de qualité ; un cadrage final enregistré dans le Studio montre le canapé entier, déplacé hors de la cloison et tourné vers la caméra. Le parquet est appliqué à la même pièce, avec un facteur de motif de 0,1 ; sa taille reste un choix de présentation, pas une cote de revêtement du dossier.

La comparaison de couleurs acquise (`export-color-check.json`) donne une différence médiane nulle par canal ; le 95e percentile reste entre 1 et 1,67 sur 255 sur les pixels colorés intérieurs échantillonnés. Elle ne mesure ni la fidélité au plan ni le photoréalisme.

Les PNG `browser/export-*.png` sont calculés par le vrai moteur WebGL. Les fichiers HTML/SVG de `cad-delivery/` et `corpus-*/` sont des diagnostics et restent distincts de ces images. `INDEX.html` donne accès aux preuves visuelles.

## Présentation finale et accès aux preuves

Le même projet comporte un canapé GLTF local, deux affectations murales en brique et un parquet dans la pièce aménagée. La vue intérieure a été cadrée à la souris dans le Studio et enregistrée à une hauteur de caméra d’environ 1,59 m. La vue extérieure conserve tous les niveaux ; elle montre aussi les limites actuelles du bâtiment. Trois vues utilisateur sont conservées, dont la vue intérieure finale (Vue personnalisée 2) et l’ensemble extérieur (Vue personnalisée 3).

**Vue de travail → présentation WebGL → rendu photoréaliste non testé** : ces étapes sont séparées dans la galerie. Les PNG proviennent du vrai Studio et sont téléchargés octet pour octet. Aucun décor IA ni changement de bâtiment ne remplace la scène. Le parquet et le tissu du canapé sont visibles ; l’échelle du motif est ajustée via l’interface. Les fenêtres restent des représentations simplifiées, sans qualité de réfraction ni menuiserie détaillée certifiée. Les ombres du canapé sont maintenant visibles sur le parquet ; le revêtement reste visible quand il est sélectionné. Les éclairages et ombres WebGL ne constituent pas une simulation photométrique et leur finesse reste limitée, notamment sur le tissu. Des jonctions et contours restent liés aux réserves architecturales ; l’image extérieure ne les fait pas passer pour résolus.

La galerie est consultable via le tunnel preview : **http://localhost:3002/revue-livraison/index.html**. Son lien **Télécharger le dossier de preuves** donne le ZIP avec le rapport, les captures, les exports PNG, les sources CAD de revue et les mesures partageables. Aucun secret, compte, projet JSON brut, dépendance ou build n’y est inclus. `gallery-package.json` et le manifeste téléchargé identifient les fichiers et empreintes. Le serveur reste lié à 127.0.0.1:3002.

## Tests, build et corpus

- Commande exécutée : `R3D_REVIEW_PUBLIC=<preview>/public npm run test:review`. Dernière sélection : **132/213 fichiers, 1 524 tests, 1 517 réussites, zéro échec, sept ignorés**, dans `continuation-final-tests.log` ; comprend les protections de rendu avec/sans décor, caméra/guides, identité et crédits.
- Après l’affichage des annotations : **12 tests CAD réussis, zéro échec**, dont `cad-regions`, les cartes ordinaires sans texte et l’échappement du contenu (`source-annotations-final-tests.log`). Le premier build a signalé un argument de fixture manquant ; le build corrigé final passe avec TypeScript.
- Après les textes de résumé : 34 tests ciblés réussis (`summary-truth-tests.log`) ; après le réglage du motif de parquet : 33 tests d’édition réussis (`material-scale-tests.log`). ESLint ciblé sans erreur.
- Après la correction de commandes de toiture dans le SVG : huit tests de continuation supplémentaires réussis (`roof-controls-tests.log`), ESLint ciblé sans erreur (`roof-controls-eslint.log`), puis validation réelle de confirmation/rechargement de toiture dans le navigateur.
- Build isolé de **7e3925f** réussi (`build-controls.log`), puis **5afb161** (`build-summary.log`), avec TypeScript. Les builds de présentation et d’ombres sont tracés dans `build-presentation.log`, `build-floor.log` et `build-shadows.log` ; le dernier build servi est `ffdf5e7` dans `build-source-review.log`, avec TypeScript réussi. Les captures 3D ont été produites sur `bdf93af` ; les commits suivants modifient seulement les vues source annotées, leur test et la documentation. Les builds sont effectués dans une copie propre du code et des dépendances liées en lecture seule, hors builds précédents et hors `.next` production. L’option mémoire limitée n’est activée que par variable dédiée à cet essai. Les tentatives antérieures interrompues par manque de mémoire sont conservées dans leurs journaux ; elles ne sont pas présentées comme réussies. La dépréciation Next `middleware` demeure hors périmètre.
- Sept ignorés : projet Studio documentaire privé absent, exceptions de hauteur Mimoun privées, PNG Nighty protégé absent, fixture réelle de rendu absent, trois contrôles utilisant des PDF/projets privés non fournis. Ils ne valent pas validation de Nighty/Mimoun/Oasis complets.
- `autocad-2018-planche.dwg` : géométrie planimétrique des murs/ouvertures conservée par rapport à `3e24f20`, 49 représentations ; 10 → 12 pièces grâce aux deux petites cellules.
- `autocad-2018-sample.dwg` : 11 représentations, aucune pièce ni ouverture ajoutée artificiellement.
- Les comparaisons du corpus portent sur les murs et ouvertures en plan. L'ajustement ultérieur des altitudes d'aperçu CAD est vérifié séparément par les tests d'empilement ; il n'est pas présenté comme une altitude source retrouvée.
- Blocs transformés/imbriqués, murs obliques, courbes, petites pièces, PDF vectoriel et variantes raster synthétiques : suites ciblées exécutées. Les fixtures partageables d'Oasis/Mimoun/Nighty présentes dans le dépôt sont distinctes de leurs documents privés complets.

## Démonstration courte à rejouer

Sur le projet de test ci-dessus : ouvrir **Vérifier**, choisir un niveau puis une réserve ; **Voir sur le plan** relie la source à la sélection 3D. Pour les fenêtres éligibles, prévisualiser la hauteur commune avant confirmation. **Annuler / Refaire** restaure ou réapplique les décisions ; attendre l'état enregistré, quitter puis rouvrir le projet. Les captures `review-bulk-preview.png`, `review-height-undone.png` et `review-reopened-decisions.png` montrent le parcours exécuté.

Pour une courbe ambiguë, choisir son rôle et confirmer l'axe seulement après examen du tracé source. L'essai conservé dans `curve-result.json` a été annulé : aucune nouvelle courbe de mur n'a été laissée dans le bâtiment. Pour la toiture, les hypothèses de couverture peuvent être retirées dans **Structure** ; leur retrait a été annulé après les captures d'inspection.

Les hauteurs d'essai et le matériau brique sont des choix explicites du projet de validation. Ils permettent de vérifier les outils ; ils ne constituent pas une interprétation certifiée du dossier architectural.

## IA et coûts

**Aucune génération payante exécutée.** Le contrôle a été refait sur la session réellement connectée, sans appel de catalogue ni de génération fournisseur. La clé personnelle **OpenRouter** est configurée pour **image-render** ; le resolver existant résout **google/gemini-3.1-flash-image**. Il ne s’agit pas d’une simple clé d’analyse de plan. Le choix affiché reste **Crédits Real3DRender**, indisponible sur ce preview ; aucun changement silencieux vers la clé personnelle n’a été effectué. L’ancien constat « tous les fournisseurs non configurés » était donc trop large et est corrigé. Preuves sans secrets : `browser/capacity-result.json`, `browser/capacity-model.json`.

Configuration du compte : `http://localhost:3002/parametres?tab=ia` → Mes clés API → Rendus image. Le modèle personnel peut y être explicité. Dans le projet → Rendre et exporter, le passage de Crédits Real3DRender à Clé personnelle nécessite votre accord pour l’essai. La présence de la clé prouve sa résolution locale ; sa validité auprès du fournisseur, son solde et les restrictions distantes n’ont pas été testés.

Le resolver de crédits retourne `estimate.kind = unavailable`. Une estimation indicative externe est possible : tarifs publics consultés le 14 septembre 2026, [OpenRouter](https://openrouter.ai/google/gemini-3.1-flash-image) (0,50 $/million de tokens d’entrée, 3 $/million de tokens de texte en sortie, 60 $/million de tokens d’image) et [Google](https://ai.google.dev/gemini-api/docs/pricing) (environ 0,067 $ par image 1K, 0,101 $ en 2K, 0,151 $ en 4K). Ce sont des pages publiques, pas des appels authentifiés ou des générations.

Essai proposé, non exécuté : même maison et même caméra, une image sans ajout de décor et une avec décor, puis au plus deux reprises au total — **quatre générations maximum**, dont les échecs éventuels. Estimation indicative **0,30 à 0,80 USD** pour les quatre, selon résolution et tokens, hors frais éventuels de recharge/taxes ; **ce n’est pas un plafond garanti**. Le coût des images seules serait environ 0,27 à 0,60 USD ; les textes, entrées et éventuelles variations fournisseur s’ajoutent. Le produit ne dispose pas ici d’un plafond monétaire vérifié pour la clé personnelle. Le nombre de requêtes est bornable par la procédure ; un plafond fournisseur ne peut être revendiqué sans configuration et vérification explicites. Aucune clé de production n’est lue, copiée ou modifiée. Aucune génération photoréaliste n’est présentée comme accomplie.

## Statuts de livraison

| Sujet | Statut |
|---|---|
| Contrats généraux, petites pièces, réserves conservées | démontré |
| Correction locale, annuler/refaire, sauvegarde/reload/réouverture | démontré |
| Parcours Simple continu avec meuble, ambiance, export et réouverture | démontré |
| Présentation intérieure/extérieure WebGL et téléchargement | démontré, limites visuelles ci-dessus |
| Limites, hauteurs, contours de toiture et vides corrigibles dans l’interface | démontré, décisions architecturales encore nécessaires |
| Géométrie complète et toiture fidèle au DWG | partiel |
| Non-régression des deux DWG sur la géométrie examinée | démontré, limites du corpus décrites |
| Documents privés complets Nighty/Mimoun/Oasis non fournis | non testé |
| Résultat photoréaliste réel d'un fournisseur | non testé |


## Retour visuel atelier — 15 septembre 2026 (local)

Intégration de la vue par pièce et de l’inspecteur illustré, unités usuelles, matériaux de faces, commandes regroupées. Deux aménagements de démonstration séparés des essais de collision ; sauvegarde et réouverture contrôlées au navigateur. 81 tests ciblés réussis. Rendu WebGL simplifié, validation visuelle finale attendue ; réserves architecturales conservées. Aucun déploiement.

Voir [rapport et limites](ATELIER_VISUEL_2026-09-15.md) et [galerie locale](http://localhost:3002/revue-livraison/atelier-visuel.html).


## Qualité de présentation — 16 septembre 2026, preview uniquement

Atelier conservé. Manipulation tactile avec propriétés ouvertes/repliées ; export de présentation avec éclairage local, reflets et occlusion, retirés après le calcul. Comparaisons à caméra identique et réouverture modifiable pour les deux démonstrations. 33 tests ciblés et build isolé réussis. Résultat encore approché, photoréalisme non validé. Aucun déploiement.

[Rapport, temps et limites](ATELIER_QUALITE_VISUELLE_2026-09-16.md).


## Export path tracing intégré — 16 septembre 2026, preview uniquement

Action explicite dans le même projet, copie du bâtiment complet, calcul progressif limité au GPU matériel du navigateur et repli vers l’export actuel. Création cotée dans le projet via les opérations existantes. 76 tests ciblés. Le navigateur serveur est SwiftShader : aucun calcul PT lancé, validation matérielle/visuelle encore attendue. Aucun déploiement ni appel payant. [Rapport et statut PARTIEL](ATELIER_PATH_TRACING_2026-09-16.md).

## Reprise GLM — 17 septembre 2026, alignement du preview sur le dernier code

Aucun code fonctionnel réécrit. Constat de reprise : les correctifs `be0f61e` (recréation du canvas d’export à chaque relance) et `edd1325` (caméra de comparaison fixe, refus des matériaux masqués et instances morphées) avaient été buildés dans `.next-path-5/6` mais le preview 3002 servait encore `.next-path-4`, démarré avant ces commits. Le process vérifié sur 3002 a été arrêté puis relancé sur `.next-path-6` depuis `/tmp/real3d-path-build` avec `NEXT_PUBLIC_PATH_TRACING_PREVIEW=1` ; le chunk path tracing servi (`8253.028f3e9ec4a626a2.js`) contient bien les refus d’`edd1325`. Docs et preuves path tracing commitées en `37f91df` (base `edd1325`, branche `fix/integrated-review`).

Constat matériel : ce VPS n’a aucun GPU (`/dev/dri` absent, pas de périphérique VGA). La validation du calcul PT ne peut donc pas être faite depuis le serveur ; elle doit passer par un navigateur utilisateur via `/validation-rendu` ou un projet du preview (tunnel `127.0.0.1:3002`). Le refus SwiftShader/llvmpipe et le repli export raster restent le comportement attendu sur ce serveur.
