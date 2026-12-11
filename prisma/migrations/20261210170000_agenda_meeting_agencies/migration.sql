CREATE TABLE `CalendarZoomMeetingAgency` (
  `meetingId` VARCHAR(191) NOT NULL,
  `agencyId` VARCHAR(64) NOT NULL,
  PRIMARY KEY (`meetingId`, `agencyId`),
  INDEX `CalendarZoomMeetingAgency_agencyId_idx` (`agencyId`),
  CONSTRAINT `CalendarZoomMeetingAgency_meetingId_fkey` FOREIGN KEY (`meetingId`) REFERENCES `CalendarZoomMeeting` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `CalendarZoomMeetingAgency_agencyId_fkey` FOREIGN KEY (`agencyId`) REFERENCES `Agency` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
