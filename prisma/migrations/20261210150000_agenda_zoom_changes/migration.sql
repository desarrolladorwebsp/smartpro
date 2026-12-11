ALTER TABLE `CalendarZoomMeeting`
  ADD COLUMN `status` ENUM('pending', 'cancelled', 'confirmed', 'completed') NOT NULL DEFAULT 'confirmed',
  ADD COLUMN `slotReservation` BOOLEAN NULL DEFAULT TRUE,
  ADD COLUMN `agendaVersion` VARCHAR(36) NULL,
  DROP INDEX `CalendarZoomMeeting_host_date_time_key`,
  ADD UNIQUE INDEX `calendar_zoom_active_slot` (`host`, `date`, `time`, `slotReservation`);

CREATE TABLE `CalendarZoomMeetingChange` (
  `id` VARCHAR(191) NOT NULL,
  `meetingId` VARCHAR(191) NOT NULL,
  `requestId` VARCHAR(36) NOT NULL,
  `authorName` VARCHAR(191) NOT NULL,
  `content` TEXT NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE INDEX `calendar_zoom_change_request` (`meetingId`, `requestId`),
  INDEX `calendar_zoom_change_history` (`meetingId`, `createdAt`),
  CONSTRAINT `CalendarZoomMeetingChange_meetingId_fkey` FOREIGN KEY (`meetingId`) REFERENCES `CalendarZoomMeeting` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
