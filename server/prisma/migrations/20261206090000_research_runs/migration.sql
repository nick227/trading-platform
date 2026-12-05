-- Research workflows: one run per owner per session (idempotency guard and public run log).
CREATE TABLE `ResearchRun` (
    `id` VARCHAR(191) NOT NULL,
    `ownerKind` VARCHAR(32) NOT NULL,
    `ownerId` VARCHAR(191) NOT NULL,
    `session` VARCHAR(10) NOT NULL,
    `workflow` VARCHAR(48) NOT NULL,
    `status` VARCHAR(24) NOT NULL,
    `reason` VARCHAR(300) NULL,
    `model` VARCHAR(80) NULL,
    `costCents` INTEGER NULL,
    `evidenceCount` INTEGER NOT NULL DEFAULT 0,
    `summary` TEXT NULL,
    `applied` JSON NULL,
    `rejected` JSON NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `ResearchRun_ownerKind_ownerId_session_key`(`ownerKind`, `ownerId`, `session`),
    INDEX `ResearchRun_ownerKind_ownerId_createdAt_idx`(`ownerKind`, `ownerId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
