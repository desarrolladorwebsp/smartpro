CREATE TABLE IF NOT EXISTS `SendpulseAdRule` (
  `adId` VARCHAR(32) NOT NULL,
  `title` VARCHAR(160) NOT NULL DEFAULT '',
  `executiveEmail` VARCHAR(191) NULL,
  `serviceInterests` JSON NULL,
  `active` BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (`adId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

INSERT INTO `SendpulseAdRule` (`adId`, `title`, `executiveEmail`, `serviceInterests`, `active`)
VALUES
  ('52885902938327', 'Administración RRSS', 'cgallo@smartpro.cl', '["SOCIAL_CONTENT"]', TRUE),
  ('52876798868527', 'Desde 199.990', 'iuribe@smartpro.cl', '["WEB_DEVELOPMENT"]', TRUE)
ON DUPLICATE KEY UPDATE `adId` = VALUES(`adId`);

ALTER TABLE `SendpulseContact`
  ADD COLUMN IF NOT EXISTS `adId` VARCHAR(32) NULL,
  ADD COLUMN IF NOT EXISTS `serviceRequestedAt` DATETIME(3) NULL;
