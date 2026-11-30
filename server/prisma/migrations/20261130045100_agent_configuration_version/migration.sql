-- AgentConfigurationVersion is independent of ResearchMandateVersion.
-- PublishedAgentSnapshot.sourceConfigurationVersionId is added by the profile migration.

ALTER TABLE `ResearchPartner`
  ADD COLUMN `currentConfigurationVersionId` VARCHAR(191) NULL;

CREATE TABLE `AgentConfigurationVersion` (
    `id` VARCHAR(191) NOT NULL,
    `partnerId` VARCHAR(191) NOT NULL,
    `version` INTEGER NOT NULL,
    `baseConfigurationVersionId` VARCHAR(191) NULL,
    `content` JSON NOT NULL,
    `createdBy` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `AgentConfigurationVersion_partnerId_version_key`(`partnerId`, `version`),
    INDEX `AgentConfigurationVersion_partnerId_createdAt_idx`(`partnerId`, `createdAt`),
    PRIMARY KEY (`id`),
    CONSTRAINT `AgentConfigurationVersion_partnerId_fkey`
      FOREIGN KEY (`partnerId`) REFERENCES `ResearchPartner`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
