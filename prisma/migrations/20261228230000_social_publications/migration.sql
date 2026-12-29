-- CreateTable
CREATE TABLE IF NOT EXISTS `SocialPublication` (
    `id` VARCHAR(191) NOT NULL,
    `requestId` CHAR(36) NOT NULL,
    `projectId` VARCHAR(191) NOT NULL,
    `taskId` VARCHAR(191) NULL,
    `ownerId` VARCHAR(191) NOT NULL,
    `title` VARCHAR(180) NOT NULL,
    `network` VARCHAR(32) NOT NULL,
    `format` VARCHAR(32) NOT NULL,
    `scheduledAt` DATETIME(3) NOT NULL,
    `status` ENUM('PENDING', 'CREATED', 'PUBLISHED') NOT NULL DEFAULT 'PENDING',
    `materialUrl` VARCHAR(2048) NULL,
    `publicUrl` VARCHAR(2048) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `deletedAt` DATETIME(3) NULL,
    `version` INTEGER NOT NULL DEFAULT 0,

    INDEX `SocialPublication_projectId_scheduledAt_idx`(`projectId`, `scheduledAt`),
    INDEX `SocialPublication_taskId_idx`(`taskId`),
    INDEX `SocialPublication_ownerId_scheduledAt_idx`(`ownerId`, `scheduledAt`),
    INDEX `SocialPublication_deletedAt_scheduledAt_idx`(`deletedAt`, `scheduledAt`),
    UNIQUE INDEX `SocialPublication_requestId_network_scheduledAt_key`(`requestId`, `network`, `scheduledAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `SocialPublication` ADD CONSTRAINT `SocialPublication_projectId_fkey` FOREIGN KEY (`projectId`) REFERENCES `TrackingProject`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `SocialPublication` ADD CONSTRAINT `SocialPublication_taskId_fkey` FOREIGN KEY (`taskId`) REFERENCES `TrackingTask`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `SocialPublication` ADD CONSTRAINT `SocialPublication_ownerId_fkey` FOREIGN KEY (`ownerId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
