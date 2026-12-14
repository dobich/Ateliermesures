-- AtelierMesures — schéma MySQL/MariaDB (o2switch). Aucune colonne photo, par design.
CREATE TABLE IF NOT EXISTS ateliers (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  role ENUM('atelier','admin') NOT NULL DEFAULT 'atelier',
  nom VARCHAR(160) NOT NULL,
  slug VARCHAR(120) NOT NULL UNIQUE,
  email VARCHAR(190) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  specialite VARCHAR(80) NOT NULL DEFAULT 'Retouches et sur-mesure',
  plan ENUM('essai','atelier','pro') NOT NULL DEFAULT 'essai',
  statut ENUM('actif','suspendu') NOT NULL DEFAULT 'actif',
  settings JSON NULL,
  calibration JSON NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS fiches (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  atelier_id INT UNSIGNED NOT NULL,
  nom VARCHAR(160) NOT NULL,
  tel VARCHAR(40) NULL,
  piece VARCHAR(80) NOT NULL DEFAULT 'Autre',
  coupe VARCHAR(30) NOT NULL DEFAULT 'normal',
  taille INT NOT NULL,
  poids INT NULL,
  mesures JSON NOT NULL,
  statut ENUM('a-valider','validee','en-confection','livree') NOT NULL DEFAULT 'a-valider',
  notes TEXT NULL,
  date_livraison DATE NULL,
  historique JSON NULL,
  origine ENUM('atelier','cliente') NOT NULL DEFAULT 'atelier',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_fiches_atelier FOREIGN KEY (atelier_id) REFERENCES ateliers(id) ON DELETE CASCADE,
  INDEX idx_fiches_atelier_date (atelier_id, created_at),
  INDEX idx_fiches_statut (statut)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS rate_limits (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  bucket VARCHAR(120) NOT NULL,
  created_at DATETIME NOT NULL,
  INDEX idx_rate_bucket_date (bucket, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
