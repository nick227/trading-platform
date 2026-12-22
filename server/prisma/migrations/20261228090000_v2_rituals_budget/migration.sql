-- L9: daily rituals, live risk budget bar, draft auto-archive. Additive only.
ALTER TABLE `UserPreference` ADD COLUMN `draftArchiveAfterSessions` INTEGER NOT NULL DEFAULT 3;

ALTER TABLE `CalendarEvent` ADD COLUMN `archivedAt` DATETIME(3) NULL,
    ADD COLUMN `archiveReason` VARCHAR(40) NULL,
    ADD COLUMN `lastTouchedSession` VARCHAR(10) NULL;
CREATE INDEX `CalendarEvent_state_archivedAt_idx` ON `CalendarEvent`(`state`, `archivedAt`);

CREATE TABLE `SessionRitual` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `session` VARCHAR(10) NOT NULL,
    `morningCompletedAt` DATETIME(3) NULL,
    `morningSkippedAt` DATETIME(3) NULL,
    `limitsConfirmedAt` DATETIME(3) NULL,
    `sitOutBandsPlaced` BOOLEAN NOT NULL DEFAULT false,
    `readiness` VARCHAR(16) NULL,
    `riskOverrideCents` INTEGER NULL,
    `eveningCompletedAt` DATETIME(3) NULL,
    `sessionNote` VARCHAR(280) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `SessionRitual_userId_session_key`(`userId`, `session`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
