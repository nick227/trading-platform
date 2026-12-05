CREATE TABLE `EvaluationSchedule` (
 `id` VARCHAR(191) NOT NULL, `botId` VARCHAR(191) NOT NULL, `userId` VARCHAR(191) NOT NULL,
 `ticker` VARCHAR(32) NOT NULL, `intervalMs` INTEGER NOT NULL, `nextDueAt` DATETIME(3) NOT NULL,
 `enabled` BOOLEAN NOT NULL DEFAULT true, `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 PRIMARY KEY (`id`), UNIQUE INDEX `EvaluationSchedule_botId_ticker_key` (`botId`, `ticker`),
 INDEX `EvaluationSchedule_enabled_nextDueAt_idx` (`enabled`, `nextDueAt`),
 INDEX `EvaluationSchedule_userId_botId_idx` (`userId`, `botId`),
 CONSTRAINT `EvaluationSchedule_botId_fkey` FOREIGN KEY (`botId`) REFERENCES `Bot` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `EvaluationJob` (
 `id` VARCHAR(191) NOT NULL, `scheduleId` VARCHAR(191) NOT NULL, `botId` VARCHAR(191) NOT NULL,
 `userId` VARCHAR(191) NOT NULL, `ticker` VARCHAR(32) NOT NULL, `scheduledFor` DATETIME(3) NOT NULL,
 `availableAt` DATETIME(3) NOT NULL, `status` VARCHAR(191) NOT NULL DEFAULT 'queued',
 `attempts` INTEGER NOT NULL DEFAULT 0, `leaseToken` VARCHAR(191) NULL, `leaseExpiresAt` DATETIME(3) NULL,
 `activeScheduleId` VARCHAR(191) NULL, `lastStartedAt` DATETIME(3) NULL, `completedAt` DATETIME(3) NULL,
 `outcome` VARCHAR(191) NULL, `lastError` TEXT NULL, `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 PRIMARY KEY (`id`), UNIQUE INDEX `EvaluationJob_activeScheduleId_key` (`activeScheduleId`),
 UNIQUE INDEX `EvaluationJob_scheduleId_scheduledFor_key` (`scheduleId`, `scheduledFor`),
 INDEX `EvaluationJob_status_availableAt_idx` (`status`, `availableAt`),
 INDEX `EvaluationJob_status_leaseExpiresAt_idx` (`status`, `leaseExpiresAt`),
 INDEX `EvaluationJob_userId_botId_completedAt_idx` (`userId`, `botId`, `completedAt`),
 CONSTRAINT `EvaluationJob_scheduleId_fkey` FOREIGN KEY (`scheduleId`) REFERENCES `EvaluationSchedule` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT `EvaluationJob_botId_fkey` FOREIGN KEY (`botId`) REFERENCES `Bot` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `Execution` ADD COLUMN `evaluationJobId` VARCHAR(191) NULL,
 ADD UNIQUE INDEX `Execution_evaluationJobId_key` (`evaluationJobId`),
 ADD CONSTRAINT `Execution_evaluationJobId_fkey` FOREIGN KEY (`evaluationJobId`) REFERENCES `EvaluationJob` (`id`) ON DELETE SET NULL ON UPDATE CASCADE;
