-- Research evidence gateway: evidence class and source provenance on ledger evidence.
ALTER TABLE `ResearchLedgerEvidence` ADD COLUMN `evidenceClass` VARCHAR(24) NULL,
    ADD COLUMN `provenance` JSON NULL;
