-- A resume starts a new window. Fills from a stopped period stay in that period.
ALTER TABLE `PublicProfile`
  ADD COLUMN `broadcastingSince` DATETIME(3) NULL;

CREATE TABLE `SavedBuyList` (
  `id` VARCHAR(191) NOT NULL,
  `userId` VARCHAR(191) NOT NULL,
  `buyListId` VARCHAR(191) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

  PRIMARY KEY (`id`),
  UNIQUE INDEX `SavedBuyList_userId_buyListId_key` (`userId`, `buyListId`),
  INDEX `SavedBuyList_userId_createdAt_idx` (`userId`, `createdAt`),
  CONSTRAINT `SavedBuyList_buyListId_fkey` FOREIGN KEY (`buyListId`) REFERENCES `BuyList`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
