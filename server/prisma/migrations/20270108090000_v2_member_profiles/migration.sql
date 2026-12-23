-- CadenceDesk v2 Member Profiles: additive privacy settings, closed-only recaps, and discipline columns on JournalStats.

ALTER TABLE `JournalStats`
  ADD COLUMN `cleanDays` INT NOT NULL DEFAULT 0,
  ADD COLUMN `minorSlipDays` INT NOT NULL DEFAULT 0,
  ADD COLUMN `ruleBreakDays` INT NOT NULL DEFAULT 0,
  ADD COLUMN `processScorePct` DECIMAL(5, 2) NULL,
  ADD COLUMN `currentCleanStreak` INT NOT NULL DEFAULT 0,
  ADD COLUMN `longestCleanStreak` INT NOT NULL DEFAULT 0,
  ADD COLUMN `verifiedTrades` INT NOT NULL DEFAULT 0,
  ADD COLUMN `totalClosedTrades` INT NOT NULL DEFAULT 0;

CREATE TABLE `MemberProfilePrivacy` (
  `profileId` VARCHAR(191) NOT NULL,
  `showDollarPnl` BOOLEAN NOT NULL DEFAULT false,
  `showProcessScore` BOOLEAN NOT NULL DEFAULT false,
  `showRuleStreak` BOOLEAN NOT NULL DEFAULT false,
  `showRMultiples` BOOLEAN NOT NULL DEFAULT false,
  `showClosedRecaps` BOOLEAN NOT NULL DEFAULT false,
  `recapDelayMode` VARCHAR(16) NOT NULL DEFAULT 'next_session',
  `showBrokerVerified` BOOLEAN NOT NULL DEFAULT true,
  `updatedAt` DATETIME(3) NOT NULL,

  PRIMARY KEY (`profileId`),
  CONSTRAINT `MemberProfilePrivacy_profileId_fkey`
    FOREIGN KEY (`profileId`) REFERENCES `PublicProfile`(`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `PublishedTradeRecap` (
  `id` VARCHAR(191) NOT NULL,
  `profileId` VARCHAR(191) NOT NULL,
  `eventId` VARCHAR(191) NOT NULL,
  `session` VARCHAR(10) NOT NULL,
  `symbol` VARCHAR(16) NOT NULL,
  `setupId` VARCHAR(32) NULL,
  `exitKind` VARCHAR(16) NULL,
  `checkIn` VARCHAR(24) NULL,
  `processState` VARCHAR(24) NOT NULL,
  `rMultiple` DECIMAL(8, 3) NULL,
  `pnlCents` INT NULL,
  `tiltTaxCents` INT NULL,
  `fillSource` VARCHAR(16) NOT NULL,
  `verificationTier` VARCHAR(24) NOT NULL,
  `note` VARCHAR(280) NULL,
  `visibleAfter` DATETIME(3) NOT NULL,
  `publishedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

  UNIQUE INDEX `PublishedTradeRecap_profileId_eventId_key`(`profileId`, `eventId`),
  INDEX `PublishedTradeRecap_profileId_visibleAfter_session_idx`(`profileId`, `visibleAfter`, `session`),
  PRIMARY KEY (`id`),
  CONSTRAINT `PublishedTradeRecap_profileId_fkey`
    FOREIGN KEY (`profileId`) REFERENCES `PublicProfile`(`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
