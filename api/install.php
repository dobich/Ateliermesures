<?php
// Installation à usage unique : crée les tables et le compte admin initial.
// Protégé par la clé d'installation de config.php. S'auto-désactive ensuite :
// supprimez quand même ce fichier après installation (voir DEPLOY-O2SWITCH.md).
declare(strict_types=1);
header('Content-Type: text/html; charset=utf-8');
$configFile = __DIR__ . '/config.php';
if (!is_file($configFile)) { http_response_code(503); exit('config.php manquant : copiez config.example.php en config.php et remplissez-le.'); }
$CONFIG = require $configFile;
$lock = __DIR__ . '/.installed';
if (is_file($lock)) { http_response_code(410); exit('Déjà installé. Supprimez install.php du serveur.'); }
$key = $_POST['key'] ?? $_GET['key'] ?? '';
if (!hash_equals((string)($CONFIG['install_key'] ?? ''), (string)$key) || strlen((string)$key) < 16) {
    http_response_code(403);
    echo '<h1>AtelierMesures — installation</h1><form method="post">'
       . '<label>Clé d\'installation (celle de config.php) <input type="password" name="key" required></label> '
       . '<button>Installer</button></form>';
    exit;
}
try {
    $dsn = $CONFIG['dsn'] ?? sprintf('mysql:host=%s;dbname=%s;charset=utf8mb4', $CONFIG['db_host'], $CONFIG['db_name']);
    $pdo = new PDO($dsn, $CONFIG['db_user'] ?? null, $CONFIG['db_pass'] ?? null,
        [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
    $schema = file_get_contents(__DIR__ . '/schema.sql');
    foreach (array_filter(array_map('trim', explode(';', $schema))) as $sql) {
        if (str_starts_with($sql, '--')) {
            $sql = trim(preg_replace('/^--.*$/m', '', $sql));
            if ($sql === '') continue;
        }
        $pdo->exec($sql);
    }
    $email = strtolower($CONFIG['admin_email'] ?? '');
    $st = $pdo->prepare('SELECT id FROM ateliers WHERE email = ?');
    $st->execute([$email]);
    if (!$st->fetch()) {
        $pdo->prepare('INSERT INTO ateliers (role, nom, slug, email, password_hash, specialite, plan, statut)
                       VALUES ("admin", ?, "admin", ?, ?, "Administration", "pro", "actif")')
            ->execute([$CONFIG['admin_nom'] ?? 'Administrateur', $email,
                       password_hash((string)$CONFIG['admin_password'], PASSWORD_DEFAULT)]);
    }
    file_put_contents($lock, date('c'));
    echo '<h1>Installation terminée</h1><p>Tables créées, compte admin prêt ('
       . htmlspecialchars($email) . '). <strong>Supprimez maintenant install.php du serveur</strong>, '
       . 'puis ouvrez la page d\'accueil et connectez-vous avec le compte admin.</p>';
} catch (Throwable $e) {
    http_response_code(500);
    echo '<h1>Échec de l\'installation</h1><p>' . htmlspecialchars($e->getMessage()) . '</p>'
       . '<p>Vérifiez les identifiants MySQL dans config.php et que la base existe dans cPanel.</p>';
}
