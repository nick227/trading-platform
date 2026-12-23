-- CadenceDesk: IEX quote time next to bid/ask, so execution gates can require a fresh quote. Additive (one nullable column).

-- AlterTable
ALTER TABLE `MarketFeedState` ADD COLUMN `quoteObservedAt` DATETIME(3) NULL;
