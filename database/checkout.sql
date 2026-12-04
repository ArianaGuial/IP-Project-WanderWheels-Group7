-- Apply after rentals.sql. This adds deposits to existing installations.
USE wander_wheels;

CREATE TABLE IF NOT EXISTS reservation_deposits (
  reservation_id INT UNSIGNED NOT NULL PRIMARY KEY,
  reference_id VARCHAR(64) NOT NULL UNIQUE,
  session_id VARCHAR(32) UNIQUE,
  checkout_url VARCHAR(1024),
  amount INT UNSIGNED NOT NULL,
  status ENUM('pending','paid','expired') NOT NULL,
  expires_at DATETIME NOT NULL,
  paid_at DATETIME,
  FOREIGN KEY (reservation_id) REFERENCES reservations(id)
) ENGINE=InnoDB;
