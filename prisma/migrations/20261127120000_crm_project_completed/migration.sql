-- Append the stage to the installed enum so existing values, including SENDPULSE, are retained.
SELECT `COLUMN_TYPE` INTO @clientStageType FROM information_schema.COLUMNS
WHERE `TABLE_SCHEMA` = DATABASE() AND `TABLE_NAME` = 'Client' AND `COLUMN_NAME` = 'crmStage';
SET @extendStage = IF(LOCATE('''PROJECT_COMPLETED''', @clientStageType) > 0, 'DO 0',
  CONCAT('ALTER TABLE `Client` MODIFY COLUMN `crmStage` ', LEFT(@clientStageType, CHAR_LENGTH(@clientStageType) - 1), ',''PROJECT_COMPLETED'') NOT NULL DEFAULT ''NEW'''));
PREPARE extendProjectCompletedStage FROM @extendStage;
EXECUTE extendProjectCompletedStage;
DEALLOCATE PREPARE extendProjectCompletedStage;

SELECT `COLUMN_TYPE` INTO @businessStageType FROM information_schema.COLUMNS
WHERE `TABLE_SCHEMA` = DATABASE() AND `TABLE_NAME` = 'Business' AND `COLUMN_NAME` = 'crmStage';
SET @extendStage = IF(LOCATE('''PROJECT_COMPLETED''', @businessStageType) > 0, 'DO 0',
  CONCAT('ALTER TABLE `Business` MODIFY COLUMN `crmStage` ', LEFT(@businessStageType, CHAR_LENGTH(@businessStageType) - 1), ',''PROJECT_COMPLETED'') NOT NULL DEFAULT ''NEW'''));
PREPARE extendProjectCompletedStage FROM @extendStage;
EXECUTE extendProjectCompletedStage;
DEALLOCATE PREPARE extendProjectCompletedStage;
