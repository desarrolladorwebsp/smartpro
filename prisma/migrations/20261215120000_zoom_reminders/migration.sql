CREATE TABLE IF NOT EXISTS `ZoomReminder` (
  `id` CHAR(64) NOT NULL PRIMARY KEY,
  `meetingId` VARCHAR(191) NOT NULL,
  `sentAt` DATETIME(3) NULL,
  `confirmedAt` DATETIME(3) NULL,
  `notifiedAt` DATETIME(3) NULL,
  `confirmationVersion` VARCHAR(36) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `ZoomReminder_notifiedAt_confirmedAt_idx` (`notifiedAt`, `confirmedAt`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
