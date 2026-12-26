-- AlterTable
ALTER TABLE `TrackingProject` ADD COLUMN IF NOT EXISTS `folderUrl` VARCHAR(2048) NULL;

-- CreateTable
CREATE TABLE IF NOT EXISTS `MaterialCategory` (
    `id` VARCHAR(191) NOT NULL,
    `name` VARCHAR(48) NOT NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,

    UNIQUE INDEX `MaterialCategory_name_key`(`name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE IF NOT EXISTS `MaterialClientFolder` (
    `clientKey` VARCHAR(191) NOT NULL,
    `url` VARCHAR(2048) NOT NULL,

    PRIMARY KEY (`clientKey`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE IF NOT EXISTS `WorkMaterial` (
    `id` VARCHAR(191) NOT NULL,
    `clientKey` VARCHAR(191) NOT NULL,
    `title` VARCHAR(180) NOT NULL,
    `categoryId` VARCHAR(191) NOT NULL,
    `authorId` VARCHAR(191) NOT NULL,
    `taskId` VARCHAR(191) NULL,
    `projectId` VARCHAR(191) NULL,
    `areaId` VARCHAR(32) NULL,
    `url` VARCHAR(2048) NULL,
    `fileName` VARCHAR(191) NULL,
    `mimeType` VARCHAR(64) NULL,
    `size` INTEGER NULL,
    `bytes` MEDIUMBLOB NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `revision` INTEGER NOT NULL DEFAULT 0,
    `archived` BOOLEAN NOT NULL DEFAULT false,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `WorkMaterial_clientKey_updatedAt_idx`(`clientKey`, `updatedAt`),
    INDEX `WorkMaterial_projectId_idx`(`projectId`),
    INDEX `WorkMaterial_taskId_idx`(`taskId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `WorkMaterial` ADD CONSTRAINT `WorkMaterial_categoryId_fkey` FOREIGN KEY (`categoryId`) REFERENCES `MaterialCategory`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `WorkMaterial` ADD CONSTRAINT `WorkMaterial_authorId_fkey` FOREIGN KEY (`authorId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `WorkMaterial` ADD CONSTRAINT `WorkMaterial_taskId_fkey` FOREIGN KEY (`taskId`) REFERENCES `TrackingTask`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `WorkMaterial` ADD CONSTRAINT `WorkMaterial_projectId_fkey` FOREIGN KEY (`projectId`) REFERENCES `TrackingProject`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `WorkMaterial` ADD CONSTRAINT `WorkMaterial_areaId_fkey` FOREIGN KEY (`areaId`) REFERENCES `TrackingArea`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

INSERT INTO MaterialCategory (id, name) VALUES
('delivery', 'Entrega'), ('editable', 'Editable'), ('client', 'Material del cliente'),
('reference', 'Referencia'), ('script', 'Guion'), ('other', 'Otro');
