-- Step cursor for the replay, and an open journal trade has no outcome yet.

ALTER TABLE `SessionDeskSession` ADD COLUMN `cursorTimestamp` DATETIME(3) NULL;
ALTER TABLE `JournalTrade` MODIFY `outcomeCategory` VARCHAR(20) NULL;
