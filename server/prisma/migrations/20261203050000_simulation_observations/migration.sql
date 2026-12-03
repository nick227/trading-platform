-- CreateTable
CREATE TABLE `SimulationSymbol` (
    `symbol` VARCHAR(24) NOT NULL,

    PRIMARY KEY (`symbol`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `SimulationObservation` (
    `id` VARCHAR(80) NOT NULL,
    `symbol` VARCHAR(24) NOT NULL,
    `session` VARCHAR(10) NOT NULL,
    `modelVersion` VARCHAR(48) NOT NULL,
    `availableAt` DATETIME(3) NOT NULL,
    `evidence` JSON NOT NULL,

    INDEX `SimulationObservation_symbol_availableAt_idx`(`symbol`, `availableAt`),
    UNIQUE INDEX `SimulationObservation_symbol_session_modelVersion_key`(`symbol`, `session`, `modelVersion`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

