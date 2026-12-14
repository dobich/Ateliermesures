<?php
// Auth atelier + admin : inscription, connexion, déconnexion, session courante.
require __DIR__ . '/_bootstrap.php';
$action = $_GET['action'] ?? '';
$method = $_SERVER['REQUEST_METHOD'];

if ($action === 'me' && $method === 'GET') {
    $u = currentUser();
    jsonOut(['ok' => true, 'user' => $u ? publicAtelier($u) : null, 'csrf' => csrfToken()]);
}

if ($action === 'register' && $method === 'POST') {
    rateLimit('register', 10);
    $b = bodyJson();
    if (!empty($b['site_web'])) fail('Requête rejetée.', 422); // honeypot
    $nom = vStr($b['nom'] ?? null, 160, true);
    $email = vEmail($b['email'] ?? null);
    $password = (string)($b['password'] ?? '');
    if (mb_strlen($password) < 8) fail('Mot de passe : 8 caractères minimum.');
    $specialite = vStr($b['specialite'] ?? 'Retouches et sur-mesure', 80) ?? 'Retouches et sur-mesure';
    $pdo = db();
    $st = $pdo->prepare('SELECT id FROM ateliers WHERE email = ?');
    $st->execute([$email]);
    if ($st->fetch()) fail('Un compte existe déjà avec cet email.', 409);
    $slug = slugify($nom);
    $base = $slug; $i = 2;
    while (true) {
        $st = $pdo->prepare('SELECT id FROM ateliers WHERE slug = ?');
        $st->execute([$slug]);
        if (!$st->fetch()) break;
        $slug = $base . '-' . $i++;
    }
    $settings = json_encode(['aisanceDefaut' => 'normal', 'mesures' => [
        'Tour de poitrine','Tour de taille','Tour de hanches',"Largeur d'épaules",
        'Longueur de manche','Longueur dos','Entrejambe','Tour de cou','Tour de bras']]);
    $pdo->prepare('INSERT INTO ateliers (role, nom, slug, email, password_hash, specialite, plan, statut, settings)
                   VALUES ("atelier", ?, ?, ?, ?, ?, "essai", "actif", ?)')
        ->execute([$nom, $slug, $email, password_hash($password, PASSWORD_DEFAULT), $specialite, $settings]);
    startSession();
    session_regenerate_id(true);
    $_SESSION['user_id'] = (int)$pdo->lastInsertId();
    $_SESSION['csrf'] = bin2hex(random_bytes(32));
    jsonOut(['ok' => true, 'user' => publicAtelier(currentUser()), 'csrf' => $_SESSION['csrf']], 201);
}

if ($action === 'login' && $method === 'POST') {
    rateLimit('login', 20);
    $b = bodyJson();
    $email = vEmail($b['email'] ?? null);
    $password = (string)($b['password'] ?? '');
    $st = db()->prepare('SELECT * FROM ateliers WHERE email = ?');
    $st->execute([$email]);
    $u = $st->fetch();
    if (!$u || !password_verify($password, $u['password_hash'])) {
        fail('Email ou mot de passe incorrect.', 401);
    }
    if ($u['statut'] === 'suspendu') fail('Compte suspendu. Contactez l\'administrateur.', 403);
    startSession();
    session_regenerate_id(true);
    $_SESSION['user_id'] = (int)$u['id'];
    $_SESSION['csrf'] = bin2hex(random_bytes(32));
    jsonOut(['ok' => true, 'user' => publicAtelier($u), 'csrf' => $_SESSION['csrf']]);
}

if ($action === 'logout' && $method === 'POST') {
    requireCsrf();
    startSession();
    $_SESSION = [];
    session_destroy();
    jsonOut(['ok' => true]);
}

fail('Action inconnue.', 404);
