-- Rename platform personalities in place. Profile ids, follows, and syncs stay on the same rows.
UPDATE `PublicProfile` SET `handle` = 'evelyn', `displayName` = 'Evelyn' WHERE `handle` = 'trend-hold';
UPDATE `PublicProfile` SET `handle` = 'marcus', `displayName` = 'Marcus' WHERE `handle` = 'buy-with-a-stop';
UPDATE `PublicProfile` SET `handle` = 'julian', `displayName` = 'Julian' WHERE `handle` = 'momentum-ai';
UPDATE `PublicProfile` SET `handle` = 'claire', `displayName` = 'Claire' WHERE `handle` = 'price-trigger';
UPDATE `PublicProfile` SET `handle` = 'adrian', `displayName` = 'Adrian' WHERE `handle` = 'rise-and-exit';
UPDATE `PublicProfile` SET `handle` = 'maya', `displayName` = 'Maya' WHERE `handle` = 'stock-trader-ai';
UPDATE `PublicProfile` SET `handle` = 'victor', `displayName` = 'Victor' WHERE `handle` = 'alpha-research-follower';
UPDATE `PublicProfile` SET `handle` = 'eleanor', `displayName` = 'Eleanor' WHERE `handle` = 'scheduled-buy';

ALTER TABLE `BuyList` ADD COLUMN `slug` VARCHAR(80) NULL;

UPDATE `BuyList`
SET `slug` = LOWER(TRIM(BOTH '-' FROM REGEXP_REPLACE(
  REGEXP_REPLACE(REPLACE(REPLACE(`name`, '''', ''), '’', ''), '[^A-Za-z0-9]+', '-'),
  '-+', '-'
)));

CREATE UNIQUE INDEX `BuyList_slug_key` ON `BuyList`(`slug`);
