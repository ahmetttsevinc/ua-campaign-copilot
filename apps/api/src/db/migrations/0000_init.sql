CREATE TABLE `advertisers` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`vertical` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `agent_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`question` text NOT NULL,
	`status` text NOT NULL,
	`provider` text NOT NULL,
	`model` text NOT NULL,
	`prompt_version` text NOT NULL,
	`final_answer` text,
	`error` text,
	`total_input_tokens` integer DEFAULT 0 NOT NULL,
	`total_output_tokens` integer DEFAULT 0 NOT NULL,
	`total_cost_micros` integer DEFAULT 0 NOT NULL,
	`total_latency_ms` integer DEFAULT 0 NOT NULL,
	`retries` integer DEFAULT 0 NOT NULL,
	`repairs` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`completed_at` integer
);
--> statement-breakpoint
CREATE INDEX `agent_runs_created_at_idx` ON `agent_runs` (`created_at`);--> statement-breakpoint
CREATE TABLE `agent_steps` (
	`id` text PRIMARY KEY NOT NULL,
	`run_id` text NOT NULL,
	`step_number` integer NOT NULL,
	`type` text NOT NULL,
	`tool_name` text,
	`input` text,
	`output` text,
	`is_error` integer DEFAULT false NOT NULL,
	`input_tokens` integer DEFAULT 0 NOT NULL,
	`output_tokens` integer DEFAULT 0 NOT NULL,
	`cost_micros` integer DEFAULT 0 NOT NULL,
	`latency_ms` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `agent_runs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `agent_steps_run_step_uq` ON `agent_steps` (`run_id`,`step_number`);--> statement-breakpoint
CREATE TABLE `campaign_daily_metrics` (
	`campaign_id` text NOT NULL,
	`date` text NOT NULL,
	`spend_cents` integer NOT NULL,
	`clicks` integer NOT NULL,
	`installs` integer NOT NULL,
	`revenue_cents` integer NOT NULL,
	PRIMARY KEY(`campaign_id`, `date`),
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `campaign_daily_metrics_date_idx` ON `campaign_daily_metrics` (`date`);--> statement-breakpoint
CREATE TABLE `campaign_id_mappings` (
	`internal_campaign_id` text NOT NULL,
	`attribution_campaign_id` text NOT NULL,
	PRIMARY KEY(`internal_campaign_id`, `attribution_campaign_id`),
	FOREIGN KEY (`internal_campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `campaign_id_mappings_attribution_uq` ON `campaign_id_mappings` (`attribution_campaign_id`);--> statement-breakpoint
CREATE TABLE `campaigns` (
	`id` text PRIMARY KEY NOT NULL,
	`advertiser_id` text NOT NULL,
	`name` text NOT NULL,
	`country` text NOT NULL,
	`platform` text NOT NULL,
	`payout_model` text NOT NULL,
	`status` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`advertiser_id`) REFERENCES `advertisers`(`id`) ON UPDATE no action ON DELETE no action
);
