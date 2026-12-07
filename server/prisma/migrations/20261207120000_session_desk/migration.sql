-- Session Desk tables. Foreign keys stay inside the desk, plus User.
-- No reference to Portfolio, Bot, Execution, or BotRule.

CREATE TABLE `SessionBudgetProfile` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `name` VARCHAR(80) NOT NULL,
    `profileKind` VARCHAR(16) NOT NULL,
    `startingBalance` DECIMAL(12, 2) NOT NULL,
    `maxDrawdownLimit` DECIMAL(12, 2) NOT NULL,
    `dailyLossLimit` DECIMAL(12, 2) NOT NULL,
    `maxConsecutiveLosses` INTEGER NOT NULL DEFAULT 2,
    `sessionDurationMinutes` INTEGER NOT NULL DEFAULT 90,
    `minFiveMinVolume` INTEGER NOT NULL DEFAULT 20000,
    `isMicroHabitMode` BOOLEAN NOT NULL DEFAULT false,

    INDEX `SessionBudgetProfile_userId_idx`(`userId`),
    PRIMARY KEY (`id`),
    CONSTRAINT `SessionBudgetProfile_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `ReplayPack` (
    `id` VARCHAR(64) NOT NULL,
    `slug` VARCHAR(64) NOT NULL,
    `title` VARCHAR(120) NOT NULL,
    `symbol` VARCHAR(16) NOT NULL,
    `structureState` VARCHAR(16) NOT NULL,
    `volatilityState` VARCHAR(20) NOT NULL,
    `calculationType` VARCHAR(16) NOT NULL,
    `isProxy` BOOLEAN NOT NULL,
    `isReplay` BOOLEAN NOT NULL DEFAULT true,
    `levelsJson` JSON NOT NULL,
    `barsJson` JSON NOT NULL,
    `footprintsJson` JSON NOT NULL,

    UNIQUE INDEX `ReplayPack_slug_key`(`slug`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `SessionDeskSession` (
    `id` VARCHAR(191) NOT NULL,
    `budgetProfileId` VARCHAR(191) NOT NULL,
    `replayPackId` VARCHAR(64) NOT NULL,
    `sessionDate` DATETIME(3) NOT NULL,
    `lifecycleState` VARCHAR(24) NOT NULL,
    `standDownReason` VARCHAR(32) NULL,
    `structureState` VARCHAR(16) NOT NULL,
    `volatilityState` VARCHAR(20) NOT NULL,
    `activePlaybookId` VARCHAR(40) NOT NULL,
    `suppressedJson` JSON NOT NULL,
    `zoneLow` DECIMAL(12, 4) NOT NULL,
    `zoneHigh` DECIMAL(12, 4) NOT NULL,
    `hardInvalidation` DECIMAL(12, 4) NOT NULL,
    `vah` DECIMAL(12, 4) NOT NULL,
    `poc` DECIMAL(12, 4) NOT NULL,
    `val` DECIMAL(12, 4) NOT NULL,
    `gammaFlip` DECIMAL(12, 4) NULL,
    `callWall` DECIMAL(12, 4) NULL,
    `putWall` DECIMAL(12, 4) NULL,
    `gexCalculationType` VARCHAR(16) NOT NULL,
    `consecutiveLosses` INTEGER NOT NULL DEFAULT 0,
    `planLockedAt` DATETIME(3) NULL,

    INDEX `SessionDeskSession_budgetProfileId_idx`(`budgetProfileId`),
    INDEX `SessionDeskSession_replayPackId_idx`(`replayPackId`),
    PRIMARY KEY (`id`),
    CONSTRAINT `SessionDeskSession_budgetProfileId_fkey` FOREIGN KEY (`budgetProfileId`) REFERENCES `SessionBudgetProfile`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT `SessionDeskSession_replayPackId_fkey` FOREIGN KEY (`replayPackId`) REFERENCES `ReplayPack`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `GateEvaluation` (
    `id` VARCHAR(191) NOT NULL,
    `sessionId` VARCHAR(191) NOT NULL,
    `barTimestamp` DATETIME(3) NOT NULL,
    `cadence` VARCHAR(16) NOT NULL,
    `regimeAligned` BOOLEAN NOT NULL,
    `inTargetLocation` BOOLEAN NOT NULL,
    `participationPassed` BOOLEAN NOT NULL,
    `flowConfirmed` BOOLEAN NOT NULL,
    `overallStatus` VARCHAR(8) NOT NULL,
    `blockReason` VARCHAR(32) NULL,

    INDEX `GateEvaluation_sessionId_idx`(`sessionId`),
    PRIMARY KEY (`id`),
    CONSTRAINT `GateEvaluation_sessionId_fkey` FOREIGN KEY (`sessionId`) REFERENCES `SessionDeskSession`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `JournalTrade` (
    `id` VARCHAR(191) NOT NULL,
    `sessionId` VARCHAR(191) NOT NULL,
    `playbookId` VARCHAR(40) NOT NULL,
    `direction` VARCHAR(8) NOT NULL,
    `entryPrice` DECIMAL(12, 4) NOT NULL,
    `stopPrice` DECIMAL(12, 4) NOT NULL,
    `targetPrice` DECIMAL(12, 4) NOT NULL,
    `exitPrice` DECIMAL(12, 4) NULL,
    `realizedR` DECIMAL(8, 4) NULL,
    `outcomeCategory` VARCHAR(20) NOT NULL,
    `violationTag` VARCHAR(24) NULL,
    `enteredAt` DATETIME(3) NOT NULL,
    `exitedAt` DATETIME(3) NULL,

    INDEX `JournalTrade_sessionId_idx`(`sessionId`),
    PRIMARY KEY (`id`),
    CONSTRAINT `JournalTrade_sessionId_fkey` FOREIGN KEY (`sessionId`) REFERENCES `SessionDeskSession`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `SkippedSetup` (
    `id` VARCHAR(191) NOT NULL,
    `sessionId` VARCHAR(191) NOT NULL,
    `timestamp` DATETIME(3) NOT NULL,
    `candidatePlaybook` VARCHAR(40) NOT NULL,
    `blockedByGate` VARCHAR(16) NOT NULL,
    `referencePrice` DECIMAL(12, 4) NOT NULL,
    `hypotheticalR` DECIMAL(8, 4) NULL,

    INDEX `SkippedSetup_sessionId_idx`(`sessionId`),
    PRIMARY KEY (`id`),
    CONSTRAINT `SkippedSetup_sessionId_fkey` FOREIGN KEY (`sessionId`) REFERENCES `SessionDeskSession`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
