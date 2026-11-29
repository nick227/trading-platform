-- AlterTable
ALTER TABLE `BotEvent` MODIFY `type` ENUM('rule_triggered', 'decision_made', 'execution_created', 'execution_skipped', 'error_occurred', 'strategy_error', 'signal_hold', 'execution_blocked_by_risk', 'execution_failed', 'risk_evaluation_failed', 'bot_paused', 'bot_resumed', 'bot_stopped') NOT NULL;

-- AlterTable
ALTER TABLE `BotRule` MODIFY `type` ENUM('price_threshold', 'position_limit', 'daily_loss', 'market_hours', 'cooldown', 'trend_filter', 'time_window', 'relative_volume', 'price_change') NOT NULL;

-- AlterTable
ALTER TABLE `Execution` ADD COLUMN `isManual` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `scheduledFor` DATETIME(3) NULL,
    ADD COLUMN `sourceId` VARCHAR(191) NULL,
    ADD COLUMN `sourceType` VARCHAR(191) NOT NULL DEFAULT 'UNKNOWN';

-- AlterTable
ALTER TABLE `LiveQuote` ADD COLUMN `ageMs` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `feed` VARCHAR(191) NOT NULL DEFAULT 'alpaca',
    ADD COLUMN `source` VARCHAR(191) NOT NULL DEFAULT 'worker';

-- AlterTable
ALTER TABLE `Portfolio` ADD COLUMN `cashBalance` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    ADD COLUMN `totalValue` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    ADD COLUMN `updatedAt` DATETIME(3) NULL;
UPDATE `Portfolio` SET `updatedAt` = CURRENT_TIMESTAMP(3) WHERE `updatedAt` IS NULL;
ALTER TABLE `Portfolio` MODIFY `updatedAt` DATETIME(3) NOT NULL;

-- AlterTable
ALTER TABLE `User` ADD COLUMN `riskSettings` JSON NULL,
    ADD COLUMN `role` VARCHAR(191) NOT NULL DEFAULT 'user',
    ADD COLUMN `status` VARCHAR(191) NOT NULL DEFAULT 'active';

-- CreateTable
CREATE TABLE `BrokerSyncCheckpoint` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `lastSyncedAt` DATETIME(3) NULL,
    `lastSyncStatus` VARCHAR(191) NOT NULL DEFAULT 'never',
    `lastSyncError` VARCHAR(191) NULL,
    `lastSyncOrderAt` DATETIME(3) NULL,
    `inSync` BOOLEAN NOT NULL DEFAULT true,
    `mismatchCount` INTEGER NOT NULL DEFAULT 0,
    `mismatchDetails` JSON NULL,
    `positionSource` VARCHAR(191) NOT NULL DEFAULT 'db',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `BrokerSyncCheckpoint_userId_key`(`userId`),
    INDEX `BrokerSyncCheckpoint_userId_idx`(`userId`),
    INDEX `BrokerSyncCheckpoint_lastSyncedAt_idx`(`lastSyncedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `AdminAuditLog` (
    `id` VARCHAR(191) NOT NULL,
    `adminId` VARCHAR(191) NOT NULL,
    `action` VARCHAR(64) NOT NULL,
    `targetType` VARCHAR(64) NOT NULL,
    `targetId` VARCHAR(191) NULL,
    `payload` JSON NULL,
    `ipAddress` VARCHAR(64) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `AdminAuditLog_adminId_createdAt_idx`(`adminId`, `createdAt`),
    INDEX `AdminAuditLog_action_createdAt_idx`(`action`, `createdAt`),
    INDEX `AdminAuditLog_targetType_targetId_idx`(`targetType`, `targetId`),
    INDEX `AdminAuditLog_createdAt_idx`(`createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `TradeMetricFact` (
    `id` VARCHAR(191) NOT NULL,
    `date` DATE NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `botId` VARCHAR(191) NULL,
    `templateId` VARCHAR(191) NULL,
    `sourceExecutionId` VARCHAR(191) NOT NULL,
    `eventType` VARCHAR(191) NOT NULL,
    `sourceType` VARCHAR(191) NOT NULL,
    `sourceId` VARCHAR(191) NULL,
    `pnl` DECIMAL(12, 2) NOT NULL,
    `returnPct` DECIMAL(8, 4) NOT NULL,
    `isWin` BOOLEAN NOT NULL DEFAULT false,
    `capitalUsed` DECIMAL(12, 2) NOT NULL,
    `holdingMinutes` INTEGER NOT NULL,
    `direction` VARCHAR(191) NOT NULL,
    `ticker` VARCHAR(191) NOT NULL,
    `quantity` DOUBLE NOT NULL,
    `entryPrice` DECIMAL(10, 4) NOT NULL,
    `exitPrice` DECIMAL(10, 4) NOT NULL,
    `dailyEquityReturn` DECIMAL(8, 6) NOT NULL,
    `allocatedCapital` DECIMAL(12, 2) NOT NULL,
    `cashFlowAmount` DECIMAL(12, 2) NULL,
    `portfolioValue` DECIMAL(12, 2) NULL,
    `processed` BOOLEAN NOT NULL DEFAULT false,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `TradeMetricFact_processed_createdAt_idx`(`processed`, `createdAt`),
    INDEX `TradeMetricFact_date_idx`(`date`),
    INDEX `TradeMetricFact_userId_date_idx`(`userId`, `date`),
    INDEX `TradeMetricFact_templateId_date_idx`(`templateId`, `date`),
    INDEX `TradeMetricFact_sourceType_sourceId_idx`(`sourceType`, `sourceId`),
    UNIQUE INDEX `TradeMetricFact_sourceExecutionId_key`(`sourceExecutionId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `TemplateMetricDay` (
    `id` VARCHAR(191) NOT NULL,
    `date` DATE NOT NULL,
    `templateId` VARCHAR(191) NOT NULL,
    `activeUsers` INTEGER NOT NULL DEFAULT 0,
    `activeBots` INTEGER NOT NULL DEFAULT 0,
    `totalTrades` INTEGER NOT NULL DEFAULT 0,
    `winningTrades` INTEGER NOT NULL DEFAULT 0,
    `totalPnl` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `totalReturn` DECIMAL(8, 4) NOT NULL DEFAULT 0,
    `avgWinRate` DECIMAL(5, 2) NOT NULL DEFAULT 0,
    `dailyEquityReturn` DECIMAL(8, 6) NOT NULL DEFAULT 0,
    `maxDrawdown` DECIMAL(5, 2) NOT NULL DEFAULT 0,
    `startingEquity` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `avgDeployedCapital` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `dataQuality` VARCHAR(191) NOT NULL DEFAULT 'sufficient',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `TemplateMetricDay_templateId_date_idx`(`templateId`, `date`),
    UNIQUE INDEX `TemplateMetricDay_date_templateId_key`(`date`, `templateId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `SiteMetricDay` (
    `id` VARCHAR(191) NOT NULL,
    `date` DATE NOT NULL,
    `usersActive` INTEGER NOT NULL DEFAULT 0,
    `templatesActive` INTEGER NOT NULL DEFAULT 0,
    `botsActive` INTEGER NOT NULL DEFAULT 0,
    `totalTrades` INTEGER NOT NULL DEFAULT 0,
    `grossPnl` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `totalVolume` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `newUsers` INTEGER NOT NULL DEFAULT 0,
    `churnedUsers` INTEGER NOT NULL DEFAULT 0,
    `systemDailyReturn` DECIMAL(8, 6) NOT NULL DEFAULT 0,
    `systemSharpe` DECIMAL(5, 2) NOT NULL DEFAULT 0,
    `totalDeployedCapital` DECIMAL(15, 2) NOT NULL DEFAULT 0,

    UNIQUE INDEX `SiteMetricDay_date_key`(`date`),
    INDEX `SiteMetricDay_date_idx`(`date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `TemplateMetricCurrent` (
    `id` VARCHAR(191) NOT NULL,
    `templateId` VARCHAR(191) NOT NULL,
    `totalTrades` INTEGER NOT NULL DEFAULT 0,
    `winningTrades` INTEGER NOT NULL DEFAULT 0,
    `totalPnl` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `annualReturn` DECIMAL(8, 4) NOT NULL DEFAULT 0,
    `winRate` DECIMAL(5, 2) NOT NULL DEFAULT 0,
    `sharpeRatio` DECIMAL(5, 2) NOT NULL DEFAULT 0,
    `maxDrawdown` DECIMAL(5, 2) NOT NULL DEFAULT 0,
    `activeUsers` INTEGER NOT NULL DEFAULT 0,
    `last30dReturn` DECIMAL(8, 4) NOT NULL DEFAULT 0,
    `avgDeployedCapital` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `dataQuality` VARCHAR(191) NOT NULL DEFAULT 'insufficient_data',
    `lastUpdated` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `TemplateMetricCurrent_templateId_key`(`templateId`),
    INDEX `TemplateMetricCurrent_templateId_idx`(`templateId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `MetricWatermark` (
    `id` VARCHAR(191) NOT NULL,
    `metricType` VARCHAR(191) NOT NULL,
    `lastProcessedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `lastProcessedId` VARCHAR(191) NULL,
    `isDirty` BOOLEAN NOT NULL DEFAULT false,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `MetricWatermark_metricType_key`(`metricType`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ExecutionReservation` (
    `id` VARCHAR(191) NOT NULL,
    `portfolioId` VARCHAR(191) NOT NULL,
    `status` VARCHAR(191) NOT NULL DEFAULT 'active',
    `expiresAt` DATETIME(3) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `releasedAt` DATETIME(3) NULL,

    INDEX `ExecutionReservation_portfolioId_status_idx`(`portfolioId`, `status`),
    INDEX `ExecutionReservation_expiresAt_idx`(`expiresAt`),
    INDEX `ExecutionReservation_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `EquityPeak` (
    `id` VARCHAR(191) NOT NULL,
    `portfolioId` VARCHAR(191) NOT NULL,
    `peakEquity` DECIMAL(12, 2) NOT NULL,
    `peakDate` DATETIME(3) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `EquityPeak_peakDate_idx`(`peakDate`),
    INDEX `EquityPeak_updatedAt_idx`(`updatedAt`),
    UNIQUE INDEX `EquityPeak_portfolioId_key`(`portfolioId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `CorrelationCache` (
    `id` VARCHAR(191) NOT NULL,
    `ticker1` VARCHAR(191) NOT NULL,
    `ticker2` VARCHAR(191) NOT NULL,
    `correlation` DECIMAL(10, 6) NOT NULL,
    `calculatedAt` DATETIME(3) NOT NULL,
    `dataPoints` INTEGER NOT NULL,
    `periodDays` INTEGER NOT NULL DEFAULT 30,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `CorrelationCache_ticker1_idx`(`ticker1`),
    INDEX `CorrelationCache_ticker2_idx`(`ticker2`),
    INDEX `CorrelationCache_calculatedAt_idx`(`calculatedAt`),
    INDEX `CorrelationCache_periodDays_idx`(`periodDays`),
    UNIQUE INDEX `CorrelationCache_ticker1_ticker2_periodDays_key`(`ticker1`, `ticker2`, `periodDays`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `SectorExposureLimit` (
    `id` VARCHAR(191) NOT NULL,
    `portfolioId` VARCHAR(191) NOT NULL,
    `sector` VARCHAR(191) NOT NULL,
    `maxExposurePercent` DECIMAL(5, 2) NOT NULL,
    `currentExposurePercent` DECIMAL(5, 2) NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `SectorExposureLimit_portfolioId_idx`(`portfolioId`),
    INDEX `SectorExposureLimit_sector_idx`(`sector`),
    UNIQUE INDEX `SectorExposureLimit_portfolioId_sector_key`(`portfolioId`, `sector`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `TickerConcentrationLimit` (
    `id` VARCHAR(191) NOT NULL,
    `portfolioId` VARCHAR(191) NOT NULL,
    `ticker` VARCHAR(191) NOT NULL,
    `maxExposurePercent` DECIMAL(5, 2) NOT NULL,
    `currentExposurePercent` DECIMAL(5, 2) NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `TickerConcentrationLimit_portfolioId_idx`(`portfolioId`),
    INDEX `TickerConcentrationLimit_ticker_idx`(`ticker`),
    UNIQUE INDEX `TickerConcentrationLimit_portfolioId_ticker_key`(`portfolioId`, `ticker`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `BacktestRun` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `botId` VARCHAR(191) NULL,
    `status` VARCHAR(32) NOT NULL,
    `activeKey` VARCHAR(191) NULL,
    `name` VARCHAR(191) NULL,
    `symbols` JSON NOT NULL,
    `startDate` VARCHAR(10) NOT NULL,
    `endDate` VARCHAR(10) NOT NULL,
    `executionModel` VARCHAR(32) NOT NULL,
    `riskPolicyVersion` VARCHAR(64) NOT NULL,
    `configSnapshot` JSON NOT NULL,
    `configHash` VARCHAR(64) NOT NULL,
    `dataFingerprint` VARCHAR(64) NULL,
    `dataIssues` JSON NULL,
    `results` JSON NULL,
    `error` VARCHAR(500) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `startedAt` DATETIME(3) NULL,
    `finishedAt` DATETIME(3) NULL,

    UNIQUE INDEX `BacktestRun_activeKey_key`(`activeKey`),
    INDEX `BacktestRun_userId_createdAt_idx`(`userId`, `createdAt`),
    INDEX `BacktestRun_botId_createdAt_idx`(`botId`, `createdAt`),
    INDEX `BacktestRun_status_createdAt_idx`(`status`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `StrategyVersion` (
    `id` VARCHAR(64) NOT NULL,
    `templateId` VARCHAR(191) NOT NULL,
    `definition` JSON NOT NULL,
    `backtestable` BOOLEAN NOT NULL,
    `reason` VARCHAR(300) NULL,
    `firstSession` VARCHAR(10) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `StrategyVersion_templateId_createdAt_idx`(`templateId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `StrategyEvidence` (
    `id` VARCHAR(191) NOT NULL,
    `strategyVersionId` VARCHAR(64) NOT NULL,
    `templateId` VARCHAR(191) NOT NULL,
    `symbol` VARCHAR(16) NOT NULL,
    `window` VARCHAR(16) NOT NULL,
    `startDate` VARCHAR(10) NULL,
    `endDate` VARCHAR(10) NOT NULL,
    `status` VARCHAR(32) NOT NULL,
    `reason` VARCHAR(300) NULL,
    `executionModel` VARCHAR(32) NOT NULL,
    `riskPolicyVersion` VARCHAR(64) NOT NULL,
    `dataFingerprint` VARCHAR(64) NULL,
    `parameters` JSON NULL,
    `results` JSON NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `StrategyEvidence_templateId_endDate_idx`(`templateId`, `endDate`),
    UNIQUE INDEX `StrategyEvidence_strategyVersionId_symbol_window_endDate_key`(`strategyVersionId`, `symbol`, `window`, `endDate`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `Bot_templateId_userId_idx` ON `Bot`(`templateId`, `userId`);

-- CreateIndex
CREATE UNIQUE INDEX `Execution_brokerOrderId_key` ON `Execution`(`brokerOrderId`);

-- CreateIndex
CREATE INDEX `Execution_botId_status_idx` ON `Execution`(`botId`, `status`);

-- CreateIndex
CREATE INDEX `LiveQuote_source_idx` ON `LiveQuote`(`source`);

-- CreateIndex
CREATE INDEX `Portfolio_updatedAt_idx` ON `Portfolio`(`updatedAt`);

-- CreateIndex
CREATE INDEX `Portfolio_totalValue_idx` ON `Portfolio`(`totalValue`);

-- AddForeignKey
ALTER TABLE `EquityPeak` ADD CONSTRAINT `EquityPeak_portfolioId_fkey` FOREIGN KEY (`portfolioId`) REFERENCES `Portfolio`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

