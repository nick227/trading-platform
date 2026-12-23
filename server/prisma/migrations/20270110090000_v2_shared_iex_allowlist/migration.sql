-- Existing accounts keep the shared IEX feed. New self-serve signups default off.
ALTER TABLE `User` ADD COLUMN `sharedIexFeed` BOOLEAN NOT NULL DEFAULT false;
UPDATE `User` SET `sharedIexFeed` = true;
