ALTER TABLE `TrackingTask`
  ADD COLUMN IF NOT EXISTS `deletedAt` DATETIME(3) NULL,
  ADD INDEX IF NOT EXISTS `TrackingTask_deletedAt_status_idx` (`deletedAt`, `status`);
