-- L7: stocks beyond the core 10. One row per symbol, shared by every user (backfill is global).
CREATE TABLE `SymbolBackfillStatus` (
    `symbol` VARCHAR(10) NOT NULL,
    `tier` VARCHAR(12) NOT NULL DEFAULT 'expanded',
    `exchange` VARCHAR(12) NULL,
    `storedSessions` INTEGER NOT NULL DEFAULT 0,
    `status` VARCHAR(12) NOT NULL DEFAULT 'queued',
    `progressPct` INTEGER NOT NULL DEFAULT 0,
    `lastError` VARCHAR(200) NULL,
    `lastViewedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `SymbolBackfillStatus_lastViewedAt_idx`(`lastViewedAt`),
    PRIMARY KEY (`symbol`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Who asked for a new (uncached) backfill on which Eastern trading day: the 5-a-day limit.
CREATE TABLE `SymbolBackfillRequest` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `symbol` VARCHAR(10) NOT NULL,
    `etDay` VARCHAR(10) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `SymbolBackfillRequest_userId_symbol_etDay_key`(`userId`, `symbol`, `etDay`),
    INDEX `SymbolBackfillRequest_userId_etDay_idx`(`userId`, `etDay`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
