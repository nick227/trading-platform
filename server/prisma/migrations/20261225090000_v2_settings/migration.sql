-- L5: per-user risk settings (with next-session queue), display preferences and watchlist. Additive only.
ALTER TABLE `RiskProfile`
    ADD COLUMN `cooldownMinutes` INTEGER NOT NULL DEFAULT 5,
    ADD COLUMN `closeOutMinutesBeforeClose` INTEGER NOT NULL DEFAULT 5,
    ADD COLUMN `pendingChanges` JSON NULL,
    ADD COLUMN `pendingEffectiveSession` VARCHAR(10) NULL;

CREATE TABLE `UserPreference` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `displayTimezone` VARCHAR(64) NOT NULL DEFAULT 'America/Chicago',
    `soundEnabled` BOOLEAN NOT NULL DEFAULT true,
    `browserNotifications` BOOLEAN NOT NULL DEFAULT true,
    `defaultCalendarDots` VARCHAR(8) NOT NULL DEFAULT 'process',
    `updatedAt` DATETIME(3) NOT NULL,
    UNIQUE INDEX `UserPreference_userId_key`(`userId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `UserWatchlistItem` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `symbol` VARCHAR(10) NOT NULL,
    `sortOrder` INTEGER NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE INDEX `UserWatchlistItem_userId_symbol_key`(`userId`, `symbol`),
    INDEX `UserWatchlistItem_userId_sortOrder_idx`(`userId`, `sortOrder`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
