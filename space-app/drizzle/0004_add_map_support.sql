ALTER TABLE `session` ADD COLUMN `map_id` text;
--> statement-breakpoint
ALTER TABLE `replays` ADD COLUMN `map_id` text;
--> statement-breakpoint
ALTER TABLE `replays` ADD COLUMN `map_json` text;
