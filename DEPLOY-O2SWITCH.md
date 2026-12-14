# AtelierMesures — déploiement sur o2switch (cPanel, PHP 8 + MySQL)

## Ce qu'il faut comme accès
- Le **nom de domaine** (ou sous-domaine, ex. `mesures.votredomaine.fr`) pointant vers o2switch.
- Un accès **cPanel** (ou FTP + accès à l'outil « Bases de données MySQL » de cPanel).
- Aucun mot de passe ne doit transiter par le chat : saisissez-les directement dans cPanel
  et dans `api/config.php` sur le serveur.

## Étapes exactes

### 1. Créer la base de données (cPanel)
1. cPanel → **Bases de données MySQL**.
2. Créer une base, ex. `ateliermesures` (le nom complet sera `votrecompte_ateliermesures`).
3. Créer un utilisateur MySQL avec un mot de passe fort, puis **l'ajouter à la base**
   avec **tous les privilèges**.
4. Noter : nom complet de la base, nom complet de l'utilisateur, mot de passe.
   L'hôte est `localhost` sur o2switch.

### 2. Déposer les fichiers
Dans le dossier du domaine/sous-domaine (cPanel → Gestionnaire de fichiers, ou FTP) :
```
index.html  style.css  app.js  manifest.webmanifest  sw.js  .htaccess
icons/icon-192.png  icons/icon-512.png
api/_bootstrap.php  api/health.php  api/auth.php  api/fiches.php
api/atelier.php  api/admin.php  api/install.php  api/schema.sql
api/config.example.php  api/.htaccess  api/index.php
```
Ne déposez pas les fichiers `test-*.png/jpg`, README/BACKEND (inutiles en prod, bloqués par .htaccess de toute façon).

### 3. Créer api/config.php
Copiez `api/config.example.php` en `api/config.php` **sur le serveur** et remplissez :
- `db_name`, `db_user`, `db_pass` (étape 1), `db_host` = `localhost` ;
- `install_key` : une longue chaîne aléatoire (32+ caractères) ;
- `admin_email` et `admin_password` : le compte administrateur initial (mot de passe fort).
Ce fichier n'est jamais servi en HTTP (bloqué par `api/.htaccess`).

### 4. Lancer l'installation (une seule fois)
Ouvrez `https://votredomaine.fr/api/install.php`, saisissez la clé d'installation.
Les tables sont créées et le compte admin aussi. L'installateur s'auto-désactive
(fichier `api/.installed`).

### 5. Supprimer install.php
**Supprimez `api/install.php` du serveur** juste après. C'est la règle d'or.

### 6. Vérifier
1. `https://votredomaine.fr/api/health.php` doit répondre `{"ok":true,...}`.
2. Ouvrez la page d'accueil : le bandeau « mode démo local » ne doit plus apparaître.
3. Connectez-vous en admin (onglet Admin, email + mot de passe de l'étape 3).
4. Créez un compte atelier de test, copiez son lien cliente, ouvrez-le dans une
   fenêtre privée, envoyez des mesures : la fiche doit apparaître dans le dashboard
   de l'atelier (rechargez). C'est la preuve que la réception cliente fonctionne.
5. Vérifiez le HTTPS (cadenas) : o2switch fournit Let's Encrypt via cPanel → SSL/TLS.
   La caméra exige HTTPS.

## Sécurité en place
- PDO requêtes préparées, `password_hash`/`password_verify`, sessions
  httponly + secure + SameSite=Lax, jeton CSRF sur les POST authentifiés.
- Validation serveur de toutes les entrées, quotas de plan côté serveur.
- Rate-limit login/inscription/envoi public, honeypot anti-spam sur la page cliente.
- **Aucune photo ne transite ni n'est stockée côté serveur** : l'API rejette
  explicitement tout payload contenant une image ; seules les mesures chiffrées sont reçues.
- `.htaccess` : HTTPS forcé, config/schéma bloqués, en-têtes de sécurité,
  `Permissions-Policy: camera=(self)`.

## Dépannage
- `api/health.php` en 503 « config.php manquant » → étape 3 non faite ou mauvais dossier.
- Erreur base de données → identifiants/noms complets (préfixe du compte) ou utilisateur
  non ajouté à la base avec privilèges.
- Caméra bloquée → vérifier HTTPS et que le lien est ouvert dans Chrome/Safari,
  pas dans l'aperçu intégré d'une autre application.
- Après une mise à jour des fichiers, videz le cache navigateur si l'ancienne
  version persiste (le service worker est en network-first, la mise à jour est
  normalement immédiate).
