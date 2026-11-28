ALTER TABLE `replays` ADD COLUMN `ticks_json` text;
--> statement-breakpoint
ALTER TABLE `replays` ADD COLUMN `tick_step` integer;
--> statement-breakpoint
ALTER TABLE `replays` ADD COLUMN `arena_w` integer;
--> statement-breakpoint
ALTER TABLE `replays` ADD COLUMN `arena_h` integer;
--> statement-breakpoint
ALTER TABLE `replays` ADD COLUMN `tps` integer;
--> statement-breakpoint
ALTER TABLE `replays` ADD COLUMN `my_id` integer;
