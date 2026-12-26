-- Morning Plan MP2: isolated simulated (practice) trades. Additive only: a new table, nothing existing changes.
CREATE TABLE `PracticeTrade` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `eventId` VARCHAR(191) NOT NULL,
    `versionId` VARCHAR(191) NOT NULL,
    `session` VARCHAR(10) NOT NULL,
    `symbol` VARCHAR(16) NOT NULL,
    `status` VARCHAR(12) NOT NULL,
    `qty` INTEGER NULL,
    `entryAt` DATETIME(3) NULL,
    `entryPrice` DECIMAL(14, 4) NULL,
    `exitAt` DATETIME(3) NULL,
    `exitPrice` DECIMAL(14, 4) NULL,
    `exitReason` VARCHAR(16) NULL,
    `pnlCents` INTEGER NULL,
    `assumptions` JSON NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `PracticeTrade_versionId_key`(`versionId`),
    INDEX `PracticeTrade_userId_session_idx`(`userId`, `session`),
    INDEX `PracticeTrade_eventId_idx`(`eventId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
