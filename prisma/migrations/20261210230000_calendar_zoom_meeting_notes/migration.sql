CREATE TABLE `CalendarZoomMeetingNote` (
  `id` VARCHAR(191) NOT NULL,
  `meetingId` VARCHAR(191) NOT NULL,
  `authorId` VARCHAR(191) NOT NULL,
  `authorName` VARCHAR(191) NOT NULL,
  `requestId` CHAR(36) NOT NULL,
  `content` TEXT NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE INDEX `calendar_zoom_note_request` (`meetingId`, `authorId`, `requestId`),
  INDEX `calendar_zoom_note_history` (`meetingId`, `createdAt`, `id`),
  CONSTRAINT `CalendarZoomMeetingNote_meetingId_fkey` FOREIGN KEY (`meetingId`) REFERENCES `CalendarZoomMeeting` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
