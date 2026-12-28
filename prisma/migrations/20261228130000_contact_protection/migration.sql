CREATE TABLE IF NOT EXISTS `ContactRateWindow` (
  `id` CHAR(64) NOT NULL,
  `hits` INTEGER NOT NULL,
  `expiresAt` DATETIME(3) NOT NULL,
  INDEX `ContactRateWindow_expiresAt_idx` (`expiresAt`),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `ContactReview` (
  `id` VARCHAR(68) NOT NULL,
  `name` VARCHAR(191) NOT NULL,
  `company` VARCHAR(191) NOT NULL,
  `phone` VARCHAR(191) NOT NULL,
  `email` VARCHAR(191) NOT NULL,
  `message` TEXT NOT NULL,
  `reason` VARCHAR(191) NOT NULL,
  `state` VARCHAR(16) NOT NULL DEFAULT 'PENDING',
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `reviewedAt` DATETIME(3) NULL,
  `reviewedBy` VARCHAR(191) NULL,
  INDEX `ContactReview_state_createdAt_idx` (`state`, `createdAt`),
  INDEX `ContactReview_reviewedAt_idx` (`reviewedAt`),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
