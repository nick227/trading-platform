-- CadenceDesk Slice 2A: SHADOW execution ledger. Purely additive: two new tables, no change to existing rows.
-- Generated with prisma migrate diff from the Slice 1 schema.

-- CreateTable
CREATE TABLE `BrokerOrder` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `brokerConnectionId` VARCHAR(191) NOT NULL,
    `planId` VARCHAR(191) NOT NULL,
    `planVersion` INTEGER NOT NULL,
    `session` VARCHAR(10) NOT NULL,
    `symbol` VARCHAR(16) NOT NULL,
    `leg` VARCHAR(16) NOT NULL,
    `intent` VARCHAR(12) NOT NULL,
    `parentClientOrderId` VARCHAR(48) NULL,
    `clientOrderId` VARCHAR(48) NOT NULL,
    `brokerOrderId` VARCHAR(191) NULL,
    `status` VARCHAR(20) NOT NULL,
    `mode` VARCHAR(8) NOT NULL,
    `qty` INTEGER NOT NULL,
    `filledQty` INTEGER NOT NULL DEFAULT 0,
    `limitPrice` DECIMAL(14, 4) NULL,
    `stopPrice` DECIMAL(14, 4) NULL,
    `targetPrice` DECIMAL(14, 4) NULL,
    `quoteBid` DECIMAL(14, 4) NULL,
    `quoteAsk` DECIMAL(14, 4) NULL,
    `quoteLast` DECIMAL(14, 4) NULL,
    `quoteAgeMs` INTEGER NULL,
    `quoteObservedAt` DATETIME(3) NULL,
    `reservedRiskCents` INTEGER NOT NULL DEFAULT 0,
    `reservationReleasedAt` DATETIME(3) NULL,
    `releaseReason` VARCHAR(24) NULL,
    `request` JSON NULL,
    `submitAttemptedAt` DATETIME(3) NULL,
    `lastBrokerSyncAt` DATETIME(3) NULL,
    `rejectReason` VARCHAR(64) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    UNIQUE INDEX `BrokerOrder_clientOrderId_key`(`clientOrderId`),
    UNIQUE INDEX `BrokerOrder_brokerOrderId_key`(`brokerOrderId`),
    INDEX `BrokerOrder_userId_session_status_idx`(`userId`, `session`, `status`),
    INDEX `BrokerOrder_planId_planVersion_idx`(`planId`, `planVersion`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
-- CreateTable
CREATE TABLE `UserExecutionState` (
    `userId` VARCHAR(191) NOT NULL,
    `optedInAt` DATETIME(3) NULL,
    `pausedAt` DATETIME(3) NULL,
    `flattenGeneration` INTEGER NOT NULL DEFAULT 0,
    `lockVersion` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    PRIMARY KEY (`userId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
