ALTER TABLE `WorkActivity`
    ADD COLUMN `deletedAt` DATETIME(3) NULL,
    ADD INDEX `WorkActivity_deletedAt_startAt_idx` (`deletedAt`, `startAt`);
