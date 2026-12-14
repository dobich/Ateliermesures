<?php
// AtelierMesures — socle API (PHP 8, sans framework, hébergement mutualisé).
// Sécurité : PDO préparé, password_hash, sessions httponly/secure/samesite,
// CSRF sur les POST authentifiés, validation serveur systématique.
// CONFIDENTIALITÉ : aucune photo ne transite ni n'est stockée côté serveur.
// L'API ne reçoit que des mesures (chiffres) et des métadonnées de fiche.
declare(strict_types=1);

$configFile = __DIR__ . '/config.php';
if (!is_file($configFile)) {
    http_response_code(503);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['ok' => false, 'error' => 'API non configurée (config.php manquant)']);
    exit;
}
$CONFIG = require $configFile;

function db(): PDO {
    static $pdo = null;
    global $CONFIG;
    if ($pdo === null) {
        $dsn = $CONFIG['dsn'] ?? sprintf(
            'mysql:host=%s;dbname=%s;charset=utf8mb4',
            $CONFIG['db_host'] ?? 'localhost',
            $CONFIG['db_name'] ?? ''
        );
        $pdo = new PDO($dsn, $CONFIG['db_user'] ?? null, $CONFIG['db_pass'] ?? null, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
        ]);
    }
    return $pdo;
}

function jsonOut($data, int $status = 200): void {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('X-Content-Type-Options: nosniff');
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}
function fail(string $message, int $status = 400): void {
    jsonOut(['ok' => false, 'error' => $message], $status);
}

function startSession(): void {
    if (session_status() === PHP_SESSION_ACTIVE) return;
    $https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
    session_set_cookie_params([
        'lifetime' => 0, 'path' => '/', 'secure' => $https,
        'httponly' => true, 'samesite' => 'Lax',
    ]);
    session_name('ateliermesures');
    session_start();
}

function csrfToken(): string {
    startSession();
    if (empty($_SESSION['csrf'])) $_SESSION['csrf'] = bin2hex(random_bytes(32));
    return $_SESSION['csrf'];
}
function requireCsrf(): void {
    startSession();
    $sent = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
    if (empty($_SESSION['csrf']) || !hash_equals($_SESSION['csrf'], (string)$sent)) {
        fail('Jeton CSRF invalide, rechargez la page.', 403);
    }
}

function bodyJson(): array {
    $raw = file_get_contents('php://input');
    if ($raw === false || $raw === '') return [];
    if (strlen($raw) > 200000) fail('Requête trop volumineuse.', 413);
    $data = json_decode($raw, true);
    if (!is_array($data)) fail('Corps JSON invalide.');
    // Garde-fou confidentialité : aucune image ne doit jamais transiter.
    $flat = strtolower($raw);
    if (str_contains($flat, 'data:image') || str_contains($flat, '"photo"') || str_contains($flat, '"image"')) {
        fail('Les photos ne sont ni envoyées ni stockées : seules les mesures sont acceptées.', 422);
    }
    return $data;
}

function currentUser(): ?array {
    startSession();
    if (empty($_SESSION['user_id'])) return null;
    $st = db()->prepare('SELECT id, role, nom, slug, email, specialite, plan, statut, settings, calibration, created_at
                         FROM ateliers WHERE id = ?');
    $st->execute([$_SESSION['user_id']]);
    $u = $st->fetch();
    return $u ?: null;
}
function requireUser(): array {
    $u = currentUser();
    if (!$u) fail('Connexion requise.', 401);
    if ($u['statut'] === 'suspendu') fail('Compte suspendu.', 403);
    return $u;
}
function requireAdmin(): array {
    $u = requireUser();
    if ($u['role'] !== 'admin') fail('Accès administrateur requis.', 403);
    return $u;
}

function publicAtelier(array $u): array {
    return [
        'id' => (int)$u['id'], 'role' => $u['role'], 'nom' => $u['nom'],
        'slug' => $u['slug'], 'email' => $u['email'], 'specialite' => $u['specialite'],
        'plan' => $u['plan'], 'statut' => $u['statut'],
        'settings' => json_decode($u['settings'] ?? 'null', true) ?: new stdClass(),
        'calibration' => json_decode($u['calibration'] ?? 'null', true),
        'createdAt' => $u['created_at'],
    ];
}

// ---------- Validation ----------
function vStr($v, int $max, bool $required = false): ?string {
    if ($v === null || $v === '') { if ($required) fail('Champ requis manquant.'); return null; }
    if (!is_string($v)) fail('Valeur texte attendue.');
    $v = trim($v);
    if (mb_strlen($v) > $max) fail('Texte trop long (max ' . $max . ' caractères).');
    return $v;
}
function vEmail($v): string {
    $v = vStr($v, 190, true);
    if (!filter_var($v, FILTER_VALIDATE_EMAIL)) fail('Email invalide.');
    return strtolower($v);
}
function vInt($v, int $min, int $max, bool $required = false): ?int {
    if ($v === null || $v === '') { if ($required) fail('Nombre requis manquant.'); return null; }
    if (!is_numeric($v)) fail('Nombre attendu.');
    $n = (int)$v;
    if ($n < $min || $n > $max) fail("Valeur hors limites ($min–$max).");
    return $n;
}
function vEnum($v, array $allowed, string $default): string {
    return in_array($v, $allowed, true) ? $v : $default;
}
function slugify(string $s): string {
    $map = ['à'=>'a','á'=>'a','â'=>'a','ä'=>'a','è'=>'e','é'=>'e','ê'=>'e','ë'=>'e',
        'ì'=>'i','í'=>'i','î'=>'i','ï'=>'i','ò'=>'o','ó'=>'o','ô'=>'o','ö'=>'o',
        'ù'=>'u','ú'=>'u','û'=>'u','ü'=>'u','ç'=>'c','ñ'=>'n','ÿ'=>'y','œ'=>'oe','æ'=>'ae'];
    $s = strtr(mb_strtolower($s), $map);
    $s = strtolower(preg_replace('/[^a-zA-Z0-9]+/', '-', $s));
    return trim($s, '-') ?: 'atelier';
}

// Rate-limit simple en table (login + envoi public).
function rateLimit(string $bucket, int $maxPerHour): void {
    $ip = $_SERVER['REMOTE_ADDR'] ?? 'inconnue';
    $key = $bucket . ':' . hash('sha256', $ip);
    $pdo = db();
    $pdo->prepare('DELETE FROM rate_limits WHERE created_at < ?')
        ->execute([date('Y-m-d H:i:s', time() - 3600)]);
    $st = $pdo->prepare('SELECT COUNT(*) c FROM rate_limits WHERE bucket = ?');
    $st->execute([$key]);
    if ((int)$st->fetch()['c'] >= $maxPerHour) {
        fail('Trop de tentatives, réessayez dans une heure.', 429);
    }
    $pdo->prepare('INSERT INTO rate_limits (bucket, created_at) VALUES (?, ?)')
        ->execute([$key, date('Y-m-d H:i:s')]);
}
