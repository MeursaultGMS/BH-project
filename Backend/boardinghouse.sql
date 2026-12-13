-- Boarding House database (converted from boardinghouse.xlsx)
-- Import in SQLyog: Tools > Execute SQL Script (or File > Run SQL Script)

CREATE DATABASE IF NOT EXISTS `boardinghouse`
  DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
USE `boardinghouse`;

SET FOREIGN_KEY_CHECKS = 0;
DROP TABLE IF EXISTS `payments`;
DROP TABLE IF EXISTS `tenants`;
DROP TABLE IF EXISTS `rooms`;
SET FOREIGN_KEY_CHECKS = 1;

CREATE TABLE `rooms` (
  `id`     INT NOT NULL AUTO_INCREMENT,
  `room`   VARCHAR(10) NOT NULL,
  `type`   VARCHAR(20) NOT NULL,
  `rate`   DECIMAL(10,2) NOT NULL,
  `status` VARCHAR(20) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_rooms_room` (`room`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE `tenants` (
  `id`      INT NOT NULL AUTO_INCREMENT,
  `name`    VARCHAR(100) NOT NULL,
  `phone`   VARCHAR(20) DEFAULT NULL,
  `room_id` INT DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_tenants_room` (`room_id`),
  CONSTRAINT `fk_tenants_room` FOREIGN KEY (`room_id`) REFERENCES `rooms` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE `payments` (
  `id`        INT NOT NULL AUTO_INCREMENT,
  `tenant_id` INT NOT NULL,
  `amount`    DECIMAL(10,2) NOT NULL,
  `date`      DATE NOT NULL,
  `method`    VARCHAR(20) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_payments_tenant` (`tenant_id`),
  CONSTRAINT `fk_payments_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO `rooms` (`id`,`room`,`type`,`rate`,`status`) VALUES
(1,'101','Single',2500.00,'Occupied'),
(2,'102','Single',2500.00,'Occupied'),
(3,'103','Double',4000.00,'Available'),
(4,'104','Bedspace',1500.00,'Available');

INSERT INTO `tenants` (`id`,`name`,`phone`,`room_id`) VALUES
(1,'Maria Santos','0917 000 0001',1),
(2,'Jun Dela Cruz','0917 000 0002',2);

INSERT INTO `payments` (`id`,`tenant_id`,`amount`,`date`,`method`) VALUES
(1,1,2500.00,'2026-11-05','GCash'),
(2,2,2500.00,'2026-11-10','Cash'),
(3,1,2500.00,'2026-12-04','GCash');
