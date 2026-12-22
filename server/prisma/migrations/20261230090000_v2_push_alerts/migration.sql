-- CreateTable
CREATE TABLE `PushSubscription` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `endpoint` VARCHAR(512) NOT NULL,
    `p256dh` VARCHAR(256) NOT NULL,
    `auth` VARCHAR(128) NOT NULL,
    `deviceLabel` VARCHAR(80) NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `revokedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `PushSubscription_endpoint_key`(`endpoint`),
    INDEX `PushSubscription_userId_active_idx`(`userId`, `active`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `AlertWebhook` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `provider` VARCHAR(191) NOT NULL,
    `label` VARCHAR(80) NOT NULL,
    `secretEncrypted` TEXT NOT NULL,
    `secretMask` VARCHAR(16) NOT NULL,
    `eventKinds` JSON NOT NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `consecutiveFailures` INTEGER NOT NULL DEFAULT 0,
    `lastError` VARCHAR(200) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `AlertWebhook_userId_active_idx`(`userId`, `active`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `AlertDelivery` (
    `id` VARCHAR(191) NOT NULL,
    `alertFireId` VARCHAR(191) NOT NULL,
    `channelKind` VARCHAR(191) NOT NULL,
    `channelId` VARCHAR(191) NOT NULL,
    `status` VARCHAR(191) NOT NULL,
    `httpStatus` INTEGER NULL,
    `errorMessage` VARCHAR(200) NULL,
    `attempts` INTEGER NOT NULL DEFAULT 1,
    `sentAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `AlertDelivery_alertFireId_idx`(`alertFireId`),
    INDEX `AlertDelivery_channelId_sentAt_idx`(`channelId`, `sentAt`),
    UNIQUE INDEX `AlertDelivery_alertFireId_channelKind_channelId_key`(`alertFireId`, `channelKind`, `channelId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

