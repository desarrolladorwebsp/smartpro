ALTER TABLE `Business`
  ADD COLUMN `registrationSource` ENUM('MANUAL', 'SENDPULSE', 'WEB_ORDER') NULL;
