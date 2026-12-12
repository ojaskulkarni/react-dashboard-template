ALTER TABLE dashboard_state ADD COLUMN deployment_mode TEXT NOT NULL DEFAULT 'demo';
--> statement-breakpoint
ALTER TABLE dashboard_state ADD COLUMN login_user TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE dashboard_state ADD COLUMN login_pass TEXT NOT NULL DEFAULT '';
