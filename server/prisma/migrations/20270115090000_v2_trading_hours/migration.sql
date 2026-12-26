-- Morning Plan MP5: the hours a user trades (which suggestions the Schedule offers). Additive, with a default.
ALTER TABLE `UserPreference` ADD COLUMN `tradingHours` VARCHAR(12) NOT NULL DEFAULT 'all';
