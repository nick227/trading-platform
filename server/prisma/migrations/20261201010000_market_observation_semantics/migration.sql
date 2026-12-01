-- Existing timestamps were write times, so never promote them to verified observations.
ALTER TABLE `LiveQuote`
  MODIFY `changePct` DOUBLE NULL,
  MODIFY `volume` DOUBLE NULL,
  ADD COLUMN `observedAt` DATETIME(3) NULL,
  ADD COLUMN `receivedAt` DATETIME(3) NULL,
  ADD COLUMN `persistedAt` DATETIME(3) NULL,
  ADD COLUMN `priceKind` VARCHAR(32) NULL;
-- Previous worker versions fabricated both fields. Preserve the price, invalidate metadata.
UPDATE `LiveQuote` SET `changePct` = NULL, `volume` = NULL WHERE `source` = 'worker';
