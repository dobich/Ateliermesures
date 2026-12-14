<?php
require __DIR__ . '/_bootstrap.php';
jsonOut(['ok' => true, 'service' => 'ateliermesures-api',
         'endpoints' => ['health.php', 'auth.php', 'fiches.php', 'atelier.php', 'admin.php']]);
