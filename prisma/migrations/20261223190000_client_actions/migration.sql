-- CreateTable
CREATE TABLE IF NOT EXISTS `ClientAction` (
    `id` VARCHAR(191) NOT NULL,
    `clientKey` VARCHAR(191) NOT NULL,
    `projectId` VARCHAR(191) NULL,
    `areaId` VARCHAR(191) NULL,
    `taskId` VARCHAR(191) NULL,
    `source` VARCHAR(32) NOT NULL,
    `sourceId` VARCHAR(191) NULL,
    `previousId` VARCHAR(191) NULL,
    `originId` VARCHAR(191) NULL,
    `actorId` VARCHAR(191) NULL,
    `author` VARCHAR(191) NOT NULL,
    `title` VARCHAR(191) NOT NULL,
    `summary` TEXT NOT NULL,
    `details` JSON NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `ClientAction_previousId_key`(`previousId`),
    INDEX `ClientAction_clientKey_projectId_createdAt_idx`(`clientKey`, `projectId`, `createdAt`),
    INDEX `ClientAction_source_sourceId_idx`(`source`, `sourceId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE IF NOT EXISTS `ClientActionFile` (
    `id` VARCHAR(191) NOT NULL,
    `actionId` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `mimeType` VARCHAR(191) NOT NULL,
    `bytes` LONGBLOB NOT NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `ClientActionFile` ADD CONSTRAINT `ClientActionFile_actionId_fkey` FOREIGN KEY (`actionId`) REFERENCES `ClientAction`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
