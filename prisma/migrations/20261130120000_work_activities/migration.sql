CREATE TABLE IF NOT EXISTS `WorkActivityType` (
    `id` VARCHAR(191) NOT NULL,
    `name` VARCHAR(80) NOT NULL,

    UNIQUE INDEX `WorkActivityType_name_key`(`name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `WorkActivity` (
    `id` VARCHAR(191) NOT NULL,
    `title` VARCHAR(160) NOT NULL,
    `startAt` DATETIME(3) NOT NULL,
    `endAt` DATETIME(3) NOT NULL,
    `clientKey` VARCHAR(191) NULL,
    `typeId` VARCHAR(191) NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `WorkActivity_startAt_endAt_idx`(`startAt`, `endAt`),
    INDEX `WorkActivity_typeId_idx`(`typeId`),
    PRIMARY KEY (`id`),
    CONSTRAINT `WorkActivity_typeId_fkey` FOREIGN KEY (`typeId`) REFERENCES `WorkActivityType`(`id`) ON DELETE SET NULL ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `WorkActivityAssignment` (
    `activityId` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,

    INDEX `WorkActivityAssignment_userId_idx`(`userId`),
    PRIMARY KEY (`activityId`, `userId`),
    CONSTRAINT `WorkActivityAssignment_activityId_fkey` FOREIGN KEY (`activityId`) REFERENCES `WorkActivity`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `WorkActivityAssignment_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

INSERT INTO `WorkActivityType` (`id`, `name`) VALUES ('record-podcast', 'Grabar podcast')
ON DUPLICATE KEY UPDATE `id` = `id`;
