<?php
// Paramètres et calibration de l'atelier connecté.
require __DIR__ . '/_bootstrap.php';
$action = $_GET['action'] ?? '';
$user = requireUser();
$pdo = db();

if ($action === 'settings' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    requireCsrf();
    $b = bodyJson();
    $nom = vStr($b['nom'] ?? $user['nom'], 160, true);
    $specialite = vStr($b['specialite'] ?? $user['specialite'], 80) ?? $user['specialite'];
    $settings = $b['settings'] ?? null;
    if (!is_array($settings)) fail('Paramètres invalides.');
    $aisance = vEnum($settings['aisanceDefaut'] ?? 'normal', ['ajuste', 'normal', 'fluide', 'tres-ample'], 'normal');
    $mesures = $settings['mesures'] ?? [];
    if (!is_array($mesures) || count($mesures) < 1 || count($mesures) > 20) fail('Liste de mesures invalide.');
    $mesures = array_values(array_map(fn($m) => vStr($m, 80, true), $mesures));
    $pdo->prepare('UPDATE ateliers SET nom = ?, specialite = ?, settings = ? WHERE id = ?')
        ->execute([$nom, $specialite, json_encode(['aisanceDefaut' => $aisance, 'mesures' => $mesures], JSON_UNESCAPED_UNICODE), $user['id']]);
    jsonOut(['ok' => true, 'user' => publicAtelier(currentUser())]);
}

if ($action === 'calibration' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    requireCsrf();
    $b = bodyJson();
    if (($b['reset'] ?? false) === true) {
        $pdo->prepare('UPDATE ateliers SET calibration = NULL WHERE id = ?')->execute([$user['id']]);
        jsonOut(['ok' => true, 'user' => publicAtelier(currentUser())]);
    }
    $coefs = $b['coefficients'] ?? null;
    if (!is_array($coefs) || count($coefs) < 1 || count($coefs) > 20) fail('Coefficients invalides.');
    $clean = [];
    foreach ($coefs as $label => $c) {
        if (!is_numeric($c) || $c < 0.8 || $c > 1.25) fail('Coefficient hors limites (0,80–1,25).');
        $clean[vStr((string)$label, 80, true)] = round((float)$c, 4);
    }
    $cal = [
        'coefficients' => $clean,
        'nbReferences' => vInt($b['nbReferences'] ?? 1, 1, 1000),
        'ecartMoyen' => is_numeric($b['ecartMoyen'] ?? null) ? round((float)$b['ecartMoyen'], 1) : null,
        'date' => date('c'),
    ];
    $pdo->prepare('UPDATE ateliers SET calibration = ? WHERE id = ?')
        ->execute([json_encode($cal, JSON_UNESCAPED_UNICODE), $user['id']]);
    jsonOut(['ok' => true, 'user' => publicAtelier(currentUser())]);
}

fail('Action inconnue.', 404);
