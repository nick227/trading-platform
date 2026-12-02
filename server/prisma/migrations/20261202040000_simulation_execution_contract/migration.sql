-- Expand-only v1.2 contract. No defaults and no data backfill: NULL is legacy.
-- Existing executions, statuses, prices, timestamps, audits and simSession stay intact.
-- AlterTable
ALTER TABLE `Execution` ADD COLUMN `simulationAcceptedAt` DATETIME(3) NULL,
    ADD COLUMN `simulationAvailableAt` DATETIME(3) NULL,
    ADD COLUMN `simulationClockMode` VARCHAR(16) NULL,
    ADD COLUMN `simulationContractVersion` INTEGER NULL,
    ADD COLUMN `simulationDecisionAt` DATETIME(3) NULL,
    ADD COLUMN `simulationEligibleAt` DATETIME(3) NULL,
    ADD COLUMN `simulationEligibleSession` VARCHAR(10) NULL,
    ADD COLUMN `simulationEventAt` DATETIME(3) NULL,
    ADD COLUMN `simulationExpiresAt` DATETIME(3) NULL,
    ADD COLUMN `simulationLastEvaluatedAt` DATETIME(3) NULL,
    ADD COLUMN `simulationLimitPrice` DECIMAL(20, 6) NULL,
    ADD COLUMN `simulationModelVersion` VARCHAR(48) NULL,
    ADD COLUMN `simulationObservation` JSON NULL,
    ADD COLUMN `simulationObservationId` VARCHAR(191) NULL,
    ADD COLUMN `simulationObservedAt` DATETIME(3) NULL,
    ADD COLUMN `simulationOrderType` VARCHAR(16) NULL,
    ADD COLUMN `simulationPendingReason` VARCHAR(48) NULL,
    ADD COLUMN `simulationProcessedAt` DATETIME(3) NULL,
    ADD COLUMN `simulationStopPrice` DECIMAL(20, 6) NULL,
    ADD COLUMN `simulationTimeInForce` VARCHAR(16) NULL,
    ADD COLUMN `simulationTriggeredAt` DATETIME(3) NULL;

-- CreateIndex
CREATE INDEX `Execution_simulation_due_idx` ON `Execution`(`simulationContractVersion`, `status`, `simulationEligibleAt`);

