-- Opt-in paper broadcast. Off for every profile until its owner turns it on.
ALTER TABLE `PublicProfile`
  ADD COLUMN `broadcasting` BOOLEAN NOT NULL DEFAULT false;
