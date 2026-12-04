-- Apply after rentals.sql. Existing vehicle rows are preserved.
USE wander_wheels;

CREATE TABLE IF NOT EXISTS vehicle_specs (
  vehicle_id INT UNSIGNED NOT NULL PRIMARY KEY,
  seats TINYINT UNSIGNED,
  fuel_tank_litres DECIMAL(5,1) UNSIGNED,
  fuel_type VARCHAR(30),
  transmission VARCHAR(30),
  FOREIGN KEY (vehicle_id) REFERENCES vehicles(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Reference trims for the original sample fleet. Matching by sample plate,
-- model, and year keeps the backfill scoped to those rows.
INSERT INTO vehicle_specs (vehicle_id, seats, fuel_tank_litres, fuel_type, transmission)
SELECT v.id, d.seats, d.tank, d.fuel, d.gearbox
FROM vehicles v
JOIN (
  SELECT 'DEMO-101' AS plate, 'Chevrolet Trailblazer' AS name, 2023 AS model_year,
    5 AS seats, 50 AS tank, 'Gasoline' AS fuel, 'CVT' AS gearbox
  UNION ALL SELECT 'DEMO-102', 'Ford Ranger', 2024, 5, 80, 'Diesel', 'Automatic'
  UNION ALL SELECT 'DEMO-103', 'Honda Civic', 2023, 5, 47, 'Gasoline', 'CVT'
  UNION ALL SELECT 'DEMO-104', 'Hyundai Accent', 2022, 5, 45, 'Gasoline', 'Automatic'
  UNION ALL SELECT 'DEMO-105', 'Kia Sorento', 2024, 7, 67, 'Diesel', 'Automatic'
  UNION ALL SELECT 'DEMO-106', 'Mitsubishi Montero', 2023, 7, 68, 'Diesel', 'Automatic'
  UNION ALL SELECT 'DEMO-107', 'Nissan Navara', 2023, 5, 80, 'Diesel', 'Automatic'
  UNION ALL SELECT 'DEMO-108', 'Suzuki Ertiga', 2024, 7, 45, 'Gasoline', 'Automatic'
  UNION ALL SELECT 'DEMO-109', 'Toyota Corolla', 2023, 5, 50, 'Gasoline', 'CVT'
) d ON d.plate = v.plate AND d.name = v.name AND d.model_year = v.model_year
ON DUPLICATE KEY UPDATE
  seats = COALESCE(vehicle_specs.seats, VALUES(seats)),
  fuel_tank_litres = COALESCE(vehicle_specs.fuel_tank_litres, VALUES(fuel_tank_litres)),
  fuel_type = COALESCE(vehicle_specs.fuel_type, VALUES(fuel_type)),
  transmission = COALESCE(vehicle_specs.transmission, VALUES(transmission));
