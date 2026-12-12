DROP TABLE IF EXISTS entry_details;
--> statement-breakpoint
DROP TABLE IF EXISTS entries;
--> statement-breakpoint
CREATE TABLE dashboard_state (
  id INTEGER PRIMARY KEY,
  active_template_key TEXT NOT NULL,
  active_template_name TEXT NOT NULL,
  layout_json TEXT NOT NULL,
  density TEXT NOT NULL DEFAULT 'comfortable',
  panel_count INTEGER NOT NULL DEFAULT 4,
  last_opened_key TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE master_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  meta TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE linked_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  master_id INTEGER NOT NULL,
  label TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT ''
);
--> statement-breakpoint
CREATE TABLE transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  master_id INTEGER,
  date_label TEXT NOT NULL DEFAULT '',
  label TEXT NOT NULL,
  amount TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE activity_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  time_label TEXT NOT NULL DEFAULT '',
  text TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE custom_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  layout_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
