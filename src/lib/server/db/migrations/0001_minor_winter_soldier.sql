CREATE TABLE `prep_assignments` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`daily_plan_id` text NOT NULL,
	`plan_date` text NOT NULL,
	`slot` text NOT NULL,
	`prep_item_id` text NOT NULL,
	`task_id` text NOT NULL,
	`assigned_by` text DEFAULT 'system' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`daily_plan_id`) REFERENCES `daily_plans`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`prep_item_id`) REFERENCES `prep_items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "chk_prep_assignments_slot" CHECK("prep_assignments"."slot" IN ('behavioral', 'technical', 'english', 'coding'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_prep_assignments_plan_slot` ON `prep_assignments` (`user_id`,`daily_plan_id`,`slot`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_prep_assignments_date_slot` ON `prep_assignments` (`user_id`,`plan_date`,`slot`);--> statement-breakpoint
CREATE INDEX `idx_prep_assignments_task` ON `prep_assignments` (`user_id`,`task_id`);--> statement-breakpoint
CREATE INDEX `idx_prep_assignments_item` ON `prep_assignments` (`user_id`,`prep_item_id`);--> statement-breakpoint
CREATE TABLE `prep_attempts` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`prep_item_id` text NOT NULL,
	`prep_assignment_id` text,
	`content_version` integer NOT NULL,
	`practice_date` text NOT NULL,
	`response_text` text,
	`revealed_answer` integer DEFAULT false NOT NULL,
	`follow_up_notes` text,
	`result_status` text DEFAULT 'completed' NOT NULL,
	`confidence` integer NOT NULL,
	`review_due_date` text,
	`evidence_id` text,
	`evidence_note` text,
	`minutes_spent` integer,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`prep_item_id`) REFERENCES `prep_items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`prep_assignment_id`) REFERENCES `prep_assignments`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`evidence_id`) REFERENCES `career_evidence`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "chk_prep_attempts_conf" CHECK("prep_attempts"."confidence" >= 1 AND "prep_attempts"."confidence" <= 5),
	CONSTRAINT "chk_prep_attempts_result" CHECK("prep_attempts"."result_status" IN ('strong', 'needs_review', 'completed', 'passed', 'partial', 'skipped'))
);
--> statement-breakpoint
CREATE INDEX `idx_prep_attempts_user_item_time` ON `prep_attempts` (`user_id`,`prep_item_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_prep_attempts_user_date` ON `prep_attempts` (`user_id`,`practice_date`);--> statement-breakpoint
CREATE TABLE `prep_item_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`prep_item_id` text NOT NULL,
	`version_number` integer NOT NULL,
	`content_hash` text NOT NULL,
	`snapshot_json` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`prep_item_id`) REFERENCES `prep_items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_prep_item_versions_item_ver` ON `prep_item_versions` (`prep_item_id`,`version_number`);--> statement-breakpoint
CREATE INDEX `idx_prep_item_versions_user` ON `prep_item_versions` (`user_id`,`prep_item_id`);--> statement-breakpoint
CREATE TABLE `prep_items` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`stable_id` text NOT NULL,
	`day_number` integer NOT NULL,
	`theme` text NOT NULL,
	`category` text NOT NULL,
	`title` text NOT NULL,
	`prompt` text NOT NULL,
	`suggested_answer` text,
	`follow_up` text,
	`examples_text` text,
	`rule_text` text,
	`completion_guidance` text,
	`language` text,
	`estimated_minutes` integer DEFAULT 10 NOT NULL,
	`content_version` integer DEFAULT 1 NOT NULL,
	`content_hash` text NOT NULL,
	`is_archived` integer DEFAULT false NOT NULL,
	`archived_at` text,
	`needs_review` integer DEFAULT false NOT NULL,
	`review_due_date` text,
	`last_attempted_at` text,
	`last_confidence` integer,
	`last_result` text,
	`evidence_id` text,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`evidence_id`) REFERENCES `career_evidence`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "chk_prep_items_category" CHECK("prep_items"."category" IN ('behavioral', 'technical', 'english', 'coding')),
	CONSTRAINT "chk_prep_items_minutes" CHECK("prep_items"."estimated_minutes" >= 1 AND "prep_items"."estimated_minutes" <= 180),
	CONSTRAINT "chk_prep_items_last_conf" CHECK("prep_items"."last_confidence" IS NULL OR ("prep_items"."last_confidence" >= 1 AND "prep_items"."last_confidence" <= 5))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_prep_items_user_stable` ON `prep_items` (`user_id`,`stable_id`);--> statement-breakpoint
CREATE INDEX `idx_prep_items_user_cat_day` ON `prep_items` (`user_id`,`category`,`day_number`);--> statement-breakpoint
CREATE INDEX `idx_prep_items_user_review` ON `prep_items` (`user_id`,`needs_review`,`review_due_date`);