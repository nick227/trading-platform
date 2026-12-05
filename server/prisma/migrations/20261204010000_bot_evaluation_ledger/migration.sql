-- CreateTable
CREATE TABLE `BotEvaluation` (
    `id` VARCHAR(191) NOT NULL,
    `botId` VARCHAR(191) NOT NULL,
    `portfolioId` VARCHAR(191) NOT NULL,
    `session` VARCHAR(10) NOT NULL,
    `evaluationKind` VARCHAR(32) NOT NULL,
    `symbolScope` VARCHAR(64) NOT NULL,
    `symbolsEvaluated` JSON NOT NULL,
    `outcome` VARCHAR(32) NOT NULL,
    `reasonCode` VARCHAR(96) NULL,
    `humanSummary` VARCHAR(255) NOT NULL,
    `details` JSON NULL,
    `executionId` VARCHAR(191) NULL,
    `evaluatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `BotEvaluation_botId_session_idx`(`botId`, `session`),
    INDEX `BotEvaluation_portfolioId_evaluatedAt_idx`(`portfolioId`, `evaluatedAt`),
    INDEX `BotEvaluation_session_outcome_idx`(`session`, `outcome`),
    UNIQUE INDEX `BotEvaluation_dedupe_key`(`botId`, `evaluationKind`, `session`, `symbolScope`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
