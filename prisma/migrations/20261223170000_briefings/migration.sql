-- CreateTable
CREATE TABLE IF NOT EXISTS `Briefing` (
    `id` VARCHAR(191) NOT NULL,
    `clientKey` VARCHAR(191) NOT NULL,
    `authorId` VARCHAR(191) NOT NULL,
    `projectId` VARCHAR(191) NULL,
    `areaId` VARCHAR(32) NOT NULL,
    `meetingId` VARCHAR(191) NULL,
    `title` VARCHAR(180) NOT NULL,
    `modality` VARCHAR(32) NOT NULL,
    `status` VARCHAR(24) NOT NULL,
    `startAt` DATETIME(3) NOT NULL,
    `endAt` DATETIME(3) NOT NULL,
    `staffIds` JSON NOT NULL,
    `minutes` JSON NOT NULL,
    `revision` INTEGER NOT NULL DEFAULT 0,
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `Briefing_meetingId_key`(`meetingId`),
    INDEX `Briefing_clientKey_projectId_idx`(`clientKey`, `projectId`),
    INDEX `Briefing_startAt_endAt_idx`(`startAt`, `endAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE IF NOT EXISTS `BriefingFile` (
    `id` VARCHAR(191) NOT NULL,
    `briefingId` VARCHAR(191) NOT NULL,
    `fileName` VARCHAR(191) NOT NULL,
    `mimeType` VARCHAR(64) NOT NULL,
    `bytes` MEDIUMBLOB NOT NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE IF NOT EXISTS `_BriefingToTrackingTask` (
    `A` VARCHAR(191) NOT NULL,
    `B` VARCHAR(191) NOT NULL,

    UNIQUE INDEX `_BriefingToTrackingTask_AB_unique`(`A`, `B`),
    INDEX `_BriefingToTrackingTask_B_index`(`B`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE IF NOT EXISTS `_BriefingToWorkMaterial` (
    `A` VARCHAR(191) NOT NULL,
    `B` VARCHAR(191) NOT NULL,

    UNIQUE INDEX `_BriefingToWorkMaterial_AB_unique`(`A`, `B`),
    INDEX `_BriefingToWorkMaterial_B_index`(`B`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `Briefing` ADD CONSTRAINT `Briefing_authorId_fkey` FOREIGN KEY (`authorId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Briefing` ADD CONSTRAINT `Briefing_projectId_fkey` FOREIGN KEY (`projectId`) REFERENCES `TrackingProject`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Briefing` ADD CONSTRAINT `Briefing_areaId_fkey` FOREIGN KEY (`areaId`) REFERENCES `TrackingArea`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Briefing` ADD CONSTRAINT `Briefing_meetingId_fkey` FOREIGN KEY (`meetingId`) REFERENCES `CalendarZoomMeeting`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `BriefingFile` ADD CONSTRAINT `BriefingFile_briefingId_fkey` FOREIGN KEY (`briefingId`) REFERENCES `Briefing`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `_BriefingToTrackingTask` ADD CONSTRAINT `_BriefingToTrackingTask_A_fkey` FOREIGN KEY (`A`) REFERENCES `Briefing`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `_BriefingToTrackingTask` ADD CONSTRAINT `_BriefingToTrackingTask_B_fkey` FOREIGN KEY (`B`) REFERENCES `TrackingTask`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `_BriefingToWorkMaterial` ADD CONSTRAINT `_BriefingToWorkMaterial_A_fkey` FOREIGN KEY (`A`) REFERENCES `Briefing`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `_BriefingToWorkMaterial` ADD CONSTRAINT `_BriefingToWorkMaterial_B_fkey` FOREIGN KEY (`B`) REFERENCES `WorkMaterial`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
