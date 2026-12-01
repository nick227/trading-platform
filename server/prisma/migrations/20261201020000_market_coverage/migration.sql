CREATE TABLE `MarketDataCoverage` (
 `ticker` VARCHAR(191) NOT NULL, `active` BOOLEAN NOT NULL DEFAULT true,
 `core` BOOLEAN NOT NULL DEFAULT false, `holdings` BOOLEAN NOT NULL DEFAULT false,
 `programs` BOOLEAN NOT NULL DEFAULT false, `watchlists` BOOLEAN NOT NULL DEFAULT false,
 `historyRequired` BOOLEAN NOT NULL DEFAULT false, `researchRequired` BOOLEAN NOT NULL DEFAULT false,
 `lastAttemptAt` DATETIME(3) NULL, `lastSuccessAt` DATETIME(3) NULL, `nextAttemptAt` DATETIME(3) NULL,
 `consecutiveFailures` INTEGER NOT NULL DEFAULT 0, `lastError` TEXT NULL,
 `historyThrough` DATETIME(3) NULL, `historyBars` INTEGER NOT NULL DEFAULT 0,
 `researchAvailable` BOOLEAN NOT NULL DEFAULT false, `providerHealth` JSON NULL,
 PRIMARY KEY (`ticker`), INDEX `MarketDataCoverage_active_nextAttemptAt_idx` (`active`, `nextAttemptAt`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `SecurityWatchlist` (
 `userId` VARCHAR(191) NOT NULL, `ticker` VARCHAR(191) NOT NULL,
 `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 PRIMARY KEY (`userId`, `ticker`), INDEX `SecurityWatchlist_ticker_idx` (`ticker`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `MarketDataJob` (
 `id` VARCHAR(191) NOT NULL, `leaseOwner` VARCHAR(191) NULL, `engineHealth` JSON NULL, `leaseUntil` DATETIME(3) NULL,
 `lastStartedAt` DATETIME(3) NULL, `lastSuccessAt` DATETIME(3) NULL, `lastError` TEXT NULL,
 PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
