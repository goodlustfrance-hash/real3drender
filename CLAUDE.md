# Real3DRender

## Produit

Real3DRender est une plateforme SaaS de visualisation architecturale et de décoration intérieure assistée par IA.

Elle s'adresse à trois catégories :

- Promoteurs immobiliers
- Vendeurs de meubles
- Particuliers

## Vision

Permettre de partir d'un plan 2D, PDF, JPG ou PNG et de créer progressivement :

Plan 2D
→ compréhension du plan
→ scène 3D
→ aménagement
→ décoration par IA
→ mobilier
→ rendu photoréaliste
→ visite virtuelle
→ vidéo immobilière

## Design

Créer une interface premium, épurée, élégante, originale et professionnelle.

Le design doit être excellent sur :

- ordinateur
- tablette
- smartphone

Éviter le look SaaS générique.

Utiliser :

- beaucoup d'espace
- typographie moderne
- hiérarchie visuelle forte
- animations discrètes
- cartes raffinées
- navigation simple
- excellente expérience mobile
- transitions fluides
- rendu visuel haut de gamme

## Stack

- Next.js
- TypeScript
- Tailwind CSS
- App Router
- composants réutilisables
- architecture modulaire

## Pages initiales

Créer :

/
 /connexion
 /inscription
 /dashboard
 /projets
 /projets/nouveau
 /catalogue
 /parametres

## Dashboard

Afficher :

- projets récents
- bouton Nouveau projet
- nombre de projets
- rendus générés
- espace utilisé
- activité récente

## Nouveau projet

Permettre de choisir :

1. Projet immobilier
2. Design intérieur
3. Mise en scène mobilier

Préparer l'interface pour importer :

- PDF
- PNG
- JPG

Prévoir l'intégration DWG ultérieurement.

## Projet

Un projet doit pouvoir évoluer vers :

- analyse du plan
- génération de pièces
- vue 2D
- vue 3D
- décoration IA
- mobilier
- matériaux
- éclairage
- rendu photoréaliste
- visite virtuelle
- vidéo

## Profils utilisateurs

Prévoir trois expériences :

### Promoteur immobilier

- programmes immobiliers
- lots
- appartements
- plans
- rendus
- présentations commerciales
- visites virtuelles

### Vendeur de meubles

- catalogue produits
- intégration d'un meuble dans une scène
- variantes
- matériaux
- couleurs
- mise en scène
- rendu commercial

### Particulier

- appartement ou maison
- import du plan
- décoration
- mobilier
- styles
- rendus

## Architecture

Préparer le projet pour intégrer ultérieurement :

- authentification
- PostgreSQL
- stockage fichiers
- API IA
- génération d'images
- génération 3D
- catalogue mobilier
- paiements
- quotas
- abonnements
- génération vidéo

## Sécurité

Ne jamais mettre de secrets ou clés API dans le code source.

Utiliser des variables d'environnement.

Ne jamais exposer les clés API côté navigateur.

## Déploiement

Le projet est déployé sur :

/var/www/real3drender

L'application utilise le port :

3001

Le domaine est :

https://real3drender.com

Ne jamais modifier :

- aidarasa.com
- son processus PM2
- sa configuration Nginx
- ses fichiers

Ne jamais modifier la configuration Nginx existante sans nécessité.

## Règles de développement

Avant toute modification importante :

1. comprendre l'architecture existante
2. réutiliser les composants existants
3. éviter les duplications
4. vérifier TypeScript
5. vérifier ESLint
6. lancer le build

Ne pas générer de fausses fonctionnalités présentées comme fonctionnelles.

Lorsqu'une API IA n'est pas encore connectée, créer une interface clairement préparée pour cette intégration.

L'objectif est de construire un véritable produit commercial, pas une simple maquette.
