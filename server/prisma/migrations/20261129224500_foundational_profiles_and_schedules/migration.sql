-- MR 1.1: Foundational Community Profiles, Portable Agent Snapshots & Version-Pinned Schedules

-- CreateTable
CREATE TABLE `PublicProfile` (
    `id` VARCHAR(191) NOT NULL,
    `ownerUserId` VARCHAR(191) NOT NULL,
    `primaryOwnerKey` VARCHAR(191) NULL,
    `handle` VARCHAR(64) NOT NULL,
    `displayName` VARCHAR(120) NOT NULL,
    `profileKind` VARCHAR(32) NOT NULL,
    `visibility` VARCHAR(16) NOT NULL DEFAULT 'private',
    `headline` VARCHAR(240) NULL,
    `philosophy` TEXT NULL,
    `methodologyTags` JSON NOT NULL,
    `researchPartnerId` VARCHAR(191) NULL,
    `publishedAgentSnapshotId` VARCHAR(64) NULL,
    `featuredScheduleId` VARCHAR(191) NULL,
    `featuredPortfolioId` VARCHAR(191) NULL,
    `status` VARCHAR(16) NOT NULL DEFAULT 'active',
    `revision` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `archivedAt` DATETIME(3) NULL,

    UNIQUE INDEX `PublicProfile_primaryOwnerKey_key`(`primaryOwnerKey`),
    UNIQUE INDEX `PublicProfile_handle_key`(`handle`),
    UNIQUE INDEX `PublicProfile_researchPartnerId_key`(`researchPartnerId`),
    INDEX `PublicProfile_ownerUserId_status_createdAt_idx`(`ownerUserId`, `status`, `createdAt`),
    INDEX `PublicProfile_visibility_profileKind_status_idx`(`visibility`, `profileKind`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ProfileFollow` (
    `id` VARCHAR(191) NOT NULL,
    `followerUserId` VARCHAR(191) NOT NULL,
    `profileId` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `ProfileFollow_followerUserId_profileId_key`(`followerUserId`, `profileId`),
    INDEX `ProfileFollow_profileId_createdAt_idx`(`profileId`, `createdAt`),
    INDEX `ProfileFollow_followerUserId_createdAt_idx`(`followerUserId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `PublishedAgentSnapshot` (
    `id` VARCHAR(64) NOT NULL,
    `ownerUserId` VARCHAR(191) NOT NULL,
    `sourceResearchPartnerId` VARCHAR(191) NOT NULL,
    `sourceConfigurationVersionId` VARCHAR(191) NULL,
    `sourceMandateVersionId` VARCHAR(191) NOT NULL,
    `sourceMandateVersion` INTEGER NOT NULL,
    `includesMandate` BOOLEAN NOT NULL DEFAULT false,
    `schemaVersion` VARCHAR(16) NOT NULL,
    `contentHash` VARCHAR(64) NOT NULL,
    `portableConfig` JSON NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `PublishedAgentSnapshot_contentHash_key`(`contentHash`),
    INDEX `PublishedAgentSnapshot_ownerUserId_createdAt_idx`(`ownerUserId`, `createdAt`),
    INDEX `PublishedAgentSnapshot_agent_ref_idx`(`sourceResearchPartnerId`, `sourceConfigurationVersionId`, `sourceMandateVersionId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `PublicResearchPublication` (
    `id` VARCHAR(191) NOT NULL,
    `profileId` VARCHAR(191) NOT NULL,
    `packageId` VARCHAR(191) NULL,
    `scheduleVersionId` VARCHAR(64) NULL,
    `slotKey` VARCHAR(80) NULL,
    `publishedAgentSnapshotId` VARCHAR(64) NULL,
    `sourceKind` VARCHAR(32) NOT NULL,
    `sourceRefId` VARCHAR(191) NOT NULL,
    `sessionDate` VARCHAR(10) NOT NULL,
    `headline` VARCHAR(240) NOT NULL,
    `summary` TEXT NOT NULL,
    `publicPayload` JSON NOT NULL,
    `publishedByUserId` VARCHAR(191) NOT NULL,
    `publishedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `PublicResearchPublication_profileId_sourceKind_sourceRefId_key`(`profileId`, `sourceKind`, `sourceRefId`),
    INDEX `PublicResearchPublication_profileId_sessionDate_publishedAt_idx`(`profileId`, `sessionDate`, `publishedAt`),
    INDEX `PublicResearchPublication_packageId_sessionDate_idx`(`packageId`, `sessionDate`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `SchedulePackage` (
    `id` VARCHAR(191) NOT NULL,
    `ownerUserId` VARCHAR(191) NOT NULL,
    `profileId` VARCHAR(191) NOT NULL,
    `slug` VARCHAR(80) NOT NULL,
    `title` VARCHAR(120) NOT NULL,
    `summary` VARCHAR(600) NOT NULL,
    `visibility` VARCHAR(16) NOT NULL DEFAULT 'draft',
    `status` VARCHAR(16) NOT NULL DEFAULT 'active',
    `currentVersion` INTEGER NOT NULL DEFAULT 1,
    `latestVersionId` VARCHAR(64) NULL,
    `revision` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `archivedAt` DATETIME(3) NULL,

    UNIQUE INDEX `SchedulePackage_profileId_slug_key`(`profileId`, `slug`),
    INDEX `SchedulePackage_ownerUserId_status_createdAt_idx`(`ownerUserId`, `status`, `createdAt`),
    INDEX `SchedulePackage_visibility_status_updatedAt_idx`(`visibility`, `status`, `updatedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ScheduleVersion` (
    `id` VARCHAR(64) NOT NULL,
    `packageId` VARCHAR(191) NOT NULL,
    `version` INTEGER NOT NULL,
    `schemaVersion` VARCHAR(16) NOT NULL,
    `manifestHash` VARCHAR(64) NOT NULL,
    `manifest` JSON NOT NULL,
    `defaultCapitalMicros` BIGINT NOT NULL,
    `changelog` VARCHAR(500) NULL,
    `createdBy` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `ScheduleVersion_packageId_version_key`(`packageId`, `version`),
    INDEX `ScheduleVersion_manifestHash_idx`(`manifestHash`),
    INDEX `ScheduleVersion_packageId_createdAt_idx`(`packageId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ProgramInstallation` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `portfolioId` VARCHAR(191) NOT NULL,
    `packageId` VARCHAR(191) NOT NULL,
    `pinnedVersionId` VARCHAR(64) NOT NULL,
    `pinnedVersionNumber` INTEGER NOT NULL,
    `isCustomized` BOOLEAN NOT NULL DEFAULT false,
    `customization` JSON NULL,
    `agentBindings` JSON NULL,
    `approvalMode` VARCHAR(24) NOT NULL DEFAULT 'paper_veto_1s',
    `allocatedCapitalMicros` BIGINT NOT NULL,
    `status` VARCHAR(24) NOT NULL DEFAULT 'active',
    `versionApprovedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `revision` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `archivedAt` DATETIME(3) NULL,

    INDEX `ProgramInstallation_userId_status_createdAt_idx`(`userId`, `status`, `createdAt`),
    INDEX `ProgramInstallation_portfolioId_status_idx`(`portfolioId`, `status`),
    INDEX `ProgramInstallation_packageId_pinnedVersionId_idx`(`packageId`, `pinnedVersionId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `ProfileFollow` ADD CONSTRAINT `ProfileFollow_profileId_fkey` FOREIGN KEY (`profileId`) REFERENCES `PublicProfile`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PublicResearchPublication` ADD CONSTRAINT `PublicResearchPublication_profileId_fkey` FOREIGN KEY (`profileId`) REFERENCES `PublicProfile`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `SchedulePackage` ADD CONSTRAINT `SchedulePackage_profileId_fkey` FOREIGN KEY (`profileId`) REFERENCES `PublicProfile`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ScheduleVersion` ADD CONSTRAINT `ScheduleVersion_packageId_fkey` FOREIGN KEY (`packageId`) REFERENCES `SchedulePackage`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ProgramInstallation` ADD CONSTRAINT `ProgramInstallation_packageId_fkey` FOREIGN KEY (`packageId`) REFERENCES `SchedulePackage`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ProgramInstallation` ADD CONSTRAINT `ProgramInstallation_pinnedVersionId_fkey` FOREIGN KEY (`pinnedVersionId`) REFERENCES `ScheduleVersion`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
