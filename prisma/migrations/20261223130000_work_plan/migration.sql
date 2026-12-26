-- AlterTable
ALTER TABLE `TrackingProject` ADD COLUMN IF NOT EXISTS `saleId` VARCHAR(191) NULL;

-- AlterTable
ALTER TABLE `TrackingTask` ADD COLUMN IF NOT EXISTS `deliveryUrl` VARCHAR(2048) NULL,
    ADD COLUMN IF NOT EXISTS `status` ENUM('PENDING', 'ACTIVE', 'REVIEW', 'WAITING', 'DONE', 'CANCELLED') NOT NULL DEFAULT 'PENDING',
    ADD COLUMN IF NOT EXISTS `title` VARCHAR(180) NOT NULL DEFAULT 'Actividad',
    ADD COLUMN IF NOT EXISTS `version` INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE IF NOT EXISTS `TrackingAssignment` (
    `taskId` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,

    INDEX `TrackingAssignment_userId_idx`(`userId`),
    PRIMARY KEY (`taskId`, `userId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE IF NOT EXISTS `TrackingEntry` (
    `id` VARCHAR(191) NOT NULL,
    `taskId` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `workedOn` DATE NOT NULL,
    `minutes` INTEGER NOT NULL,
    `description` TEXT NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `TrackingEntry_taskId_workedOn_idx`(`taskId`, `workedOn`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS `TrackingProject_saleId_key` ON `TrackingProject`(`saleId`);

-- AddForeignKey
ALTER TABLE `TrackingProject` ADD CONSTRAINT `TrackingProject_saleId_fkey` FOREIGN KEY (`saleId`) REFERENCES `Sale`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `TrackingAssignment` ADD CONSTRAINT `TrackingAssignment_taskId_fkey` FOREIGN KEY (`taskId`) REFERENCES `TrackingTask`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `TrackingAssignment` ADD CONSTRAINT `TrackingAssignment_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `TrackingEntry` ADD CONSTRAINT `TrackingEntry_taskId_fkey` FOREIGN KEY (`taskId`) REFERENCES `TrackingTask`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `TrackingEntry` ADD CONSTRAINT `TrackingEntry_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;


INSERT INTO TrackingAssignment (taskId, userId)
SELECT id, assigneeId FROM TrackingTask WHERE assigneeId IS NOT NULL;
UPDATE TrackingTask SET status = 'DONE' WHERE completedAt IS NOT NULL;
