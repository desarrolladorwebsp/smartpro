-- Append the new stage without narrowing the stage list in any existing installation.
SELECT `COLUMN_TYPE` INTO @clientStageType FROM information_schema.COLUMNS
WHERE `TABLE_SCHEMA` = DATABASE() AND `TABLE_NAME` = 'Client' AND `COLUMN_NAME` = 'crmStage';
SET @extendStage = IF(LOCATE('''SENDPULSE''', @clientStageType) > 0, 'DO 0',
  CONCAT('ALTER TABLE `Client` MODIFY COLUMN `crmStage` ', LEFT(@clientStageType, CHAR_LENGTH(@clientStageType) - 1), ',''SENDPULSE'') NOT NULL DEFAULT ''NEW'''));
PREPARE extendSendpulseStage FROM @extendStage;
EXECUTE extendSendpulseStage;
DEALLOCATE PREPARE extendSendpulseStage;

SELECT `COLUMN_TYPE` INTO @businessStageType FROM information_schema.COLUMNS
WHERE `TABLE_SCHEMA` = DATABASE() AND `TABLE_NAME` = 'Business' AND `COLUMN_NAME` = 'crmStage';
SET @extendStage = IF(LOCATE('''SENDPULSE''', @businessStageType) > 0, 'DO 0',
  CONCAT('ALTER TABLE `Business` MODIFY COLUMN `crmStage` ', LEFT(@businessStageType, CHAR_LENGTH(@businessStageType) - 1), ',''SENDPULSE'') NOT NULL DEFAULT ''NEW'''));
PREPARE extendSendpulseStage FROM @extendStage;
EXECUTE extendSendpulseStage;
DEALLOCATE PREPARE extendSendpulseStage;

CREATE TABLE IF NOT EXISTS `CrmDataMigration` (
  `name` VARCHAR(191) NOT NULL PRIMARY KEY
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

START TRANSACTION;

INSERT IGNORE INTO `CrmDataMigration` (`name`) VALUES ('20261204130000_crm_sendpulse_stage');
SET @applySendpulseBackfill = ROW_COUNT();

-- Business is the board card for linked contacts. A webhook link alone can also
-- belong to a pre-existing client acquired elsewhere, so use the saved origin.
UPDATE `Business`
SET `crmStage` = 'SENDPULSE', `crmPosition` = NULL
WHERE @applySendpulseBackfill = 1
  AND `origin` = 'SENDPULSE' AND `crmStage` = 'NEW'
  AND `crmArchiveState` IS NULL AND `deletedAt` IS NULL;

-- Show the new intake column to users who previously watched Nuevo.
UPDATE `ClientBoardPreference`
SET `display` = JSON_ARRAY_APPEND(`display`, '$.columns', 'SENDPULSE')
WHERE @applySendpulseBackfill = 1
  AND JSON_CONTAINS(`display`, '"NEW"', '$.columns') = 1
  AND JSON_CONTAINS(`display`, '"SENDPULSE"', '$.columns') = 0;

COMMIT;
