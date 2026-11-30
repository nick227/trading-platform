-- A research run pins the configuration version independently of the mandate version.

ALTER TABLE `ResearchSession`
  ADD COLUMN `configurationVersionId` VARCHAR(191) NULL;

CREATE INDEX `ResearchSession_configurationVersionId_idx` ON `ResearchSession`(`configurationVersionId`);

ALTER TABLE `ResearchSession`
  ADD CONSTRAINT `ResearchSession_configurationVersionId_fkey`
  FOREIGN KEY (`configurationVersionId`) REFERENCES `AgentConfigurationVersion`(`id`)
  ON DELETE RESTRICT ON UPDATE CASCADE;
