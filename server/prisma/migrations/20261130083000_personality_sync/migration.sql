-- A reader's own paper settings for a starter personality.
-- Sync does not install the source schedule or copy its trades.

CREATE TABLE `PersonalitySync` (
  `id` VARCHAR(191) NOT NULL,
  `userId` VARCHAR(191) NOT NULL,
  `profileId` VARCHAR(191) NOT NULL,
  `aggressiveness` INTEGER NOT NULL,
  `riskTolerance` INTEGER NOT NULL,
  `maxRiskPerTrade` DOUBLE NOT NULL,
  `minConfidence` DOUBLE NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,

  PRIMARY KEY (`id`),
  UNIQUE INDEX `PersonalitySync_userId_profileId_key` (`userId`, `profileId`),
  INDEX `PersonalitySync_userId_createdAt_idx` (`userId`, `createdAt`),
  CONSTRAINT `PersonalitySync_profileId_fkey` FOREIGN KEY (`profileId`) REFERENCES `PublicProfile`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
