-- AlterTable: first-run /welcome dismissal remembered per account (additive, nullable).
ALTER TABLE `User` ADD COLUMN `welcomeDismissedAt` DATETIME(3) NULL;

-- AlterTable: new risk profiles default to the spec's 10-minute step-back (existing rows keep their value).
ALTER TABLE `RiskProfile` ALTER COLUMN `cooldownMinutes` SET DEFAULT 10;
