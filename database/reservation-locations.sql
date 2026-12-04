-- Apply after rentals.sql. Existing reservations remain readable.
USE wander_wheels;

CREATE TABLE IF NOT EXISTS reservation_locations (
  reservation_id INT UNSIGNED NOT NULL PRIMARY KEY,
  pickup_location VARCHAR(80) NOT NULL,
  return_location VARCHAR(80) NOT NULL,
  FOREIGN KEY (reservation_id) REFERENCES reservations(id) ON DELETE CASCADE
) ENGINE=InnoDB;
