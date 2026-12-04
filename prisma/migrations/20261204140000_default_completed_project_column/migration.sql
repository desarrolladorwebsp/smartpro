START TRANSACTION;

INSERT IGNORE INTO `CrmDataMigration` (`name`) VALUES ('20261204140000_default_completed_project_column');
SET @applyCompletedProjectColumn = ROW_COUNT();

UPDATE `ClientBoardPreference`
SET `display` = JSON_ARRAY_APPEND(`display`, '$.columns', 'PROJECT_COMPLETED')
WHERE @applyCompletedProjectColumn = 1
  AND JSON_TYPE(JSON_EXTRACT(`display`, '$.columns')) = 'ARRAY'
  AND JSON_CONTAINS(`display`, '"PROJECT_COMPLETED"', '$.columns') = 0;

COMMIT;
