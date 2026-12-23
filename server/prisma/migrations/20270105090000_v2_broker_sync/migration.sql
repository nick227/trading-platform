-- CadenceDesk Slice 1: read-only broker sync and reconciliation. Additive except one safe widening (TradeFill.qty INT -> DECIMAL).

-- AlterTable: sync state on the user's broker connection.
ALTER TABLE `BrokerConnection`
  ADD COLUMN `lastSyncedAt` DATETIME(3) NULL,
  ADD COLUMN `lastCursor` VARCHAR(64) NULL,
  ADD COLUMN `syncStatus` VARCHAR(16) NOT NULL DEFAULT 'idle',
  ADD COLUMN `lastError` VARCHAR(64) NULL,
  ADD COLUMN `syncLeaseUntil` DATETIME(3) NULL,
  ADD COLUMN `accountSnapshot` JSON NULL;

-- Connections made before Slice 1 (old TradeLoom key rows) are never synced automatically: they stay 'legacy' until
-- the user connects the account again from Settings -> Connections, which sets 'idle'.
UPDATE `BrokerConnection` SET `syncStatus` = 'legacy';

-- AlterTable: broker fills next to manual ones. qty widens to allow fractional broker fills (existing whole numbers are unchanged).
ALTER TABLE `TradeFill`
  MODIFY `qty` DECIMAL(18, 6) NOT NULL,
  ADD COLUMN `brokerConnectionId` VARCHAR(191) NULL,
  ADD COLUMN `externalFillId` VARCHAR(191) NULL,
  ADD COLUMN `externalOrderId` VARCHAR(191) NULL,
  ADD COLUMN `supersededById` VARCHAR(191) NULL,
  ADD COLUMN `matchStatus` VARCHAR(20) NULL;

-- One row per broker fill (manual fills have NULLs, which MySQL never treats as duplicates).
CREATE UNIQUE INDEX `TradeFill_broker_fill_key` ON `TradeFill`(`brokerConnectionId`, `externalFillId`);
CREATE INDEX `TradeFill_supersededById_idx` ON `TradeFill`(`supersededById`);

-- AlterTable: synthetic blocks for broker fills that match no plan.
ALTER TABLE `CalendarEvent` ADD COLUMN `origin` VARCHAR(20) NOT NULL DEFAULT 'planned';

-- CreateTable: broker positions at the last sync and the missing-stop guard state.
CREATE TABLE `BrokerPosition` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `brokerConnectionId` VARCHAR(191) NOT NULL,
    `symbol` VARCHAR(16) NOT NULL,
    `qty` DECIMAL(18, 6) NOT NULL,
    `avgEntryPrice` DECIMAL(14, 4) NULL,
    `eventId` VARCHAR(191) NULL,
    `protection` VARCHAR(12) NOT NULL,
    `stopPrice` DECIMAL(14, 4) NULL,
    `coveredQty` DECIMAL(18, 6) NOT NULL DEFAULT 0,
    `hadStop` BOOLEAN NOT NULL DEFAULT false,
    `unprotectedSince` DATETIME(3) NULL,
    `alertedAt` DATETIME(3) NULL,
    `remindedAt` DATETIME(3) NULL,
    `mentalStopAt` DATETIME(3) NULL,
    `updatedAt` DATETIME(3) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `BrokerPosition_connection_symbol`(`brokerConnectionId`, `symbol`),
    INDEX `BrokerPosition_userId_idx`(`userId`),
    INDEX `BrokerPosition_eventId_idx`(`eventId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
