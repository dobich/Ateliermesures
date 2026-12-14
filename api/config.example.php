<?php
// Copiez ce fichier en config.php (jamais versionné) et remplissez les valeurs
// depuis cPanel o2switch > Bases de données MySQL.
return [
    'db_host' => 'localhost',
    'db_name' => 'VOTRE_BASE',        // ex. compte_ateliermesures
    'db_user' => 'VOTRE_UTILISATEUR',
    'db_pass' => 'VOTRE_MOT_DE_PASSE',
    // Clé d'installation à usage unique : inventez une longue chaîne aléatoire,
    // elle sert une seule fois pour install.php puis le fichier se désactive.
    'install_key' => 'REMPLACEZ-PAR-UNE-LONGUE-CLE-ALEATOIRE',
    'admin_email' => 'vous@exemple.fr',
    'admin_password' => 'REMPLACEZ-PAR-UN-MOT-DE-PASSE-FORT',
    'admin_nom' => 'Administrateur',
];
