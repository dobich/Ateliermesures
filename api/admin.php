<?php
// Administration : ateliers, bascules statut/plan, statistiques globales.
require __DIR__ . '/_bootstrap.php';
$action = $_GET['action'] ?? '';
$admin = requireAdmin();
$pdo = db();

if ($action === 'stats' && $_SERVER['REQUEST_METHOD'] === 'GET') {
    $ateliers = $pdo->query("SELECT * FROM ateliers WHERE role = 'atelier' ORDER BY created_at DESC")->fetchAll();
    $fiches = $pdo->query('SELECT * FROM fiches ORDER BY created_at DESC LIMIT 1000')->fetchAll();
    $counts = [];
    foreach ($pdo->query('SELECT atelier_id, COUNT(*) c FROM fiches GROUP BY atelier_id')->fetchAll() as $r) {
        $counts[(int)$r['atelier_id']] = (int)$r['c'];
    }
    jsonOut(['ok' => true,
        'ateliers' => array_map(fn($a) => publicAtelier($a) + ['nbFiches' => $counts[(int)$a['id']] ?? 0], $ateliers),
        'fiches' => array_map(function ($f) {
            return ['id' => (int)$f['id'], 'atelierId' => (int)$f['atelier_id'], 'nom' => $f['nom'],
                'tel' => $f['tel'] ?? '', 'piece' => $f['piece'], 'coupe' => $f['coupe'],
                'taille' => (int)$f['taille'], 'poids' => $f['poids'] !== null ? (int)$f['poids'] : null,
                'mesures' => json_decode($f['mesures'], true) ?: [], 'statut' => $f['statut'],
                'notes' => $f['notes'] ?? '', 'dateLivraison' => $f['date_livraison'],
                'historique' => json_decode($f['historique'] ?? 'null', true) ?: [],
                'origine' => $f['origine'], 'date' => $f['created_at']];
        }, $fiches),
    ]);
}

if ($action === 'atelier' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    requireCsrf();
    $b = bodyJson();
    $id = vInt($b['id'] ?? null, 1, PHP_INT_MAX, true);
    $patch = [];
    if (isset($b['statut'])) $patch['statut'] = vEnum($b['statut'], ['actif', 'suspendu'], 'actif');
    if (isset($b['plan'])) $patch['plan'] = vEnum($b['plan'], ['essai', 'atelier', 'pro'], 'essai');
    if (!$patch) fail('Rien à mettre à jour.');
    $sets = implode(', ', array_map(fn($k) => "$k = ?", array_keys($patch)));
    $st = $pdo->prepare("UPDATE ateliers SET $sets WHERE id = ? AND role = 'atelier'");
    $st->execute([...array_values($patch), $id]);
    if ($st->rowCount() === 0) fail('Atelier introuvable.', 404);
    jsonOut(['ok' => true]);
}

fail('Action inconnue.', 404);
