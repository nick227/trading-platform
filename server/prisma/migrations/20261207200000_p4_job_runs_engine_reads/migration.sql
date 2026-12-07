-- P4: scheduled job execution history and observed Alpha Engine reads. New tables only.
CREATE TABLE `ScheduledJobRun` (
    `id` VARCHAR(191) NOT NULL,
    `jobId` VARCHAR(64) NOT NULL,
    `session` VARCHAR(10) NULL,
    `attempt` INTEGER NOT NULL DEFAULT 1,
    `status` VARCHAR(16) NOT NULL,
    `reason` VARCHAR(300) NULL,
    `readiness` JSON NULL,
    `details` JSON NULL,
    `startedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `finishedAt` DATETIME(3) NULL,
    `durationMs` INTEGER NULL,

    INDEX `ScheduledJobRun_jobId_startedAt_idx`(`jobId`, `startedAt`),
    INDEX `ScheduledJobRun_session_jobId_idx`(`session`, `jobId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `EngineReadDay` (
    `day` VARCHAR(10) NOT NULL,
    `process` VARCHAR(16) NOT NULL,
    `method` VARCHAR(64) NOT NULL,
    `outcome` VARCHAR(8) NOT NULL,
    `count` INTEGER NOT NULL DEFAULT 0,
    `lastAt` DATETIME(3) NOT NULL,

    INDEX `EngineReadDay_day_idx`(`day`),
    PRIMARY KEY (`day`, `process`, `method`, `outcome`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
