-- CreateTable
CREATE TABLE `Instrument` (
    `id` VARCHAR(191) NOT NULL,
    `symbol` VARCHAR(16) NOT NULL,
    `assetClass` VARCHAR(16) NOT NULL,
    `exchange` VARCHAR(16) NULL,
    `tickSize` DECIMAL(12, 6) NOT NULL DEFAULT 0.01,
    `multiplier` DECIMAL(12, 4) NOT NULL DEFAULT 1,
    `sessionCalendar` VARCHAR(16) NOT NULL DEFAULT 'XNYS',
    `active` BOOLEAN NOT NULL DEFAULT true,
    `displayOrder` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `Instrument_symbol_key`(`symbol`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `RiskProfile` (
    `userId` VARCHAR(191) NOT NULL,
    `startingCashCents` INTEGER NOT NULL DEFAULT 2500000,
    `riskPerTradeCents` INTEGER NOT NULL DEFAULT 10000,
    `dailyLossLimitCents` INTEGER NOT NULL DEFAULT 25000,
    `maxTradesPerDay` INTEGER NOT NULL DEFAULT 3,
    `maxConsecutiveLosses` INTEGER NOT NULL DEFAULT 2,
    `maxConcurrentPositions` INTEGER NOT NULL DEFAULT 3,
    `slippageBps` INTEGER NOT NULL DEFAULT 2,
    `autoFlattenAtCt` VARCHAR(5) NULL DEFAULT '14:55',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`userId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `RiskDayState` (
    `userId` VARCHAR(191) NOT NULL,
    `session` VARCHAR(10) NOT NULL,
    `realizedPnlCents` INTEGER NOT NULL DEFAULT 0,
    `tradesTaken` INTEGER NOT NULL DEFAULT 0,
    `consecutiveLosses` INTEGER NOT NULL DEFAULT 0,
    `lockedAt` DATETIME(3) NULL,
    `lockReason` VARCHAR(32) NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`userId`, `session`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `SetupPrediction` (
    `id` VARCHAR(191) NOT NULL,
    `session` VARCHAR(10) NOT NULL,
    `symbol` VARCHAR(16) NOT NULL,
    `setupId` VARCHAR(32) NOT NULL,
    `setupVersion` VARCHAR(16) NOT NULL,
    `side` VARCHAR(8) NOT NULL DEFAULT 'long',
    `windowStartAt` DATETIME(3) NOT NULL,
    `windowEndAt` DATETIME(3) NOT NULL,
    `rules` JSON NOT NULL,
    `staticLevels` JSON NULL,
    `evidence` JSON NULL,
    `source` VARCHAR(16) NOT NULL,
    `publishedAt` DATETIME(3) NOT NULL,
    `frozenAt` DATETIME(3) NOT NULL,
    `payloadHash` VARCHAR(64) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `SetupPrediction_session_symbol_idx`(`session`, `symbol`),
    INDEX `SetupPrediction_setupId_session_idx`(`setupId`, `session`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `SetupOutcome` (
    `id` VARCHAR(191) NOT NULL,
    `predictionId` VARCHAR(191) NOT NULL,
    `basis` VARCHAR(16) NOT NULL,
    `triggeredAt` DATETIME(3) NULL,
    `entryPrice` DECIMAL(14, 4) NULL,
    `exitPrice` DECIMAL(14, 4) NULL,
    `rMultiple` DECIMAL(8, 3) NULL,
    `result` VARCHAR(16) NOT NULL,
    `scoredAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `SetupOutcome_predictionId_basis_key`(`predictionId`, `basis`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `CalendarEvent` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `session` VARCHAR(10) NOT NULL,
    `symbol` VARCHAR(16) NULL,
    `kind` VARCHAR(16) NOT NULL,
    `state` VARCHAR(16) NOT NULL,
    `predictionId` VARCHAR(191) NULL,
    `currentVersionId` VARCHAR(191) NULL,
    `skipReason` VARCHAR(120) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `CalendarEvent_userId_session_idx`(`userId`, `session`),
    INDEX `CalendarEvent_predictionId_idx`(`predictionId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `CalendarEventVersion` (
    `id` VARCHAR(191) NOT NULL,
    `eventId` VARCHAR(191) NOT NULL,
    `version` INTEGER NOT NULL,
    `author` VARCHAR(8) NOT NULL,
    `mode` VARCHAR(12) NOT NULL DEFAULT 'watching',
    `side` VARCHAR(8) NOT NULL DEFAULT 'long',
    `triggerMode` VARCHAR(12) NOT NULL DEFAULT 'cross',
    `entryPrice` DECIMAL(14, 4) NULL,
    `entryRule` JSON NULL,
    `stopPrice` DECIMAL(14, 4) NULL,
    `goalPrice` DECIMAL(14, 4) NULL,
    `windowStartAt` DATETIME(3) NOT NULL,
    `windowEndAt` DATETIME(3) NOT NULL,
    `startBufferAt` DATETIME(3) NULL,
    `holdThroughClose` BOOLEAN NOT NULL DEFAULT false,
    `sizedQty` INTEGER NULL,
    `sizingInputs` JSON NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `CalendarEventVersion_eventId_version_key`(`eventId`, `version`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `PredictionAdjustment` (
    `id` VARCHAR(191) NOT NULL,
    `predictionId` VARCHAR(191) NOT NULL,
    `eventVersionId` VARCHAR(191) NOT NULL,
    `author` VARCHAR(8) NOT NULL,
    `diff` JSON NOT NULL,
    `reason` VARCHAR(300) NULL,
    `contextNoteId` VARCHAR(191) NULL,
    `aiCallId` VARCHAR(191) NULL,
    `appliedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `PredictionAdjustment_predictionId_idx`(`predictionId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ContextNote` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `session` VARCHAR(10) NOT NULL,
    `eventId` VARCHAR(191) NULL,
    `text` TEXT NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `ContextNote_userId_session_idx`(`userId`, `session`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `AlertFire` (
    `id` VARCHAR(191) NOT NULL,
    `eventId` VARCHAR(191) NOT NULL,
    `versionId` VARCHAR(191) NOT NULL,
    `kind` VARCHAR(16) NOT NULL,
    `price` DECIMAL(14, 4) NULL,
    `quoteAgeMs` INTEGER NULL,
    `feed` VARCHAR(8) NOT NULL,
    `firedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `AlertFire_eventId_firedAt_idx`(`eventId`, `firedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `DailyReport` (
    `userId` VARCHAR(191) NOT NULL,
    `session` VARCHAR(10) NOT NULL,
    `basis` VARCHAR(16) NOT NULL,
    `activity` JSON NOT NULL,
    `predictor` JSON NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`userId`, `session`, `basis`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `IntradayBar` (
    `symbol` VARCHAR(16) NOT NULL,
    `feed` VARCHAR(8) NOT NULL,
    `ts` DATETIME(3) NOT NULL,
    `session` VARCHAR(10) NOT NULL,
    `open` DECIMAL(14, 4) NOT NULL,
    `high` DECIMAL(14, 4) NOT NULL,
    `low` DECIMAL(14, 4) NOT NULL,
    `close` DECIMAL(14, 4) NOT NULL,
    `volume` BIGINT NOT NULL,
    `vwap` DECIMAL(14, 4) NULL,
    `tradeCount` INTEGER NULL,
    `receivedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `IntradayBar_session_symbol_idx`(`session`, `symbol`),
    PRIMARY KEY (`symbol`, `feed`, `ts`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `MarketFeedState` (
    `symbol` VARCHAR(16) NOT NULL,
    `feed` VARCHAR(8) NOT NULL,
    `lastPrice` DECIMAL(14, 4) NULL,
    `bid` DECIMAL(14, 4) NULL,
    `ask` DECIMAL(14, 4) NULL,
    `lastObservedAt` DATETIME(3) NULL,
    `streamConnected` BOOLEAN NOT NULL DEFAULT false,
    `disconnectedAt` DATETIME(3) NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`symbol`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `PublishedPlan` (
    `id` VARCHAR(191) NOT NULL,
    `profileId` VARCHAR(191) NOT NULL,
    `session` VARCHAR(10) NOT NULL,
    `publishedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `cards` JSON NOT NULL,

    UNIQUE INDEX `PublishedPlan_profileId_session_key`(`profileId`, `session`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `JournalStats` (
    `profileId` VARCHAR(191) NOT NULL,
    `period` VARCHAR(16) NOT NULL,
    `trades` INTEGER NOT NULL,
    `winRate` DECIMAL(6, 4) NULL,
    `avgR` DECIMAL(8, 3) NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`profileId`, `period`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `CalendarEventVersion` ADD CONSTRAINT `CalendarEventVersion_eventId_fkey` FOREIGN KEY (`eventId`) REFERENCES `CalendarEvent`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;


-- Seed the day-trading launch universe (blueprint §2). Idempotent.
INSERT IGNORE INTO `Instrument` (`id`, `symbol`, `assetClass`, `exchange`, `displayOrder`) VALUES
  ('ins_spy', 'SPY', 'etf', 'ARCA', 1),
  ('ins_qqq', 'QQQ', 'etf', 'NASDAQ', 2),
  ('ins_iwm', 'IWM', 'etf', 'ARCA', 3),
  ('ins_nvda', 'NVDA', 'equity', 'NASDAQ', 4),
  ('ins_amd', 'AMD', 'equity', 'NASDAQ', 5),
  ('ins_aapl', 'AAPL', 'equity', 'NASDAQ', 6),
  ('ins_msft', 'MSFT', 'equity', 'NASDAQ', 7),
  ('ins_tsla', 'TSLA', 'equity', 'NASDAQ', 8),
  ('ins_meta', 'META', 'equity', 'NASDAQ', 9),
  ('ins_amzn', 'AMZN', 'equity', 'NASDAQ', 10);
