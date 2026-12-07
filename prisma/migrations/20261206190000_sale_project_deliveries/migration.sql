CREATE TABLE IF NOT EXISTS `SaleProjectDelivery` (
  `id` VARCHAR(191) NOT NULL,
  `saleId` VARCHAR(191) NOT NULL,
  `recipientName` VARCHAR(191) NOT NULL,
  `recipientEmail` VARCHAR(191) NOT NULL,
  `createdByEmail` VARCHAR(191) NOT NULL,
  `notes` TEXT NOT NULL,
  `resources` JSON NOT NULL,
  `afterSales` JSON NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `sentAt` DATETIME(3) NULL,
  `lastSentAt` DATETIME(3) NULL,
  `receivedAt` DATETIME(3) NULL,
  `lastError` VARCHAR(191) NOT NULL DEFAULT '',
  `lastAttemptAt` DATETIME(3) NULL,
  `attemptStartedAt` DATETIME(3) NULL,
  `attemptCount` INTEGER NOT NULL DEFAULT 0,
  `nextReminderAt` DATETIME(3) NULL,
  PRIMARY KEY (`id`),
  INDEX `SaleProjectDelivery_saleId_createdAt_idx` (`saleId`, `createdAt`),
  INDEX `SaleProjectDelivery_receivedAt_nextReminderAt_idx` (`receivedAt`, `nextReminderAt`),
  CONSTRAINT `SaleProjectDelivery_saleId_fkey` FOREIGN KEY (`saleId`) REFERENCES `Sale` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `SaleProjectDeliveryItem` (
  `id` VARCHAR(191) NOT NULL,
  `deliveryId` VARCHAR(191) NOT NULL,
  `quoteItemId` VARCHAR(191) NOT NULL,
  `name` VARCHAR(191) NOT NULL,
  `quantity` INTEGER NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `SaleProjectDeliveryItem_quoteItemId_key` (`quoteItemId`),
  INDEX `SaleProjectDeliveryItem_deliveryId_idx` (`deliveryId`),
  CONSTRAINT `SaleProjectDeliveryItem_deliveryId_fkey` FOREIGN KEY (`deliveryId`) REFERENCES `SaleProjectDelivery` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `SaleProjectDeliveryItem_quoteItemId_fkey` FOREIGN KEY (`quoteItemId`) REFERENCES `QuoteItem` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `SaleProjectDeliveryAttachment` (
  `id` VARCHAR(191) NOT NULL,
  `deliveryId` VARCHAR(191) NOT NULL,
  `name` VARCHAR(191) NOT NULL,
  `mimeType` VARCHAR(127) NOT NULL,
  `content` MEDIUMBLOB NOT NULL,
  PRIMARY KEY (`id`),
  INDEX `SaleProjectDeliveryAttachment_deliveryId_idx` (`deliveryId`),
  CONSTRAINT `SaleProjectDeliveryAttachment_deliveryId_fkey` FOREIGN KEY (`deliveryId`) REFERENCES `SaleProjectDelivery` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
