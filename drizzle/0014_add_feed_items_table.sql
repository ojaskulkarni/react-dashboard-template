CREATE TABLE `feed_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`topic` text NOT NULL,
	`title` text NOT NULL,
	`url` text NOT NULL DEFAULT '',
	`source` text NOT NULL DEFAULT '',
	`published_label` text NOT NULL DEFAULT '',
	`fetched_at` integer NOT NULL
);
