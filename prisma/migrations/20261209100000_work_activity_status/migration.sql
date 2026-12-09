ALTER TABLE `WorkActivity`
    ADD COLUMN IF NOT EXISTS `status` ENUM('pending', 'cancelled', 'confirmed', 'completed') NULL;
