import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

// Singleton row (id = 1): the live dashboard — which template is active,
// the current panel layout (JSON), and the chosen density. This is what
// makes the dashboard persist between opens.
export const dashboardState = sqliteTable("dashboard_state", {
  id: integer("id").primaryKey(),
  activeTemplateKey: text("active_template_key").notNull(),
  activeTemplateName: text("active_template_name").notNull(),
  layoutJson: text("layout_json").notNull(),
  density: text("density", { enum: ["comfortable", "compact"] })
    .notNull()
    .default("comfortable"),
  panelCount: integer("panel_count").notNull().default(4),
  lastOpenedKey: text("last_opened_key").notNull().default(""),
  // Base URL of the user's own .NET service the dashboard's controller
  // layer is designed against (their GitHub repo, hosted on Azure).
  serviceBase: text("service_base").notNull().default("http://localhost:5000"),
  // The dashboard's chosen color scheme; saved with the layout and with
  // any template saved from it, and restored when that template loads.
  colorScheme: text("color_scheme").notNull().default("indigo"),
  // The page background, chosen in Settings independently of the accent
  // color scheme: "light" — a white / light background everywhere (page,
  // panels, window panels, forms); "dark" — the dark background; or
  // "system" — follow the device's light/dark setting. Saved with the
  // layout. Defaults to "light" so the light background is what shows
  // unless the user picks otherwise.
  background: text("background", { enum: ["light", "dark", "system"] })
    .notNull()
    .default("light"),
  // How the panels are arranged, chosen from the switch at the top of
  // the dashboard: "docked" (multi-column grid beside the data tree) or
  // "stacked" (one full-width column). Saved with the layout.
  layoutMode: text("layout_mode").notNull().default("docked"),
  // Where clicking an entity (a record in the data tree, a panel, Lookup,
  // Query, or Ask) lands, chosen in Settings: "layout" — the record's
  // layout page (its details and related records, with the edit form
  // closed until it is opened); or "form" — straight to the record's
  // edit form. Saved with the layout.
  entityClickTarget: text("entity_click_target", { enum: ["form", "layout"] })
    .notNull()
    .default("layout"),
  // Whether entity views open in panels (the panel framework). When
  // off, a view opens full-page like a browser window instead — the
  // panel layout keeps running in the background, untouched, and is
  // exactly as left when the user comes back to the dashboard.
  openViewsInPanels: integer("open_views_in_panels", { mode: "boolean" })
    .notNull()
    .default(true),
  // Whether the Data Tree panel is open on the dashboard. The tree is
  // closable like the other panels; closing it only hides it — its main
  // node stays on the dashboard and reopens it, and the dashboard works
  // fully with the tree closed. Saved with the layout.
  dataTreeOpen: integer("data_tree_open", { mode: "boolean" })
    .notNull()
    .default(true),
  // The data tree's full view state as JSON ({ maximized, openSections,
  // openMasters }), saved with the layout so a reopened tree comes back
  // exactly as it was — expanded nodes and maximized view included.
  dataTreeState: text("data_tree_state").notNull().default("{}"),
  // The panel currently maximized, if any ("" = none). Saved with the
  // layout like every other panel's state (position, size, open/closed
  // live in the layout JSON), so a maximized panel is still maximized
  // when the dashboard is opened again.
  maximizedPanelId: text("maximized_panel_id").notNull().default(""),
  // The one active panel: whichever panel was last active (brought
  // to the front / clicked) is recorded here, and on restore that
  // same panel is the active one again.
  activePanelId: text("active_panel_id").notNull().default(""),
  // The MDI workspace's state as JSON ({ screens, activeKey, arrangement,
  // zoom }): which screens (MVC controller views) are open as tabs inside
  // the layout, which is active, how the views are arranged (tabbed /
  // docked / stacked), and the workspace zoom. Saved with the layout so
  // the workspace reopens exactly as it was left.
  workspaceState: text("workspace_state").notNull().default("{}"),
  // User-defined entity groups as JSON ({ groups, assignments }): the
  // records (master, linked, transaction, activity) are related into
  // groups that the data tree and Lookup present; groups are created and
  // renamed and records assigned in Settings. Saved with the layout.
  entityGroups: text("entity_groups").notNull().default("{}"),
  // The layout filter: a text filter applied to the record lists in the
  // existing layout (panels and data tree) — the filter a screen usually
  // makes the user type, settable from the Ask/agentic layer as well as
  // cleared from the layout itself. Saved with the layout.
  layoutFilter: text("layout_filter").notNull().default(""),
  // Which deployment copy this is, from the same codebase: "demo" — the
  // public copy, no login, its API access restricted to the demo tables;
  // or "login" — the copy with a sign-in, whose controllers call the live
  // API for all tables. The sign-in for the login copy is configured per
  // copy (username + password set by the copy's owner in Settings); the
  // password is only ever checked server-side and never sent to the
  // client.
  deploymentMode: text("deployment_mode").notNull().default("demo"),
  loginUser: text("login_user").notNull().default(""),
  loginPass: text("login_pass").notNull().default(""),
  // Per-entity configurable form URL templates as JSON ({ master:
  // "/MasterRecords/Edit/{id}", ... }): the URL that opens the
  // entity's form from its MVC action, with {id} replaced by the
  // selected record's key. Defaults live in the contract
  // (SERVICE_MODEL.formUrl); only overrides are stored here.
  entityFormUrls: text("entity_form_urls").notNull().default("{}"),
  // The query configuration data — relationships, filters, and saved
  // views — stored with the dashboard state like the other settings,
  // so it travels with the copy and can be exported / imported between
  // users. `relationships` holds the entity relationship mappings
  // managed in Settings (JSON array); "" means "not configured yet",
  // in which case the contract's declared defaults apply.
  // `ownershipConfig` holds the per-entity filter configuration
  // (JSON object: entity kind → { field }) — the field each entity's
  // ownership (created-by) filter uses, "" for no filter.
  // `savedViews` holds the supervisor's saved views (JSON array):
  // named queries stored as configuration, opened as views when
  // needed and promotable to permanent panels.
  relationships: text("relationships").notNull().default(""),
  ownershipConfig: text("ownership_config").notNull().default("{}"),
  savedViews: text("saved_views").notNull().default("[]"),
  // The Ask prompt configuration (JSON AskPromptConfig): the
  // templates, included context, and rule settings for the prompts
  // Ask builds (web search, pasted-image questions, feed
  // distillation), edited in Settings → Ask prompt configuration
  // and applied by the server's prompt builder under
  // ASK_PROMPT_RULES. "" means "not configured" — the declared
  // defaults apply.
  askPromptConfig: text("ask_prompt_config").notNull().default(""),
  // The Dockview panel engine's serialized layout (JSON envelope,
  // versioned — see LAYOUT_PAYLOAD_VERSION in the library): the grid /
  // floating-group arrangement Dockview restores on load, stored
  // alongside the panel list (which stays the content source of
  // truth). "" means "no engine layout saved yet" — the client builds
  // one from the panels and the layout mode. Pre-Dockview copies have
  // no value here and migrate by building from their panels.
  dockviewLayout: text("dockview_layout").notNull().default(""),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// ------------------------------------------------------------ API records
// The data the panels are fed from, served by the actions API. Master
// records each own linked records; transactions are the subsidiary /
// ledger-style detail lines; activity entries fill the activity log.

export const masterRecords = sqliteTable("master_records", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  meta: text("meta").notNull().default(""),
  detail: text("detail").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const linkedRecords = sqliteTable("linked_records", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  masterId: integer("master_id").notNull(),
  label: text("label").notNull(),
  detail: text("detail").notNull().default(""),
});

export const transactions = sqliteTable("transactions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  masterId: integer("master_id"),
  dateLabel: text("date_label").notNull().default(""),
  label: text("label").notNull(),
  amount: text("amount").notNull().default(""),
  status: text("status").notNull().default(""),
  detail: text("detail").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const activityEntries = sqliteTable("activity_entries", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  timeLabel: text("time_label").notNull().default(""),
  text: text("text").notNull(),
  detail: text("detail").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Live-feed cache: real items fetched from the web for a feed
// panel's configured topic, keyed by topic, with the fetch time —
// the panel serves the cache and refreshes it when stale.
export const feedItems = sqliteTable("feed_items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  topic: text("topic").notNull(),
  title: text("title").notNull(),
  url: text("url").notNull().default(""),
  source: text("source").notNull().default(""),
  publishedLabel: text("published_label").notNull().default(""),
  fetchedAt: integer("fetched_at", { mode: "timestamp_ms" }).notNull(),
});

// Templates the user saved from their own customized layout.
export const customTemplates = sqliteTable("custom_templates", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  layoutJson: text("layout_json").notNull(),
  colorScheme: text("color_scheme").notNull().default("indigo"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});
