CREATE TABLE `agency_references` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`region` text DEFAULT 'AE' NOT NULL,
	`website_url` text,
	`contact_email` text,
	`verification_status` text DEFAULT 'unverified_screenshot' NOT NULL,
	`source_note` text,
	`notes` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "chk_agency_verification_status" CHECK("agency_references"."verification_status" IN ('verified', 'unverified_screenshot', 'stale'))
);
--> statement-breakpoint
CREATE INDEX `idx_agency_references_user` ON `agency_references` (`user_id`,`region`);--> statement-breakpoint
CREATE TABLE `api_credentials` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`token_prefix` text NOT NULL,
	`token_hash` text NOT NULL,
	`scopes_json` text NOT NULL,
	`expires_at` text,
	`last_used_at` text,
	`revoked_at` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_api_credentials_hash` ON `api_credentials` (`token_hash`);--> statement-breakpoint
CREATE INDEX `idx_api_credentials_user` ON `api_credentials` (`user_id`,`revoked_at`);--> statement-breakpoint
CREATE TABLE `application_events` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`application_id` text NOT NULL,
	`event_type` text NOT NULL,
	`happened_at` text NOT NULL,
	`source_message_id` text,
	`source_type` text DEFAULT 'manual' NOT NULL,
	`actor` text DEFAULT 'owner' NOT NULL,
	`prior_status` text,
	`new_status` text,
	`metadata_json` text DEFAULT '{}' NOT NULL,
	`note` text,
	`idempotency_key` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_app_events_app_time` ON `application_events` (`user_id`,`application_id`,`happened_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_app_events_source_msg` ON `application_events` (`user_id`,`source_message_id`) WHERE "application_events"."source_message_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `uq_app_events_idempotency` ON `application_events` (`user_id`,`idempotency_key`) WHERE "application_events"."idempotency_key" IS NOT NULL;--> statement-breakpoint
CREATE TABLE `applications` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`job_id` text,
	`legacy_id` text,
	`attempt_number` integer DEFAULT 1 NOT NULL,
	`is_current_attempt` integer DEFAULT true NOT NULL,
	`attempt_reason` text,
	`company_name_snapshot` text NOT NULL,
	`role_title_snapshot` text NOT NULL,
	`country_snapshot` text,
	`location_snapshot` text,
	`work_mode` text DEFAULT 'unknown' NOT NULL,
	`job_type` text DEFAULT 'full_time' NOT NULL,
	`visa_sponsorship_text` text,
	`priority_tier` text DEFAULT 'medium' NOT NULL,
	`status` text DEFAULT 'applied' NOT NULL,
	`source_name` text DEFAULT 'direct' NOT NULL,
	`application_url` text,
	`applied_date` text,
	`apply_deadline` text,
	`first_response_at` text,
	`last_contact_at` text,
	`follow_up_override_date` text,
	`resume_version` text,
	`salary_expectation_min` integer,
	`salary_expectation_max` integer,
	`salary_expectation_currency` text,
	`salary_expectation_period` text,
	`recruiter_contact_name` text,
	`gmail_thread_id` text,
	`last_email_id` text,
	`sync_updated_at` text,
	`notes` text,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "chk_applications_status" CHECK("applications"."status" IN ('saved', 'applied', 'screening', 'assessment', 'interview', 'offer', 'accepted', 'rejected', 'withdrawn', 'closed')),
	CONSTRAINT "chk_applications_attempt_number" CHECK("applications"."attempt_number" >= 1)
);
--> statement-breakpoint
CREATE INDEX `idx_applications_user_status` ON `applications` (`user_id`,`status`);--> statement-breakpoint
CREATE INDEX `idx_applications_user_applied_date` ON `applications` (`user_id`,`applied_date`);--> statement-breakpoint
CREATE INDEX `idx_applications_user_job` ON `applications` (`user_id`,`job_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_applications_user_legacy_id` ON `applications` (`user_id`,`legacy_id`) WHERE "applications"."legacy_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `uq_applications_current_job` ON `applications` (`user_id`,`job_id`) WHERE "applications"."job_id" IS NOT NULL AND "applications"."is_current_attempt" = 1;--> statement-breakpoint
CREATE TABLE `audit_log` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`actor_type` text NOT NULL,
	`actor_id` text NOT NULL,
	`action` text NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` text NOT NULL,
	`request_id` text NOT NULL,
	`source_attribution` text,
	`changed_fields_json` text DEFAULT '[]' NOT NULL,
	`before_redacted_json` text,
	`after_redacted_json` text,
	`result` text DEFAULT 'ok' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "chk_audit_actor_type" CHECK("audit_log"."actor_type" IN ('owner', 'tris', 'cli', 'system')),
	CONSTRAINT "chk_audit_result" CHECK("audit_log"."result" IN ('ok', 'conflict', 'rejected', 'error'))
);
--> statement-breakpoint
CREATE INDEX `idx_audit_log_user_time` ON `audit_log` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_audit_log_entity` ON `audit_log` (`user_id`,`entity_type`,`entity_id`);--> statement-breakpoint
CREATE TABLE `career_evidence` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`category` text DEFAULT 'production' NOT NULL,
	`title` text NOT NULL,
	`organization_or_project` text NOT NULL,
	`summary` text NOT NULL,
	`impact_metrics` text,
	`tech_stack_json` text DEFAULT '[]' NOT NULL,
	`url` text,
	`proof_status` text DEFAULT 'verified' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "chk_career_evidence_cat" CHECK("career_evidence"."category" IN ('production', 'personal', 'certification', 'story'))
);
--> statement-breakpoint
CREATE INDEX `idx_career_evidence_user_cat` ON `career_evidence` (`user_id`,`category`);--> statement-breakpoint
CREATE TABLE `companies` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`normalized_name` text NOT NULL,
	`aliases_json` text DEFAULT '[]' NOT NULL,
	`country` text,
	`city` text,
	`industry` text,
	`careers_url` text,
	`website_url` text,
	`research_status` text DEFAULT 'discovered' NOT NULL,
	`interest_level` text DEFAULT 'medium' NOT NULL,
	`sponsor_track_record` text DEFAULT 'unknown' NOT NULL,
	`source` text DEFAULT 'manual' NOT NULL,
	`notes` text,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_companies_user_normalized` ON `companies` (`user_id`,`normalized_name`);--> statement-breakpoint
CREATE INDEX `idx_companies_user_status` ON `companies` (`user_id`,`research_status`);--> statement-breakpoint
CREATE TABLE `contact_interactions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`contact_id` text NOT NULL,
	`application_id` text,
	`job_id` text,
	`interaction_type` text DEFAULT 'draft_follow_up' NOT NULL,
	`channel` text DEFAULT 'email' NOT NULL,
	`happened_at` text NOT NULL,
	`subject_summary` text,
	`draft_text` text,
	`status` text DEFAULT 'draft' NOT NULL,
	`notes` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`contact_id`) REFERENCES `contacts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `idx_contact_interactions_contact` ON `contact_interactions` (`user_id`,`contact_id`,`happened_at`);--> statement-breakpoint
CREATE TABLE `contacts` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`company_id` text,
	`name` text NOT NULL,
	`role_title` text,
	`context_text` text,
	`public_work_email` text,
	`verified_profile_url` text,
	`linkedin_search_url` text,
	`source_url` text,
	`confidence` text DEFAULT 'unverified' NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`is_verified` integer DEFAULT false NOT NULL,
	`notes` text,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `idx_contacts_user_company` ON `contacts` (`user_id`,`company_id`);--> statement-breakpoint
CREATE INDEX `idx_contacts_user_name` ON `contacts` (`user_id`,`name`);--> statement-breakpoint
CREATE TABLE `daily_plans` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`plan_date` text NOT NULL,
	`objective` text NOT NULL,
	`task_ids_json` text DEFAULT '[]' NOT NULL,
	`rationale` text NOT NULL,
	`authored_by` text DEFAULT 'system' NOT NULL,
	`reflection_notes` text,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_daily_plans_user_date` ON `daily_plans` (`user_id`,`plan_date`);--> statement-breakpoint
CREATE TABLE `email_events` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`provider` text DEFAULT 'gmail' NOT NULL,
	`account_key` text DEFAULT 'primary' NOT NULL,
	`message_id` text NOT NULL,
	`thread_id` text,
	`happened_at` text NOT NULL,
	`sender_minimized` text NOT NULL,
	`subject_minimized` text NOT NULL,
	`classification` text NOT NULL,
	`source_url` text,
	`linked_application_id` text,
	`review_outcome` text DEFAULT 'review' NOT NULL,
	`raw_metadata_json` text DEFAULT '{}' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`linked_application_id`) REFERENCES `applications`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "chk_email_review_outcome" CHECK("email_events"."review_outcome" IN ('matched', 'review', 'ignored', 'linked'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_email_events_provider_msg` ON `email_events` (`user_id`,`provider`,`account_key`,`message_id`);--> statement-breakpoint
CREATE INDEX `idx_email_events_user_time` ON `email_events` (`user_id`,`happened_at`);--> statement-breakpoint
CREATE TABLE `idempotency_keys` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`route_key` text NOT NULL,
	`idempotency_key` text NOT NULL,
	`request_hash` text NOT NULL,
	`response_status` integer NOT NULL,
	`response_body_json` text NOT NULL,
	`expires_at` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_idempotency_user_route_key` ON `idempotency_keys` (`user_id`,`route_key`,`idempotency_key`);--> statement-breakpoint
CREATE TABLE `import_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`source_name` text NOT NULL,
	`source_format` text NOT NULL,
	`checksum` text NOT NULL,
	`status` text DEFAULT 'dry_run' NOT NULL,
	`dry_run_report_json` text DEFAULT '{}' NOT NULL,
	`backup_export_id` text,
	`total_rows` integer DEFAULT 0 NOT NULL,
	`created_count` integer DEFAULT 0 NOT NULL,
	`updated_count` integer DEFAULT 0 NOT NULL,
	`unchanged_count` integer DEFAULT 0 NOT NULL,
	`conflict_count` integer DEFAULT 0 NOT NULL,
	`error_count` integer DEFAULT 0 NOT NULL,
	`committed_at` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_import_runs_user` ON `import_runs` (`user_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `interviews` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`application_id` text NOT NULL,
	`round_label` text NOT NULL,
	`scheduled_at_utc` text NOT NULL,
	`end_at_utc` text,
	`original_timezone` text DEFAULT 'Asia/Kolkata' NOT NULL,
	`original_date_time_text` text,
	`format` text DEFAULT 'video' NOT NULL,
	`status` text DEFAULT 'scheduled' NOT NULL,
	`interviewer_name` text,
	`interviewer_role` text,
	`meeting_url` text,
	`prep_notes` text,
	`feedback_notes` text,
	`result_date` text,
	`next_step` text,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "chk_interviews_status" CHECK("interviews"."status" IN ('scheduled', 'completed', 'cancelled', 'rescheduled', 'no_show'))
);
--> statement-breakpoint
CREATE INDEX `idx_interviews_user_utc` ON `interviews` (`user_id`,`scheduled_at_utc`);--> statement-breakpoint
CREATE INDEX `idx_interviews_app` ON `interviews` (`user_id`,`application_id`);--> statement-breakpoint
CREATE TABLE `job_sources` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`job_id` text NOT NULL,
	`provider` text NOT NULL,
	`source_url` text NOT NULL,
	`canonical_url` text,
	`external_id` text,
	`evidence_snippet` text,
	`posted_at` text,
	`freshness_text` text,
	`researched_at` text,
	`last_verified_at` text,
	`verification_tier` text DEFAULT 'unverified' NOT NULL,
	`audit_outcome` text,
	`verification_limitation` text,
	`is_primary` integer DEFAULT false NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_job_sources_job` ON `job_sources` (`user_id`,`job_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_job_sources_provider_ext` ON `job_sources` (`user_id`,`provider`,`external_id`) WHERE "job_sources"."external_id" IS NOT NULL;--> statement-breakpoint
CREATE TABLE `jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`company_id` text NOT NULL,
	`legacy_id` text,
	`title` text NOT NULL,
	`normalized_title` text NOT NULL,
	`country` text NOT NULL,
	`city` text,
	`work_mode` text DEFAULT 'unknown' NOT NULL,
	`employment_type` text DEFAULT 'full_time' NOT NULL,
	`experience_min_years` integer,
	`experience_max_years` integer,
	`experience_text` text,
	`salary_min` integer,
	`salary_max` integer,
	`salary_currency` text,
	`salary_period` text,
	`salary_text` text,
	`official_url` text,
	`canonical_url` text,
	`external_requisition_id` text,
	`source_name` text DEFAULT 'manual' NOT NULL,
	`source_status` text DEFAULT 'active' NOT NULL,
	`opportunity_stage` text DEFAULT 'verify_first' NOT NULL,
	`archive_reason` text,
	`posted_at` text,
	`freshness_text` text,
	`checked_at` text,
	`closing_at` text,
	`visa_category` text DEFAULT 'unknown' NOT NULL,
	`visa_evidence` text,
	`visa_verified_at` text,
	`technical_fit_text` text,
	`why_it_fits` text,
	`gaps_to_confirm` text,
	`best_evidence_text` text,
	`priority_tier` text DEFAULT 'medium' NOT NULL,
	`priority_score` integer DEFAULT 0 NOT NULL,
	`prior_score` integer,
	`imported_score` integer,
	`recommendation` text DEFAULT 'verify_visa_first' NOT NULL,
	`verification_tier` text DEFAULT 'unverified' NOT NULL,
	`audit_outcome` text,
	`verification_limitation` text,
	`manual_notes` text,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "chk_jobs_score_bounds" CHECK("jobs"."priority_score" >= 0 AND "jobs"."priority_score" <= 100),
	CONSTRAINT "chk_jobs_stage" CHECK("jobs"."opportunity_stage" IN ('ready', 'verify_first', 'saved', 'applied', 'archived')),
	CONSTRAINT "chk_jobs_work_mode" CHECK("jobs"."work_mode" IN ('remote', 'hybrid', 'onsite', 'unknown')),
	CONSTRAINT "chk_jobs_visa_category" CHECK("jobs"."visa_category" IN ('explicit_role_sponsor', 'employer_possible', 'relocation_only', 'unknown', 'not_offered', 'not_needed')),
	CONSTRAINT "chk_jobs_recommendation" CHECK("jobs"."recommendation" IN ('apply_first', 'verify_visa_first', 'apply_next', 'stretch', 'recheck', 'applied_linked', 'archived'))
);
--> statement-breakpoint
CREATE INDEX `idx_jobs_user_stage` ON `jobs` (`user_id`,`opportunity_stage`);--> statement-breakpoint
CREATE INDEX `idx_jobs_user_country` ON `jobs` (`user_id`,`country`);--> statement-breakpoint
CREATE INDEX `idx_jobs_user_company` ON `jobs` (`user_id`,`company_id`);--> statement-breakpoint
CREATE INDEX `idx_jobs_user_norm_title` ON `jobs` (`user_id`,`normalized_title`);--> statement-breakpoint
CREATE INDEX `idx_jobs_user_req_id` ON `jobs` (`user_id`,`external_requisition_id`);--> statement-breakpoint
CREATE INDEX `idx_jobs_user_checked_at` ON `jobs` (`user_id`,`checked_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_jobs_user_legacy_id` ON `jobs` (`user_id`,`legacy_id`) WHERE "jobs"."legacy_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `uq_jobs_user_canonical_url` ON `jobs` (`user_id`,`canonical_url`) WHERE "jobs"."canonical_url" IS NOT NULL;--> statement-breakpoint
CREATE TABLE `match_assessments` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`job_id` text NOT NULL,
	`rubric_version` text DEFAULT 'v1.0' NOT NULL,
	`total_score` integer NOT NULL,
	`component_scores_json` text NOT NULL,
	`criteria_json` text NOT NULL,
	`reasons_json` text DEFAULT '[]' NOT NULL,
	`gaps_json` text DEFAULT '[]' NOT NULL,
	`evidence_json` text DEFAULT '[]' NOT NULL,
	`recommendation` text NOT NULL,
	`prior_score` integer,
	`imported_score` integer,
	`scored_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "chk_match_total_score" CHECK("match_assessments"."total_score" >= 0 AND "match_assessments"."total_score" <= 100)
);
--> statement-breakpoint
CREATE INDEX `idx_match_assessments_job_time` ON `match_assessments` (`user_id`,`job_id`,`scored_at`);--> statement-breakpoint
CREATE TABLE `oauth_states` (
	`state` text PRIMARY KEY NOT NULL,
	`code_verifier` text NOT NULL,
	`nonce` text NOT NULL,
	`provider` text NOT NULL,
	`redirect_to` text DEFAULT '/today' NOT NULL,
	`expires_at` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_oauth_states_expires` ON `oauth_states` (`expires_at`);--> statement-breakpoint
CREATE TABLE `offers` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`application_id` text NOT NULL,
	`offer_date` text NOT NULL,
	`decision_deadline` text,
	`currency` text NOT NULL,
	`annual_base` integer,
	`annual_bonus` integer,
	`other_cash` integer,
	`equity_text` text,
	`benefits_text` text,
	`relocation_support` text,
	`visa_support` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`notes` text,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "chk_offers_status" CHECK("offers"."status" IN ('pending', 'accepted', 'declined', 'expired', 'withdrawn'))
);
--> statement-breakpoint
CREATE INDEX `idx_offers_app` ON `offers` (`user_id`,`application_id`);--> statement-breakpoint
CREATE TABLE `preview_batches` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`kind` text DEFAULT 'jobs_upsert' NOT NULL,
	`checksum` text NOT NULL,
	`items_json` text NOT NULL,
	`preview_result_json` text NOT NULL,
	`expires_at` text NOT NULL,
	`committed_at` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_preview_batches_user` ON `preview_batches` (`user_id`,`expires_at`);--> statement-breakpoint
CREATE TABLE `rate_limit_buckets` (
	`key` text PRIMARY KEY NOT NULL,
	`count` integer DEFAULT 0 NOT NULL,
	`reset_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `research_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`source` text NOT NULL,
	`query_summary` text NOT NULL,
	`discovered_count` integer DEFAULT 0 NOT NULL,
	`verified_count` integer DEFAULT 0 NOT NULL,
	`archived_count` integer DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'completed' NOT NULL,
	`started_at` text NOT NULL,
	`finished_at` text,
	`notes` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_research_runs_user` ON `research_runs` (`user_id`,`started_at`);--> statement-breakpoint
CREATE TABLE `review_queue` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`item_type` text NOT NULL,
	`entity_id` text,
	`payload_json` text NOT NULL,
	`reason` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`resolution_note` text,
	`created_at` text NOT NULL,
	`resolved_at` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "chk_review_queue_status" CHECK("review_queue"."status" IN ('pending', 'resolved', 'dismissed'))
);
--> statement-breakpoint
CREATE INDEX `idx_review_queue_user_status` ON `review_queue` (`user_id`,`status`,`created_at`);--> statement-breakpoint
CREATE TABLE `search_strategy` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`key` text NOT NULL,
	`category` text NOT NULL,
	`title` text NOT NULL,
	`content` text NOT NULL,
	`priority_order` integer DEFAULT 1 NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_search_strategy_user_key` ON `search_strategy` (`user_id`,`key`);--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`token_hash` text NOT NULL,
	`auth_method` text DEFAULT 'local' NOT NULL,
	`expires_at` text NOT NULL,
	`user_agent` text,
	`ip_hash` text,
	`last_seen_at` text NOT NULL,
	`revoked_at` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_sessions_token_hash` ON `sessions` (`token_hash`);--> statement-breakpoint
CREATE INDEX `idx_sessions_user_expires` ON `sessions` (`user_id`,`expires_at`);--> statement-breakpoint
CREATE TABLE `source_record_mappings` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`import_run_id` text NOT NULL,
	`source_sheet` text NOT NULL,
	`legacy_id` text,
	`row_number` integer NOT NULL,
	`row_checksum` text NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` text NOT NULL,
	`raw_payload_json` text NOT NULL,
	`status` text DEFAULT 'mapped' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`import_run_id`) REFERENCES `import_runs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_source_mapping_legacy` ON `source_record_mappings` (`user_id`,`source_sheet`,`legacy_id`) WHERE "source_record_mappings"."legacy_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX `idx_source_mapping_run` ON `source_record_mappings` (`user_id`,`import_run_id`);--> statement-breakpoint
CREATE TABLE `sync_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`source` text NOT NULL,
	`status` text DEFAULT 'running' NOT NULL,
	`started_at` text NOT NULL,
	`finished_at` text,
	`records_read` integer DEFAULT 0 NOT NULL,
	`created_count` integer DEFAULT 0 NOT NULL,
	`updated_count` integer DEFAULT 0 NOT NULL,
	`skipped_count` integer DEFAULT 0 NOT NULL,
	`review_count` integer DEFAULT 0 NOT NULL,
	`error_count` integer DEFAULT 0 NOT NULL,
	`checkpoint_cursor` text,
	`summary_json` text DEFAULT '{}' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_sync_runs_user_time` ON `sync_runs` (`user_id`,`started_at`);--> statement-breakpoint
CREATE TABLE `tasks` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`title` text NOT NULL,
	`kind` text DEFAULT 'follow_up' NOT NULL,
	`linked_entity_type` text,
	`linked_entity_id` text,
	`due_date` text,
	`due_at_utc` text,
	`priority` integer DEFAULT 2 NOT NULL,
	`reason` text NOT NULL,
	`estimated_minutes` integer DEFAULT 15 NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`completed_at` text,
	`snoozed_until_date` text,
	`generated_by` text DEFAULT 'owner' NOT NULL,
	`source_evidence` text,
	`dedup_key` text,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "chk_tasks_status" CHECK("tasks"."status" IN ('open', 'done', 'snoozed', 'dismissed')),
	CONSTRAINT "chk_tasks_minutes" CHECK("tasks"."estimated_minutes" >= 1 AND "tasks"."estimated_minutes" <= 480)
);
--> statement-breakpoint
CREATE INDEX `idx_tasks_user_status_due` ON `tasks` (`user_id`,`status`,`due_date`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_tasks_user_dedup` ON `tasks` (`user_id`,`dedup_key`) WHERE "tasks"."dedup_key" IS NOT NULL;--> statement-breakpoint
CREATE TABLE `user_preferences` (
	`user_id` text PRIMARY KEY NOT NULL,
	`timezone` text DEFAULT 'Asia/Kolkata' NOT NULL,
	`weekly_target` integer DEFAULT 10 NOT NULL,
	`follow_up_days` integer DEFAULT 5 NOT NULL,
	`second_follow_up_days` integer DEFAULT 10 NOT NULL,
	`daily_action_minutes` integer DEFAULT 45 NOT NULL,
	`priority_regions_json` text DEFAULT '["AE","SG","EU","JP","SA","IN"]' NOT NULL,
	`preferred_work_modes_json` text DEFAULT '["remote","hybrid","onsite"]' NOT NULL,
	`theme` text DEFAULT 'system' NOT NULL,
	`density` text DEFAULT 'comfortable' NOT NULL,
	`default_resume_version` text DEFAULT 'v2026-fullstack-intl' NOT NULL,
	`source_policy_note` text DEFAULT 'Verify official careers links and role-level visa evidence before applying.' NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`name` text NOT NULL,
	`issuer` text DEFAULT 'local' NOT NULL,
	`subject` text NOT NULL,
	`role` text DEFAULT 'owner' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT "chk_users_role" CHECK("users"."role" = 'owner')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_users_email` ON `users` (`email`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_users_issuer_subject` ON `users` (`issuer`,`subject`);