CREATE TABLE `SendpulseAssignmentCursor` (
  `key` VARCHAR(64) NOT NULL,
  `lastExecutiveId` VARCHAR(191) NULL,
  PRIMARY KEY (`key`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
