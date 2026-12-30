CREATE TABLE IF NOT EXISTS `StaffProfile` (
  `userId` VARCHAR(191) NOT NULL,
  `birthday` CHAR(5) NULL,
  `shareBirthday` BOOLEAN NOT NULL DEFAULT FALSE,
  `photo` MEDIUMBLOB NULL,
  `photoVersion` CHAR(36) NULL,
  `version` INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (`userId`),
  CONSTRAINT `StaffProfile_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
