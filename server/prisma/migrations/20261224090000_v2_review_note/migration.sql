-- L2: optional one-line note with the post-trade check-in. Additive only.
ALTER TABLE `CalendarEvent` ADD COLUMN `checkInNote` VARCHAR(140) NULL;
