-- CadenceDesk shell: auth, invite, session and onboarding backend. Additive: no trading table is
-- altered or dropped. The one column change is User.role String -> ENUM with the same three values.

-- 1. User.role becomes ENUM('user','operator','admin'). Normalise first so a stray case/space can't fail
--    the MODIFY under strict mode; anything still outside the three values becomes 'user' (least privilege).
UPDATE `User` SET `role` = LOWER(TRIM(`role`));
UPDATE `User` SET `role` = 'user' WHERE `role` IS NULL OR `role` NOT IN ('user', 'operator', 'admin');

-- AlterTable
ALTER TABLE `BrokerConnection` ADD COLUMN `accessExpiresAt` DATETIME(3) NULL,
    ADD COLUMN `authMode` VARCHAR(16) NOT NULL DEFAULT 'api_key',
    ADD COLUMN `encryptedAccessToken` TEXT NULL,
    ADD COLUMN `encryptedRefreshToken` TEXT NULL,
    ADD COLUMN `refreshExpiresAt` DATETIME(3) NULL,
    ADD COLUMN `revokedAt` DATETIME(3) NULL,
    ADD COLUMN `scopes` VARCHAR(255) NULL;

-- AlterTable
ALTER TABLE `User` ADD COLUMN `deletedAt` DATETIME(3) NULL,
    ADD COLUMN `emailVerifiedAt` DATETIME(3) NULL,
    ADD COLUMN `inviteCodeId` VARCHAR(191) NULL,
    ADD COLUMN `marketDataAttestation` VARCHAR(20) NOT NULL DEFAULT 'none',
    ADD COLUMN `marketDataAttestedAt` DATETIME(3) NULL,
    ADD COLUMN `onboardingCompletedAt` DATETIME(3) NULL,
    ADD COLUMN `stripeCustomerId` VARCHAR(191) NULL,
    ADD COLUMN `twoFactorEnabled` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `twoFactorRecoveryHashes` JSON NULL,
    ADD COLUMN `twoFactorSecretEnc` TEXT NULL,
    MODIFY `role` ENUM('user', 'operator', 'admin') NOT NULL DEFAULT 'user';

-- CreateTable
CREATE TABLE `Session` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `userAgent` VARCHAR(255) NULL,
    `ipAddress` VARCHAR(64) NULL,
    `lastSeenAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `expiresAt` DATETIME(3) NOT NULL,
    `absoluteExpiresAt` DATETIME(3) NOT NULL,
    `revokedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `Session_userId_revokedAt_idx`(`userId`, `revokedAt`),
    INDEX `Session_expiresAt_idx`(`expiresAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `InviteCode` (
    `id` VARCHAR(191) NOT NULL,
    `code` VARCHAR(32) NOT NULL,
    `note` VARCHAR(120) NULL,
    `maxUses` INTEGER NOT NULL DEFAULT 1,
    `usesCount` INTEGER NOT NULL DEFAULT 0,
    `expiresAt` DATETIME(3) NULL,
    `revokedAt` DATETIME(3) NULL,
    `createdById` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `InviteCode_code_key`(`code`),
    INDEX `InviteCode_revokedAt_expiresAt_idx`(`revokedAt`, `expiresAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `EmailVerificationToken` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `purpose` VARCHAR(24) NOT NULL,
    `targetEmail` VARCHAR(191) NOT NULL,
    `tokenHash` VARCHAR(64) NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `usedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `EmailVerificationToken_tokenHash_key`(`tokenHash`),
    INDEX `EmailVerificationToken_userId_purpose_idx`(`userId`, `purpose`),
    INDEX `EmailVerificationToken_expiresAt_idx`(`expiresAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `WaitlistEntry` (
    `id` VARCHAR(191) NOT NULL,
    `email` VARCHAR(191) NOT NULL,
    `primaryBroker` VARCHAR(40) NULL,
    `topRuleHelp` VARCHAR(64) NULL,
    `typicalHours` VARCHAR(40) NULL,
    `status` VARCHAR(16) NOT NULL DEFAULT 'waiting',
    `inviteCodeId` VARCHAR(191) NULL,
    `invitedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `WaitlistEntry_email_key`(`email`),
    INDEX `WaitlistEntry_status_createdAt_idx`(`status`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE UNIQUE INDEX `User_stripeCustomerId_key` ON `User`(`stripeCustomerId`);

-- CreateIndex
CREATE INDEX `User_inviteCodeId_idx` ON `User`(`inviteCodeId`);

-- CreateIndex
CREATE INDEX `User_deletedAt_idx` ON `User`(`deletedAt`);

-- AddForeignKey
ALTER TABLE `User` ADD CONSTRAINT `User_inviteCodeId_fkey` FOREIGN KEY (`inviteCodeId`) REFERENCES `InviteCode`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Session` ADD CONSTRAINT `Session_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `EmailVerificationToken` ADD CONSTRAINT `EmailVerificationToken_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;


-- 2. Accounts that existed before the shell gates are already using the desk: mark them verified and
--    onboarded so the new /verify-email and /onboarding gates never lock them out.
UPDATE `User` SET `emailVerifiedAt` = `createdAt` WHERE `emailVerifiedAt` IS NULL;
UPDATE `User` SET `onboardingCompletedAt` = `createdAt` WHERE `onboardingCompletedAt` IS NULL;
