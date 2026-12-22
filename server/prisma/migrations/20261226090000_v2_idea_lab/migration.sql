-- L6: which Idea Lab card a block came from. Additive only.
ALTER TABLE `CalendarEvent`
    ADD COLUMN `originTier` VARCHAR(20) NULL,
    ADD COLUMN `originRuleId` VARCHAR(60) NULL,
    ADD COLUMN `originCardId` VARCHAR(191) NULL;
CREATE INDEX `CalendarEvent_userId_originCardId_idx` ON `CalendarEvent`(`userId`, `originCardId`);
