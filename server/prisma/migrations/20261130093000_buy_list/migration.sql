-- A Buy List is one publishable record for members, personalities, and site Grab Bags.
-- A version is an immutable proposal or dated snapshot, not a performance history.

CREATE TABLE `BuyList` (
  `id` VARCHAR(191) NOT NULL,
  `ownerUserId` VARCHAR(191) NOT NULL,
  `profileId` VARCHAR(191) NULL,
  `name` VARCHAR(120) NOT NULL,
  `description` VARCHAR(600) NOT NULL,
  `publisherKind` VARCHAR(16) NOT NULL,
  `sourceKind` VARCHAR(24) NOT NULL,
  `snapshotAt` DATETIME(3) NULL,
  `lines` JSON NOT NULL,
  `totalValueMicros` BIGINT NOT NULL,
  `status` VARCHAR(16) NOT NULL DEFAULT 'draft',
  `currentVersion` INTEGER NOT NULL DEFAULT 0,
  `publishedVersionId` VARCHAR(64) NULL,
  `publishedAt` DATETIME(3) NULL,
  `revision` INTEGER NOT NULL DEFAULT 0,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  `archivedAt` DATETIME(3) NULL,

  PRIMARY KEY (`id`),
  INDEX `BuyList_ownerUserId_status_createdAt_idx` (`ownerUserId`, `status`, `createdAt`),
  INDEX `BuyList_publisherKind_status_createdAt_idx` (`publisherKind`, `status`, `createdAt`),
  INDEX `BuyList_profileId_status_idx` (`profileId`, `status`),
  CONSTRAINT `BuyList_profileId_fkey` FOREIGN KEY (`profileId`) REFERENCES `PublicProfile`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `BuyListVersion` (
  `id` VARCHAR(64) NOT NULL,
  `buyListId` VARCHAR(191) NOT NULL,
  `version` INTEGER NOT NULL,
  `contentHash` VARCHAR(64) NOT NULL,
  `lines` JSON NOT NULL,
  `totalValueMicros` BIGINT NOT NULL,
  `sourceKind` VARCHAR(24) NOT NULL,
  `snapshotAt` DATETIME(3) NULL,
  `createdBy` VARCHAR(191) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

  PRIMARY KEY (`id`),
  UNIQUE INDEX `BuyListVersion_buyListId_version_key` (`buyListId`, `version`),
  INDEX `BuyListVersion_contentHash_idx` (`contentHash`),
  CONSTRAINT `BuyListVersion_buyListId_fkey` FOREIGN KEY (`buyListId`) REFERENCES `BuyList`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `BuyList`
  ADD CONSTRAINT `BuyList_publishedVersionId_fkey`
  FOREIGN KEY (`publishedVersionId`) REFERENCES `BuyListVersion`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
