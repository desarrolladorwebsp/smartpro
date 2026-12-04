-- Preserve existing preferences while allowing opt-out without a recipient.
SET @smartpro_collection_email_ddl = CASE
  WHEN NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'SaleCollectionEmailPreference'
      AND COLUMN_NAME = 'disabled'
  ) THEN 'ALTER TABLE `SaleCollectionEmailPreference`
    ADD COLUMN `disabled` BOOLEAN NOT NULL DEFAULT FALSE,
    MODIFY COLUMN `recipient` VARCHAR(191) NULL'
  WHEN EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'SaleCollectionEmailPreference'
      AND COLUMN_NAME = 'recipient' AND IS_NULLABLE = 'NO'
  ) THEN 'ALTER TABLE `SaleCollectionEmailPreference` MODIFY COLUMN `recipient` VARCHAR(191) NULL'
  ELSE 'SELECT 1'
END;
PREPARE smartpro_collection_email_alter FROM @smartpro_collection_email_ddl;
EXECUTE smartpro_collection_email_alter;
DEALLOCATE PREPARE smartpro_collection_email_alter;
