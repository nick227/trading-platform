-- Shared research ledger: owner-scoped, append-only research state.
CREATE TABLE `ResearchLedgerEntry` (
    `id` VARCHAR(191) NOT NULL,
    `naturalKey` VARCHAR(191) NULL,
    `ownerKind` VARCHAR(32) NOT NULL,
    `ownerId` VARCHAR(191) NOT NULL,
    `kind` VARCHAR(24) NOT NULL,
    `status` VARCHAR(24) NOT NULL,
    `title` VARCHAR(300) NOT NULL,
    `symbol` VARCHAR(16) NULL,
    `parentId` VARCHAR(191) NULL,
    `horizonDays` INTEGER NULL,
    `dueSession` VARCHAR(10) NULL,
    `eventDate` VARCHAR(10) NULL,
    `eventDateBasis` VARCHAR(16) NULL,
    `origin` VARCHAR(24) NOT NULL,
    `currentRevision` INTEGER NOT NULL DEFAULT 1,
    `openedSession` VARCHAR(10) NOT NULL,
    `closedSession` VARCHAR(10) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `ResearchLedgerEntry_naturalKey_key`(`naturalKey`),
    INDEX `ResearchLedgerEntry_ownerKind_ownerId_kind_status_idx`(`ownerKind`, `ownerId`, `kind`, `status`),
    INDEX `ResearchLedgerEntry_ownerKind_ownerId_dueSession_idx`(`ownerKind`, `ownerId`, `dueSession`),
    INDEX `ResearchLedgerEntry_kind_eventDate_idx`(`kind`, `eventDate`),
    INDEX `ResearchLedgerEntry_parentId_idx`(`parentId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `ResearchLedgerRevision` (
    `id` VARCHAR(191) NOT NULL,
    `entryId` VARCHAR(191) NOT NULL,
    `revision` INTEGER NOT NULL,
    `session` VARCHAR(10) NOT NULL,
    `status` VARCHAR(24) NOT NULL,
    `body` JSON NOT NULL,
    `reason` TEXT NULL,
    `actor` VARCHAR(24) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `ResearchLedgerRevision_entryId_revision_key`(`entryId`, `revision`),
    INDEX `ResearchLedgerRevision_entryId_session_idx`(`entryId`, `session`),
    INDEX `ResearchLedgerRevision_session_idx`(`session`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `ResearchLedgerEvidence` (
    `id` VARCHAR(191) NOT NULL,
    `ownerKind` VARCHAR(32) NOT NULL,
    `ownerId` VARCHAR(191) NOT NULL,
    `sourceKind` VARCHAR(24) NOT NULL,
    `sourceRef` VARCHAR(300) NOT NULL,
    `session` VARCHAR(10) NOT NULL,
    `observedAt` DATETIME(3) NULL,
    `title` VARCHAR(300) NOT NULL,
    `summary` TEXT NULL,
    `url` VARCHAR(500) NULL,
    `contentHash` VARCHAR(64) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `ResearchLedgerEvidence_ownerKind_ownerId_contentHash_key`(`ownerKind`, `ownerId`, `contentHash`),
    INDEX `ResearchLedgerEvidence_ownerKind_ownerId_session_idx`(`ownerKind`, `ownerId`, `session`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `ResearchLedgerLink` (
    `id` VARCHAR(191) NOT NULL,
    `ownerKind` VARCHAR(32) NOT NULL,
    `ownerId` VARCHAR(191) NOT NULL,
    `fromEntryId` VARCHAR(191) NOT NULL,
    `toEntryId` VARCHAR(191) NULL,
    `evidenceId` VARCHAR(191) NULL,
    `relation` VARCHAR(24) NOT NULL,
    `session` VARCHAR(10) NOT NULL,
    `note` VARCHAR(500) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `ResearchLedgerLink_fromEntryId_idx`(`fromEntryId`),
    INDEX `ResearchLedgerLink_toEntryId_idx`(`toEntryId`),
    INDEX `ResearchLedgerLink_evidenceId_idx`(`evidenceId`),
    INDEX `ResearchLedgerLink_ownerKind_ownerId_session_idx`(`ownerKind`, `ownerId`, `session`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `ResearchLedgerRevision` ADD CONSTRAINT `ResearchLedgerRevision_entryId_fkey` FOREIGN KEY (`entryId`) REFERENCES `ResearchLedgerEntry`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
