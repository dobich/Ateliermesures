# AtelierMesures v2

Prise de mesures à distance pour ateliers de sur-mesure : capture guidée face + profil,
calcul des mesures dans le navigateur (MediaPipe Pose + segmentation + géométrie + ratios
anthropométriques), trois espaces — **admin**, **atelier (client)** et **page cliente finale**.

## Confidentialité des photos (promesse affichée dans l'app, techniquement vraie)

> Vos photos ne sont stockées nulle part. Elles servent uniquement au calcul des mesures,
> directement sur votre téléphone, et sont effacées dès la mesure terminée. Seules les
> mesures (des chiffres) sont transmises à l'atelier.

Vérifié dans le code :
- les photos ne vivent qu'en mémoire (objets `Image` + aperçus DOM éphémères le temps du calcul) ;
- elles ne sont **jamais** écrites dans `localStorage`, ni attachées à une fiche, ni incluses
  dans les exports CSV/JSON ou l'impression ;
- `clearPhotos()` libère les images et leurs aperçus dès l'enregistrement/l'envoi des mesures
  (et à la déconnexion) ;
- seules les mesures (chiffres) et les métadonnées (nom, pièce, date…) sont persistées.

## Les trois espaces

### 1. Page cliente finale — `?atelier=<slug>&nom=<nom de l'atelier>`
Fenêtre simple au nom de l'atelier : explication en 3 étapes, message photos bien visible,
formulaire minimal (prénom, taille, poids optionnel, pièce), caméra live guidée (voyants
temps réel, capture automatique), résultats sans jargon, bouton « Envoyer mes mesures à
l'atelier ». Aucun accès aux dashboards depuis cette page.
Sans backend, la fiche ne remonte pas automatiquement depuis le téléphone de la cliente :
la page génère un récapitulatif partageable (WhatsApp / copier-coller) qui fait la
transmission. Sur le même appareil que l'atelier, la fiche est aussi enregistrée localement.

### 2. Dashboard atelier (client)
- KPIs : fiches, validées, à valider, ce mois-ci.
- Plan et compteur d'usage du mois (Essai : 10 fiches/mois, Atelier 39 € : 100, Pro 79 € : illimité).
- Lien de prise de mesure à partager (copier / WhatsApp), avec l'argument photos.
- Fiches : recherche, filtre statut, détail, valider, imprimer/PDF, export CSV/JSON, supprimer.
- « Nouvelle mesure » : flux complet en atelier (caméra guidée ou saisie manuelle).
- Paramètres : nom, spécialité, mesures demandées par défaut, aisance par défaut.
- Argument confidentialité photos affiché, à montrer aux clientes.

### 3. Dashboard admin
- KPIs : ateliers, fiches totales, fiches ce mois, taux de validation, revenu mensuel estimé.
- Graphique en barres des fiches par mois (6 mois).
- Tableau des ateliers : plan, fiches, date de création, statut actif/suspendu (bascule).
- Toutes les fiches : recherche, filtre atelier/statut, export CSV global.

## Comptes et démo (local uniquement)
- **Admin** : code PIN démo `1234` (affiché dans l'interface ; à remplacer par une vraie
  authentification serveur en production).
- **Atelier démo** : bouton « Voir la démo » → crée 2 ateliers et 8 fiches d'exemple,
  ouvre l'espace de l'atelier démo (`demo@ateliermesures.fr` / `demo1234`, plan Atelier).
- **Création de compte atelier** : nom, email, mot de passe stocké hashé SHA-256
  (`crypto.subtle`), plan Essai. Session en `sessionStorage`.
- **Migration** : les fiches v1 (`ateliermesures_fiches_v1`) sont rattachées à l'atelier
  démo par défaut, jamais perdues.

## Limites honnêtes (mode démo local)
- **Aucun backend** : données dans le `localStorage` du navigateur, par appareil.
  Pas de synchronisation multi-appareils : une fiche prise sur le téléphone d'une cliente
  ne remonte pas toute seule dans le dashboard de l'atelier (récapitulatif WhatsApp en attendant).
- Le PIN admin et les mots de passe locaux sont une démo, pas une sécurité de production.
- Bandeau affiché dans les dashboards : « Mode démo local : backend requis pour la
  synchronisation multi-appareils ».

### Backend à brancher pour la production
La couche données est isolée dans l'objet `DB` (app.js) : remplacer ses méthodes par des
appels API suffit, sans toucher à l'interface ni au moteur de calcul. Il faudra :
1. Authentification réelle (ateliers + admin), sessions serveur, réinitialisation mot de passe.
2. Base de données (ateliers, fiches, plans, facturation Stripe).
3. Réception des fiches clientes depuis leur téléphone (lien signé par atelier).
4. RGPD : registre des traitements, consentement, droit à l'effacement, hébergement UE,
   durées de conservation. Les photos n'étant jamais transmises ni stockées, le risque
   principal disparaît ; si un jour des photos devaient être conservées, stockage chiffré
   et consentement explicite obligatoires.
5. Emails transactionnels, sauvegardes, supervision.

## Points clés du moteur de mesures
- **Aucune clé API, aucun coût** : modèles MediaPipe gratuits chargés depuis le CDN officiel.
- Promesse honnête : premier essayage à distance. Erreur typique ±1–2 cm sur les longueurs,
  ±2–3 cm sur les circonférences au départ, à confirmer par l'atelier avant découpe.
- Segmentation en échec sur fond chargé → repli estimation morphologique, confiance « basse ».
- Calibration à affiner avec les retours réels (coefficients dans `computeMesures`, app.js).

## Déploiement (GitHub Pages, gratuit)
1. Pousser `index.html`, `style.css`, `app.js` (plus ce README) dans le dépôt.
2. Dépôt → Settings → Pages → Source : branche `main`, dossier `/ (root)` → Save.
3. L'app est en ligne en HTTPS sous `https://<compte>.github.io/<depot>/`
   (HTTPS obligatoire pour la caméra sur téléphone).
4. Lien cliente d'un atelier : `https://<compte>.github.io/<depot>/?atelier=<slug>&nom=<nom>`.

## Test local
`python3 -m http.server 8000` puis ouvrir `http://localhost:8000`
(la caméra exige HTTPS ou localhost).

## Protocole de validation terrain (inchangé)
1. Mesurer 10 personnes : app vs mètre ruban d'un tailleur, écarts par mesure.
2. Montrer la fiche à 5 ateliers, entretien sur leurs commandes à distance ratées.
3. Pilote payant : 10 fiches clientes réelles pour 49 €. Réussite : ≥ 2 ateliers sur 5 paient.
