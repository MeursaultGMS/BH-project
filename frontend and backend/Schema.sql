-- MySQL 
-- Run by:  python init_db.py        (safe to run again; it only creates what is missing)
-- Money = DECIMAL(10,2). 
-- Dates = DATE. "Month" columns are text 'YYYY-MM' (same as the frontend).
-- Rooms and tenants are never really deleted ("deleted_at") so old receipts keep their names.

CREATE TABLE IF NOT EXISTS users (
  id            INT NOT NULL AUTO_INCREMENT,
  username      VARCHAR(50)  NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role          ENUM('owner','manager','tenant') NOT NULL,
  created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_username (username)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tenants (
  id         INT NOT NULL AUTO_INCREMENT,
  user_id    INT NULL,
  name       VARCHAR(100) NOT NULL,
  phone      VARCHAR(30)  NOT NULL DEFAULT '',
  email      VARCHAR(120) NOT NULL DEFAULT '',
  address    VARCHAR(200) NOT NULL DEFAULT '',
  joined     DATE NOT NULL,
  deleted_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_tenants_user (user_id),
  CONSTRAINT fk_tenants_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS rooms (
  id         INT NOT NULL AUTO_INCREMENT,
  `number`   VARCHAR(20) NOT NULL,
  type       ENUM('Single','Studio','Bedspace') NOT NULL,
  rate       DECIMAL(10,2) NOT NULL,
  status     ENUM('Available','Reserved','Occupied','Maintenance') NOT NULL DEFAULT 'Available',
  deleted_at DATETIME NULL,
  PRIMARY KEY (id),
  KEY idx_rooms_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS reservations (
  id          INT NOT NULL AUTO_INCREMENT,
  name        VARCHAR(100) NOT NULL,
  phone       VARCHAR(30)  NOT NULL,
  email       VARCHAR(120) NOT NULL,
  address     VARCHAR(200) NOT NULL,
  room_id     INT NOT NULL,
  reserved_on DATE NOT NULL,
  move_in     DATE NOT NULL,
  status      ENUM('Pending','Contacted','Confirmed','Cancelled') NOT NULL DEFAULT 'Pending',
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_res_email (email),
  KEY idx_res_room (room_id),
  CONSTRAINT fk_res_room FOREIGN KEY (room_id) REFERENCES rooms (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS rentals (
  id         INT NOT NULL AUTO_INCREMENT,
  tenant_id  INT NOT NULL,
  room_id    INT NOT NULL,
  start_date DATE NOT NULL,
  end_date   DATE NULL,
  rent       DECIMAL(10,2) NOT NULL,
  due_day    TINYINT UNSIGNED NOT NULL,
  status     ENUM('Active','Ended') NOT NULL DEFAULT 'Active',
  PRIMARY KEY (id),
  KEY idx_rentals_tenant (tenant_id),
  KEY idx_rentals_room (room_id),
  KEY idx_rentals_status (status),
  CONSTRAINT fk_rentals_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  CONSTRAINT fk_rentals_room   FOREIGN KEY (room_id)   REFERENCES rooms (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS payments (
  id           INT NOT NULL AUTO_INCREMENT,
  rental_id    INT NOT NULL,
  amount       DECIMAL(10,2) NOT NULL,
  paid_on      DATE NOT NULL,
  method       VARCHAR(30) NOT NULL,
  status       ENUM('Paid','Pending') NOT NULL DEFAULT 'Paid',
  receipt      VARCHAR(20) NOT NULL,
  kind         ENUM('Rent due','Advance','Utility') NOT NULL DEFAULT 'Rent due',
  period       CHAR(7) NULL,
  note         VARCHAR(255) NOT NULL DEFAULT '',
  collected_by VARCHAR(50)  NOT NULL DEFAULT '',
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_payments_receipt (receipt),
  KEY idx_pay_rental (rental_id, kind, period),
  CONSTRAINT fk_pay_rental FOREIGN KEY (rental_id) REFERENCES rentals (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS expenses (
  id          INT NOT NULL AUTO_INCREMENT,
  user_id     INT NULL,
  description VARCHAR(255) NOT NULL,
  amount      DECIMAL(10,2) NOT NULL,
  spent_on    DATE NOT NULL,
  PRIMARY KEY (id),
  CONSTRAINT fk_exp_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS maintenance (
  id          INT NOT NULL AUTO_INCREMENT,
  rental_id   INT NULL,
  location    VARCHAR(100) NULL,
  description VARCHAR(500) NOT NULL,
  logged_on   DATE NOT NULL,
  status      ENUM('Open','In progress','Done') NOT NULL DEFAULT 'Open',
  priority    ENUM('Normal','Urgent') NOT NULL DEFAULT 'Normal',
  PRIMARY KEY (id),
  CONSTRAINT fk_maint_rental FOREIGN KEY (rental_id) REFERENCES rentals (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- to_role = owner, OR to_tenant = a tenant id (exactly one of them is filled)
CREATE TABLE IF NOT EXISTS notifications (
  id         INT NOT NULL AUTO_INCREMENT,
  to_role    ENUM('owner') NULL,
  to_tenant  INT NULL,
  title      VARCHAR(150) NOT NULL,
  body       TEXT NOT NULL,
  created_on DATE NOT NULL,
  is_read    TINYINT(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  KEY idx_notes_role (to_role, is_read),
  KEY idx_notes_tenant (to_tenant, is_read),
  CONSTRAINT fk_notes_tenant FOREIGN KEY (to_tenant) REFERENCES tenants (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- status: outbox = saved only (SMTP not set up), sent, failed
CREATE TABLE IF NOT EXISTS emails (
  id         INT NOT NULL AUTO_INCREMENT,
  to_address VARCHAR(120) NOT NULL,
  subject    VARCHAR(200) NOT NULL,
  body       TEXT NOT NULL,
  sent_on    DATE NOT NULL,
  status     ENUM('outbox','sent','failed') NOT NULL DEFAULT 'outbox',
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS inspections (
  id           INT NOT NULL AUTO_INCREMENT,
  rental_id    INT NOT NULL,
  scheduled_on DATE NOT NULL,
  scheduled_at CHAR(5) NOT NULL,
  purpose      VARCHAR(60) NOT NULL,
  note         VARCHAR(200) NOT NULL DEFAULT '',
  status       ENUM('Scheduled','Done','Cancelled') NOT NULL DEFAULT 'Scheduled',
  created_by   VARCHAR(50) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  CONSTRAINT fk_insp_rental FOREIGN KEY (rental_id) REFERENCES rentals (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- one row per tenant per month. curr_* is NULL until a current reading is typed.
CREATE TABLE IF NOT EXISTS meter_readings (
  id         INT NOT NULL AUTO_INCREMENT,
  rental_id  INT NOT NULL,
  `month`    CHAR(7) NOT NULL,
  prev_kwh   DECIMAL(10,2) NOT NULL DEFAULT 0,
  curr_kwh   DECIMAL(10,2) NULL,
  prev_water DECIMAL(10,2) NOT NULL DEFAULT 0,
  curr_water DECIMAL(10,2) NULL,
  rate       DECIMAL(10,2) NOT NULL,
  water_rate DECIMAL(10,2) NOT NULL,
  status     ENUM('Unpaid','Paid') NOT NULL DEFAULT 'Unpaid',
  PRIMARY KEY (id),
  UNIQUE KEY uq_reading (rental_id, `month`),
  CONSTRAINT fk_read_rental FOREIGN KEY (rental_id) REFERENCES rentals (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS settings (
  name    VARCHAR(30) NOT NULL,
  `value` DECIMAL(10,2) NOT NULL,
  PRIMARY KEY (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS counters (
  name    VARCHAR(30) NOT NULL,
  `value` BIGINT NOT NULL,
  PRIMARY KEY (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO settings (name, `value`) VALUES ('meter_rate', 13), ('water_rate', 30);
INSERT IGNORE INTO counters (name, `value`) VALUES ('receipt', 0);
