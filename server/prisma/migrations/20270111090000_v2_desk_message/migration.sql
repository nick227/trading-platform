-- Partner panel system messages (welcome, getting-started checklist, canned answers). AiDeskTurn is unchanged.
CREATE TABLE `DeskMessage` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `kind` VARCHAR(16) NOT NULL DEFAULT 'system',
    `templateKey` VARCHAR(64) NOT NULL,
    `dedupeKey` VARCHAR(128) NOT NULL,
    `session` VARCHAR(10) NULL,
    `body` TEXT NOT NULL,
    `actions` JSON NOT NULL,
    `dismissedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `DeskMessage_userId_dedupeKey_key`(`userId`, `dedupeKey`),
    INDEX `DeskMessage_userId_session_idx`(`userId`, `session`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
