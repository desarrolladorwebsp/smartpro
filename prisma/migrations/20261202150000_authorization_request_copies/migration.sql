ALTER TABLE `UseAuthorization`
  ADD COLUMN `copyRecipients` JSON NULL,
  ADD COLUMN `copySentAt` DATETIME(3) NULL;
