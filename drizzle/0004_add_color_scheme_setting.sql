ALTER TABLE dashboard_state ADD COLUMN color_scheme TEXT NOT NULL DEFAULT 'indigo';
--> statement-breakpoint
ALTER TABLE custom_templates ADD COLUMN color_scheme TEXT NOT NULL DEFAULT 'indigo';
