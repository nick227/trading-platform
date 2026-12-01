CREATE TABLE `CoreSecurity` (
  `symbol` VARCHAR(191) NOT NULL,
  `name` VARCHAR(191) NOT NULL,
  `kind` VARCHAR(16) NOT NULL,
  `priority` INTEGER NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`symbol`),
  INDEX `CoreSecurity_kind_priority_idx` (`kind`, `priority`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

INSERT INTO `CoreSecurity` (`symbol`, `name`, `kind`, `priority`, `createdAt`, `updatedAt`) VALUES
('SPY', 'SPDR S&P 500 ETF', 'etf', 1, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)),
('QQQ', 'Invesco QQQ Trust', 'etf', 2, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)),
('AAPL', 'Apple Inc.', 'stock', 3, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)),
('MSFT', 'Microsoft Corp.', 'stock', 4, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)),
('NVDA', 'NVIDIA Corp.', 'stock', 5, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)),
('AMZN', 'Amazon.com Inc.', 'stock', 6, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)),
('GOOGL', 'Alphabet Inc.', 'stock', 7, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)),
('JPM', 'JPMorgan Chase & Co.', 'stock', 8, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)),
('XOM', 'Exxon Mobil Corp.', 'stock', 9, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)),
('META', 'Meta Platforms', 'stock', 10, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3));
