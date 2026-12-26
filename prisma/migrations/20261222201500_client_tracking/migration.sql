-- CreateTable
CREATE TABLE IF NOT EXISTS `TrackingArea` (
    `id` VARCHAR(32) NOT NULL,
    `name` VARCHAR(40) NOT NULL,
    `position` INTEGER NOT NULL,

    UNIQUE INDEX `TrackingArea_name_key`(`name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE IF NOT EXISTS `TrackingProject` (
    `id` VARCHAR(191) NOT NULL,
    `clientKey` VARCHAR(191) NOT NULL,
    `name` VARCHAR(160) NOT NULL,

    INDEX `TrackingProject_clientKey_idx`(`clientKey`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE IF NOT EXISTS `TrackingTask` (
    `id` VARCHAR(191) NOT NULL,
    `projectId` VARCHAR(191) NOT NULL,
    `areaId` VARCHAR(32) NOT NULL,
    `assigneeId` VARCHAR(191) NULL,
    `dueDate` DATE NOT NULL,
    `estimatedMinutes` INTEGER NOT NULL,
    `loggedMinutes` INTEGER NOT NULL DEFAULT 0,
    `completedAt` DATETIME(3) NULL,

    INDEX `TrackingTask_projectId_completedAt_assigneeId_idx`(`projectId`, `completedAt`, `assigneeId`),
    INDEX `TrackingTask_areaId_idx`(`areaId`),
    INDEX `TrackingTask_assigneeId_idx`(`assigneeId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `TrackingTask` ADD CONSTRAINT `TrackingTask_projectId_fkey` FOREIGN KEY (`projectId`) REFERENCES `TrackingProject`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `TrackingTask` ADD CONSTRAINT `TrackingTask_areaId_fkey` FOREIGN KEY (`areaId`) REFERENCES `TrackingArea`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `TrackingTask` ADD CONSTRAINT `TrackingTask_assigneeId_fkey` FOREIGN KEY (`assigneeId`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

INSERT INTO TrackingArea (id, name, position) VALUES
('commercial','Comercial',1),
('video','Audiovisual',2),
('web','Desarrollo web',3),
('design','Diseño',4),
('social','Redes sociales',5),
('ads','Publicidad',6);
