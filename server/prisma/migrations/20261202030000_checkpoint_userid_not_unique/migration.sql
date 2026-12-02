-- One checkpoint per portfolio connection, so a user may have several.
-- The non-unique BrokerSyncCheckpoint_userId_idx remains for lookups.
DROP INDEX `BrokerSyncCheckpoint_userId_key` ON `BrokerSyncCheckpoint`;
