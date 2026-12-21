-- B3: fills the user reports from their broker, the stop-out step-back, and the after-trade check-in. Additive only.
ALTER TABLE `RiskDayState` ADD COLUMN `cooldownUntil` DATETIME(3) NULL;
ALTER TABLE `CalendarEvent` ADD COLUMN `checkIn` VARCHAR(16) NULL, ADD COLUMN `checkInAt` DATETIME(3) NULL;

CREATE TABLE `TradeFill` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `eventId` VARCHAR(191) NOT NULL,
    `session` VARCHAR(10) NOT NULL,
    `side` VARCHAR(4) NOT NULL,
    `price` DECIMAL(14, 4) NOT NULL,
    `qty` INTEGER NOT NULL,
    `filledAt` DATETIME(3) NOT NULL,
    `source` VARCHAR(16) NOT NULL DEFAULT 'manual',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `TradeFill_userId_session_idx`(`userId`, `session`),
    INDEX `TradeFill_eventId_idx`(`eventId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
