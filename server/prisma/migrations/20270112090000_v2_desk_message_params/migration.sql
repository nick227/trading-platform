-- Partner event messages (S2): what to look up when rendering an event card from live state.
ALTER TABLE `DeskMessage` ADD COLUMN `params` JSON NULL;
