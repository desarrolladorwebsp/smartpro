ALTER TABLE `UseAuthorization`
  ADD COLUMN `signatureMode` ENUM('EMAIL', 'MANUAL') NULL,
  ADD COLUMN `manualUploadedBy` VARCHAR(191) NULL;
