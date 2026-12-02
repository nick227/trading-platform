-- Additive only: the columns and indexes the v1.1 schema already reads.
-- Existing executions and checkpoints keep NULL here; nothing guesses their owner.
-- Dropping the old unique index on BrokerSyncCheckpoint.userId is a separate migration.
ALTER TABLE `Execution` ADD COLUMN `brokerConnectionId` VARCHAR(191) NULL;
CREATE INDEX `Execution_brokerConnectionId_idx` ON `Execution`(`brokerConnectionId`);

ALTER TABLE `BrokerSyncCheckpoint`
  ADD COLUMN `portfolioId` VARCHAR(191) NULL,
  ADD COLUMN `brokerConnectionId` VARCHAR(191) NULL;
CREATE UNIQUE INDEX `BrokerSyncCheckpoint_portfolio_connection`
  ON `BrokerSyncCheckpoint`(`portfolioId`, `brokerConnectionId`);
CREATE INDEX `BrokerSyncCheckpoint_brokerConnectionId_idx` ON `BrokerSyncCheckpoint`(`brokerConnectionId`);
