# AtelierMesures

Prise de mesures à distance pour ateliers de sur-mesure : capture guidée face + profil,
calcul des mesures dans le navigateur (MediaPipe Pose + segmentation + géométrie + ratios
anthropométriques), dashboard atelier, fiches clientes, validation avant découpe, exports CSV/JSON, impression PDF.

## Points clés
- **Aucun serveur, aucune base de données** : les fiches sont stockées dans le navigateur (localStorage),
  les photos ne quittent jamais l'appareil (calcul local). Argument RGPD et pudeur.
- **Aucune clé API, aucun coût** : modèles MediaPipe gratuits chargés depuis le CDN officiel Google/jsDelivr.
- Promesse honnête : premier essayage à distance. Erreur typique ±1–2 cm sur les longueurs,
  ±2–3 cm sur les circonférences au départ, à confirmer par l'atelier avant découpe.

## Déploiement (GitHub Pages, gratuit)
1. Créer un dépôt GitHub et y pousser ces 3 fichiers : `index.html`, `style.css`, `app.js`
   (plus ce README).
2. Dépôt → Settings → Pages → Source : branche `main`, dossier `/ (root)` → Save.
3. L'app est en ligne en HTTPS sous `https://<compte>.github.io/<depot>/`.
   Le HTTPS est obligatoire pour l'accès caméra sur téléphone.
4. Partager le lien aux clientes/ateliers. Aucune installation requise.

Alternatives équivalentes : Netlify, Vercel, Cloudflare Pages (glisser-déposer le dossier).

## Test local
Servir le dossier en HTTP local (la caméra exige HTTPS ou localhost) :
`python3 -m http.server 8000` puis ouvrir `http://localhost:8000`.

## Limites connues du MVP
- Données par navigateur : pas de synchronisation multi-appareils ni de comptes utilisateurs.
  Étape suivante si validation commerciale : backend léger (auth + base) sans changer le calcul.
- La segmentation selfie peut échouer sur fond chargé : repli automatique sur estimation morphologique,
  confiance affichée « basse ».
- Calibration à affiner avec les retours réels des ateliers (coefficients dans `computeMesures`, app.js).

## Protocole de validation terrain
1. Mesurer 10 personnes : app vs mètre ruban d'un tailleur, écarts par mesure.
2. Montrer la fiche à 5 ateliers, entretien sur leurs commandes à distance ratées.
3. Pilote payant : 10 fiches clientes réelles pour 49 €. Réussite : ≥ 2 ateliers sur 5 paient.
