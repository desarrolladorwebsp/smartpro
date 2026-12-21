CREATE TABLE IF NOT EXISTS `SendpulseLead` (
  `businessId` VARCHAR(191) NOT NULL PRIMARY KEY,
  `capturedAt` DATETIME(3) NOT NULL,
  INDEX `SendpulseLead_capturedAt_idx` (`capturedAt`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

INSERT INTO `SendpulseLead` (`businessId`, `capturedAt`)
SELECT b.id, b.createdAt FROM Business b
WHERE b.createdAt IS NOT NULL AND (
  b.registrationSource = 'SENDPULSE' OR (
    b.registrationSource IS NULL AND b.origin = 'SENDPULSE'
    AND EXISTS (
      SELECT 1 FROM Client c JOIN SendpulseContact sc ON sc.clientId = c.id
      WHERE c.businessId = b.id AND b.id = CONCAT('cliente-', c.id) AND c.createdAt = b.createdAt
    )
  )
)
ON DUPLICATE KEY UPDATE `capturedAt` = `SendpulseLead`.`capturedAt`;
