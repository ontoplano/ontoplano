CREATE TABLE `reminder_rules` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` text NOT NULL,
	`target_kind` text NOT NULL,
	`target_id` integer NOT NULL,
	`lead_minutes` integer NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "reminder_rules_lead_check" CHECK("reminder_rules"."lead_minutes" >= 0)
);
--> statement-breakpoint
CREATE INDEX `reminder_rules_user_idx` ON `reminder_rules` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `reminder_rules_unique` ON `reminder_rules` (`user_id`,`target_kind`,`target_id`,`lead_minutes`);