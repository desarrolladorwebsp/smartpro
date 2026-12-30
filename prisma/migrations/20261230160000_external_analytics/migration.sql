CREATE TABLE IF NOT EXISTS `AnalyticsConnection` (
    `siteId` VARCHAR(64) NOT NULL,
    `apiClientId` VARCHAR(191) NOT NULL,
    `ownerKey` VARCHAR(191) NOT NULL,
    `goal` VARCHAR(16) NOT NULL,
    `retentionMonths` INTEGER NOT NULL DEFAULT 12,
    `lastEventAt` DATETIME(3) NULL,
    `verifiedAt` DATETIME(3) NULL,

    UNIQUE INDEX `AnalyticsConnection_apiClientId_key`(`apiClientId`),
    INDEX `AnalyticsConnection_ownerKey_idx`(`ownerKey`),
    PRIMARY KEY (`siteId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS `AnalyticsDailyTotal` (
    `siteId` VARCHAR(64) NOT NULL,
    `day` CHAR(10) NOT NULL,
    `name` VARCHAR(40) NOT NULL,
    `count` INTEGER NOT NULL,
    `total` DOUBLE NOT NULL,

    PRIMARY KEY (`siteId`, `day`, `name`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `AnalyticsConnection` ADD CONSTRAINT `AnalyticsConnection_siteId_fkey` FOREIGN KEY (`siteId`) REFERENCES `AnalyticsSite`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `AnalyticsConnection` ADD CONSTRAINT `AnalyticsConnection_apiClientId_fkey` FOREIGN KEY (`apiClientId`) REFERENCES `ApiClient`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `AnalyticsDailyTotal` ADD CONSTRAINT `AnalyticsDailyTotal_siteId_fkey` FOREIGN KEY (`siteId`) REFERENCES `AnalyticsSite`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
