CREATE TABLE IF NOT EXISTS `WorkActivityNote` (
    `id` VARCHAR(191) NOT NULL,
    `activityId` VARCHAR(191) NOT NULL,
    `authorId` VARCHAR(191) NOT NULL,
    `authorName` VARCHAR(191) NOT NULL,
    `requestId` CHAR(36) NOT NULL,
    `content` TEXT NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`id`),
    UNIQUE INDEX `WorkActivityNote_activityId_authorId_requestId_key` (`activityId`, `authorId`, `requestId`),
    INDEX `WorkActivityNote_activityId_createdAt_id_idx` (`activityId`, `createdAt`, `id`),
    CONSTRAINT `WorkActivityNote_activityId_fkey` FOREIGN KEY (`activityId`) REFERENCES `WorkActivity` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
