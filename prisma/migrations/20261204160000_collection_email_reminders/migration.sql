CREATE TABLE IF NOT EXISTS `SaleCollectionEmailPreference` (
  `saleId` VARCHAR(191) NOT NULL,
  `recipient` VARCHAR(191) NOT NULL,
  PRIMARY KEY (`saleId`),
  CONSTRAINT `SaleCollectionEmailPreference_saleId_fkey` FOREIGN KEY (`saleId`) REFERENCES `Sale` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `SaleCollectionEmailPreference`
  ADD COLUMN IF NOT EXISTS `recipientManuallyConfirmed` BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS `SaleCollectionEmailDelivery` (
  `id` VARCHAR(191) NOT NULL,
  `saleId` VARCHAR(191) NOT NULL,
  `sequence` INTEGER NOT NULL,
  `dueOn` DATE NOT NULL,
  `recipient` VARCHAR(191) NOT NULL,
  `amount` DECIMAL(12, 2) NOT NULL,
  `attemptedAt` DATETIME(3) NULL,
  `sentAt` DATETIME(3) NULL,
  `providerMessageId` VARCHAR(191) NULL,
  `lastError` VARCHAR(191) NOT NULL DEFAULT '',
  PRIMARY KEY (`id`),
  UNIQUE INDEX `SaleCollectionEmailDelivery_installment_key` (`saleId`, `sequence`, `dueOn`),
  INDEX `SaleCollectionEmailDelivery_saleId_dueOn_idx` (`saleId`, `dueOn`),
  CONSTRAINT `SaleCollectionEmailDelivery_saleId_fkey` FOREIGN KEY (`saleId`) REFERENCES `Sale` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
