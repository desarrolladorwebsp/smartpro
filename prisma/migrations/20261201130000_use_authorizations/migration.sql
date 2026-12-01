-- CreateTable
CREATE TABLE IF NOT EXISTS `UseAuthorization` (
    `id` VARCHAR(191) NOT NULL,
    `clientKey` VARCHAR(191) NOT NULL,
    `document` TEXT NOT NULL,
    `documentDigest` CHAR(64) NOT NULL,
    `createdBy` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `canceledAt` DATETIME(3) NULL,
    `signedAt` DATETIME(3) NULL,
    `signedPdf` MEDIUMBLOB NULL,
    `pdfDigest` CHAR(64) NULL,

    INDEX `UseAuthorization_clientKey_createdAt_idx`(`clientKey`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE IF NOT EXISTS `UseAuthorizationSigner` (
    `id` VARCHAR(191) NOT NULL,
    `authorizationId` VARCHAR(191) NOT NULL,
    `role` ENUM('CLIENT', 'AGENCY') NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `email` VARCHAR(191) NOT NULL,
    `inviteDigest` CHAR(64) NULL,
    `invitedAt` DATETIME(3) NULL,
    `inviteSentAt` DATETIME(3) NULL,
    `challengeDigest` CHAR(64) NULL,
    `challengeAt` DATETIME(3) NULL,
    `challengeSends` INTEGER NOT NULL DEFAULT 0,
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `revision` INTEGER NOT NULL DEFAULT 0,
    `signedAt` DATETIME(3) NULL,
    `receiptSentAt` DATETIME(3) NULL,

    UNIQUE INDEX `UseAuthorizationSigner_inviteDigest_key`(`inviteDigest`),
    UNIQUE INDEX `UseAuthorizationSigner_authorizationId_role_key`(`authorizationId`, `role`),
    PRIMARY KEY (`id`),
    CONSTRAINT `UseAuthorizationSigner_authorizationId_fkey` FOREIGN KEY (`authorizationId`) REFERENCES `UseAuthorization`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
