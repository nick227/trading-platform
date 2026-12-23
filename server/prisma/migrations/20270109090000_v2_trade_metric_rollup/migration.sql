-- CadenceDesk: per-trade metric rollup from TradeFill into TradeMetricFact (eventType 'v2_trade'). Additive: nullable
-- columns (NULL on legacy execution facts) and one index.

-- AlterTable
ALTER TABLE `TradeMetricFact` ADD COLUMN `soldQty` DOUBLE NULL,
    ADD COLUMN `closed` BOOLEAN NULL,
    ADD COLUMN `realizedR` DECIMAL(10, 4) NULL,
    ADD COLUMN `plannedEntryCents` INTEGER NULL,
    ADD COLUMN `entrySlippageCents` INTEGER NULL,
    ADD COLUMN `entrySlippageBps` DECIMAL(10, 2) NULL,
    ADD COLUMN `checkIn` VARCHAR(16) NULL,
    ADD COLUMN `adherence` VARCHAR(12) NULL,
    ADD COLUMN `outcome` VARCHAR(8) NULL,
    ADD COLUMN `fillSource` VARCHAR(16) NULL,
    ADD COLUMN `fillCount` INTEGER NULL,
    ADD COLUMN `rolledUpAt` DATETIME(3) NULL;

-- CreateIndex
CREATE INDEX `TradeMetricFact_userId_eventType_date_idx` ON `TradeMetricFact`(`userId`, `eventType`, `date`);
