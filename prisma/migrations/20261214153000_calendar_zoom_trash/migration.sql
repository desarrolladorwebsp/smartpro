ALTER TABLE `CalendarZoomMeeting`
    ADD COLUMN `deletedAt` DATETIME(3) NULL,
    ADD INDEX `CalendarZoomMeeting_deletedAt_date_idx` (`deletedAt`, `date`);
