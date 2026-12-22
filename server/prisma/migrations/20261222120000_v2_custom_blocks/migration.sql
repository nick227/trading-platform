-- L4: custom blocks and the Unscheduled tray.
-- Additive columns for the user's own title and note.
ALTER TABLE `CalendarEvent` ADD COLUMN `title` VARCHAR(80) NULL, ADD COLUMN `thesis` VARCHAR(500) NULL;
-- An unscheduled block has no window yet. Relaxing NOT NULL keeps every existing row valid.
ALTER TABLE `CalendarEventVersion` MODIFY `windowStartAt` DATETIME(3) NULL, MODIFY `windowEndAt` DATETIME(3) NULL;
