-- A published version keeps the name and description from the moment it was published.

ALTER TABLE `BuyListVersion`
  ADD COLUMN `name` VARCHAR(120) NOT NULL DEFAULT '',
  ADD COLUMN `description` VARCHAR(600) NOT NULL DEFAULT '';
