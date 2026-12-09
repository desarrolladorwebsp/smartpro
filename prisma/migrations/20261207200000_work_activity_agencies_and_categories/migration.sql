ALTER TABLE `WorkActivityType`
    ADD COLUMN IF NOT EXISTS `category` VARCHAR(24) NOT NULL DEFAULT 'other';

ALTER TABLE `WorkActivity`
    ADD COLUMN IF NOT EXISTS `pending` BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE `WorkActivityType`
    SET `category` = 'recording'
    WHERE `name` = 'Grabar podcast' AND `category` = 'other';

INSERT INTO `WorkActivityType` (`id`, `name`, `category`) VALUES
    ('scheduled-recording', 'Grabación programada', 'recording'),
    ('new-recording', 'Nueva grabación', 'new-recording'),
    ('activity-editing', 'Edición', 'editing'),
    ('activity-delivery', 'Entrega', 'delivery'),
    ('activity-publication', 'Publicación', 'publication'),
    ('activity-closure', 'Feriado o cierre', 'closure')
ON DUPLICATE KEY UPDATE
    `category` = IF(`category` = 'other' AND `name` = VALUES(`name`), VALUES(`category`), `category`);

CREATE TABLE IF NOT EXISTS `WorkActivityAgency` (
    `activityId` VARCHAR(191) NOT NULL,
    `agencyId` VARCHAR(64) NOT NULL,

    PRIMARY KEY (`activityId`, `agencyId`),
    INDEX `WorkActivityAgency_agencyId_idx` (`agencyId`),
    CONSTRAINT `WorkActivityAgency_activityId_fkey` FOREIGN KEY (`activityId`) REFERENCES `WorkActivity` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `WorkActivityAgency_agencyId_fkey` FOREIGN KEY (`agencyId`) REFERENCES `Agency` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
