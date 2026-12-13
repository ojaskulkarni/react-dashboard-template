ALTER TABLE `dashboard_state` ADD COLUMN `relationships` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `dashboard_state` ADD COLUMN `ownership_config` text DEFAULT '{}' NOT NULL;
--> statement-breakpoint
ALTER TABLE `dashboard_state` ADD COLUMN `saved_views` text DEFAULT '[]' NOT NULL;
