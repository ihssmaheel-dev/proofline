CREATE TABLE `prep_categories` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`slug` text NOT NULL,
	`label` text NOT NULL,
	`default_minutes` integer DEFAULT 10 NOT NULL,
	`include_in_daily` integer DEFAULT true NOT NULL,
	`sort_order` integer DEFAULT 50 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "chk_prep_categories_minutes" CHECK("prep_categories"."default_minutes" >= 1 AND "prep_categories"."default_minutes" <= 180)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_prep_categories_user_slug` ON `prep_categories` (`user_id`,`slug`);--> statement-breakpoint
CREATE INDEX `idx_prep_categories_user_sort` ON `prep_categories` (`user_id`,`sort_order`,`label`);--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_prep_assignments` (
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
	CONSTRAINT "chk_prep_assignments_slot" CHECK(length("__new_prep_assignments"."slot") >= 2 AND length("__new_prep_assignments"."slot") <= 40)
);
--> statement-breakpoint
INSERT INTO `__new_prep_assignments`("id", "user_id", "daily_plan_id", "plan_date", "slot", "prep_item_id", "task_id", "assigned_by", "created_at", "updated_at") SELECT "id", "user_id", "daily_plan_id", "plan_date", "slot", "prep_item_id", "task_id", "assigned_by", "created_at", "updated_at" FROM `prep_assignments`;--> statement-breakpoint
DROP TABLE `prep_assignments`;--> statement-breakpoint
ALTER TABLE `__new_prep_assignments` RENAME TO `prep_assignments`;--> statement-breakpoint
CREATE UNIQUE INDEX `uq_prep_assignments_plan_slot` ON `prep_assignments` (`user_id`,`daily_plan_id`,`slot`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_prep_assignments_date_slot` ON `prep_assignments` (`user_id`,`plan_date`,`slot`);--> statement-breakpoint
CREATE INDEX `idx_prep_assignments_task` ON `prep_assignments` (`user_id`,`task_id`);--> statement-breakpoint
CREATE INDEX `idx_prep_assignments_item` ON `prep_assignments` (`user_id`,`prep_item_id`);--> statement-breakpoint
CREATE TABLE `__new_prep_items` (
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
	CONSTRAINT "chk_prep_items_category" CHECK(length("__new_prep_items"."category") >= 2 AND length("__new_prep_items"."category") <= 40),
	CONSTRAINT "chk_prep_items_minutes" CHECK("__new_prep_items"."estimated_minutes" >= 1 AND "__new_prep_items"."estimated_minutes" <= 180),
	CONSTRAINT "chk_prep_items_last_conf" CHECK("__new_prep_items"."last_confidence" IS NULL OR ("__new_prep_items"."last_confidence" >= 1 AND "__new_prep_items"."last_confidence" <= 5))
);
--> statement-breakpoint
INSERT INTO `__new_prep_items`("id", "user_id", "stable_id", "day_number", "theme", "category", "title", "prompt", "suggested_answer", "follow_up", "examples_text", "rule_text", "completion_guidance", "language", "estimated_minutes", "content_version", "content_hash", "is_archived", "archived_at", "needs_review", "review_due_date", "last_attempted_at", "last_confidence", "last_result", "evidence_id", "version", "created_at", "updated_at") SELECT "id", "user_id", "stable_id", "day_number", "theme", "category", "title", "prompt", "suggested_answer", "follow_up", "examples_text", "rule_text", "completion_guidance", "language", "estimated_minutes", "content_version", "content_hash", "is_archived", "archived_at", "needs_review", "review_due_date", "last_attempted_at", "last_confidence", "last_result", "evidence_id", "version", "created_at", "updated_at" FROM `prep_items`;--> statement-breakpoint
DROP TABLE `prep_items`;--> statement-breakpoint
ALTER TABLE `__new_prep_items` RENAME TO `prep_items`;--> statement-breakpoint
CREATE UNIQUE INDEX `uq_prep_items_user_stable` ON `prep_items` (`user_id`,`stable_id`);--> statement-breakpoint
CREATE INDEX `idx_prep_items_user_cat_day` ON `prep_items` (`user_id`,`category`,`day_number`);--> statement-breakpoint
CREATE INDEX `idx_prep_items_user_review` ON `prep_items` (`user_id`,`needs_review`,`review_due_date`);--> statement-breakpoint
PRAGMA foreign_keys=ON;