-- Compact Explore queue: catalog snapshots, jobs, results, saved research and private dataset metadata.
CREATE TABLE `ResearchCatalog` (
    `id` VARCHAR(32) NOT NULL,
    `payload` JSON NOT NULL,
    `publishedAt` DATETIME(3) NOT NULL,
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `ResearchExample` (
    `id` VARCHAR(64) NOT NULL,
    `title` VARCHAR(191) NOT NULL,
    `payload` JSON NOT NULL,
    `publishedAt` DATETIME(3) NOT NULL,
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `ResearchDataset` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `title` VARCHAR(191) NULL,
    `metadata` JSON NOT NULL,
    `preview` JSON NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `bytes` INTEGER NOT NULL DEFAULT 0,
    `deletedAt` DATETIME(3) NULL,
    `updatedAt` DATETIME(3) NOT NULL,
    INDEX `ResearchDataset_userId_idx`(`userId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `ResearchTask` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `ownerId` VARCHAR(32) NOT NULL,
    `kind` VARCHAR(16) NOT NULL,
    `datasetId` VARCHAR(191) NULL,
    `body` JSON NOT NULL,
    `status` VARCHAR(16) NOT NULL,
    `result` JSON NULL,
    `error` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `claimedAt` DATETIME(3) NULL,
    INDEX `ResearchTask_status_createdAt_idx`(`status`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `ResearchJob` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `ownerId` VARCHAR(32) NOT NULL,
    `operation` VARCHAR(16) NOT NULL,
    `configuration` JSON NOT NULL,
    `fingerprint` VARCHAR(64) NOT NULL,
    `datasetVersions` JSON NOT NULL,
    `status` VARCHAR(16) NOT NULL,
    `progress` JSON NOT NULL,
    `cancelRequested` BOOLEAN NOT NULL DEFAULT false,
    `resultId` VARCHAR(191) NULL,
    `error` TEXT NULL,
    `claimedBy` VARCHAR(64) NULL,
    `heartbeatAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `startedAt` DATETIME(3) NULL,
    `finishedAt` DATETIME(3) NULL,
    INDEX `ResearchJob_userId_createdAt_idx`(`userId`, `createdAt`),
    INDEX `ResearchJob_status_createdAt_idx`(`status`, `createdAt`),
    INDEX `ResearchJob_userId_fingerprint_status_idx`(`userId`, `fingerprint`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `ResearchResult` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `jobId` VARCHAR(191) NOT NULL,
    `fingerprint` VARCHAR(64) NOT NULL,
    `payload` JSON NOT NULL,
    `bytes` INTEGER NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX `ResearchResult_userId_idx`(`userId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `ResearchSaved` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `title` VARCHAR(191) NOT NULL,
    `notes` TEXT NOT NULL,
    `resultId` VARCHAR(191) NOT NULL,
    `configuration` JSON NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    INDEX `ResearchSaved_userId_updatedAt_idx`(`userId`, `updatedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `ResearchWorkerState` (
    `id` VARCHAR(32) NOT NULL,
    `lastSeenAt` DATETIME(3) NOT NULL,
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
