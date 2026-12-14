<?php
// CRUD fiches de l'atelier connecté + envoi public cliente par slug.
// Seules des mesures chiffrées transitent : aucune photo, jamais.
require __DIR__ . '/_bootstrap.php';
$action = $_GET['action'] ?? 'list';
$method = $_SERVER['REQUEST_METHOD'];

const PLANS_LIMITES = ['essai' => 10, 'atelier' => 100, 'pro' => PHP_INT_MAX];
const STATUTS = ['a-valider', 'validee', 'en-confection', 'livree'];

function validerMesures($mesures): array {
    if (!is_array($mesures) || count($mesures) < 1 || count($mesures) > 30) {
        fail('Mesures invalides.');
    }
    $out = [];
    foreach ($mesures as $m) {
        if (!is_array($m)) fail('Mesure invalide.');
        $label = vStr($m['label'] ?? null, 80, true);
        $valeur = $m['valeur'] ?? null;
        if ($valeur !== null) {
            if (!is_numeric($valeur) || $valeur < 0 || $valeur > 300) fail('Valeur de mesure hors limites (0–300 cm).');
            $valeur = round((float)$valeur, 1);
        }
        $out[] = [
            'label' => $label, 'valeur' => $valeur,
            'confiance' => vEnum($m['confiance'] ?? 'basse', ['haute', 'moyenne', 'basse'], 'basse'),
            'source' => vStr($m['source'] ?? '', 60) ?? '',
        ];
    }
    return $out;
}

function validerFiche(array $b): array {
    return [
        'nom' => vStr($b['nom'] ?? null, 160, true),
        'tel' => vStr($b['tel'] ?? null, 40),
        'piece' => vStr($b['piece'] ?? 'Autre', 80) ?? 'Autre',
        'coupe' => vEnum($b['coupe'] ?? 'normal', ['ajuste', 'normal', 'fluide', 'tres-ample'], 'normal'),
        'taille' => vInt($b['taille'] ?? null, 100, 220, true),
        'poids' => vInt($b['poids'] ?? null, 25, 250),
        'mesures' => validerMesures($b['mesures'] ?? null),
        'notes' => vStr($b['notes'] ?? null, 2000),
    ];
}

function ficheOut(array $f): array {
    return [
        'id' => (int)$f['id'], 'atelierId' => (int)$f['atelier_id'],
        'nom' => $f['nom'], 'tel' => $f['tel'] ?? '', 'piece' => $f['piece'],
        'coupe' => $f['coupe'], 'taille' => (int)$f['taille'],
        'poids' => $f['poids'] !== null ? (int)$f['poids'] : null,
        'mesures' => json_decode($f['mesures'], true) ?: [],
        'statut' => $f['statut'], 'notes' => $f['notes'] ?? '',
        'dateLivraison' => $f['date_livraison'],
        'historique' => json_decode($f['historique'] ?? 'null', true) ?: [],
        'origine' => $f['origine'], 'date' => $f['created_at'],
    ];
}

function verifierQuota(array $atelier): void {
    $limite = PLANS_LIMITES[$atelier['plan']] ?? 10;
    if ($limite === PHP_INT_MAX) return;
    // Requête portable MySQL/SQLite : borne du mois calculée en PHP.
    try {
        $st = db()->prepare('SELECT COUNT(*) c FROM fiches WHERE atelier_id = ? AND created_at >= ?');
        $st->execute([$atelier['id'], date('Y-m-01 00:00:00')]);
        $c = (int)$st->fetch()['c'];
    }
    catch (Throwable $e) {
        $st = db()->prepare('SELECT COUNT(*) c FROM fiches WHERE atelier_id = ? AND created_at >= ?');
        $st->execute([$atelier['id'], date('Y-m-01 00:00:00')]);
        $c = (int)$st->fetch()['c'];
    }
    if ($c >= $limite) fail('Limite du plan atteinte pour ce mois (' . $limite . ' fiches).', 402);
}

function insererFiche(int $atelierId, array $f, string $origine, string $statut): int {
    $pdo = db();
    $pdo->prepare('INSERT INTO fiches (atelier_id, nom, tel, piece, coupe, taille, poids, mesures, statut, notes, origine)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        ->execute([$atelierId, $f['nom'], $f['tel'], $f['piece'], $f['coupe'], $f['taille'],
                   $f['poids'], json_encode($f['mesures'], JSON_UNESCAPED_UNICODE), $statut, $f['notes'], $origine]);
    return (int)$pdo->lastInsertId();
}

// ----- Envoi public par la cliente (sans compte) -----
if ($action === 'public' && $method === 'POST') {
    rateLimit('public', 15);
    $b = bodyJson();
    if (!empty($b['site_web'])) fail('Requête rejetée.', 422); // honeypot anti-spam
    $slug = vStr($b['slug'] ?? null, 120, true);
    $st = db()->prepare('SELECT * FROM ateliers WHERE slug = ? AND role = "atelier"');
    $st->execute([$slug]);
    $atelier = $st->fetch();
    if (!$atelier || $atelier['statut'] === 'suspendu') fail('Atelier introuvable.', 404);
    verifierQuota($atelier);
    $fiche = validerFiche($b);
    $fiche['notes'] = null; // la cliente ne saisit pas de notes atelier
    $id = insererFiche((int)$atelier['id'], $fiche, 'cliente', 'a-valider');
    jsonOut(['ok' => true, 'id' => $id, 'message' => 'Mesures reçues par l\'atelier.'], 201);
}

// ----- Endpoints authentifiés -----
$user = requireUser();
$pdo = db();

if ($action === 'list' && $method === 'GET') {
    if ($user['role'] === 'admin' && ($_GET['scope'] ?? '') === 'all') {
        $rows = $pdo->query('SELECT * FROM fiches ORDER BY created_at DESC LIMIT 1000')->fetchAll();
    } else {
        $st = $pdo->prepare('SELECT * FROM fiches WHERE atelier_id = ? ORDER BY created_at DESC LIMIT 1000');
        $st->execute([$user['id']]);
        $rows = $st->fetchAll();
    }
    jsonOut(['ok' => true, 'fiches' => array_map('ficheOut', $rows)]);
}

if ($action === 'create' && $method === 'POST') {
    requireCsrf();
    verifierQuota($user);
    $b = bodyJson();
    $fiche = validerFiche($b);
    $statut = vEnum($b['statut'] ?? 'a-valider', STATUTS, 'a-valider');
    $id = insererFiche((int)$user['id'], $fiche, 'atelier', $statut);
    $st = $pdo->prepare('SELECT * FROM fiches WHERE id = ?');
    $st->execute([$id]);
    jsonOut(['ok' => true, 'fiche' => ficheOut($st->fetch())], 201);
}

if ($action === 'update' && $method === 'POST') {
    requireCsrf();
    $b = bodyJson();
    $id = vInt($b['id'] ?? null, 1, PHP_INT_MAX, true);
    $st = $pdo->prepare('SELECT * FROM fiches WHERE id = ?');
    $st->execute([$id]);
    $f = $st->fetch();
    if (!$f || ($user['role'] !== 'admin' && (int)$f['atelier_id'] !== (int)$user['id'])) {
        fail('Fiche introuvable.', 404);
    }
    $patch = [];
    if (isset($b['statut'])) {
        $patch['statut'] = vEnum($b['statut'], STATUTS, $f['statut']);
        if ($patch['statut'] !== $f['statut']) {
            $hist = json_decode($f['historique'] ?? 'null', true) ?: [];
            $hist[] = ['date' => date('c'), 'texte' => 'Statut : ' . $f['statut'] . ' → ' . $patch['statut']];
            $patch['historique'] = json_encode($hist, JSON_UNESCAPED_UNICODE);
        }
    }
    if (array_key_exists('notes', $b)) $patch['notes'] = vStr($b['notes'], 2000);
    if (array_key_exists('dateLivraison', $b)) {
        $d = $b['dateLivraison'];
        if ($d !== null && $d !== '' && !preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)$d)) fail('Date de livraison invalide.');
        $patch['date_livraison'] = $d ?: null;
    }
    if (isset($b['mesures'])) $patch['mesures'] = json_encode(validerMesures($b['mesures']), JSON_UNESCAPED_UNICODE);
    if (!$patch) fail('Rien à mettre à jour.');
    $sets = implode(', ', array_map(fn($k) => "$k = ?", array_keys($patch)));
    $pdo->prepare("UPDATE fiches SET $sets WHERE id = ?")
        ->execute([...array_values($patch), $id]);
    $st = $pdo->prepare('SELECT * FROM fiches WHERE id = ?');
    $st->execute([$id]);
    jsonOut(['ok' => true, 'fiche' => ficheOut($st->fetch())]);
}

if ($action === 'delete' && $method === 'POST') {
    requireCsrf();
    $b = bodyJson();
    $id = vInt($b['id'] ?? null, 1, PHP_INT_MAX, true);
    $st = $pdo->prepare('DELETE FROM fiches WHERE id = ? AND (? = "admin" OR atelier_id = ?)');
    $st->execute([$id, $user['role'], $user['id']]);
    if ($st->rowCount() === 0) fail('Fiche introuvable.', 404);
    jsonOut(['ok' => true]);
}

fail('Action inconnue.', 404);
