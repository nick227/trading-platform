-- C1: the desk partner's turns and its views (stances) per idea. Additive only.
CREATE TABLE `AiDeskTurn` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `session` VARCHAR(10) NOT NULL,
    `action` VARCHAR(16) NOT NULL,
    `selectedId` VARCHAR(191) NULL,
    `message` TEXT NOT NULL,
    `reply` JSON NOT NULL,
    `raw` JSON NOT NULL,
    `reads` JSON NOT NULL,
    `model` VARCHAR(80) NOT NULL,
    `costCents` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX `AiDeskTurn_userId_session_idx`(`userId`, `session`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `AiStance` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `session` VARCHAR(10) NOT NULL,
    `ideaId` VARCHAR(191) NOT NULL,
    `symbol` VARCHAR(16) NOT NULL,
    `stance` VARCHAR(8) NOT NULL,
    `previous` VARCHAR(8) NULL,
    `reasons` JSON NOT NULL,
    `condition` TEXT NULL,
    `cause` TEXT NULL,
    `turnId` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX `AiStance_userId_session_idx`(`userId`, `session`),
    INDEX `AiStance_ideaId_idx`(`ideaId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
