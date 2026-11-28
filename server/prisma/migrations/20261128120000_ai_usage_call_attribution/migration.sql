-- Attribute each AI usage call to a user and a research cycle.
ALTER TABLE `AiUsageCall`
  ADD COLUMN `userId` VARCHAR(191) NULL,
  ADD COLUMN `cycleId` VARCHAR(191) NULL,
  ADD COLUMN `failure` VARCHAR(191) NULL,
  ADD INDEX `AiUsageCall_userId_period_idx`(`userId`, `period`),
  ADD INDEX `AiUsageCall_cycleId_idx`(`cycleId`);
