# AtelierMesures — backend

**Mise à jour : le backend est construit** (dossier `api/`, PHP 8 + MySQL pour
hébergement mutualisé o2switch, voir `DEPLOY-O2SWITCH.md`). Ce document reste la
référence du schéma et des choix ; la partie Supabase ci-dessous est l'alternative
si l'hébergement change un jour.

État actuel : application statique (GitHub Pages), données en `localStorage`
dans le navigateur. Tout passe par l'objet `API` en bas de `app.js`
(implémentation locale) et l'objet `DB` (stockage). Brancher un backend =
remplacer les méthodes d'`API` par des appels HTTP, sans toucher à
l'interface ni au moteur de mesures.

## Ce que le backend débloque

1. **Réception réelle des fiches clientes** : aujourd'hui, la fiche prise sur
   le téléphone d'une cliente ne remonte pas automatiquement dans le dashboard
   de l'atelier (récapitulatif WhatsApp en attendant). C'est LE point bloquant
   commercial.
2. Comptes ateliers réels, multi-appareils, mot de passe oublié.
3. Quotas de plan appliqués côté serveur (le quota local est contournable).
4. Paiement des plans Atelier (39 €) et Pro (79 €).
5. Sauvegarde des fiches (le localStorage peut être effacé par le navigateur).

## Option recommandée : Supabase (ou équivalent Postgres managé)

- Hébergement **région UE** (ex. eu-west-3 Paris ou eu-central) pour le RGPD.
- Auth intégrée (email/mot de passe, reset), Row Level Security par atelier.
- Postgres pour ateliers/fiches, API REST auto-générée, client JS léger.
- Offre gratuite suffisante pour démarrer, ~25 $/mois ensuite.
- Alternatives équivalentes : Firebase (attention région/RGPD), PocketBase
  auto-hébergé sur un petit VPS UE, ou API maison Node/Postgres.

Aucun compte n'a été créé : ce document est un plan, pas un branchement.

## Schéma de données cible

```sql
ateliers (
  id uuid pk, nom text, slug text unique, email text unique,
  specialite text, plan text check (plan in ('essai','atelier','pro')),
  statut text check (statut in ('actif','suspendu')),
  settings jsonb,           -- aisanceDefaut, mesures[], calibration{coefficients, nbReferences, date, ecartMoyen}
  stripe_customer_id text, created_at timestamptz
)

fiches (
  id uuid pk, atelier_id uuid fk -> ateliers,
  nom text, tel text, taille int, poids int null,
  piece text, coupe text, notes text,
  statut text check (statut in ('a-valider','validee','en-confection','livree')),
  origine text check (origine in ('atelier','cliente')),
  date_livraison date null, historique jsonb,
  mesures jsonb,            -- [{label, valeur, confiance, source}] — chiffres uniquement
  created_at timestamptz
)
```

**Aucune photo n'est stockée, ni côté client ni côté serveur.** C'est un
argument produit et une simplification RGPD majeure : pas de données
biométriques/photo à protéger, uniquement des mesures chiffrées.

## Endpoints à implémenter (correspondance avec l'objet API)

| Méthode API actuelle | Endpoint cible |
|---|---|
| `API.login` / `API.register` | Supabase Auth (ou `POST /auth/*`) |
| `API.listFiches(atelierId)` | `GET /fiches` (RLS : atelier connecté uniquement) |
| `API.createFiche` | `POST /fiches` (quota plan vérifié serveur) |
| `API.updateFiche` / `deleteFiche` | `PATCH` / `DELETE /fiches/:id` |
| `API.submitPublicFiche(slug, fiche)` | `POST /public/:slug/fiches` (public, rate-limité, validation stricte des champs) |
| `API.planOf` + quotas | Stripe Checkout + webhooks `checkout.session.completed`, `customer.subscription.*` |

## Sécurité et RGPD

- RLS : un atelier ne voit que ses fiches ; l'admin passe par un rôle service.
- Endpoint public cliente : validation serveur (taille 100–220, mesures
  bornées), rate-limiting par IP/slug, aucun champ libre non borné.
- Données personnelles minimales : nom/prénom, téléphone optionnel, mesures.
  Registre de traitement, DPA avec l'hébergeur, hébergement UE, durée de
  conservation définie (ex. suppression des fiches 3 ans après livraison).
- Mentions légales / confidentialité / CGU intégrées à l'app sont des
  **modèles à faire valider juridiquement** avant commercialisation.
- Sauvegardes automatiques de la base, export CSV déjà présent côté app.

## Ordre de branchement suggéré

1. Supabase UE + schéma + RLS + auth atelier (remplace login/register locaux,
   migration des comptes démo non nécessaire).
2. CRUD fiches authentifié (dashboard atelier + admin).
3. Endpoint public de réception des fiches clientes (fin du récap WhatsApp,
   conservé en secours).
4. Quotas serveur + Stripe (plans payants).
5. Emails transactionnels (nouvelle fiche reçue, mot de passe oublié) via un
   fournisseur UE (ex. Brevo).
