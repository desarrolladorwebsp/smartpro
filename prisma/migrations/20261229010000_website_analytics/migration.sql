CREATE TABLE IF NOT EXISTS `AnalyticsSite` (
  `id` VARCHAR(64) NOT NULL,
  `name` VARCHAR(160) NOT NULL,
  `domain` VARCHAR(253) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE INDEX `AnalyticsSite_domain_key` (`domain`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `AnalyticsSession` (
  `siteId` VARCHAR(64) NOT NULL,
  `id` CHAR(36) NOT NULL,
  `visitorId` CHAR(36) NOT NULL,
  `landingPath` VARCHAR(180) NOT NULL,
  `channel` VARCHAR(32) NOT NULL,
  `source` VARCHAR(80) NOT NULL,
  `startedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `lastSeenAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`siteId`, `id`),
  INDEX `AnalyticsSession_siteId_startedAt_idx` (`siteId`, `startedAt`),
  INDEX `AnalyticsSession_siteId_visitorId_startedAt_idx` (`siteId`, `visitorId`, `startedAt`),
  CONSTRAINT `AnalyticsSession_siteId_fkey` FOREIGN KEY (`siteId`) REFERENCES `AnalyticsSite` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `AnalyticsEvent` (
  `siteId` VARCHAR(64) NOT NULL,
  `id` VARCHAR(100) NOT NULL,
  `sessionId` CHAR(36) NOT NULL,
  `name` VARCHAR(40) NOT NULL,
  `path` VARCHAR(180) NOT NULL,
  `metric` VARCHAR(12) NULL,
  `value` DOUBLE NULL,
  `occurredAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`siteId`, `id`),
  INDEX `AnalyticsEvent_siteId_occurredAt_name_idx` (`siteId`, `occurredAt`, `name`),
  INDEX `AnalyticsEvent_siteId_sessionId_name_idx` (`siteId`, `sessionId`, `name`),
  CONSTRAINT `AnalyticsEvent_siteId_sessionId_fkey` FOREIGN KEY (`siteId`, `sessionId`) REFERENCES `AnalyticsSession` (`siteId`, `id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `AnalyticsOrderAttribution` (
  `orderId` VARCHAR(191) NOT NULL,
  `siteId` VARCHAR(64) NOT NULL,
  `sessionId` CHAR(36) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`orderId`),
  INDEX `AnalyticsOrderAttribution_siteId_sessionId_idx` (`siteId`, `sessionId`),
  CONSTRAINT `AnalyticsOrderAttribution_siteId_sessionId_fkey` FOREIGN KEY (`siteId`, `sessionId`) REFERENCES `AnalyticsSession` (`siteId`, `id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `AnalyticsOrderAttribution_orderId_fkey` FOREIGN KEY (`orderId`) REFERENCES `Order` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `AnalyticsSeoAudit` (
  `id` VARCHAR(191) NOT NULL,
  `siteId` VARCHAR(64) NOT NULL,
  `checkedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `result` JSON NOT NULL,
  PRIMARY KEY (`id`),
  INDEX `AnalyticsSeoAudit_siteId_checkedAt_idx` (`siteId`, `checkedAt`),
  CONSTRAINT `AnalyticsSeoAudit_siteId_fkey` FOREIGN KEY (`siteId`) REFERENCES `AnalyticsSite` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `AnalyticsRateWindow` (
  `id` CHAR(64) NOT NULL,
  `hits` INTEGER NOT NULL DEFAULT 1,
  `expiresAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  INDEX `AnalyticsRateWindow_expiresAt_idx` (`expiresAt`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

INSERT IGNORE INTO `AnalyticsSite` (`id`, `name`, `domain`) VALUES ('smartpro', 'SmartPro', 'smartpro.cl');
