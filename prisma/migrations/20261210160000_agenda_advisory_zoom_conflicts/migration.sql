ALTER TABLE `CalendarZoomMeeting`
  DROP INDEX `calendar_zoom_active_slot`,
  ADD INDEX `calendar_zoom_host_date_idx` (`host`, `date`);
