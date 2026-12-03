CREATE TABLE IF NOT EXISTS `HostingPlan` (
  `id` VARCHAR(191) NOT NULL,
  `name` VARCHAR(100) NOT NULL,
  `durationMonths` SMALLINT UNSIGNED NOT NULL,
  `price` INTEGER UNSIGNED NULL,
  `active` BOOLEAN NOT NULL DEFAULT true,
  `updatedAt` DATETIME(3) NOT NULL,
  UNIQUE INDEX `HostingPlan_name_key`(`name`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `HostingService` (
  `id` VARCHAR(191) NOT NULL,
  `clientKey` VARCHAR(191) NOT NULL,
  `clientName` VARCHAR(191) NOT NULL,
  `siteUrl` VARCHAR(2048) NOT NULL,
  `panelUrl` VARCHAR(2048) NULL,
  `responsibleId` VARCHAR(191) NULL,
  `planId` VARCHAR(191) NOT NULL,
  `planName` VARCHAR(100) NOT NULL,
  `planPrice` INTEGER UNSIGNED NULL,
  `startsOn` DATE NOT NULL,
  `endsOn` DATE NOT NULL,
  `updatedAt` DATETIME(3) NOT NULL,
  INDEX `HostingService_clientKey_idx`(`clientKey`),
  INDEX `HostingService_planId_idx`(`planId`),
  INDEX `HostingService_endsOn_idx`(`endsOn`),
  INDEX `HostingService_responsibleId_endsOn_idx`(`responsibleId`, `endsOn`),
  PRIMARY KEY (`id`),
  CONSTRAINT `HostingService_responsibleId_fkey` FOREIGN KEY (`responsibleId`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `HostingService_planId_fkey` FOREIGN KEY (`planId`) REFERENCES `HostingPlan`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `HostingRenewal` (
  `id` VARCHAR(191) NOT NULL,
  `hostingId` VARCHAR(191) NOT NULL,
  `planName` VARCHAR(100) NOT NULL,
  `planPrice` INTEGER UNSIGNED NULL,
  `startsOn` DATE NOT NULL,
  `endsOn` DATE NOT NULL,
  `renewedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `renewedBy` VARCHAR(191) NOT NULL,
  INDEX `HostingRenewal_hostingId_renewedAt_idx`(`hostingId`, `renewedAt`),
  UNIQUE INDEX `HostingRenewal_hostingId_startsOn_key`(`hostingId`, `startsOn`),
  PRIMARY KEY (`id`),
  CONSTRAINT `HostingRenewal_hostingId_fkey` FOREIGN KEY (`hostingId`) REFERENCES `HostingService`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `HostingReminderRead` (
  `id` CHAR(64) NOT NULL,
  `readAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
