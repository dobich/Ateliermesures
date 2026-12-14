<?php
// Détection par le frontend : si cet endpoint répond ok, l'app passe en mode
// backend réel ; sinon repli automatique en mode démo local.
require __DIR__ . '/_bootstrap.php';
try {
    db()->query('SELECT 1');
    jsonOut(['ok' => true, 'service' => 'ateliermesures-api', 'version' => 1]);
} catch (Throwable $e) {
    jsonOut(['ok' => false, 'error' => 'Base de données injoignable'], 503);
}
