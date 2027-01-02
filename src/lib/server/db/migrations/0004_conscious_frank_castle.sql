CREATE TABLE `resume_shares` (
	`id` text PRIMARY KEY NOT NULL,
	`resume_id` text NOT NULL,
	`user_id` text NOT NULL,
	`token_hash` text NOT NULL,
	`label` text DEFAULT 'Public link' NOT NULL,
	`password_hash` text,
	`expires_at` text,
	`revoked_at` text,
	`view_count` integer DEFAULT 0 NOT NULL,
	`last_viewed_at` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`resume_id`) REFERENCES `resumes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_resume_shares_token_hash` ON `resume_shares` (`token_hash`);--> statement-breakpoint
CREATE INDEX `idx_resume_shares_resume` ON `resume_shares` (`resume_id`);--> statement-breakpoint
CREATE INDEX `idx_resume_shares_user_resume` ON `resume_shares` (`user_id`,`resume_id`);--> statement-breakpoint
CREATE TABLE `resume_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`resume_id` text NOT NULL,
	`user_id` text NOT NULL,
	`source` text NOT NULL,
	`label` text DEFAULT 'Snapshot' NOT NULL,
	`snapshot_json` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`resume_id`) REFERENCES `resumes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "chk_resume_versions_source" CHECK("resume_versions"."source" IN ('manual', 'restore', 'import'))
);
--> statement-breakpoint
CREATE INDEX `idx_resume_versions_resume_created` ON `resume_versions` (`resume_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_resume_versions_user_resume` ON `resume_versions` (`user_id`,`resume_id`);--> statement-breakpoint
CREATE TABLE `resumes` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`title` text DEFAULT 'Untitled resume' NOT NULL,
	`company` text DEFAULT '' NOT NULL,
	`tags` text DEFAULT '' NOT NULL,
	`content_json` text NOT NULL,
	`style_json` text NOT NULL,
	`content_hash` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "chk_resumes_version" CHECK("resumes"."version" >= 1)
);
--> statement-breakpoint
CREATE INDEX `idx_resumes_user_updated` ON `resumes` (`user_id`,`updated_at`);--> statement-breakpoint
CREATE INDEX `idx_resumes_user_company` ON `resumes` (`user_id`,`company`);