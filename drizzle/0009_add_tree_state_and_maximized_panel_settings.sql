ALTER TABLE dashboard_state ADD COLUMN data_tree_state TEXT NOT NULL DEFAULT '{}';
--> statement-breakpoint
ALTER TABLE dashboard_state ADD COLUMN maximized_panel_id TEXT NOT NULL DEFAULT '';
