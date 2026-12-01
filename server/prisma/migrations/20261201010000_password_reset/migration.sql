ALTER TABLE `User`
  ADD COLUMN `passwordResetHash` VARCHAR(64) NULL,
  ADD COLUMN `passwordResetExpires` DATETIME(3) NULL;
