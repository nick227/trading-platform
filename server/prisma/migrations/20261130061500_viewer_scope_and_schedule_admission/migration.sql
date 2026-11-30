-- Viewer conversations stay off the owner's private history.
-- A schedule admission key lets a retry reuse the same research session.

ALTER TABLE `ResearchSession`
  ADD COLUMN `viewerUserId` VARCHAR(191) NULL,
  ADD COLUMN `admissionKey` VARCHAR(191) NULL;

CREATE UNIQUE INDEX `ResearchSession_admissionKey_key` ON `ResearchSession`(`admissionKey`);
CREATE INDEX `ResearchSession_partnerId_viewerUserId_createdAt_idx`
  ON `ResearchSession`(`partnerId`, `viewerUserId`, `createdAt`);
