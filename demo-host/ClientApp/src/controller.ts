// Controller layer for the dashboard.
//
// Views (App.tsx components) never call the API directly — everything goes
// through this controller. The backend pattern is Model-View-Controller in
// .NET Core: the user's own .NET service (their GitHub repository, hosted
// on Azure) sits as a proxy between the dashboard and the data, and the
// forms are generated and called through its MVC controller actions —
// opening a record's form, submitting/saving it, and add / modify / delete
// all go through the entity's controller actions (Index, Details, Create,
// Edit, Delete), not through ad-hoc calls from the views.
//
// The call chain is strict: the dashboard talks only to the MVC
// controllers; the controllers call the API; and nothing — not the
// dashboard, not this layer — connects directly to the database. The MVC
// layer is a proxy between the dashboard and the API/data.
//
// This layer mirrors that shape: one generic set of entity operations that
// works the same for every entity, plus the dashboard/template operations.
// SERVICE_MODEL records the MVC endpoint contract per entity. The
// configurable service base (Settings → .NET service) is stored with the
// dashboard; in this template build the same contract is served by the
// artifact's built-in backend so the dashboard runs standalone, and the
// operations below dispatch to it.

import { api } from "./api";
import type { DashboardData as DashboardDataShape } from "../../../library/src/types";

// The app's data type: the host payload (the library's DashboardData)
// plus the fields the current app reads directly that the demo host's
// stored state predates. The fetch transport (src/api.ts) supplies
// them on every getDashboard — the Ask prompt configuration from
// local storage (merged over the defaults), role templates, the
// active panel id, and the entity form URLs as empty defaults, and,
// since the Dockview engine round (0.7.0), the serialized panel
// arrangement from local storage (the host has no dockview_layout
// column to keep it in) — at 0.8.0 that string carries the v3
// envelope, form panels included — so they are always present by
// the time the app reads them.
export type DashboardData = DashboardDataShape & {
  askPromptConfig: AskPromptConfig;
  relationships: RelationshipMapping[];
  ownershipConfig: OwnershipConfig;
  savedViews: SavedView[];
  roleTemplates: { role: string; name: string; description: string; commonEntities: string[]; sampleNames: string[] }[];
  activePanelId: string;
  entityFormUrls: Record<string, EntityFormUrlConfig>;
  dockviewLayout: string;
};
export type Panel = DashboardData["panels"][number];
export type RecordKind = "master" | "linked" | "transaction" | "activity";

// ------------------------------------------------------- .NET service model

export interface DeclaredField {
  name: string;
  label: string;
  type: "text" | "number" | "date";
}


/** One named view of a SQL-configured entity: its own predefined
 * SELECT, or the entity's base `sql` when `sql` is omitted. */
export interface SqlEntityView {
  key: string;
  label: string;
  sql?: string;
}

/** A SQL-configured entity's JSON configuration (see EntityServiceModel.sqlQuery). */
export interface SqlEntityConfig {
  sql: string;
  views?: SqlEntityView[];
  printUrl?: string;
  /**
   * Graph mode's own query, when the config gives one: the generic
   * table endpoint is asked with purpose "graph" and then runs THIS
   * sql (and offers THESE views in the Graph mode's view selector)
   * instead of the base query. When `graph` is absent, Graph mode
   * falls back to the entity's base query (sql + views) — the config
   * only overrides where it has something different to say.
   */
  graph?: { sql: string; views?: SqlEntityView[] };
}

export interface EntityServiceModel {
  kind: RecordKind;
  label: string;
  /** The .NET Core MVC controller for this entity. */
  controller: string;
  /** The client app's table this entity reads and writes. */
  table: string;
  /**
   * The table's declared fields. Anything declared here — every table
   * in this model and every form in SCREEN_FORMS — is queryable
   * through the Query window and the API controller's Lookup,
   * including the created-date condition on `createdAt`.
   */
  fields: DeclaredField[];
  /** MVC action routes: form actions are GET (open the form) + POST (submit). */
  routes: { view: string; open: string; add: string; modify: string; remove: string };
  /**
   * The configurable URL template that opens this entity's form from
   * its MVC action. `{id}` (or `{key}`) in the template is replaced
   * with the selected record's key — e.g. the key from a master data
   * Lookup — and the resolved path is appended to the configured
   * service base. Per-copy overrides are configured in Settings →
   * Entity form URLs and stored with the layout.
   */
  /**
   * Table-only entity: no per-entity API controller serves its
   * queries. Lookup, the Query window/panel, and Graph read it
   * through the generic table endpoint (the queryEntityTable
   * action), which resolves the entity from this master list,
   * validates the requested field against `fields`, and queries
   * `table` server-side. The form link still resolves through
   * `formUrl` / the configured URL template — or through a view,
   * when the host has one for the entity.
   */
  tableOnly?: boolean;
  /**
   * Optional per-entity SQL, stored here in the master list of
   * entities. When set, the generic table endpoint runs THIS SQL
   * server-side for the entity instead of its default table query;
   * the named tokens :text and :limit in it are bound server-side
   * as parameters. The client never supplies SQL — it sends only
   * the entity kind, a declared field name, and query text.
   */
  /**
   * The entity's SQL configuration — a JSON-shaped object, separate
   * from the dashboard settings JSON: the dashboard settings (layout,
   * panels, colors, user settings) never contain SQL; at most a panel
   * remembers the KEY of the view the user picked. `sql` is the
   * predefined SELECT the generic table endpoint runs server-side
   * for this entity — joins and WHERE conditions are part of it, and
   * its columns are aliased to the declared field names (plus id /
   * title / sub). `views` declares named views over the entity: each
   * view is its own predefined SELECT (or reuses the base `sql`), the
   * endpoint validates a requested view key against this list, and
   * the dashboard shows a view selector automatically wherever the
   * entity's rows appear. `printUrl` is a print URL template: when
   * the config carries one, the Print button shows automatically on
   * the entity's records. The named tokens :text and :limit in any
   * of these statements are bound server-side as parameters — the
   * client sends only the entity, a declared field name, query text,
   * and a view key, never SQL. Today this config lives in the master
   * list (and in the generated contract JSON); later it can be read
   * from a table instead, behind the same server-side accessor.
   */
  sqlQuery?: SqlEntityConfig;
  formUrl: string;
  /**
   * Whether this entity is configured to show in the master data
   * view (the Data Tree's sections). Part of the entity's query
   * configuration: absent means show. An entity configured not to
   * show is still queryable — panels, the Query view, and Ask
   * (including Ask-only queries) all still reach it; only the
   * master data list leaves it out. Supervisor mode (the library
   * flag) shows every entity regardless, with its relations.
   */
  showInMasterView?: boolean;
  /**
   * The field this entity's ownership filter uses — the filter
   * that defaults a non-supervisor's query results to the data of
   * their own ownership. Absent: the default created-by field
   * (DASHBOARD_BEHAVIOR.ownership.defaultField). A field name:
   * that field instead. `null`: this entity has NO ownership
   * filter. The declaration is only the default — the saved
   * per-entity filter configuration (Settings → Relationships &
   * filters, stored with the dashboard state) overrides it, so
   * the filter is adjustable or removable per entity, never
   * locked to the declaration.
   */
  ownershipField?: string | null;
}

const mvcRoutes = (controller: string): EntityServiceModel["routes"] => ({
  view: `GET /${controller}/Index`,
  open: `GET /${controller}/Details/{id}`,
  add: `GET /${controller}/Create → POST /${controller}/Create`,
  modify: `GET /${controller}/Edit/{id} → POST /${controller}/Edit/{id}`,
  remove: `GET /${controller}/Delete/{id} → POST /${controller}/Delete/{id}`,
});

const createdField: DeclaredField = { name: "createdAt", label: "Created date", type: "date" };

/** The created-by field, declared on every entity: who created the
 * record. It is the field the ownership filter uses BY DEFAULT for
 * non-supervisor query results (see DASHBOARD_BEHAVIOR.ownership);
 * like every extended field, its value lives with the record (a
 * "Created by: <user>" line in the record's detail) until a host
 * gives the entity a real column for it. */
const createdByField: DeclaredField = { name: "createdBy", label: "Created by", type: "text" };

export const SERVICE_MODEL: EntityServiceModel[] = [
  {
    kind: "master",
    label: "Master records",
    controller: "MasterRecords",
    table: "master_records",
    fields: [
      { name: "name", label: "Name (business name)", type: "text" },
      { name: "meta", label: "Meta", type: "text" },
      { name: "detail", label: "Detail", type: "text" },
      // Extended profile fields — declared here so they are queryable
      // and appear on the master forms. Adding a field to a portal is
      // exactly this: one declaration line here, one on the form.
      { name: "category", label: "Category", type: "text" },
      { name: "status", label: "Status", type: "text" },
      { name: "priority", label: "Priority", type: "text" },
      { name: "email", label: "Email", type: "text" },
      { name: "phone", label: "Phone", type: "text" },
      { name: "website", label: "Website", type: "text" },
      { name: "startDate", label: "Start date", type: "date" },
      { name: "referenceCode", label: "Reference code", type: "text" },
      { name: "contactPerson", label: "Contact person", type: "text" },
      { name: "city", label: "City", type: "text" },
      { name: "state", label: "State / province", type: "text" },
      { name: "region", label: "Region", type: "text" },
      { name: "annualValue", label: "Annual value (USD)", type: "number" },
      { name: "reviewDate", label: "Next review date", type: "date" },
      createdByField,
      createdField,
    ],
    routes: mvcRoutes("MasterRecords"),
    formUrl: "/MasterRecords/Edit/{id}",
  },
  {
    kind: "linked",
    label: "Linked records",
    controller: "LinkedRecords",
    table: "linked_records",
    fields: [
      { name: "label", label: "Label", type: "text" },
      { name: "detail", label: "Detail", type: "text" },
      { name: "masterId", label: "Master record", type: "number" },
      { name: "linkType", label: "Link type", type: "text" },
      { name: "contactName", label: "Contact name", type: "text" },
      { name: "contactEmail", label: "Contact email", type: "text" },
      { name: "contactPhone", label: "Contact phone", type: "text" },
      createdByField,
    ],
    routes: mvcRoutes("LinkedRecords"),
    formUrl: "/LinkedRecords/Edit/{id}",
  },
  {
    kind: "transaction",
    label: "Transactions",
    controller: "Transactions",
    table: "transactions",
    fields: [
      { name: "label", label: "Label", type: "text" },
      { name: "dateLabel", label: "Date", type: "text" },
      { name: "amount", label: "Amount", type: "text" },
      { name: "status", label: "Status", type: "text" },
      { name: "detail", label: "Detail", type: "text" },
      { name: "category", label: "Category", type: "text" },
      { name: "paymentMethod", label: "Payment method", type: "text" },
      { name: "reference", label: "Reference", type: "text" },
      { name: "account", label: "Account", type: "text" },
      { name: "dueDate", label: "Due date", type: "date" },
      createdByField,
      createdField,
    ],
    routes: mvcRoutes("Transactions"),
    formUrl: "/Transactions/Edit/{id}",
  },
  {
    kind: "activity",
    label: "Activity entries",
    controller: "Activity",
    table: "activity_entries",
    fields: [
      { name: "text", label: "Text", type: "text" },
      { name: "timeLabel", label: "When", type: "text" },
      { name: "detail", label: "Detail", type: "text" },
      { name: "category", label: "Category", type: "text" },
      { name: "priority", label: "Priority", type: "text" },
      { name: "owner", label: "Owner", type: "text" },
      { name: "location", label: "Location", type: "text" },
      { name: "dueDate", label: "Follow-up date", type: "date" },
      createdByField,
      createdField,
    ],
    routes: mvcRoutes("Activity"),
    formUrl: "/Activity/Edit/{id}",
    tableOnly: true,
    showInMasterView: false,
    sqlQuery: {
      sql: "SELECT id AS id, text AS title, time_label AS sub, text AS \"text\", time_label AS \"timeLabel\", detail AS \"detail\", created_at AS \"createdAt\" FROM activity_entries WHERE (:text = '' OR text LIKE '%' || :text || '%' OR detail LIKE '%' || :text || '%') ORDER BY id LIMIT :limit",
      views: [
        { key: "all", label: "All entries" },
        { key: "orders", label: "Orders & shipments", sql: "SELECT id AS id, text AS title, time_label AS sub, text AS \"text\", time_label AS \"timeLabel\", detail AS \"detail\", created_at AS \"createdAt\" FROM activity_entries WHERE (text LIKE '%order%' OR text LIKE '%shipment%' OR text LIKE '%invoice%' OR detail LIKE '%order%') AND (:text = '' OR text LIKE '%' || :text || '%' OR detail LIKE '%' || :text || '%') ORDER BY id LIMIT :limit" },
      ],
      printUrl: "/Activity/Print/{id}",
      graph: {
        sql: "SELECT id AS id, text AS title, time_label AS sub, text AS \"text\", time_label AS \"timeLabel\", detail AS \"detail\", created_at AS \"createdAt\" FROM activity_entries WHERE (:text = '' OR text LIKE '%' || :text || '%' OR detail LIKE '%' || :text || '%') ORDER BY created_at DESC, id DESC LIMIT :limit",
        views: [
          { key: "all", label: "All entries, newest first" },
          { key: "orders", label: "Orders & shipments, newest first", sql: "SELECT id AS id, text AS title, time_label AS sub, text AS \"text\", time_label AS \"timeLabel\", detail AS \"detail\", created_at AS \"createdAt\" FROM activity_entries WHERE (text LIKE '%order%' OR text LIKE '%shipment%' OR text LIKE '%invoice%' OR detail LIKE '%order%') AND (:text = '' OR text LIKE '%' || :text || '%' OR detail LIKE '%' || :text || '%') ORDER BY created_at DESC, id DESC LIMIT :limit" },
        ],
      },
    },
  },
];

export const serviceModelFor = (kind: RecordKind) => SERVICE_MODEL.find((m) => m.kind === kind);

/** Per-entity form URL configuration: the URL template plus where the form opens. */
export interface EntityFormUrlConfig {
  url: string;
  open: "panel" | "window";
  /** Optional print URL template: when set, a Print button beside Open opens it (same {id} / {key} substitution). */
  printUrl?: string;
}

/** The form URL template in force for an entity: the Settings override when one is saved, else the contract's declared default. */
export const formUrlTemplateFor = (kind: RecordKind, overrides?: Record<string, EntityFormUrlConfig>): string =>
  overrides?.[kind]?.url?.trim() || serviceModelFor(kind)?.formUrl || "/{id}";

/** Where the entity's form opens: "panel" (the MVC panel, workable through Ask) or "window" (the URL in a new window). */
export const formOpenTargetFor = (kind: RecordKind, overrides?: Record<string, EntityFormUrlConfig>): "panel" | "window" =>
  overrides?.[kind]?.open ?? "panel";

/** Resolve a form URL template against the service base, replacing the {id} / {key} placeholder with the selected record's key. */
export const resolveFormUrl = (serviceBase: string, template: string, id: number): string =>
  `${serviceBase.replace(/\/$/, "")}${template.replaceAll("{id}", String(id)).replaceAll("{key}", String(id))}`;

// ------------------------------------------------------- agentic interface
// The same MVC controller methods, exposed for agent use: the Ask panel
// (and any agent driving this dashboard) queries and acts only through
// these methods — never around them. Each entry names the method, the
// MVC route behind it, and what it does.

export interface AgentMethod {
  method: string;
  route: string;
  description: string;
}

/**
 * Panel modes — how an entity-bound panel presents its entity. The
 * list is the extension point: a new mode is one entry here, one
 * member on the panel schema's mode enum, and one renderer in the
 * panel. "view" loads the MVC view from the controller's action;
 * "lookup" loads a Lookup built from the entity's declared fields;
 * "graph" shows grouped statistics computed from the entity's fields.
 */
export const PANEL_MODES: { mode: "view" | "lookup" | "graph" | "search"; label: string; description: string }[] = [
  { mode: "view", label: "View", description: "The controller action's view." },
  { mode: "lookup", label: "Lookup", description: "Master data Lookup — toggle between entities, pick a field, open a record." },
  { mode: "graph", label: "Graph", description: "Counts by field, as a chart." },
  { mode: "search", label: "Search", description: "Search the entity's fields and open a match." },
];

/**
 * Internal behavior rules — how the dashboard itself behaves, as
 * opposed to what the user configures. These rules live HERE, in the
 * library's own internal config: they are NOT Settings, they are NOT
 * part of the dashboard settings JSON, and no Settings screen exposes
 * them. A host never asks its users about them; changing one is a
 * deliberate code change in the library, made by the maintainer (or
 * by the integrating agent following INTEGRATION.md), never a
 * settings toggle. User-facing choices (layout mode, colors,
 * density, which panels are open, the selected SQL view's KEY) stay
 * in the dashboard settings, exactly as before.
 */
export const DASHBOARD_BEHAVIOR = {
  panelEngine: {
    /**
     * The panel engine (library 0.7.0): Dockview, behind the
     * library's own facade (see the panel-engine section at the end
     * of this file). Internal config like every behavior rule here —
     * NOT a setting, never in the dashboard settings JSON. The
     * engine name and its EXACT pinned version; the renderer the
     * integration must configure ("always": hidden panels never
     * unmount, so form state is never lost on a switch); and the
     * layout payload version the saved layouts carry.
     */
    name: "dockview",
    package: "dockview-react",
    version: "7.0.4",
    renderer: "always",
    layoutPayloadVersion: 3,
  },
  overlap: {
    /** Where the first not-yet-placed panel lands on the Overlap
     * desktop, and how far each following unplaced panel cascades. */
    originPx: 24,
    cascadeStepPx: 36,
    /** Default size of a panel that has never been placed. */
    defaultPanelWidthPx: 560,
    defaultPanelHeightPx: 360,
    /**
     * Maximize is a separate overlay state: maximizing a panel or a
     * window NEVER writes its saved geometry, so Restore always
     * returns it to the exact overlap position and size it had —
     * the toggle the user asked for, guaranteed by construction.
     */
    restoreReturnsToSavedGeometry: true,
    /** Dragging moves a panel/window by its title bar/chip only;
     * clicking anywhere on it brings it to the front (z = top + 1). */
    dragByTitleOnly: true,
    bringToFrontOnPointerDown: true,
  },
  panels: {
    /** A closed panel keeps its place in the layout (visible: false)
     * and reopens from the View menu, Settings, or the desktop's
     * hidden-panel chips — closing never deletes. */
    closeHidesNeverDeletes: true,
    /** Closing a master record's window also closes the windows
     * opened from its linked records. */
    closeMasterCascadesToLinked: true,
  },
  ui: {
    /**
     * The usability rules (library 0.6.0) — behavior, not settings:
     * - Every panel header carries a Back link: it returns the panel
     *   to the view it showed before the last mode/query change, and
     *   never leaves the panel (the panel-level twin of the window
     *   history rule in the controller helpers: navigateView /
     *   backInPanel).
     * - Internal annotations never render: template state ("ACTIVE
     *   TEMPLATE"), span/height captions ("wide", "standard",
     *   "tall"), and mode captions are metadata that drives layout
     *   silently — they are not captions on the dashboard or panels.
     * - Bring-to-front applies at EVERY nesting level: clicking a
     *   panel raises the panel, clicking a window raises the window,
     *   and clicking a view inside a window makes that view the
     *   window's active view.
     * - The query builder is a large editing surface, reachable from
     *   every row/chart panel, and it surfaces relationship pull-ins
     *   in the builder itself — a relationship is configured where
     *   the query is built, not only in Settings.
     * - Maximizing the query builder HIDES every other panel (it
     *   does not merely cover them); restoring it returns every
     *   panel exactly as it was — positions, sizes, and open state
     *   are never written by the maximize/restore pair.
     */
    panelHeaderBackLink: true,
    internalCaptionsRender: false,
    /** A record ALWAYS opens as a top-level panel/window on the
     * desktop — never nested inside the panel or window it was
     * clicked from (no panel-in-panel). Every open path (tree,
     * list, linked record, search result, a panel hosted inside a
     * window) routes to the one top-level record window; in-window
     * navigation (navigateView) is for views the window itself owns,
     * never for a record clicked inside a hosted panel. */
    recordsOpenTopLevel: true,
    /** One record, one panel: opening a record that is already
     * open anywhere (tree, list, search, Ask, the tree's open-forms
     * list) brings the existing panel/window forward with fresh
     * data — a duplicate is never opened. */
    reuseOpenRecordPanel: true,
    /** Forms are Dockview panels too (0.8.0): the workspace
     * windows were retired onto the same engine — one form, one
     * panel, one title bar (the engine's tab + header-action row);
     * the per-view second bar never renders. Opening a form that
     * is already open focuses its panel from every path. */
    formsOnDockview: true,
    singleTitleBarPerForm: true,
    bringToFrontAtEveryLevel: true,
    queryBuilderShowsRelationships: true,
    queryBuilderMaximizeHidesOthers: true,
  },
  supervisor: {
    /**
     * Supervisor mode — the supervisor ROLE, supplied by this
     * library's config (never by a user setting): OFF by default.
     * A supervisor turns it on by setting `enabled: true` here
     * (the flag named by `flag`). While ON:
     *  - Ask may UPDATE through its commands (create / edit /
     *    delete records, fill and save forms). While OFF, Ask is
     *    query-only: it answers the specified queries and refuses
     *    every update command. (A normal user is read-only on the
     *    queries they are allowed — which they can still chart.)
     *  - The master data view shows EVERY entity, with its
     *    relations — while OFF it shows only the entities whose
     *    query configuration says to show (showInMasterView).
     *  - Panels show the underlying table and fields behind
     *    their view, so a supervisor can see what metadata a
     *    panel is presenting.
     * The update capability keys strictly off this role flag
     * being passed from the library; it is deliberately not a
     * per-user or per-session switch.
     */
    enabled: false,
    flag: "supervisorMode",
    /**
     * Whether the menu's supervisor item is an interactive
     * toggle. TRUE only in this demo copy, for testing both
     * roles. A deployed host leaves it FALSE: the menu item then
     * renders as a read-only status line showing the supervisor
     * status that arrived with the host's sign-in claims, and no
     * user can flip it. Internal behavior config — not a user
     * setting.
     */
    demoToggle: true,
    /**
     * Roles (from the host's user → role table) whose callers the
     * HOST passes as supervisors (CallerContext.supervisor) when it
     * applies its own rule — the demo host passes supervisor=true
     * for these roles or when `enabled` is set. The library itself
     * never decides: every method that gates on the supervisor
     * role receives the flag in its caller context, supplied by
     * the host MVC app (see CallerContext in the contract).
     */
    roles: ["Admin"],
  },
  startup: {
    /**
     * The DEFAULT STARTUP layout (0.8.5): what a FRESH dashboard —
     * one with no saved layout state yet — opens with when the
     * library is integrated: Docked mode with four chart panels,
     * all visible at once. This is integrator configuration, not
     * a user setting: a host changes the base default and/or
     * adds per-role overrides here (or passes its own config to
     * `defaultStartupFor` / `resolveStartupLayout`), and the
     * caller's role — from the CallerContext the host passes,
     * the same mechanism as the supervisor flag — picks the
     * override: an exact role match wins; a supervisor caller
     * with no role match uses the "supervisor" entry; any other
     * role (including an unknown one) falls back to the base
     * default. The default applies ONLY when there is no saved
     * layout: a saved layout always wins, and once the user
     * changes anything the saved state governs, exactly like
     * every other layout persistence rule.
     */
    layoutMode: "docked",
    panels: [
      { type: "chart", entity: "master", title: "Master records — trend", accent: "teal" },
      { type: "chart", entity: "transaction", title: "Transactions — trend", accent: "indigo" },
      { type: "chart", entity: "linked", title: "Linked records — trend", accent: "amber" },
      { type: "chart", entity: "activity", title: "Activity — trend", accent: "rose" },
    ],
    byRole: {
      supervisor: {
        panels: [
          { type: "chart", entity: "master", title: "Master records — trend", accent: "teal" },
          { type: "chart", entity: "transaction", title: "Transactions — trend", accent: "indigo" },
          { type: "chart", entity: "linked", title: "Linked records — trend", accent: "amber" },
          { type: "chart", entity: "activity", title: "Activity — trend", accent: "rose" },
        ],
      },
      Viewer: {
        panels: [
          { type: "chart", entity: "master", title: "Master records — trend", accent: "teal" },
          { type: "chart", entity: "activity", title: "Activity — trend", accent: "rose" },
        ],
      },
    },
  },
  ownership: {
    /**
     * The ownership default for query results: a non-supervisor
     * caller (CallerContext.supervisor = false) sees only the
     * records whose ownership field names them — usually the
     * created-by field, hence `defaultField: "createdBy"`. The
     * filter is a DEFAULT, not a lock: per entity it is
     * configurable in Settings → Relationships & filters (a
     * different declared field, or no filter at all), stored in
     * the dashboard's configuration data, and an entity's contract
     * declaration can set its own default the same way. Records
     * whose ownership field records no creator yet stay visible
     * to everyone — the filter restricts records that HAVE an
     * owner, it does not hide unassigned ones. Supervisors are
     * never filtered. And per panel, ANY caller can toggle the
     * user-scope dropdown away from the default — to another
     * user or to all users (see `scopedCaller`); the default is
     * where a panel starts, not a lock on where it can go.
     */
    defaultField: "createdBy",
  },
} as const;

export type DashboardBehavior = typeof DASHBOARD_BEHAVIOR;
/** Whether the library's supervisor role is on (see
 * DASHBOARD_BEHAVIOR.supervisor). One flag, three effects: Ask
 * updates, the all-entities master view, and panel provenance. */
export function supervisorModeEnabled(): boolean {
  const override = demoSupervisorOverride();
  return override ?? DASHBOARD_BEHAVIOR.supervisor.enabled;
}

// ------------------------------------------------------------
// The DEMO supervisor toggle (testing only).
//
// The demo copy carries a View-menu toggle that switches
// supervisor mode on/off so both roles can be tested in the
// demo: supervisor-only surfaces (Save view, the all-entities
// tree, panel provenance, Ask updates) appear and disappear with
// it. The choice is kept in this browser's local storage, for
// this demo copy only. THIS IS NOT the production mechanism: in
// a real host the supervisor flag arrives with the signed-in
// user's claims (CallerContext.supervisor, passed by the host's
// sign-in) and no menu can switch it — see INTEGRATION.md.

const DEMO_SUPERVISOR_KEY = "rdt-demo-supervisor";
let demoSupervisorCache: boolean | null | undefined;

/** Whether the menu's supervisor item may be flipped by the
 * user: the library's internal behavior config decides — the
 * demo enables it for testing; deployed hosts leave it off and
 * the item is a read-only status line there. */
export function demoSupervisorToggleEnabled(): boolean {
  return DASHBOARD_BEHAVIOR.supervisor.demoToggle;
}

/** The demo toggle's current choice: true / false once the user
 * has used the toggle, null while it has never been touched. */
export function demoSupervisorOverride(): boolean | null {
  if (demoSupervisorCache !== undefined) return demoSupervisorCache;
  try {
    const raw = globalThis.localStorage?.getItem(DEMO_SUPERVISOR_KEY);
    demoSupervisorCache = raw === "on" ? true : raw === "off" ? false : null;
  } catch {
    demoSupervisorCache = null;
  }
  return demoSupervisorCache;
}

/** Set (or clear, with null) the demo supervisor toggle choice. */
export function setDemoSupervisorOverride(value: boolean | null): void {
  demoSupervisorCache = value;
  try {
    if (value == null) globalThis.localStorage?.removeItem(DEMO_SUPERVISOR_KEY);
    else globalThis.localStorage?.setItem(DEMO_SUPERVISOR_KEY, value ? "on" : "off");
  } catch {
    // storage unavailable — the in-memory choice still applies
    // for this session.
  }
}

/** Whether an entity shows in the master data view: supervisor
 * mode shows every entity (with its relations); otherwise only
 * the entities whose query configuration says to show
 * (`showInMasterView` on the entity — absent means show). An
 * entity hidden here is still fully queryable — through panels,
 * the Query view, and Ask (including the Ask-only queries). */
export function entityShowsInMasterView(kind: RecordKind): boolean {
  if (supervisorModeEnabled()) return true;
  return SERVICE_MODEL.find((m) => m.kind === kind)?.showInMasterView !== false;
}


/** A declared relationship between two tables in the contract. In
 * entity-based panel modes (Lookup / Graph) a panel for an entity
 * with relationships can open the related entity's panel directly;
 * View mode never does — it shows only what the view provides. */
export interface ContractRelationship {
  from: RecordKind;
  to: RecordKind;
  via: string;
  description: string;
}

export const RELATIONSHIPS: ContractRelationship[] = [
  { from: "master", to: "linked", via: "masterId", description: "A master record owns its linked records." },
  { from: "master", to: "transaction", via: "masterId", description: "Transactions may belong to a master record (nullable — unassigned transactions exist)." },
];

// ------------------------------------------------------- caller context
// The caller context: WHO is calling, passed INTO the library's
// methods — never determined by the library itself. The host MVC
// app supplies all three values from its own sign-in and claims:
// the logged-in user, their role, and the supervisor flag (the
// additional flag that, with the role, marks a supervisor caller).
// The query methods (Lookup and its variants, the table-row
// filters), the saved-view methods, and the export/import helpers
// all take a CallerContext, and the supervisor-gated behavior keys
// strictly off `caller.supervisor` as passed. In this demo build
// the app itself plays the host: `callerContextOf` derives the
// context from the dashboard's sign-in setting and user → role
// table, passing supervisor=true when the library's supervisor
// flag is set or the caller's role is one of the configured
// supervisor roles (DASHBOARD_BEHAVIOR.supervisor).

export interface CallerContext {
  /** The logged-in user, as the host supplies it. */
  user: string;
  /** The caller's role, as the host supplies it. */
  role: string;
  /** The supervisor flag, as the host supplies it. */
  supervisor: boolean;
}

/** The demo host's derivation of the caller context from the
 * loaded dashboard: the signed-in user (the copy's login user, or
 * the user → role table's first user), their role from that
 * table, and the supervisor flag (the library flag, or a
 * supervisor role). A real host passes its own claims instead —
 * the library methods only ever read the context they are given. */
export function callerContextOf(data: DashboardData): CallerContext {
  const users = data.entityGroups?.users ?? [];
  const user = data.loginUser || users[0]?.username || "owner";
  const role = users.find((u) => u.username === user)?.role ?? users[0]?.role ?? "Admin";
  // Demo copy only: the View-menu testing toggle, when the user
  // has set it, decides the demo caller's supervisor flag so both
  // roles can be tried. A login copy (and any real host) ignores
  // it — there the flag comes from the sign-in's claims.
  const override = data.deploymentMode === "demo" ? demoSupervisorOverride() : null;
  const supervisor = override ?? (supervisorModeEnabled() || (DASHBOARD_BEHAVIOR.supervisor.roles as readonly string[]).includes(role));
  return { user, role, supervisor };
}

// ------------------------------------------------- ownership (created-by)
// The ownership default: for a non-supervisor caller, query
// results default to the data of their own ownership — the
// records whose ownership field (usually the created-by field)
// names the caller. Supervisors are never filtered. The field is
// configurable per entity, in this order: the saved filter
// configuration (Settings → Relationships & filters) wins; then
// the entity's contract declaration; then the behavior default.
// A resolved field of "" / null means the entity has no ownership
// filter.

/** The per-entity filter configuration, as stored with the
 * dashboard state: entity kind → the field its ownership filter
 * uses ("" = no filter for that entity). */
export type OwnershipConfig = Record<string, { field: string }>;

/** Resolve the ownership field for an entity: saved config →
 * contract declaration → behavior default; null = no filter. */
export function ownershipFieldFor(kind: RecordKind, config?: OwnershipConfig | null): string | null {
  const saved = config?.[kind];
  if (saved) return saved.field.trim() ? saved.field.trim() : null;
  const model = SERVICE_MODEL.find((m) => m.kind === kind);
  if (model && "ownershipField" in model) {
    if (model.ownershipField === null) return null;
    if (typeof model.ownershipField === "string" && model.ownershipField.trim()) return model.ownershipField.trim();
  }
  const def = DASHBOARD_BEHAVIOR.ownership.defaultField;
  return model?.fields.some((f) => f.name === def) ? def : null;
}

/** The label of an entity's field (for display and for reading the
 * "Label: value" lines extended values live in). */
export function fieldLabelFor(kind: RecordKind, field: string): string {
  return SERVICE_MODEL.find((m) => m.kind === kind)?.fields.find((f) => f.name === field)?.label ?? field;
}

/** A record's value for a declared field: the record's own column
 * when it has one, else the "Label: value" line folded into its
 * detail — the same rule the field Lookup uses. */
export function declaredFieldValue(kind: RecordKind, core: Record<string, string>, detail: string, field: string): string {
  if (core[field] !== undefined) return core[field];
  const label = fieldLabelFor(kind, field);
  for (const line of (detail ?? "").split("\n")) if (label && line.startsWith(`${label}: `)) return line.slice(label.length + 2);
  return "";
}

/** Whether one record (identified by its ownership-field value)
 * passes the caller's ownership filter: supervisors pass
 * everything; a record with no creator recorded passes (the
 * filter restricts owned records, it does not hide unassigned
 * ones); otherwise the value must name the caller. */
export function ownershipPasses(ownerValue: string, caller: CallerContext): boolean {
  if (caller.supervisor) return true;
  const v = ownerValue.trim().toLowerCase();
  if (!v) return true;
  return v === caller.user.trim().toLowerCase();
}

/** Filter table/panel rows ({ values }) by the ownership rule for
 * an entity. Pure: the caller context and the saved filter
 * configuration are inputs, exactly as the host passes them. */
export function filterRowsByOwnership<T extends { values: Record<string, string> }>(rows: T[], kind: RecordKind, caller: CallerContext, config?: OwnershipConfig | null): T[] {
  if (caller.supervisor) return rows;
  const field = ownershipFieldFor(kind, config);
  if (!field) return rows;
  return rows.filter((r) => ownershipPasses(r.values[field] ?? "", caller));
}

// ------------------------------------------------------------ grid engines
// Every row-rendering panel carries a grid-engine setting
// (Panel.gridEngine): "list" — the regular list built into the
// dashboard; "kendo" — the third-party Telerik Kendo grid. The
// Kendo grid is a HOST-registered renderer: a host that has Kendo
// installed and licensed registers its grid component with
// `registerGridRenderer`, and panels set to "kendo" render
// through it. When Kendo is requested but no renderer is
// registered — the package not installed, or not licensed in
// that copy — the panel falls back to the regular list and says
// so; the rows are the same either way. This copy registers no
// Kendo renderer (the Kendo packages are not installed in it).

export type GridEngine = "list" | "kendo";
export interface GridRendererProps {
  rows: { id: number; title: string; sub: string; values: Record<string, string> }[];
  columns: { field: string; label: string }[];
}
export type GridRenderer = (props: GridRendererProps) => unknown;

const GRID_RENDERERS = new Map<string, GridRenderer>();

/** Register a host's grid renderer for an engine (the Kendo seam). */
export function registerGridRenderer(engine: string, renderer: GridRenderer): void {
  GRID_RENDERERS.set(engine, renderer);
}

/** The renderer registered for an engine, or null — null is the
 * fallback signal: render the regular list. */
export function gridRendererFor(engine: string): GridRenderer | null {
  return GRID_RENDERERS.get(engine) ?? null;
}

/** Whether a panel's chosen engine will actually render with that
 * engine (vs. falling back to the regular list). */
export function gridEngineAvailable(engine: GridEngine): boolean {
  return engine === "list" || gridRendererFor(engine) != null;
}

// ------------------------------------------------------------ saved views
// A saved view: a named query stored in the configuration data
// (dashboard_state.saved_views) — NOT a panel. A supervisor
// writes queries for the functions they need, pulling a related
// entity in through a relationship mapping where the query needs
// one, and saves them as views. A saved view opens as a view when
// needed (in the Query window); a supervisor may also promote it
// to a permanent panel, which carries the view's query spec plus
// the view's name — the view itself stays in the configuration.

export interface SavedView {
  id: string;
  name: string;
  /** The username of the supervisor who saved the view. */
  owner: string;
  entity: RecordKind;
  /** Related entity kind pulled in through a relationship mapping ("" = none). */
  related: string;
  field: string;
  text: string;
  createdDaysAgo: number | null;
  sqlView: string;
  /** Query-builder conditions the view was built with (AND semantics). */
  conditions?: Array<{
    field: string;
    op: "contains" | "equals" | "starts" | "notcontains" | "empty" | "notempty";
    value: string;
  }>;
}

/** A relationship mapping as stored in the configuration data:
 * the contract relationship plus its stored id. The mappings are
 * managed in Settings → Relationships & filters; RELATIONSHIPS
 * above are the contract defaults a copy starts from. */
export interface RelationshipMapping extends ContractRelationship {
  id: string;
}

/** The relationship mappings in force: the saved configuration
 * when the dashboard carries it, else the contract defaults. */
export function relationshipsOf(data: DashboardData): RelationshipMapping[] {
  const saved = (data as { relationships?: RelationshipMapping[] }).relationships;
  if (Array.isArray(saved)) return saved;
  return RELATIONSHIPS.map((r, i) => ({ ...r, id: `rel-${i + 1}` }));
}

/** Whether this caller may author saved views and promote them
 * to panels: strictly the supervisor flag as passed by the host. */
export function canAuthorViews(caller: CallerContext): boolean {
  return caller.supervisor;
}

/** The effective caller for a panel with a user-scope selection
 * (the panel's ownerScope dropdown). The dropdown is open to
 * every caller: it DEFAULTS to the signed-in user — a
 * non-supervisor with no selection gets exactly their own
 * ownership scope, and a supervisor with no selection is
 * unfiltered — but any caller may toggle the panel to another
 * user or to all users:
 *  - "" (no selection): the caller's own context, unchanged —
 *    the default above.
 *  - "all": an all-users VIEW scope — every record passes the
 *    ownership filter. For a supervisor that is their own
 *    context; for anyone else the returned context carries the
 *    supervisor flag ONLY so the row filter passes everything.
 *    It is a view scope for filtering rows, never an
 *    authorization context: authoring and update gates always
 *    read the REAL caller, never a scoped one.
 *  - a username: that user's ownership scope (supervisor flag
 *    off) — the panel then runs exactly the ownership filter
 *    that user would get, whoever picked it.
 * Pure. */
export function scopedCaller(caller: CallerContext, scope: string): CallerContext {
  const s = (scope ?? "").trim();
  if (!s) return caller;
  if (s.toLowerCase() === "all") {
    return caller.supervisor ? caller : { user: caller.user, role: caller.role, supervisor: true };
  }
  return { user: s, role: caller.role, supervisor: false };
}

/** The user-scope dropdown's effective value for a panel
 * (0.8.5): the panel's explicit selection when it has one,
 * otherwise the caller's default — "all" for a supervisor, the
 * caller's own username for anyone else. Derived from the SAME
 * effective caller the panel header / tree note / result counts
 * read (the host's caller context, demo supervisor override
 * included), never from a stored copy. Pure. */
export function effectiveOwnerScopeValue(caller: CallerContext, scope: string): string {
  const s = (scope ?? "").trim();
  if (s) return s;
  return caller.supervisor ? "all" : caller.user;
}

/** The panel's Scope line (0.8.5): what the user-scope dropdown
 * means, derived from the effective caller + the panel's
 * selection at render time. The line follows the supervisor
 * state live: with no explicit selection it flips between the
 * own-records and every-user's-records wording as the effective
 * supervisor flag flips; with an explicit selection the
 * filtering it names stays the selection's (the line never
 * claims a wider scope than the panel runs), and the wording
 * still names the supervisor state, so flipping the demo
 * TESTING toggle visibly changes the line either way — the
 * 0.8.4 demo defect was a line frozen on "your own records
 * (signed in as owner)" with the toggle both On and Off while
 * the header, tree note, and counts followed it. Pure. */
export function ownerScopeLine(caller: CallerContext, scope: string): string {
  const explicit = (scope ?? "").trim();
  const value = effectiveOwnerScopeValue(caller, scope);
  if (value.toLowerCase() === "all") {
    return caller.supervisor
      ? "Scope: every user's records — supervisor, so no ownership filter applies to you (the same effective scope the query editor's filter line shows)."
      : "Scope: every user's records.";
  }
  if (value === caller.user) {
    return caller.supervisor && explicit
      ? `Scope: your own records (signed in as ${caller.user}) — supervisor mode is on, but this panel's user scope is set to your own records; toggle to All users to see everyone's.`
      : `Scope: your own records (signed in as ${caller.user}) — toggle to another user or All users to see theirs.`;
  }
  return caller.supervisor
    ? `Scope: only ${value}'s records — the ownership view that user gets (supervisor mode is on; toggle to All users for every record).`
    : `Scope: only ${value}'s records — the ownership view that user gets.`;
}

// ------------------------------------------- default startup layout
// The default startup layout (0.8.5): see
// DASHBOARD_BEHAVIOR.startup. An integrator configures the base
// default and per-role overrides in that config (or passes its
// own config object to these functions); the host resolves it
// ONCE, when a dashboard has no saved layout yet, from the
// caller context it passes — the caller's role, the same
// mechanism as the supervisor flag.

/** One panel of a startup layout: a chart panel from the
 * template's panel set, bound to an entity. */
export type StartupLayoutMode = "docked" | "stacked" | "desktop" | "overlap";

export interface StartupPanelSpec {
  type: "chart";
  entity: RecordKind;
  title: string;
  accent: "indigo" | "teal" | "amber" | "rose" | "slate";
}

/** A per-role startup override: either field may be omitted —
 * the base default supplies it. */
export interface StartupRoleOverride {
  layoutMode?: StartupLayoutMode;
  panels?: readonly StartupPanelSpec[];
}

/** The startup configuration shape (DASHBOARD_BEHAVIOR.startup
 * is the shipped default). */
export interface StartupConfig {
  layoutMode: StartupLayoutMode;
  panels: readonly StartupPanelSpec[];
  byRole?: Readonly<Record<string, StartupRoleOverride>>;
}

/** A resolved startup layout: the mode plus the panel specs,
 * every panel visible (docked and simultaneously visible). */
export interface DefaultStartup {
  layoutMode: StartupLayoutMode;
  panels: (StartupPanelSpec & { visible: true })[];
}

/** Resolve the default startup layout for a caller (0.8.5):
 * an exact role match in `byRole` (case-insensitive) wins; a
 * supervisor caller with no role match uses the "supervisor"
 * entry when declared; every other caller — including a role
 * the config does not know — falls back to the base default.
 * Fresh objects are returned on every call; the config is
 * never mutated. Pure. */
export function defaultStartupFor(caller: CallerContext, config: StartupConfig = DASHBOARD_BEHAVIOR.startup): DefaultStartup {
  const byRole = config.byRole ?? {};
  const roleKey = Object.keys(byRole).find((k) => k.toLowerCase() === (caller.role ?? "").trim().toLowerCase());
  const supKey = caller.supervisor ? Object.keys(byRole).find((k) => k.toLowerCase() === "supervisor") : undefined;
  const override = (roleKey ? byRole[roleKey] : undefined) ?? (supKey ? byRole[supKey] : undefined);
  const panels = override?.panels ?? config.panels;
  return {
    layoutMode: override?.layoutMode ?? config.layoutMode,
    panels: panels.map((pn) => ({ ...pn, visible: true as const })),
  };
}

/** Apply the startup rule to a dashboard's layout state
 * (0.8.5): a SAVED layout (non-null) is returned untouched —
 * the saved state always wins, and once the user changes
 * anything the saved state governs. Only a fresh dashboard
 * (null saved layout) gets the caller's resolved default.
 * Pure. */
export function resolveStartupLayout<T>(savedLayout: T | null, caller: CallerContext, config: StartupConfig = DASHBOARD_BEHAVIOR.startup): T | DefaultStartup {
  if (savedLayout != null) return savedLayout;
  return defaultStartupFor(caller, config);
}

// ------------------------------------------- views export / import (JSON)
// The relationship mappings, the filter configuration, and the
// saved views travel together as one JSON file — between
// environments AND between users: one user exports, another
// imports. Import semantics (stated in Settings where the import
// runs): the file's relationship mappings and filter
// configuration REPLACE the current ones (they are configuration);
// its saved views are ADDED, skipping any whose name the importer
// already has (views are content, and each keeps its original
// owner's name as provenance).

export interface ViewsExport {
  version: number;
  kind: "dashboard-views";
  exportedBy: string;
  exportedAt: string;
  relationships: RelationshipMapping[];
  ownershipConfig: OwnershipConfig;
  savedViews: SavedView[];
}

export const VIEWS_EXPORT_VERSION = 1;

export function buildViewsExport(args: { relationships: RelationshipMapping[]; ownershipConfig: OwnershipConfig; savedViews: SavedView[]; exportedBy: string }): ViewsExport {
  return {
    version: VIEWS_EXPORT_VERSION,
    kind: "dashboard-views",
    exportedBy: args.exportedBy,
    exportedAt: new Date().toISOString(),
    relationships: args.relationships,
    ownershipConfig: args.ownershipConfig,
    savedViews: args.savedViews,
  };
}

const RECORD_KINDS: readonly string[] = ["master", "linked", "transaction", "activity"];

/** Parse and validate a views export file's JSON. Returns the
 * export, or a readable error string. Pure. */
export function parseViewsExport(json: string): { ok: true; value: ViewsExport } | { ok: false; error: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return { ok: false, error: "That file isn't valid JSON." };
  }
  if (!raw || typeof raw !== "object") return { ok: false, error: "That file doesn't hold a views export." };
  const o = raw as Record<string, unknown>;
  if (o.kind !== "dashboard-views") return { ok: false, error: "That file isn't a dashboard views export (its kind isn't “dashboard-views”)." };
  const rels: RelationshipMapping[] = [];
  if (Array.isArray(o.relationships)) {
    for (const [i, r] of o.relationships.entries()) {
      if (!r || typeof r !== "object") return { ok: false, error: `Relationship ${i + 1} in the file isn't an object.` };
      const m = r as Record<string, unknown>;
      if (!RECORD_KINDS.includes(String(m.from)) || !RECORD_KINDS.includes(String(m.to)) || typeof m.via !== "string" || !m.via.trim())
        return { ok: false, error: `Relationship ${i + 1} in the file needs a from entity, a to entity, and a via field.` };
      rels.push({ id: typeof m.id === "string" && m.id ? m.id : `rel-imported-${i + 1}`, from: String(m.from) as RecordKind, to: String(m.to) as RecordKind, via: m.via, description: typeof m.description === "string" ? m.description : "" });
    }
  }
  const views: SavedView[] = [];
  if (Array.isArray(o.savedViews)) {
    for (const [i, v] of o.savedViews.entries()) {
      if (!v || typeof v !== "object") return { ok: false, error: `Saved view ${i + 1} in the file isn't an object.` };
      const s = v as Record<string, unknown>;
      if (typeof s.name !== "string" || !s.name.trim() || !RECORD_KINDS.includes(String(s.entity)))
        return { ok: false, error: `Saved view ${i + 1} in the file needs a name and a valid entity.` };
      views.push({
        id: typeof s.id === "string" && s.id ? s.id : `view-imported-${i + 1}`,
        name: s.name,
        owner: typeof s.owner === "string" ? s.owner : "",
        entity: String(s.entity) as RecordKind,
        related: typeof s.related === "string" ? s.related : "",
        field: typeof s.field === "string" ? s.field : "",
        text: typeof s.text === "string" ? s.text : "",
        createdDaysAgo: typeof s.createdDaysAgo === "number" ? s.createdDaysAgo : null,
        sqlView: typeof s.sqlView === "string" ? s.sqlView : "",
        // The view's query-builder conditions travel with it
        // (0.8.4): the view IS the query, so an imported view that
        // lost its conditions would open unfiltered — the same
        // "saved view does not filter" failure as an unsaved one.
        // Only well-formed conditions are carried; anything else
        // is dropped, never wedging the import.
        conditions: Array.isArray(s.conditions)
          ? s.conditions
              .filter((c): c is Record<string, unknown> => !!c && typeof c === "object" && typeof (c as Record<string, unknown>).field === "string")
              .map((c) => ({
                field: String(c.field),
                op: (["contains", "equals", "starts", "notcontains", "empty", "notempty"].includes(String(c.op)) ? String(c.op) : "contains") as "contains" | "equals" | "starts" | "notcontains" | "empty" | "notempty",
                value: typeof c.value === "string" ? c.value : "",
              }))
          : [],
      });
    }
  }
  const cfg: OwnershipConfig = {};
  if (o.ownershipConfig && typeof o.ownershipConfig === "object" && !Array.isArray(o.ownershipConfig)) {
    for (const [k, v] of Object.entries(o.ownershipConfig as Record<string, unknown>)) {
      if (v && typeof v === "object" && typeof (v as { field?: unknown }).field === "string") cfg[k] = { field: (v as { field: string }).field };
    }
  }
  return {
    ok: true,
    value: {
      version: typeof o.version === "number" ? o.version : VIEWS_EXPORT_VERSION,
      kind: "dashboard-views",
      exportedBy: typeof o.exportedBy === "string" ? o.exportedBy : "",
      exportedAt: typeof o.exportedAt === "string" ? o.exportedAt : "",
      relationships: rels,
      ownershipConfig: cfg,
      savedViews: views,
    },
  };
}

/** Merge an imported export into the current configuration:
 * relationships and filter config are replaced by the file's;
 * saved views are added, skipping names already present. Pure —
 * returns the next configuration plus what happened, for the
 * import's confirmation line. */
export function mergeViewsImport(
  current: { relationships: RelationshipMapping[]; ownershipConfig: OwnershipConfig; savedViews: SavedView[] },
  imported: ViewsExport,
): { relationships: RelationshipMapping[]; ownershipConfig: OwnershipConfig; savedViews: SavedView[]; addedViews: number; skippedViews: number } {
  const names = new Set(current.savedViews.map((v) => v.name.trim().toLowerCase()));
  const added: SavedView[] = [];
  let skipped = 0;
  for (const v of imported.savedViews) {
    if (names.has(v.name.trim().toLowerCase())) {
      skipped += 1;
      continue;
    }
    names.add(v.name.trim().toLowerCase());
    added.push(v);
  }
  return {
    relationships: imported.relationships,
    ownershipConfig: imported.ownershipConfig,
    savedViews: [...current.savedViews, ...added],
    addedViews: added.length,
    skippedViews: skipped,
  };
}

/** Delete one saved view from the configuration (0.8.6): the
 * list without the view of the given id, in the original order.
 * An id that is not in the list returns the list unchanged in
 * content. The input is never mutated — the caller persists the
 * returned list through the normal layout save, so the deletion
 * lands in the persisted savedViews exactly like an import's
 * additions do. Pure. */
export function removeSavedView(savedViews: readonly SavedView[], viewId: string): SavedView[] {
  return savedViews.filter((v) => v.id !== viewId);
}

/**
 * Layout profiles — exportable / importable between users as a JSON
 * file. A profile is the whole layout state: panels (with modes and
 * overlap geometry), density, color scheme, background, layout mode,
 * click target, data-tree state, workspace state, and entity groups.
 * Long-term this belongs in a table replicated between users; for
 * now the JSON file IS the format — `buildLayoutProfile` writes it,
 * `parseLayoutProfile` reads it back, and the Dashboard controller's
 * ImportProfile action validates and applies it server-side.
 */
export const LAYOUT_PROFILE_VERSION = 1;

export interface LayoutProfile {
  version: number;
  name: string;
  exportedAt: string;
  panels: Panel[];
  density: "comfortable" | "compact";
  panelCount: number;
  colorScheme?: "indigo" | "teal" | "amber" | "rose" | "slate";
  background?: "light" | "dark" | "system";
  layoutMode?: "docked" | "stacked" | "desktop" | "overlap";
  entityClickTarget?: "form" | "layout";
  openViewsInPanels?: boolean;
  dataTreeOpen?: boolean;
  dataTreeState?: DashboardData["dataTreeState"];
  workspaceState?: DashboardData["workspaceState"];
  entityGroups?: DashboardData["entityGroups"];
  layoutFilter?: string;
  /** The query configuration (relationship mappings, per-entity
   * filter configuration, saved views) travels with a profile too,
   * alongside the dedicated views export. */
  relationships?: RelationshipMapping[];
  ownershipConfig?: OwnershipConfig;
  savedViews?: SavedView[];
}

export function buildLayoutProfile(data: DashboardData, name: string): LayoutProfile {
  return {
    version: LAYOUT_PROFILE_VERSION,
    name,
    exportedAt: new Date().toISOString(),
    panels: data.panels,
    density: data.density,
    panelCount: data.panelCount,
    colorScheme: data.colorScheme as LayoutProfile["colorScheme"],
    background: data.background as LayoutProfile["background"],
    layoutMode: data.layoutMode as LayoutProfile["layoutMode"],
    entityClickTarget: data.entityClickTarget as LayoutProfile["entityClickTarget"],
    openViewsInPanels: data.openViewsInPanels,
    dataTreeOpen: data.dataTreeOpen,
    dataTreeState: data.dataTreeState,
    workspaceState: data.workspaceState,
    entityGroups: data.entityGroups,
    layoutFilter: data.layoutFilter,
    relationships: relationshipsOf(data),
    ownershipConfig: data.ownershipConfig,
    savedViews: data.savedViews,
  };
}

/** Structural read of a profile file: returns null when the JSON is
 * not a layout profile (the server action validates it fully). */
export function parseLayoutProfile(raw: unknown): LayoutProfile | null {
  const p = raw as Partial<LayoutProfile> | null;
  if (!p || typeof p !== "object") return null;
  if (typeof p.version !== "number" || !Array.isArray(p.panels)) return null;
  if (!p.panels.every((x) => x && typeof x.id === "string" && typeof x.type === "string" && typeof x.title === "string")) return null;
  return p as LayoutProfile;
}

/** The settings file: on a desktop host there is no database for
 * the library's settings, so they live in ONE JSON file on the
 * client computer. The library loads it at startup — creating it
 * once, with the start layout, when it does not exist — and the
 * host writes it back whenever a setting changes. The same file is
 * what gets shared with other users: they load it and their
 * dashboard takes the same settings. The file wraps the layout
 * profile; a bare profile JSON (shared on its own) parses too. */
export interface DashboardSettingsFile {
  kind: "dashboard-settings";
  version: number;
  profile: LayoutProfile;
}

export function serializeSettingsFile(profile: LayoutProfile): string {
  const file: DashboardSettingsFile = { kind: "dashboard-settings", version: LAYOUT_PROFILE_VERSION, profile };
  return JSON.stringify(file, null, 2);
}

export function parseSettingsFile(raw: unknown): LayoutProfile | null {
  if (raw && typeof raw === "object" && (raw as { kind?: unknown }).kind === "dashboard-settings") {
    return parseLayoutProfile((raw as DashboardSettingsFile).profile);
  }
  return parseLayoutProfile(raw);
}

export const AGENT_METHODS: AgentMethod[] = [
  ...SERVICE_MODEL.flatMap((m): AgentMethod[] => [
    { method: `${m.controller}.Index`, route: m.routes.view, description: `List ${m.label.toLowerCase()} (the view a panel or the tree renders).` },
    { method: `${m.controller}.Details`, route: m.routes.open, description: `Open one ${m.label.toLowerCase().replace(/s$/, "")} — its layout page or its form, per the entity-click setting.` },
    { method: `${m.controller}.Create`, route: m.routes.add, description: `Add a ${m.label.toLowerCase().replace(/s$/, "")} through its Create form.` },
    { method: `${m.controller}.Edit`, route: m.routes.modify, description: `Modify a ${m.label.toLowerCase().replace(/s$/, "")} through its Edit form.` },
    { method: `${m.controller}.Delete`, route: m.routes.remove, description: `Delete a ${m.label.toLowerCase().replace(/s$/, "")}.` },
    { method: `${m.controller}.Lookup`, route: `LOOKUP /${m.controller}`, description: `Search ${m.label.toLowerCase()} by name, detail, or #key.` },
  ]),
  { method: "Forms.SearchPanel", route: "LOOKUP /{controller} (per-field, from the form's declared fields)", description: "Every MVC form's built-in Search panel: one search box per declared field of the form, generated from the same declaration — type values, run the entity's Lookup, then load a match into the form to modify it or delete it, without leaving the form." },
  { method: "Dashboard.GetDashboard", route: "GET /Dashboard/Index", description: "Load the full dashboard payload: records, templates, and all saved layout/workspace/group state." },
  { method: "Dashboard.SaveLayout", route: "POST /Dashboard/SaveLayout", description: "Persist layout state: panels, data tree, workspace windows, entity click target, entity groups & roles." },
  { method: "Dashboard.SaveQueryConfig", route: "POST /Dashboard/SaveLayout (relationships / ownershipConfig / savedViews)", description: "Persist the query configuration: the relationship mappings and per-entity filter configuration managed in Settings → Relationships & filters, and the saved views. Every method takes the caller context (user, role, supervisor flag) the host MVC app passes; a non-supervisor caller's query results default to their own ownership (the created-by field, configurable per entity), and only a supervisor caller may author saved views." },
  { method: "Dashboard.ExportViews", route: "FILE /dashboard-views.json", description: "Export the relationship mappings, filter configuration, and saved views as one JSON file — between environments and between users (one user exports, another imports; imported views keep their original owner's name)." },
  { method: "Dashboard.ApplyTemplate", route: "POST /Dashboard/ApplyTemplate", description: "Load a template as the active layout." },
  { method: "Dashboard.UnloadTemplate", route: "POST /Dashboard/UnloadTemplate", description: "Return to the default layout without deleting the template." },
  { method: "Dashboard.OpenScreen", route: "WORKSPACE /Screens", description: "Open an MVC view (panel, record, Query, Data Tree) as a screen in an MDI workspace window." },
  {
    method: "Dashboard.DownloadLibrarySource",
    route: "DOWNLOAD /Dashboard/LibrarySource (ZIP)",
    description:
      "Package the complete project source — the React client, this controller layer, the server actions, and the whole library folder (library source, .NET source, sample host, integration notes, tests) — as a ZIP download, for testing locally on the user's own machine.",
  },
  {
    method: "Api.Lookup",
    route: "GET /api/{controller}/Lookup?query=&field=&createdDaysAgo= (JSON)",
    description:
      "The API controller behind the Query window: returns JSON rows for anything declared in the contract — every table in the service model and every form in the screen forms (via its entity) — with a text/field search and a created-date condition (createdDaysAgo=5 answers “created five days ago”). Query results can be delivered as a table, an Excel export, or a query-result panel in the layout.",
  },
  {
    method: "Ask.WebSearch",
    route: "SEARCH /web (host search channel)",
    description:
      "Standard task — search the internet: Ask searches the web for the topic and answers from the results with their sources. ONLINE-GATED: it runs only while the client is online; offline, Ask says so and invents nothing. A host that does not declare this method in its contract document does not offer the task.",
  },
  {
    method: "Ask.FormHandling",
    route: "FORM /{controller} (declared fields of the open form)",
    description:
      "Standard task — form handling: set and change fields by name on the open form, field navigation (next line, add dictated text), the field-by-field walkthrough, and save through the form's own validation and submit. Update commands under this task carry the supervisor gate, like every Ask update.",
  },
  {
    method: "Ask.Dictation",
    route: "VOICE /Ask (SpeechRecognition, feature-detected)",
    description:
      "Standard task — dictation: the icon-only microphone button writes dictated words into the prompt; pasted text lands there the same way, and Send treats both exactly like typed text. Spoken replies (speechSynthesis) are the other half of the declared voice surface.",
  },
  {
    method: "Ask.Export",
    route: "FILE /{entity}-export.xlsx",
    description:
      "Standard task — export: generates the Excel export of a table's Lookup results (or of all data), generated from the same results the Query window shows; every Ask answer and query panel offers the same export.",
  },
  {
    method: "Ask.ReadPastedImage",
    route: "VISION /Ask (pasted image + the caller's question)",
    description:
      "Standard task — pasted image questions: an image pasted into the Ask prompt (a screenshot, a photo) is read on Send — the caller's typed question about it is answered, or it is described with its text extracted when no question is typed. The prompt sent to the model is built under the library's prompt-engineering rules (ASK_PROMPT_RULES) from the host's prompt configuration.",
  },
  {
    method: "Ask.ConfigurePrompts",
    route: "CONFIG /api/dashboard/contract (askPromptConfig)",
    description:
      "The host's prompt configuration for Ask: templates, included context, and rule settings for the prompts Ask builds (web-search and feed distillation, pasted-image questions), merged over DEFAULT_ASK_PROMPT_CONFIG and applied by buildAskPrompt under ASK_PROMPT_RULES. Declared in the contract document — a host adjusts prompt behavior through configuration, with no code change. In this demo the same configuration is edited in Settings → Ask prompt configuration and persisted server-side (the saveAskPromptConfig action), taking effect on the next prompt Ask builds.",
  },
];


// ------------------------------------------------------- declared form metadata
// The integration contract for screens. Each integrated screen declares
// its fields and the controller action + parameters they submit to. That
// declaration is the agent's whole knowledge of the form: the agent maps
// a request ("search business name X") to calling the declared action
// with the parameter filled in, and the view re-renders with the result
// applied. The agent never fills a text box — there is no endpoint for
// that. The declaration is not limited to MVC forms: any form hosted in
// the layout can be known to the agent this way, as long as its fields
// and actions are described here.

/**
 * The field types a declared form can use. The form renderer has one
 * control per type, so adding a feature to the portal's forms is a
 * declaration change, not a code change: declare the field (name,
 * label, the parameter it submits to, its type, and any of the
 * optional presentation metadata below) and the form, the Ask agent,
 * and the Query window all pick it up from the same declaration.
 */
export type ScreenFieldType =
  | "text"
  | "textarea"
  | "email"
  | "tel"
  | "url"
  | "date"
  | "number"
  | "select"
  | "radio"
  | "checkbox";

export interface ScreenFormField {
  name: string;
  label: string;
  parameter: string;
  type: ScreenFieldType;
  /** Choices for select / radio fields. A saved value outside the list is still shown (added as its own option). */
  options?: string[];
  /** Required fields block the submit until filled, and are marked * in the form. */
  required?: boolean;
  placeholder?: string;
  /** Small guidance line under the field. */
  helpText?: string;
  /** Section heading the field is grouped under in the rendered form. */
  section?: string;
  /** "half" fields sit two to a row on wider screens; "full" (the default) takes the whole row. */
  span?: "full" | "half";
  /** Textarea height in rows (textarea fields only). */
  rows?: number;
}

export interface ScreenForm {
  screen: string;
  description: string;
  action: string;
  route: string;
  /**
   * The CSS classes the MVC view's own <form> carries in the host app
   * (e.g. the host's form / card classes). The panel renders the form
   * with exactly these classes, so the host's stylesheet — loaded with
   * the panel — styles the form in the panel the same way it styles it
   * in the full MVC view. Changing the classes in the view's
   * declaration changes them in the panel: nothing is copied or
   * attached between the two, both render from this declaration.
   */
  formClass?: string;
  /**
   * Every record form also renders a Search panel, generated from the
   * same field declaration — one search box per declared field, so a
   * field added to the form is searchable in its panel with no extra
   * configuration. The search runs the entity controller's Lookup with
   * the typed values; results can be loaded into the form (modify),
   * deleted, or left while a new record is added in the same form.
   */
  searchPanel?: boolean;
  fields: ScreenFormField[];
}

/** A form screen's entity: the four record kinds, plus the standalone
 * example form that exists purely to try out the form interface. */
export type FormEntity = RecordKind | "example";

// Shared field sets — Create and Edit forms for one entity declare the
// same fields, so the sets live once here. The first fields are the
// record's own columns; the rest are extended-profile fields the form
// carries with the record's detail (see DemoFormScreen's save), which
// is how a form gains fields ahead of any table change.

/** The created-by field, declared in every demo table's form
 * metadata: who created the record. It is the field the ownership
 * filter reads (its value folds into the record's detail as the
 * "Created by: <user>" line), so the declared metadata, the mock
 * data, and the ownership default all line up — that is what makes
 * the ownership filter testable against the demo tables. */
const CREATED_BY_FORM_FIELD: ScreenFormField = { name: "createdBy", label: "Created by", parameter: "createdBy", type: "text", placeholder: "e.g. owner", helpText: "Who created this record — a non-supervisor's query results default to the records created by them.", section: "Basics", span: "half" };

const MASTER_FIELDS: ScreenFormField[] = [
  { name: "name", label: "Name (business name)", parameter: "name", type: "text", required: true, placeholder: "e.g. Morgan Bakery LLC", section: "Basics", span: "half" },
  { name: "meta", label: "Meta line", parameter: "meta", type: "text", placeholder: "Short line shown under the name", section: "Basics", span: "half" },
  { name: "referenceCode", label: "Reference code", parameter: "referenceCode", type: "text", placeholder: "e.g. CLI-1001", helpText: "The code other records and invoices refer to this record by.", section: "Basics", span: "half" },
  { name: "shortSummary", label: "Short summary", parameter: "shortSummary", type: "text", placeholder: "One line about this record", section: "Basics", span: "half" },
  { name: "category", label: "Category", parameter: "category", type: "select", options: ["Client", "Product", "Project", "Vendor", "Partner", "Other"], section: "Classification", span: "half" },
  { name: "status", label: "Status", parameter: "status", type: "select", options: ["Active", "Pending", "On hold", "Completed", "Archived"], section: "Classification", span: "half" },
  { name: "priority", label: "Priority", parameter: "priority", type: "radio", options: ["Low", "Normal", "High", "Urgent"], section: "Classification" },
  { name: "region", label: "Region", parameter: "region", type: "select", options: ["North", "South", "East", "West", "Central", "Online"], section: "Classification", span: "half" },
  { name: "source", label: "Source", parameter: "source", type: "select", options: ["Referral", "Website", "Walk-in", "Partner", "Import", "Other"], section: "Classification", span: "half" },
  { name: "startDate", label: "Start date", parameter: "startDate", type: "date", section: "Classification", span: "half" },
  { name: "reviewDate", label: "Next review date", parameter: "reviewDate", type: "date", section: "Classification", span: "half" },
  { name: "annualValue", label: "Annual value (USD)", parameter: "annualValue", type: "number", placeholder: "0", section: "Classification", span: "half" },
  { name: "employeeCount", label: "Employee count", parameter: "employeeCount", type: "number", placeholder: "0", section: "Classification", span: "half" },
  { name: "isActive", label: "Active record", parameter: "isActive", type: "checkbox", section: "Classification" },
  { name: "contactPerson", label: "Contact person", parameter: "contactPerson", type: "text", placeholder: "e.g. Alex Morgan", section: "Contact", span: "half" },
  { name: "contactRole", label: "Contact role", parameter: "contactRole", type: "text", placeholder: "e.g. Owner, Manager", section: "Contact", span: "half" },
  { name: "email", label: "Email", parameter: "email", type: "email", placeholder: "name@example.com", section: "Contact", span: "half" },
  { name: "phone", label: "Phone", parameter: "phone", type: "tel", placeholder: "(555) 010-2030", section: "Contact", span: "half" },
  { name: "mobile", label: "Mobile", parameter: "mobile", type: "tel", placeholder: "(555) 010-2031", section: "Contact", span: "half" },
  { name: "website", label: "Website", parameter: "website", type: "url", placeholder: "https://example.com", section: "Contact", span: "half" },
  { name: "streetAddress", label: "Street address", parameter: "streetAddress", type: "text", placeholder: "e.g. 120 Main Street", section: "Address" },
  { name: "city", label: "City", parameter: "city", type: "text", section: "Address", span: "half" },
  { name: "state", label: "State / province", parameter: "state", type: "text", section: "Address", span: "half" },
  { name: "postalCode", label: "Postal code", parameter: "postalCode", type: "text", section: "Address", span: "half" },
  { name: "country", label: "Country", parameter: "country", type: "text", placeholder: "e.g. United States", section: "Address", span: "half" },
  { name: "taxId", label: "Tax ID", parameter: "taxId", type: "text", placeholder: "e.g. 47-1020304", section: "Billing", span: "half" },
  { name: "paymentTerms", label: "Payment terms", parameter: "paymentTerms", type: "select", options: ["Due on receipt", "Net 15", "Net 30", "Net 60", "Prepaid"], section: "Billing", span: "half" },
  { name: "creditLimit", label: "Credit limit (USD)", parameter: "creditLimit", type: "number", placeholder: "0", section: "Billing", span: "half" },
  CREATED_BY_FORM_FIELD,
  { name: "detail", label: "Detail", parameter: "detail", type: "textarea", rows: 4, placeholder: "Everything else worth keeping with this record…", section: "Notes" },
  { name: "internalNotes", label: "Internal notes", parameter: "internalNotes", type: "textarea", rows: 3, placeholder: "Notes the team keeps with this record…", section: "Notes" },
];

const TRANSACTION_FIELDS: ScreenFormField[] = [
  { name: "label", label: "Label", parameter: "label", type: "text", required: true, placeholder: "e.g. Opening entry", section: "Basics", span: "half" },
  { name: "dateLabel", label: "Date", parameter: "dateLabel", type: "text", placeholder: "e.g. Entry 01 · Jan 5", section: "Basics", span: "half" },
  { name: "amount", label: "Amount", parameter: "amount", type: "text", placeholder: "0.00", section: "Basics", span: "half" },
  { name: "status", label: "Status", parameter: "status", type: "select", options: ["Pending", "Posted", "Cleared", "Sample"], section: "Basics", span: "half" },
  { name: "reference", label: "Reference", parameter: "reference", type: "text", placeholder: "e.g. INV-2091", section: "Basics", span: "half" },
  { name: "dueDate", label: "Due date", parameter: "dueDate", type: "date", section: "Basics", span: "half" },
  { name: "quantity", label: "Quantity", parameter: "quantity", type: "number", placeholder: "1", section: "Amounts", span: "half" },
  { name: "unitPrice", label: "Unit price", parameter: "unitPrice", type: "number", placeholder: "0.00", section: "Amounts", span: "half" },
  { name: "taxAmount", label: "Tax amount", parameter: "taxAmount", type: "number", placeholder: "0.00", section: "Amounts", span: "half" },
  { name: "discount", label: "Discount", parameter: "discount", type: "number", placeholder: "0.00", section: "Amounts", span: "half" },
  { name: "category", label: "Category", parameter: "category", type: "select", options: ["Income", "Expense", "Adjustment", "Transfer", "Other"], section: "Classification", span: "half" },
  { name: "paymentMethod", label: "Payment method", parameter: "paymentMethod", type: "select", options: ["Card", "Cash", "Bank transfer", "Check", "Other"], section: "Classification", span: "half" },
  { name: "account", label: "Account", parameter: "account", type: "select", options: ["Operating", "Savings", "Payroll", "Petty cash", "Other"], section: "Classification", span: "half" },
  { name: "isRecurring", label: "Recurring transaction", parameter: "isRecurring", type: "checkbox", section: "Classification" },
  CREATED_BY_FORM_FIELD,
  { name: "detail", label: "Detail", parameter: "detail", type: "textarea", rows: 3, section: "Notes" },
];

const ACTIVITY_FIELDS: ScreenFormField[] = [
  { name: "text", label: "Entry text", parameter: "text", type: "text", required: true, section: "Basics" },
  { name: "timeLabel", label: "When", parameter: "timeLabel", type: "text", placeholder: "e.g. Today · 9:00 AM", section: "Basics", span: "half" },
  { name: "category", label: "Category", parameter: "category", type: "select", options: ["Update", "Milestone", "Alert", "Note"], section: "Basics", span: "half" },
  { name: "priority", label: "Priority", parameter: "priority", type: "radio", options: ["Low", "Normal", "High"], section: "Basics" },
  { name: "owner", label: "Owner", parameter: "owner", type: "text", placeholder: "Who owns the follow-up", section: "Follow-up", span: "half" },
  { name: "dueDate", label: "Follow-up date", parameter: "dueDate", type: "date", section: "Follow-up", span: "half" },
  { name: "durationMinutes", label: "Duration (minutes)", parameter: "durationMinutes", type: "number", placeholder: "0", section: "Follow-up", span: "half" },
  { name: "location", label: "Location", parameter: "location", type: "text", placeholder: "Where it happened", section: "Follow-up", span: "half" },
  { name: "isFlagged", label: "Flagged for review", parameter: "isFlagged", type: "checkbox", section: "Follow-up" },
  CREATED_BY_FORM_FIELD,
  { name: "detail", label: "Detail", parameter: "detail", type: "textarea", rows: 3, section: "Notes" },
];

const LINKED_FIELDS: ScreenFormField[] = [
  { name: "label", label: "Label", parameter: "label", type: "text", required: true, section: "Basics", span: "half" },
  { name: "linkType", label: "Link type", parameter: "linkType", type: "select", options: ["Contact", "Address", "Tag", "File", "Member", "Other"], section: "Basics", span: "half" },
  { name: "contactName", label: "Contact name", parameter: "contactName", type: "text", section: "Contact", span: "half" },
  { name: "contactEmail", label: "Contact email", parameter: "contactEmail", type: "email", placeholder: "name@example.com", section: "Contact", span: "half" },
  { name: "contactPhone", label: "Contact phone", parameter: "contactPhone", type: "tel", placeholder: "(555) 010-2030", section: "Contact", span: "half" },
  { name: "sortOrder", label: "Sort order", parameter: "sortOrder", type: "number", placeholder: "0", section: "Basics", span: "half" },
  { name: "isPrimary", label: "Primary link", parameter: "isPrimary", type: "checkbox", section: "Basics" },
  CREATED_BY_FORM_FIELD,
  { name: "detail", label: "Detail", parameter: "detail", type: "textarea", rows: 3, section: "Notes" },
];

export const SCREEN_FORMS: ScreenForm[] = [
  {
    screen: "Query",
    description: "The search screen: pick an entity, type a term, optionally name the field to search on, optionally add a created-date condition. Runs the entity's Lookup with the parameters filled in. Unlike the forms (backed by view-based MVC controllers), the Query window is backed by an API controller that returns JSON data for the query window; the dashboard still reaches it only through this controller layer. Anything declared in the contract — every table in the service model and every form declared here — is queryable through this screen.",
    action: "Lookup",
    route: "GET /api/{controller}/Lookup?query=&field=&createdDaysAgo= (JSON)",
    fields: [
      { name: "entity", label: "Entity", parameter: "entity", type: "select" },
      { name: "query", label: "Search text", parameter: "query", type: "text" },
      { name: "field", label: "Search on field", parameter: "field", type: "select" },
      { name: "createdDaysAgo", label: "Created — days ago", parameter: "createdDaysAgo", type: "number" },
    ],
  },
  {
    screen: "MasterForm",
    description: "The master record edit form — the full profile: basics, classification, contact, address, billing, and notes sections. Saving calls Edit; the dashboard then refreshes every related view. Fields beyond the record's own columns (category, contact, dates) are stored with the record's detail, so a form can grow new fields without a table change. Its Search panel is generated from the same fields: type in any of them to find records, load one to modify it, or delete it — search, add, modify, and delete all live in this one form.",
    action: "Edit",
    route: "GET /MasterRecords/Edit/{id} → POST /MasterRecords/Edit/{id}",
    formClass: "mvc-form mvc-form-master form-horizontal",
    searchPanel: true,
    fields: MASTER_FIELDS,
  },
  {
    screen: "CreateMasterForm",
    description: "The add-master-record form. An agent fills it field by field against this declaration and posts one structured Create submit on “save”. Its Search panel (generated from the same fields) finds existing records first, so a duplicate is spotted before adding.",
    action: "Create",
    route: "GET /MasterRecords/Create → POST /MasterRecords/Create",
    formClass: "mvc-form mvc-form-master form-horizontal",
    searchPanel: true,
    fields: MASTER_FIELDS,
  },
  {
    screen: "CreateLinkedForm",
    description: "The add-linked-record form. The master field names the master record the new record goes under. Its Search panel is generated from the same fields.",
    action: "Create",
    route: "GET /LinkedRecords/Create → POST /LinkedRecords/Create",
    formClass: "mvc-form mvc-form-linked",
    searchPanel: true,
    fields: [
      { name: "master", label: "Master record", parameter: "masterId", type: "text", section: "Basics" },
      ...LINKED_FIELDS,
    ],
  },
  {
    screen: "CreateTransactionForm",
    description: "The add-transaction form in the transactions panel, with category, payment method, and a recurring toggle alongside the ledger fields. Its Search panel is generated from the same fields.",
    action: "Create",
    route: "GET /Transactions/Create → POST /Transactions/Create",
    formClass: "mvc-form mvc-form-transaction",
    searchPanel: true,
    fields: TRANSACTION_FIELDS,
  },
  {
    screen: "CreateActivityForm",
    description: "The add-activity-entry form in the activity panel. Its Search panel is generated from the same fields.",
    action: "Create",
    route: "GET /Activity/Create → POST /Activity/Create",
    formClass: "mvc-form mvc-form-activity",
    searchPanel: true,
    fields: ACTIVITY_FIELDS,
  },
  {
    screen: "LinkedForm",
    description: "The linked record edit form, with its generated Search panel: find a linked record by any of its fields, load it to modify, or delete it.",
    action: "Edit",
    route: "GET /LinkedRecords/Edit/{id} → POST /LinkedRecords/Edit/{id}",
    formClass: "mvc-form mvc-form-linked",
    searchPanel: true,
    fields: LINKED_FIELDS,
  },
  {
    screen: "TransactionForm",
    description: "The transaction edit form, with its generated Search panel.",
    action: "Edit",
    route: "GET /Transactions/Edit/{id} → POST /Transactions/Edit/{id}",
    formClass: "mvc-form mvc-form-transaction",
    searchPanel: true,
    fields: TRANSACTION_FIELDS,
  },
  {
    screen: "ActivityForm",
    description: "The activity entry edit form, with its generated Search panel.",
    action: "Edit",
    route: "GET /Activity/Edit/{id} → POST /Activity/Edit/{id}",
    formClass: "mvc-form mvc-form-activity",
    searchPanel: true,
    fields: ACTIVITY_FIELDS,
  },
  {
    screen: "ExampleForm",
    description:
      "The example form — a showcase of every field type and feature the portal's declared-form system supports, there to try out the interface: grouped sections, two-column rows, required markers, help text, dropdowns, radio pills, toggles, date and number pickers, and a live summary of what was entered. It renders locally and posts nothing; adding a field to any real form is the same declaration this form is built from. It also carries a small form builder: name a field, pick its type, and it joins the form so you can try that too.",
    action: "Preview",
    route: "PREVIEW /MasterRecords/Example (renders locally — no POST)",
    formClass: "mvc-form mvc-form-example form-horizontal",
    fields: [
      { name: "fullName", label: "Full name", parameter: "fullName", type: "text", required: true, placeholder: "e.g. Alex Morgan", section: "Basics", span: "half" },
      { name: "businessName", label: "Business / organization", parameter: "businessName", type: "text", placeholder: "e.g. Morgan Bakery LLC", section: "Basics", span: "half" },
      { name: "summary", label: "Short summary", parameter: "summary", type: "textarea", rows: 2, placeholder: "One or two lines about this record…", helpText: "Shown under the name in lists.", section: "Basics" },
      { name: "email", label: "Email", parameter: "email", type: "email", required: true, placeholder: "name@example.com", section: "Contact", span: "half" },
      { name: "phone", label: "Phone", parameter: "phone", type: "tel", placeholder: "(555) 010-2030", section: "Contact", span: "half" },
      { name: "website", label: "Website", parameter: "website", type: "url", placeholder: "https://example.com", section: "Contact" },
      { name: "category", label: "Category", parameter: "category", type: "select", options: ["Client", "Product", "Project", "Vendor", "Partner", "Other"], section: "Classification", span: "half" },
      { name: "status", label: "Status", parameter: "status", type: "select", options: ["Active", "Pending", "On hold", "Completed", "Archived"], section: "Classification", span: "half" },
      { name: "priority", label: "Priority", parameter: "priority", type: "radio", options: ["Low", "Normal", "High", "Urgent"], section: "Classification" },
      { name: "startDate", label: "Start date", parameter: "startDate", type: "date", section: "Classification", span: "half" },
      { name: "budget", label: "Budget (USD)", parameter: "budget", type: "number", placeholder: "0", helpText: "Numbers only — the control is a number picker.", section: "Classification", span: "half" },
      { name: "emailUpdates", label: "Email me updates about this record", parameter: "emailUpdates", type: "checkbox", section: "Preferences" },
      { name: "isPublic", label: "Visible to the whole team", parameter: "isPublic", type: "checkbox", section: "Preferences" },
      { name: "contactPerson", label: "Contact person", parameter: "contactPerson", type: "text", placeholder: "e.g. Alex Morgan", section: "Contact", span: "half" },
      { name: "mobile", label: "Mobile", parameter: "mobile", type: "tel", placeholder: "(555) 010-2031", section: "Contact", span: "half" },
      { name: "streetAddress", label: "Street address", parameter: "streetAddress", type: "text", placeholder: "e.g. 120 Main Street", section: "Address" },
      { name: "city", label: "City", parameter: "city", type: "text", section: "Address", span: "half" },
      { name: "state", label: "State / province", parameter: "state", type: "text", section: "Address", span: "half" },
      { name: "postalCode", label: "Postal code", parameter: "postalCode", type: "text", section: "Address", span: "half" },
      { name: "country", label: "Country", parameter: "country", type: "text", section: "Address", span: "half" },
      { name: "region", label: "Region", parameter: "region", type: "select", options: ["North", "South", "East", "West", "Central", "Online"], section: "Classification", span: "half" },
      { name: "reviewDate", label: "Next review date", parameter: "reviewDate", type: "date", section: "Classification", span: "half" },
      { name: "annualValue", label: "Annual value (USD)", parameter: "annualValue", type: "number", placeholder: "0", section: "Classification", span: "half" },
      { name: "referenceCode", label: "Reference code", parameter: "referenceCode", type: "text", placeholder: "e.g. CLI-1001", section: "Basics", span: "half" },
      { name: "notes", label: "Notes", parameter: "notes", type: "textarea", rows: 4, placeholder: "Anything else worth keeping with this record…", section: "Notes" },
    ],
  },
];

/** The fields of one declared form, by screen name. */
export const screenFormFor = (screen: string): ScreenForm | undefined => SCREEN_FORMS.find((f) => f.screen === screen);

// ------------------------------------------------------- dashboard operations

export const dashboardController = {
  load: () => api.getDashboard({}),
  saveLayout: (args: {
    panels: Panel[];
    density: "comfortable" | "compact";
    panelCount: number;
    markCustomized: boolean;
    serviceBase?: string;
    colorScheme?: "indigo" | "teal" | "amber" | "rose" | "slate";
    background?: "light" | "dark" | "system";
    layoutMode?: "docked" | "stacked" | "desktop" | "overlap";
    entityClickTarget?: "form" | "layout";
  openViewsInPanels?: boolean;
    dataTreeOpen?: boolean;
    dataTreeState?: { maximized: boolean; openSections: string[]; openMasters: number[] | null };
    maximizedPanelId?: string;
    activePanelId?: string;
    dockviewLayout?: string;
    workspaceState?: {
      windows: {
        id: string;
        title: string;
        open: boolean;
        minimized: boolean;
        summary: boolean;
        screens: { key: string; kind: "panel" | "record" | "query" | "tree" | "form" | "settings"; panelId?: string; recordKind?: "master" | "linked" | "transaction" | "activity"; recordId?: number; title: string; query?: { entity: "master" | "linked" | "transaction" | "activity"; text: string; field: string }; form?: { action: "create" | "edit"; entity: "master" | "linked" | "transaction" | "activity" | "example" } }[];
        activeKey: string;
        arrangement: "tabbed" | "docked" | "stacked";
        zoom: number;
        x?: number;
        y?: number;
        width?: number;
        height?: number;
        z?: number;
      }[];
      maximizedWindowId: string;
    };
    entityGroups?: {
      groups: { id: string; name: string; roles: string[] }[];
      assignments: Record<string, string>;
      users: { username: string; role: string }[];
    };
    layoutFilter?: string;
    entityFormUrls?: Record<string, { url: string; open: "panel" | "window"; printUrl?: string }>;
    relationships?: RelationshipMapping[];
    ownershipConfig?: OwnershipConfig;
    savedViews?: SavedView[];
  }) => api.saveLayout(args),
  applyTemplate: (args: { builtinKey: string | null; customId: number | null }) => api.applyTemplate(args),
  applyRoleTemplate: (args: { role: string }) => api.applyRoleTemplate(args),
  importProfile: (args: { profile: LayoutProfile }) => api.importProfile(args),
  getFeed: (args: { topic: string; force?: boolean }) => api.getFeed({ topic: args.topic, force: args.force ?? false }),
  // Ask's standard tasks that run server-side: web search
  // (Ask.WebSearch, online-gated in the panel) and pasted-image
  // questions (Ask.ReadPastedImage).
  askWebSearch: (args: { query: string }) => api.askWebSearch({ query: args.query }),
  // The Ask prompt configuration (Settings → Ask prompt
  // configuration): persisted server-side and applied to every
  // prompt Ask builds, under ASK_PROMPT_RULES.
  saveAskPromptConfig: (args: { config: AskPromptConfig }) => api.saveAskPromptConfig({ config: args.config }),
  askAboutImage: (args: { dataBase64: string; mimeType: string; question: string }) => api.askAboutImage({ dataBase64: args.dataBase64, mimeType: args.mimeType, question: args.question }),
  // The generic table endpoint — the table-only entity path. The
  // client sends only the entity, a declared field name, and query
  // text; the server resolves the table (and any configured SQL)
  // from its own copy of the contract's master list.
  queryEntityTable: (args: { entity: "master" | "linked" | "transaction" | "activity"; field?: string; text?: string; createdDaysAgo?: number; limit?: number; view?: string; purpose?: "lookup" | "graph" }) =>
    api.queryEntityTable({ entity: args.entity, field: args.field ?? "", text: args.text ?? "", createdDaysAgo: args.createdDaysAgo ?? -1, limit: args.limit ?? 100, view: args.view ?? "", purpose: args.purpose ?? "lookup" }),
  unloadTemplate: () => api.unloadTemplate({}),
  seedDemoData: () => api.seedDemoData({}),
  setDeployment: (args: { mode: "demo" | "login"; loginUser?: string; loginPass?: string }) => api.setDeployment(args),
  signIn: (args: { username: string; password: string }) => api.signIn(args),
  resetLayout: () => api.resetLayout({}),
  saveAsTemplate: (args: { name: string; description: string; panels: Panel[]; colorScheme: "indigo" | "teal" | "amber" | "rose" | "slate" }) =>
    api.saveAsTemplate(args),
  updateTemplate: (args: {
    id: number;
    name: string;
    description: string;
    panels: Panel[] | null;
    colorScheme?: "indigo" | "teal" | "amber" | "rose" | "slate";
  }) => api.updateTemplate(args),
  deleteTemplate: (id: number) => api.deleteTemplate({ id }),
  setLastOpened: (key: string) => api.setLastOpened({ key }),
  getLibrarySource: () => api.getLibrarySource({}),
};

// ---------------------------------------------------------- entity operations

export interface EntityFields {
  name?: string;
  label?: string;
  text?: string;
  meta?: string;
  detail?: string;
  dateLabel?: string;
  amount?: string;
  status?: string;
  timeLabel?: string;
  masterId?: number | null;
}

export interface LookupHit {
  kind: RecordKind;
  id: number;
  title: string;
  subtitle: string;
  badge: string;
}

const matches = (query: string, ...fields: (string | number)[]) => {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return fields.some((f) => String(f).toLowerCase().includes(q) || String(f) === q);
};

/** A hit's record's ownership-field value, read from the loaded
 * data (core columns first, then the detail's "Label: value"
 * lines — the declaredFieldValue rule). */
function hitOwnershipValue(data: DashboardData, kind: RecordKind, id: number, field: string): string {
  switch (kind) {
    case "master": {
      const m = data.masterRecords.find((x) => x.id === id);
      return m ? declaredFieldValue(kind, { name: m.name, meta: m.meta, detail: m.detail }, m.detail, field) : "";
    }
    case "linked": {
      for (const m of data.masterRecords) {
        const l = m.linked.find((x) => x.id === id);
        if (l) return declaredFieldValue(kind, { label: l.label, detail: l.detail, masterId: String(m.id) }, l.detail, field);
      }
      return "";
    }
    case "transaction": {
      const t = data.transactions.find((x) => x.id === id);
      return t ? declaredFieldValue(kind, { label: t.label, dateLabel: t.dateLabel, amount: t.amount, status: t.status, detail: t.detail }, t.detail, field) : "";
    }
    case "activity": {
      const a = data.activity.find((x) => x.id === id);
      return a ? declaredFieldValue(kind, { text: a.text, timeLabel: a.timeLabel, detail: a.detail }, a.detail, field) : "";
    }
  }
}

/** Apply the caller's ownership default to lookup hits: a
 * non-supervisor caller (the context the host passes) sees only
 * the records whose ownership field names them — plus records
 * with no creator recorded. Supervisors see everything. This is
 * the one filter every query path (Lookup, field Lookup,
 * created-date Lookup — hence the Query window, query panels,
 * and Ask) runs through. */
export function applyOwnershipToHits(data: DashboardData, kind: RecordKind, hits: LookupHit[], caller: CallerContext): LookupHit[] {
  if (caller.supervisor) return hits;
  const field = ownershipFieldFor(kind, data.ownershipConfig);
  if (!field) return hits;
  return hits.filter((h) => ownershipPasses(hitOwnershipValue(data, kind, h.id, field), caller));
}

export const entityController = {
  /**
   * Generic add — same call shape for every entity. In the .NET service
   * this is the entity controller's Create action: the form opens through
   * the MVC action and the submit posts back through it.
   */
  async add(kind: RecordKind, fields: EntityFields): Promise<{ id: number }> {
    switch (kind) {
      case "master":
        return await api.addMasterRecord({ name: fields.name ?? "", meta: fields.meta ?? "", detail: fields.detail ?? "" });
      case "linked":
        if (fields.masterId == null) throw new Error("A linked record needs a master record.");
        return await api.addLinkedRecord({ masterId: fields.masterId, label: fields.label ?? "", detail: fields.detail ?? "" });
      case "transaction":
        return await api.addTransaction({
          label: fields.label ?? "",
          dateLabel: fields.dateLabel ?? "",
          amount: fields.amount ?? "",
          status: fields.status ?? "",
          detail: fields.detail ?? "",
          masterId: fields.masterId ?? null,
        });
      case "activity":
        return await api.addActivity({ text: fields.text ?? "", timeLabel: fields.timeLabel ?? "", detail: fields.detail ?? "" });
    }
  },

  /** Generic modify — the Edit form's submit through the MVC Edit action. */
  async modify(kind: RecordKind, id: number, fields: EntityFields): Promise<{ ok: true }> {
    switch (kind) {
      case "master":
        return await api.updateMasterRecord({ id, name: fields.name ?? "", meta: fields.meta ?? "", detail: fields.detail ?? "" });
      case "linked":
        return await api.updateLinkedRecord({ id, label: fields.label ?? "", detail: fields.detail ?? "" });
      case "transaction":
        return await api.updateTransaction({
          id,
          label: fields.label ?? "",
          dateLabel: fields.dateLabel ?? "",
          amount: fields.amount ?? "",
          status: fields.status ?? "",
          detail: fields.detail ?? "",
        });
      case "activity":
        return await api.updateActivity({ id, text: fields.text ?? "", timeLabel: fields.timeLabel ?? "", detail: fields.detail ?? "" });
    }
  },

  /** Generic delete — the MVC Delete action for the entity's controller. */
  async remove(kind: RecordKind, id: number): Promise<{ ok: true }> {
    return await api.deleteRecord({ kind, id });
  },

  /** Generic lookup — search any entity by name/label/text or key (#id). */
  lookup(data: DashboardData, kind: RecordKind, query: string, caller: CallerContext): LookupHit[] {
    return applyOwnershipToHits(data, kind, this.lookupUnfiltered(data, kind, query), caller);
  },

  /** The lookup itself, before the caller's ownership default is
   * applied. Internal: query callers use `lookup`, which takes the
   * caller context the host passes. */
  lookupUnfiltered(data: DashboardData, kind: RecordKind, query: string): LookupHit[] {
    switch (kind) {
      case "master":
        return data.masterRecords
          .filter((m) => matches(query, m.name, m.meta, m.detail, m.id))
          .map((m) => ({ kind, id: m.id, title: m.name, subtitle: m.meta, badge: `${m.linked.length} linked` }));
      case "linked":
        return data.masterRecords
          .flatMap((m) => m.linked.map((l) => ({ master: m, linked: l })))
          .filter((x) => matches(query, x.linked.label, x.linked.detail, x.linked.id, x.master.name))
          .map((x) => ({ kind, id: x.linked.id, title: x.linked.label, subtitle: `under ${x.master.name}`, badge: "" }));
      case "transaction":
        return data.transactions
          .filter((t) => matches(query, t.label, t.status, t.dateLabel, t.amount, t.detail, t.id))
          .map((t) => ({
            kind,
            id: t.id,
            title: t.label,
            subtitle: [t.dateLabel, t.status].filter(Boolean).join(" · "),
            badge: t.amount,
          }));
      case "activity":
        return data.activity
          .filter((a) => matches(query, a.text, a.timeLabel, a.detail, a.id))
          .map((a) => ({ kind, id: a.id, title: a.text, subtitle: a.timeLabel, badge: "" }));
    }
  },

  /**
   * Field-scoped lookup — the Query screen's declared search action with
   * the `field` parameter filled in (e.g. field=name, query="bakery").
   * This is the call an agent makes for "search on the business name":
   * same action, parameters set from the request; the view re-renders
   * with the matches.
   */
  lookupField(data: DashboardData, kind: RecordKind, field: string, query: string, caller: CallerContext): LookupHit[] {
    return applyOwnershipToHits(data, kind, this.lookupFieldUnfiltered(data, kind, field, query), caller);
  },

  /** The field lookup itself, before the caller's ownership default. */
  lookupFieldUnfiltered(data: DashboardData, kind: RecordKind, field: string, query: string): LookupHit[] {
    // A declared field's value: the record's own column when it has
    // one, otherwise the "Label: value" line the form folded into its
    // detail — so EVERY declared field is searchable, not just names.
    const fv = (k: RecordKind, core: Record<string, string>, detail: string): string => {
      if (core[field] !== undefined) return core[field];
      const label = SERVICE_MODEL.find((s) => s.kind === k)?.fields.find((f) => f.name === field)?.label ?? "";
      for (const line of (detail ?? "").split("\n")) if (label && line.startsWith(`${label}: `)) return line.slice(label.length + 2);
      return "";
    };
    switch (kind) {
      case "master":
        return data.masterRecords
          .filter((m) => matches(query, fv("master", { name: m.name, meta: m.meta, detail: m.detail }, m.detail)))
          .map((m) => ({ kind, id: m.id, title: m.name, subtitle: m.meta, badge: `${m.linked.length} linked` }));
      case "linked":
        return data.masterRecords
          .flatMap((m) => m.linked.map((l) => ({ master: m, linked: l })))
          .filter((x) => matches(query, fv("linked", { label: x.linked.label, detail: x.linked.detail }, x.linked.detail)))
          .map((x) => ({ kind, id: x.linked.id, title: x.linked.label, subtitle: `under ${x.master.name}`, badge: "" }));
      case "transaction":
        return data.transactions
          .filter((t) => matches(query, fv("transaction", { label: t.label, dateLabel: t.dateLabel, amount: t.amount, status: t.status, detail: t.detail }, t.detail)))
          .map((t) => ({
            kind,
            id: t.id,
            title: t.label,
            subtitle: [t.dateLabel, t.status].filter(Boolean).join(" · "),
            badge: t.amount,
          }));
      case "activity":
        return data.activity
          .filter((a) => matches(query, fv("activity", { text: a.text, timeLabel: a.timeLabel, detail: a.detail }, a.detail)))
          .map((a) => ({ kind, id: a.id, title: a.text, subtitle: a.timeLabel, badge: "" }));
    }
  },

  /**
   * Created-date lookup — the API controller's Lookup with the
   * createdDaysAgo condition filled in. This is the call an agent makes
   * for "give me the list of new small businesses created five days
   * ago": the entity resolves from the contract (master) and the
   * condition from the declared createdAt field; records created on
   * that calendar day come back. Linked records carry no creation date
   * of their own in the contract, so for them the condition applies to
   * the master record they belong to.
   */
  lookupCreated(data: DashboardData, kind: RecordKind, daysAgo: number, caller: CallerContext, now: Date = new Date()): LookupHit[] {
    return applyOwnershipToHits(data, kind, this.lookupCreatedUnfiltered(data, kind, daysAgo, now), caller);
  },

  /** The created-date lookup itself, before the caller's ownership default. */
  lookupCreatedUnfiltered(data: DashboardData, kind: RecordKind, daysAgo: number, now: Date = new Date()): LookupHit[] {
    const target = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo);
    const onDay = (iso: string) => {
      const d = new Date(iso);
      return d.getFullYear() === target.getFullYear() && d.getMonth() === target.getMonth() && d.getDate() === target.getDate();
    };
    switch (kind) {
      case "master":
        return data.masterRecords
          .filter((x) => onDay(x.createdAt))
          .map((x) => ({ kind, id: x.id, title: x.name, subtitle: x.meta, badge: `${x.linked.length} linked` }));
      case "linked":
        return data.masterRecords
          .filter((x) => onDay(x.createdAt))
          .flatMap((x) => x.linked.map((l) => ({ kind, id: l.id, title: l.label, subtitle: `under ${x.name}`, badge: "" })));
      case "transaction":
        return data.transactions
          .filter((x) => onDay(x.createdAt))
          .map((x) => ({ kind, id: x.id, title: x.label, subtitle: [x.dateLabel, x.status].filter(Boolean).join(" · "), badge: x.amount }));
      case "activity":
        return data.activity
          .filter((x) => onDay(x.createdAt))
          .map((x) => ({ kind, id: x.id, title: x.text, subtitle: x.timeLabel, badge: "" }));
    }
  },
};

// ------------------------------------------------------------ Ask surface
// The Ask panel's command surface as pure functions — the exact
// recognizers and rules the panel runs, factored out of the view so
// they are testable and so a host implementing its own Ask surface
// gets identical behavior:
//
// - Field navigation against an open form ("go to next line",
//   "add this text …") — the spoken entry commands that work a form
//   opened in a panel field by field.
// - The form walkthrough: name each field, dictate each value,
//   skip / save / stop — the step machine below decides each step.
// - Field filling by name ("set <field> to <value>", "type … in the
//   next text box", "make … selected"), resolved against the form's
//   DECLARED fields (name or label), never against the DOM.
// - Save through validation: a form saves through its own submit;
//   the required-field rule the submit enforces is
//   `missingRequiredFields` — a save with a required field empty
//   does not post, and the missing labels are what the user hears.
// - Tabular options: a query's results are offered as a list (the
//   table) or a chart; `parseResultView` reads which one was asked
//   for.
// - The voice surface: dictation (an icon-only microphone button —
//   no "Mic" word — writing into the prompt) and spoken replies
//   (the speaker toggle). Both are feature-detected browser APIs;
//   typing always works.

/** A declared form field, as the Ask surface needs it. */
export interface AskFormField {
  name: string;
  label: string;
  required?: boolean;
  type?: string;
}

/** Spoken field navigation on the open form. */
export type AskFieldNavigation = { kind: "next" } | { kind: "append"; text: string };

/**
 * "go to next line" / "next" advances to the next field of the open
 * form; "add this text: …" / "add … to the field" appends dictated
 * text to the current field. Anything else is not field navigation.
 */
export function parseFieldNavigation(text: string): AskFieldNavigation | null {
  const q = text.trim();
  if (/^(go to )?(the )?next (line|field|one)[.!]?$/i.test(q) || /^next[.!]?$/i.test(q)) return { kind: "next" };
  const m = q.match(/^(?:add|append)(?: this)? text[:\s]+(.+)$/i) ?? q.match(/^add (.+) to (?:the )?(?:field|line)[.!]?$/i);
  if (m?.[1]) return { kind: "append", text: m[1].trim() };
  return null;
}

export function isWalkthroughStart(text: string): boolean {
  const q = text.trim();
  return /^(walk me through|walk through|guide me through)( the| this)? form[.!]?$/i.test(q) || /^form walkthrough[.!]?$/i.test(q);
}

export function isWalkthroughStop(text: string): boolean {
  return /^(stop|cancel|end)( walkthrough)?[.!]?$/i.test(text.trim());
}

export function isWalkthroughSave(text: string): boolean {
  return /^(save|done|finish)( the form| it| now)?[.!]?$/i.test(text.trim());
}

export function isWalkthroughSkip(text: string): boolean {
  return /^(skip|next|pass|next (line|field)|go to (the )?next (line|field))[.!]?$/i.test(text.trim());
}

/** "set <field> to <value>" — the field is resolved by findFieldIndex. */
export function matchSetField(text: string): { field: string; value: string } | null {
  const m = text.trim().match(/^set (?:the )?(.+?) to (.+)$/i);
  return m?.[1] && m[2] ? { field: m[1].trim(), value: m[2].trim() } : null;
}

// ------------------------------------------------------------
// Field changes on the open / active panel's form.
//
// "Change the date from December 2 to December 3" is the natural
// way to ask for a field change — but the interpreter historically
// only understood "set <field> to <value>", and it applied the
// value verbatim, so a spoken date ("December 3") never landed in
// a date control (which stores ISO) or matched the value it was
// meant to replace. The helpers below close that gap:
//
// - `parseFieldChange` recognizes change / update / set phrasings,
//   with or without the "from <old value>" part, and the pronoun
//   form ("change it to …").
// - `parseSpokenDate` reads a spoken/written date (month names,
//   ISO, or numeric) into its parts.
// - `resolveFieldChangeValue` turns the spoken target value into
//   the value the FIELD stores: ISO for a date-typed field, the
//   field's own current format otherwise (a text field showing
//   "December 2" gets "December 3").
// - `findFieldChangeTarget` resolves which field the change hits:
//   the named declared field, or — for "it" — the field whose
//   current value matches the "from" value, else the form's date
//   field.

/** A field change asked for in words: which field (null for the
 * pronoun "it"), the value it should change FROM (when named),
 * and the value it should change TO (as spoken). */
export interface FieldChange {
  field: string | null;
  fromValue: string | null;
  toValue: string;
}

/** Parse "change the date from December 2 to December 3",
 * "change the date to December 3", "update <field> to <value>",
 * "change it to December 3", and the plain "set … to …" form. */
export function parseFieldChange(text: string): FieldChange | null {
  const q = text.trim().replace(/[.!?]+$/, "");
  let m = q.match(/^(?:change|update|set)\s+(?:the\s+)?(.+?)\s+from\s+(.+?)\s+to\s+(.+)$/i);
  if (m?.[1] && m[2] && m[3]) return { field: m[1].trim(), fromValue: m[2].trim(), toValue: m[3].trim() };
  m = q.match(/^(?:change|update)\s+it\s+to\s+(.+)$/i);
  if (m?.[1]) return { field: null, fromValue: null, toValue: m[1].trim() };
  m = q.match(/^(?:change|update)\s+(?:the\s+)?(.+?)\s+to\s+(.+)$/i);
  if (m?.[1] && m[2]) return { field: m[1].trim(), fromValue: null, toValue: m[2].trim() };
  const set = matchSetField(q);
  if (set) return { field: set.field, fromValue: null, toValue: set.value };
  return null;
}

const MONTHS: Record<string, number> = {
  january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4, may: 5, june: 6, jun: 6,
  july: 7, jul: 7, august: 8, aug: 8, september: 9, sep: 9, sept: 9, october: 10, oct: 10, november: 11, nov: 11, december: 12, dec: 12,
};
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Read a date out of spoken/written text: "December 3",
 * "Dec 3, 2026", "3 December 2026", "2026-12-03", "12/3/2026".
 * Returns its parts (year only when stated), or null. */
export function parseSpokenDate(text: string): { year: number | null; month: number; day: number } | null {
  const t = text.trim().replace(/,/g, " ").replace(/\s+/g, " ");
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
  m = t.match(/^([A-Za-z]+)\.?\s+(\d{1,2})(?:\s+(\d{4}))?$/);
  if (m && MONTHS[m[1]!.toLowerCase()]) return { year: m[3] ? Number(m[3]) : null, month: MONTHS[m[1]!.toLowerCase()]!, day: Number(m[2]) };
  m = t.match(/^(\d{1,2})\s+([A-Za-z]+)\.?(?:\s+(\d{4}))?$/);
  if (m && MONTHS[m[2]!.toLowerCase()]) return { year: m[3] ? Number(m[3]) : null, month: MONTHS[m[2]!.toLowerCase()]!, day: Number(m[1]) };
  m = t.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/);
  if (m) return { year: m[3] ? Number(m[3]) : null, month: Number(m[1]), day: Number(m[2]) };
  return null;
}

const isoOf = (year: number, month: number, day: number): string =>
  `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

/** The value a field change should write into the field: when the
 * spoken target is a date, it is written the way the field stores
 * dates — ISO (`YYYY-MM-DD`) for a date-typed field or an ISO
 * current value; the "Month D" style when the current value is in
 * that style (a text date field); the year comes from the spoken
 * date, else from the current value, else the current year.
 * Non-date targets pass through as spoken. */
export function resolveFieldChangeValue(
  field: { name: string; label: string; type?: string },
  currentValue: string,
  spoken: string,
  now: Date = new Date(),
): string {
  const target = parseSpokenDate(spoken);
  if (!target) return spoken.trim();
  const current = parseSpokenDate(currentValue.trim());
  const year = target.year ?? current?.year ?? now.getFullYear();
  if (field.type === "date" || /^\d{4}-\d{1,2}-\d{1,2}$/.test(currentValue.trim())) return isoOf(year, target.month, target.day);
  if (/^[A-Za-z]+\.?\s+\d{1,2}/.test(currentValue.trim())) {
    const name = MONTH_NAMES[target.month - 1]!;
    return current?.year != null || target.year != null ? `${name} ${target.day}, ${year}` : `${name} ${target.day}`;
  }
  return spoken.trim();
}

/** Which declared field a field change hits: the named field
 * (by name/label, via findFieldIndex); for the pronoun form, the
 * field whose current value IS the "from" value (dates compared
 * as dates, so "December 2" matches a stored "2026-12-02"); else
 * the form's first date field. -1 when nothing matches. */
export function findFieldChangeTarget(
  fields: { name: string; label: string; type?: string }[],
  values: Record<string, string>,
  change: FieldChange,
): number {
  if (change.field) {
    const named = findFieldIndex(fields, change.field);
    if (named !== -1) return named;
  }
  if (change.fromValue) {
    const fromDate = parseSpokenDate(change.fromValue);
    const hit = fields.findIndex((f) => {
      const v = (values[f.name] ?? "").trim();
      if (!v) return false;
      if (v.toLowerCase() === change.fromValue!.toLowerCase()) return true;
      const vd = parseSpokenDate(v);
      return !!(fromDate && vd && vd.month === fromDate.month && vd.day === fromDate.day && (fromDate.year == null || vd.year == null || vd.year === fromDate.year));
    });
    if (hit !== -1) return hit;
  }
  if (!change.field) {
    const dateHit = fields.findIndex(
      (f) => f.type === "date" || /date|when/i.test(f.name) || /date|when/i.test(f.label),
    );
    if (dateHit !== -1) return dateHit;
  }
  return -1;
}

/**
 * Dock a dragged panel to the LEFT or RIGHT of a target panel:
 * the new panel order after dropping `draggedId` on the left half
 * (dock before the target) or the right half (dock after it) of
 * `targetId`. Dropping a panel on itself, or an unknown id, is a
 * no-op (the input order, copied). Pure — the layout saves the
 * returned order as the panels' new positions.
 */
export function dockPanelOrder(ids: string[], draggedId: string, targetId: string, side: "left" | "right"): string[] {
  if (draggedId === targetId) return [...ids];
  const from = ids.indexOf(draggedId);
  const to = ids.indexOf(targetId);
  if (from === -1 || to === -1) return [...ids];
  const next = [...ids];
  next.splice(from, 1);
  const targetAt = next.indexOf(targetId);
  next.splice(side === "left" ? targetAt : targetAt + 1, 0, draggedId);
  return next;
}

/**
 * Overlap-desktop geometry — the cascade rule, as pure functions over
 * a panel's saved geometry (mirrors library/src/helpers.ts). A panel
 * is "not placed yet" while it still carries the untouched defaults
 * (origin position and z = 1): it renders at the cascade slot for its
 * index among the shown panels — origin plus one step per panel — at
 * its saved size, so a fresh Overlap desktop reads as a cascade of
 * overlapping windows, never as a docked grid. A placed panel renders
 * exactly at its saved geometry.
 */
export interface OverlapBehaviorShape {
  originPx: number;
  cascadeStepPx: number;
  defaultPanelWidthPx: number;
  defaultPanelHeightPx: number;
}

/** Whether the panel carries real saved overlap geometry yet, as
 * opposed to the untouched defaults that mean "cascade me". */
export function panelIsPlaced(panel: Pick<Panel, "posX" | "posY" | "z">, behavior: OverlapBehaviorShape): boolean {
  return !(panel.posX === behavior.originPx && panel.posY === behavior.originPx && panel.z === 1);
}

/** The geometry a panel renders at on the Overlap desktop: its saved
 * geometry when placed; otherwise the cascade slot for its index —
 * offset by one step per panel from the origin, at its saved size
 * (falling back to the behavior defaults when the size is unset). */
export function overlapPanelGeometry(
  panel: Pick<Panel, "posX" | "posY" | "winWidth" | "winHeight" | "z">,
  index: number,
  behavior: OverlapBehaviorShape,
): { x: number; y: number; w: number; h: number } {
  if (panelIsPlaced(panel, behavior)) return { x: panel.posX, y: panel.posY, w: panel.winWidth, h: panel.winHeight };
  const step = (Math.max(0, index) % 8) * behavior.cascadeStepPx;
  return {
    x: behavior.originPx + step,
    y: behavior.originPx + step,
    w: panel.winWidth || behavior.defaultPanelWidthPx,
    h: panel.winHeight || behavior.defaultPanelHeightPx,
  };
}


/**
 * The windows that actually render on the desktop: open AND holding
 * at least one view. An empty window — open but with nothing in it —
 * never occupies the desktop: windows appear when they hold a view
 * (or when the user explicitly opens one and puts a view in it),
 * and a window whose last view closes goes away (its `open` flag is
 * cleared by the close path; this filter is the render-side rule
 * that keeps even a saved empty window off the desktop).
 */
export function openWindowsWithViews<T extends { open: boolean; screens: readonly unknown[] }>(windows: readonly T[]): T[] {
  return windows.filter((w) => w.open && w.screens.length > 0);
}

/**
 * The data tree's "Open forms" list: one entry per record or form
 * screen currently open in an open window — the title the user sees,
 * plus which entity/record it is. Derived from the workspace state
 * alone, so the list updates by construction as forms open and close;
 * clicking an entry brings that window (and its active view) forward.
 */
export interface OpenFormEntry {
  windowId: string;
  screenKey: string;
  title: string;
  /** Which entity/record the form is for, in plain words ("" when the
   * screen carries no record reference). */
  detail: string;
  /** True when this entry is the window's active (front) view. */
  active: boolean;
}

export function openFormEntries(
  windows: {
    id: string;
    open: boolean;
    activeKey: string;
    screens: {
      key: string;
      kind: string;
      title: string;
      recordKind?: string;
      recordId?: number;
      form?: { action: string; entity: string };
    }[];
  }[],
): OpenFormEntry[] {
  const entries: OpenFormEntry[] = [];
  for (const w of windows) {
    if (!w.open) continue;
    for (const s of w.screens) {
      if (s.kind !== "record" && s.kind !== "form") continue;
      const detail =
        s.kind === "record" && s.recordKind
          ? `${s.recordKind} record${s.recordId != null ? ` #${s.recordId}` : ""}`
          : s.kind === "form" && s.form
            ? `${s.form.entity} form · ${s.form.action}`
            : "";
      entries.push({ windowId: w.id, screenKey: s.key, title: s.title, detail, active: w.activeKey === s.key });
    }
  }
  return entries;
}

/**
 * A panel's Back stack: snapshots of the panel taken just before its
 * view changes (a mode switch, a query edit), keyed by panel id. The
 * panel header's Back link pops the latest snapshot and restores it —
 * Back returns the panel to the view it showed before, and never
 * leaves the panel. Session state, deliberately not persisted: the
 * stack is a navigation convenience, not layout.
 */
export type PanelBackStacks = Record<string, Panel[]>;

export function pushPanelSnapshot(stacks: PanelBackStacks, panel: Panel, cap = 25): PanelBackStacks {
  const prev = stacks[panel.id] ?? [];
  if (prev[prev.length - 1] === panel) return stacks;
  return { ...stacks, [panel.id]: [...prev, panel].slice(-cap) };
}

export function popPanelSnapshot(stacks: PanelBackStacks, panelId: string): { panel: Panel | null; stacks: PanelBackStacks } {
  const stack = stacks[panelId] ?? [];
  if (stack.length === 0) return { panel: null, stacks };
  const panel = stack[stack.length - 1]!;
  const rest = stack.slice(0, -1);
  const next = { ...stacks };
  if (rest.length > 0) next[panelId] = rest;
  else delete next[panelId];
  return { panel, stacks: next };
}

/** One query-builder condition: a declared field, a comparison,
 * and the value it is compared against (blank for empty checks). */
export interface QueryCondition {
  field: string;
  op: "contains" | "equals" | "starts" | "notcontains" | "empty" | "notempty";
  value: string;
}

/** Apply query-builder conditions to rows (AND semantics): every
 * condition must hold for a row to stay. Comparisons are
 * case-insensitive over the row's declared field values; a
 * condition naming a field the row doesn't carry only holds for
 * the "empty" check. Pure — the Query view's builder runs this
 * over the entity's rows and shows what survives. */
/** A declared field's identity for value parsing: its name (the
 * key conditions and displays read) and every label it is known
 * by — the contract's label and the form's label for the same
 * field, which can differ (the form's "Meta line" is the
 * contract's "Meta"). */
export interface FieldValueIdentity {
  name: string;
  labels: readonly string[];
}

/** Parse a record's extended-profile values out of its detail:
 * the "Label: value" lines the record's form folds into the
 * detail on save, keyed by field NAME. A line belongs to the
 * first field (in declaration order) whose ANY known label
 * prefixes it — so a value the form wrote and displays is found
 * under exactly the name a query condition uses, whichever label
 * the writing surface used. This is the one parsing rule behind
 * "conditions evaluate against the same values the UI displays":
 * core columns are keyed by their declared names by the caller
 * (never by display aliases), and this supplies the rest. Pure. */
export function parseDetailFieldValues(fields: readonly FieldValueIdentity[], detail: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of (detail ?? "").split("\n")) {
    const f = fields.find((x) => x.labels.some((label) => label !== "" && line.startsWith(`${label}: `)));
    if (f && out[f.name] === undefined) {
      const label = f.labels.find((l) => l !== "" && line.startsWith(`${l}: `))!;
      out[f.name] = line.slice(label.length + 2);
    }
  }
  return out;
}

/** Build the saved view a query-builder "Save query" persists
 * (0.8.4): the view IS the query, per the design — the builder's
 * entity, conditions, created window, relationship, and SQL view
 * travel into the named view in the configuration data, so the
 * view shows in Settings' saved views and applying it (opening
 * it, or promoting it to a panel) filters results by exactly
 * these conditions. The legacy field/text pair is derived from
 * the first condition, for the surfaces that still read it.
 * Returns null when the name is blank — saving asks for a name
 * first, it never persists an unnamed view. Pure. */
export function savedViewFromQuery(args: {
  name: string;
  owner: string;
  entity: RecordKind;
  related?: string;
  createdDaysAgo?: number | null;
  sqlView?: string;
  conditions: readonly QueryCondition[];
}): SavedView | null {
  const name = args.name.trim();
  if (!name) return null;
  const conditions = args.conditions.filter((c) => c.field).map((c) => ({ ...c }));
  const first = conditions[0];
  return {
    id: `view-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "query"}`,
    name,
    owner: args.owner,
    entity: args.entity,
    related: args.related ?? "",
    field: first?.field ?? "",
    text: first?.value ?? "",
    createdDaysAgo: args.createdDaysAgo ?? null,
    sqlView: args.sqlView ?? "",
    conditions,
  };
}

export function applyQueryConditions<T extends { values: Record<string, string> }>(rows: T[], conditions: QueryCondition[]): T[] {
  const active = conditions.filter((c) => c.field && (c.op === "empty" || c.op === "notempty" || c.value.trim() !== ""));
  if (active.length === 0) return rows;
  return rows.filter((row) =>
    active.every((c) => {
      const v = (row.values[c.field] ?? "").trim().toLowerCase();
      const want = c.value.trim().toLowerCase();
      switch (c.op) {
        case "contains":
          return v.includes(want);
        case "equals":
          return v === want;
        case "starts":
          return v.startsWith(want);
        case "notcontains":
          return !v.includes(want);
        case "empty":
          return v === "";
        case "notempty":
          return v !== "";
      }
    }),
  );
}

/** "type <value> in the next text box" — fills the next empty field. */
export function matchTypeInNextBox(text: string): string | null {
  const m = text.trim().match(/^type (.+?) in(?:to)? (?:the )?next(?: text)? ?box[.!]?$/i);
  return m?.[1]?.trim() ?? null;
}

/** "make <option> selected" — picks an option of the form's select field. */
export function matchMakeSelected(text: string): string | null {
  const m = text.trim().match(/^make (.+?) selected[.!]?$/i);
  return m?.[1]?.trim() ?? null;
}

/**
 * Resolve a spoken field name against the declared fields: exact
 * field name, exact label (a trailing "(…)" note ignored), or a
 * label containing the spoken words. Returns -1 when nothing
 * matches — the panel then names the form's fields back.
 */
export function findFieldIndex(fields: { name: string; label: string }[], spoken: string): number {
  const s = spoken
    .toLowerCase()
    .replace(/\s*(field|text ?box|box)$/, "")
    .trim();
  return fields.findIndex(
    (f) => f.name.toLowerCase() === s || f.label.toLowerCase().replace(/\s*\(.*\)$/, "") === s || f.label.toLowerCase().includes(s),
  );
}

/** The labels of required fields with no value yet — what blocks a save. */
export function missingRequiredFields(fields: AskFormField[], values: Record<string, string>): string[] {
  return fields.filter((f) => f.required && !(values[f.name] ?? "").trim()).map((f) => f.label);
}

/** Save-through-validation: the form's own submit posts only when
 * every required field carries a value. */
export function validateBeforeSave(fields: AskFormField[], values: Record<string, string>): { ok: boolean; missing: string[] } {
  const missing = missingRequiredFields(fields, values);
  return { ok: missing.length === 0, missing };
}

export type WalkthroughAction = "set" | "skip" | "save" | "stop";

/**
 * One step of the voice walkthrough. Any input that is not a
 * walkthrough command IS the current field's value ("set"); "skip"
 * advances without setting; "save" / "stop" end the walkthrough
 * (save posts through the form's own submit, stop leaves the
 * values in the form unsaved). `finished` is true when the step
 * moved past the last field.
 */
export function walkthroughStep(fieldCount: number, index: number, input: string): { action: WalkthroughAction; nextIndex: number; finished: boolean } {
  if (isWalkthroughStop(input)) return { action: "stop", nextIndex: index, finished: true };
  if (isWalkthroughSave(input)) return { action: "save", nextIndex: index, finished: true };
  const nextIndex = index + 1;
  if (isWalkthroughSkip(input)) return { action: "skip", nextIndex, finished: nextIndex >= fieldCount };
  return { action: "set", nextIndex, finished: nextIndex >= fieldCount };
}

/** Which presentation of a query's results was asked for: the list
 * (the table) or the chart. Null when the text doesn't say. */
export function parseResultView(text: string): "list" | "chart" | null {
  const q = text.trim().toLowerCase();
  if (q === "table" || q === "list" || /(as a|in a|show( it| that| them)? as a?) (table|list)\b/.test(q)) return "list";
  if (q === "chart" || q === "graph" || /(as a|in a|show( it| that| them)? as a?) (chart|graph)\b/.test(q)) return "chart";
  return null;
}

/**
 * The Ask panel's voice surface, declared so hosts and tests can
 * rely on it: dictation is an ICON-ONLY microphone button (there is
 * no "Mic" word on it) whose words land in the prompt box; the
 * speaker toggle reads each reply aloud. Both are feature-detected
 * — where the browser has no speech recognition, or the microphone
 * is blocked, the panel says so and typing still works.
 */
export const ASK_VOICE_SURFACE = [
  {
    id: "dictation",
    control: "microphone button",
    iconOnly: true,
    label: "Dictate with the microphone",
    engine: "SpeechRecognition (feature-detected)",
    behavior:
      "Dictated words (interim and final) land in the prompt box; Send treats them exactly like typed text. Listening is patient: it runs continuously and tolerates a mid-thought pause (see ASK_DICTATION) — tapping the microphone again is the stop control.",
  },
  {
    id: "spoken-replies",
    control: "speaker toggle",
    iconOnly: false,
    label: "Speak replies aloud",
    engine: "speechSynthesis",
    behavior: "While on, each new reply is spoken as it arrives; turning it off cancels speech. A per-answer Speak button stays available either way.",
  },
] as const;

/**
 * Dictation patience (library 0.6.0): how long the microphone keeps
 * listening through silence before it stops on its own. Recognition
 * runs CONTINUOUSLY and, when the browser ends a session by itself,
 * the panel restarts it while the user has not tapped stop and the
 * silence since the last heard words is under `silenceToleranceMs` —
 * a speaker pausing mid-thought is not cut off. The stop control is
 * unchanged: tapping the microphone button again ends dictation at
 * once, whatever the tolerance says.
 */
export const ASK_DICTATION = {
  continuous: true,
  silenceToleranceMs: 10000,
} as const;

/**
 * The confirmation rule (library 0.6.0) — a firm rule of the Ask
 * surface, not a supervisor-only behavior: a command that would SAVE
 * or UPDATE data (create / edit / delete a record, save a form —
 * staged draft or open form — apply a role template) NEVER runs on
 * the command alone. Ask first states what will change and on which
 * record, and runs the command only after the user confirms (the
 * Confirm control in the panel, or a spoken/typed "yes"). Read-only
 * commands — queries, lookups, counts, navigation, panel and layout
 * arrangement — run immediately, as before. The supervisor guardrail
 * is separate and still applies first: where updates are not allowed
 * at all, the command is refused, never confirmed.
 */
export const ASK_CONFIRMATION = {
  requiredForUpdates: true,
  /** The exact sentence frame Ask answers with when a command is
   * held for confirmation — the summary names the change and the
   * record it lands on. */
  prompt: (summary: string) =>
    `Before I do that, please confirm: ${summary} Nothing has changed yet — confirm with the Confirm button below, or say “yes” to go ahead and “no” to cancel.`,
  cancelled: "Cancelled — nothing was changed.",
} as const;

/** A reply to a pending confirmation: "yes" / "confirm" / "go ahead"
 * confirms; "no" / "cancel" / "stop" cancels; anything else is a new
 * command (the pending confirmation stays until it is answered or
 * replaced). */
export function parseAskConfirmationReply(text: string): "confirm" | "cancel" | null {
  const q = text.trim().toLowerCase().replace(/[.!]+$/, "");
  if (["yes", "confirm", "go ahead", "yes confirm", "do it", "proceed"].includes(q)) return "confirm";
  if (["no", "cancel", "stop", "never mind", "nevermind", "don't", "do not"].includes(q)) return "cancel";
  return null;
}

// ------------------------------------------------------------
// The Ask guardrail: query-only by default, supervisor override.
//
// Ask answers the queries the configuration specifies — the
// declared entity queries behind the master data view, plus the
// Ask-only queries declared below. It does NOT create, change, or
// delete anything: no new records, no renames, no field edits, no
// form filling or saving, no deletes. The one exception is
// supervisor mode: a supervisor sets the library flag
// (DASHBOARD_BEHAVIOR.supervisor, flag name "supervisorMode") in
// this library's config, and only then do the update commands
// work. The classifier below recognizes exactly the update
// commands the interpreter itself offers, so the gate and the
// interpreter can never drift apart silently — a command the
// classifier misses is still just a command the interpreter
// would have run, and the tests pin the pairs together.

/** Classify a text as an Ask UPDATE command, returning a short
 * label of what it would do, or null when it is a query /
 * navigation / anything else. Pure and shared: the panel gates on
 * this before the interpreter runs. */
export function parseAskUpdateIntent(text: string): string | null {
  const q = text.trim();
  if (!q) return null;
  if (isWalkthroughStart(q)) return "walk through a form";
  const nav = parseFieldNavigation(q);
  if (nav?.kind === "append") return "add text to a form field";
  if (nav?.kind === "next") return "fill in a form field by field";
  if (/^delete\s+(master|linked|transaction|activity)\s+/i.test(q)) return "delete a record";
  if (/^rename\s+.+\s+to\s+/i.test(q)) return "rename a record";
  if (/^set\s+status\s+of\s+/i.test(q)) return "change a record's status";
  if (/^set\s+amount\s+of\s+/i.test(q)) return "change a record's amount";
  if (
    /^(?:start|begin|open)(?:\s+a)?\s+new\s+(master|linked|transaction|activity)(?:\s+record|\s+entry)?\s+form/i.test(q) ||
    /^new\s+(master|linked|transaction|activity)\s+form/i.test(q) ||
    /^(?:start|begin)(?:\s+a)?\s+new\s+form/i.test(q)
  )
    return "start a new record form";
  if (/^add\s+(?:a\s+)?master(?:\s+record)?[:\s]+/i.test(q)) return "add a record";
  if (/^add\s+linked\s+/i.test(q)) return "add a record";
  if (/^add\s+(?:a\s+)?transaction[:\s]+/i.test(q)) return "add a record";
  if (/^add\s+(?:an\s+)?activity(?:\s+entry)?[:\s]+/i.test(q)) return "add a record";
  if (/^(?:apply|load|use)(?: the)? \w+ role template$/i.test(q) || /^role template (?:for (?:the )?)?\w+$/i.test(q)) return "apply a role template (it creates sample records)";
  if (parseFieldChange(q) && !matchSetField(q)) return "change a field on the open panel";
  if (matchSetField(q)) return "set a form field";
  if (matchTypeInNextBox(q) != null) return "type into a form field";
  if (matchMakeSelected(q) != null) return "select a form field value";
  if (isWalkthroughSave(q) || /^save\b/i.test(q)) return "save";
  return null;
}

/** The refusal Ask gives an update command while the supervisor
 * flag is off. It names what Ask CAN do (the specified queries)
 * and the exact flag a supervisor sets to enable updates. */
export function askQueryOnlyRefusal(intent: string): string {
  return (
    `I can't ${intent} — Ask is query-only in this dashboard. Ask answers the queries the configuration specifies: lookups and counts over the declared entities (the ones behind the master data view) and the Ask-only queries declared in the library config. ` +
    `Creating, changing, or deleting records — and filling or saving forms through Ask — is enabled only in supervisor mode, when a supervisor sets the “supervisorMode” flag in the library's internal config (DASHBOARD_BEHAVIOR.supervisor). It isn't set here. ` +
    `You can still make that change by hand in the record's own form; Ask will gladly look anything up for you.`
  );
}

// ------------------------------------------------------------
// Ask-only queries: query results declared in the library's query
// configuration that Ask can answer but that do NOT appear in the
// master data list and get no panel — for users who cannot or do
// not want to add a panel. Each entry is answered through the
// same declared Lookup machinery (here: the created-date
// condition over the entity's declared createdAt field). New
// prompts from the prompt log (below) are folded in by adding
// entries here — that is how the query set grows: configuration,
// reviewed by a supervisor, never improvised at runtime. Later
// this list can be read from a shared table behind the same
// shape, exactly like the SQL entity config.

export type AskEntityKind = "master" | "linked" | "transaction" | "activity";

export interface AskOnlyQuery {
  key: string;
  label: string;
  /** Phrases (lowercase) that ask for this query. */
  phrases: string[];
  kind: AskEntityKind;
  /** The created-date condition, in days ago (0 = today). */
  createdDaysAgo: number;
}

export const ASK_ONLY_QUERIES: AskOnlyQuery[] = [
  {
    key: "activity-last-7-days",
    label: "Activity in the last 7 days",
    phrases: ["activity in the last seven days", "activity in the last 7 days", "activity this week", "recent activity entries"],
    kind: "activity",
    createdDaysAgo: 7,
  },
  {
    key: "transactions-created-today",
    label: "Transactions created today",
    phrases: ["transactions created today", "transactions from today", "todays transactions", "today's transactions"],
    kind: "transaction",
    createdDaysAgo: 0,
  },
];

/** Find the Ask-only query a text is asking for, if any. */
export function matchAskOnlyQuery(text: string): AskOnlyQuery | null {
  const t = text.toLowerCase();
  return ASK_ONLY_QUERIES.find((q) => q.phrases.some((p) => t.includes(p))) ?? null;
}

// ------------------------------------------------------------
// The prompt log: prompts Ask could not answer from the
// specified queries, kept so a supervisor can fold them into
// the query configuration (a declared field/query, or an
// Ask-only query above). For now the log lives with the
// library's own configuration — the library cannot create a
// table in a host — so the app keeps the running log in the
// shared Ask session and shows it in the Ask panel; entries are
// meant to be copied into the config at review time. The shape
// is the contract a future table-backed log keeps.

export interface AskPromptCandidate {
  prompt: string;
  /** Why it was logged (e.g. "no answer in the specified queries"). */
  reason: string;
  /** ISO timestamp of the (latest) time it was asked. */
  at: string;
}

export const ASK_PROMPT_LOG_LIMIT = 50;

/** Append a candidate prompt to the log: trimmed, de-duplicated
 * by normalized text (a repeat updates the timestamp), capped
 * at ASK_PROMPT_LOG_LIMIT with the oldest dropped. Pure. */
export function appendPromptCandidate(log: AskPromptCandidate[], prompt: string, reason: string, atIso: string): AskPromptCandidate[] {
  const text = prompt.trim();
  if (!text) return log;
  const norm = text.toLowerCase();
  const rest = log.filter((e) => e.prompt.trim().toLowerCase() !== norm);
  return [...rest, { prompt: text, reason, at: atIso }].slice(-ASK_PROMPT_LOG_LIMIT);
}

// ------------------------------------------------------------
// The standard task set: the common tasks every host gets with
// Ask, the way a standard library ships common functions. Each
// task is DECLARED here and in the contract's agent methods
// (AGENT_METHODS in ./mvc) — a host controls which are available
// by listing (or omitting) the task's method in its contract
// document's agentMethods, exactly like every other Ask method.
// A task the host does not declare is not offered, and Ask says
// so when it is asked for.

export type AskTaskGate = "none" | "online" | "supervisor-for-updates";

export interface AskStandardTask {
  id: string;
  label: string;
  /** The contract method that declares this task (AGENT_METHODS). */
  method: string;
  /** What must hold before the task runs. "online" tasks run only
   * while the client reports a connection; when it doesn't, Ask
   * answers that the task needs a connection instead of guessing. */
  gate: AskTaskGate;
  description: string;
}

export const ASK_STANDARD_TASKS: AskStandardTask[] = [
  {
    id: "web-search",
    label: "Search the internet",
    method: "Ask.WebSearch",
    gate: "online",
    description:
      "“search the web for …” / “look up … on the web”: searches the internet for the topic and answers from the results, with their sources. Online only — while offline Ask says so and does not invent results. Results are cached on the client, so a repeat search within the hour is served from the cache.",
  },
  {
    id: "form-handling",
    label: "Form handling",
    method: "Ask.FormHandling",
    gate: "supervisor-for-updates",
    description:
      "Work an open form by voice or typing: set fields by name, change a field from one value to another, go to the next line, add dictated text, walk through the form field by field, and save through the form's own validation and submit. Filling and saving are update commands — the supervisor gate applies to them exactly as to every other update.",
  },
  {
    id: "dictation",
    label: "Dictation",
    method: "Ask.Dictation",
    gate: "none",
    description:
      "The icon-only microphone button: dictated words (and pasted text) land in the prompt box and Send treats them exactly like typed text. Spoken replies are the other half of the voice surface (ASK_VOICE_SURFACE).",
  },
  {
    id: "export",
    label: "Export",
    method: "Ask.Export",
    gate: "none",
    description:
      "“export <entity>” / “export all data”: generates the Excel export of a table's Lookup results, or of everything; every answer also carries its own Export button, and query panels export their results the same way.",
  },
  {
    id: "image-paste",
    label: "Pasted image questions",
    method: "Ask.ReadPastedImage",
    gate: "none",
    description:
      "Paste an image (e.g. a screenshot) into the prompt: it attaches to the prompt, and on Send Ask reads it — answering the typed question about it, or describing it and extracting its text when no question is typed. The pasted item is kept in the client cache so it can be re-attached without pasting again.",
  },
];

/** Whether a standard task is available under a method list (the
 * built-in AGENT_METHODS, or a host contract document's): the
 * task's declaring method must be listed. Pure. */
export function standardTaskEnabled(methods: { method: string }[], taskId: string): boolean {
  const task = ASK_STANDARD_TASKS.find((t) => t.id === taskId);
  if (!task) return false;
  return methods.some((m) => m.method === task.method);
}

/** The reply Ask gives for a standard task the host has not
 * declared in its contract. */
export function askTaskUnavailable(taskId: string): string {
  const task = ASK_STANDARD_TASKS.find((t) => t.id === taskId);
  const label = task?.label ?? taskId;
  return `“${label}” isn't available in this copy — the host hasn't declared its method (${task?.method ?? "Ask.…"}) in the contract's agent methods. A host enables it by listing that method in its contract document; nothing else needs to change.`;
}

/** Parse a web-search request: "search the web for X", "search
 * online for X", "search the internet for X", "web search for X",
 * "look up X on the web / online / on the internet", "search for
 * X on the web". Returns the search topic, or null. Pure. */
export function parseWebSearchRequest(text: string): string | null {
  const q = text.trim().replace(/[.!?]+$/, "");
  let m = q.match(/^search (?:the )?(?:web|internet|online) for (.+)$/i) ?? q.match(/^web search for (.+)$/i) ?? q.match(/^search online for (.+)$/i);
  if (m?.[1]?.trim()) return m[1].trim();
  m = q.match(/^look up (.+?) (?:on the )?(?:web|internet|online)$/i) ?? q.match(/^search for (.+?) (?:on the )?(?:web|internet|online)$/i) ?? q.match(/^(.+?) (?:on the )?(?:web|internet)$/i);
  if (m?.[1]?.trim() && /^(search|look up)/i.test(q)) return m[1].trim();
  return null;
}

/** The reply Ask gives a web search while the client is offline:
 * the online gate, stated plainly — no invented results. */
export const ASK_WEB_SEARCH_OFFLINE =
  "You're offline right now, and searching the internet needs a connection — I haven't searched, and I won't invent results. Reconnect and ask again, or ask me anything about the dashboard's own data meanwhile.";

// ------------------------------------------------------------
// Prompt engineering: how Ask's own prompts (the ones it sends
// to a model — web-search distillation, pasted-image questions,
// feed distillation) are built. The rules are declared here so
// every prompt the library produces follows them, and the prompt
// CONFIGURATION below them is how a host adjusts the behavior —
// templates, included context, rule settings — through
// configuration (its contract document's askPromptConfig, or the
// library config), with no code change.

export const ASK_PROMPT_RULES: { id: string; rule: string }[] = [
  { id: "instruction-first", rule: "State the instruction first, as one clear imperative sentence, before any context. No preamble, no role-play framing." },
  { id: "declared-context-only", rule: "Context comes only from declared sources: the contract (entities, fields, methods), the caller's own question or pasted item, and retrieved source text passed in explicitly. Nothing else is context, and nothing in the context may be invented — records, values, and URLs least of all." },
  { id: "labeled-sections", rule: "Keep context in labeled sections after the instruction (Context:, Source:, Question:), so instruction and data are never confused." },
  { id: "constrained-output", rule: "Constrain the output: a fixed shape (the response schema), an item cap, and verbatim copying for URLs and identifiers — copied exactly, never constructed, shortened, or guessed." },
  { id: "grounded-uncertainty", rule: "When the context does not contain the answer, say so plainly in the output instead of filling the gap." },
  { id: "host-configurable", rule: "Templates, included context, and rule settings are configuration (AskPromptConfig), adjustable by the host without code changes; the rules above are the defaults every configuration starts from." },
];

/** A host's prompt configuration for Ask. Every field is optional
 * in a host's contract document; the defaults below apply for
 * whatever is not set (mergeAskPromptConfig). Templates carry
 * {topic} / {question} placeholders. */
export interface AskPromptConfig {
  templates: {
    /** Distilling web-search output into items about {topic}. */
    webSearch: string;
    /** Distilling a feed's search output into items about {topic}. */
    feedDistill: string;
    /** Answering {question} about a pasted image. */
    imageQuestion: string;
  };
  include: {
    /** The retrieved source text (search output) as a section. */
    sourceText: boolean;
    /** The caller's question as its own labeled section. */
    userQuestion: boolean;
  };
  rules: {
    /** Item cap for distilled lists. */
    maxItems: number;
    /** URLs must be copied verbatim from the source text. */
    requireVerbatimUrls: boolean;
    /** Restate the declared-context-only rule in the prompt. */
    declaredContextOnly: boolean;
  };
}

export const DEFAULT_ASK_PROMPT_CONFIG: AskPromptConfig = {
  templates: {
    webSearch: "Extract the real items about \"{topic}\" from the web search output below.",
    feedDistill: "Extract the latest real items about \"{topic}\" from the web search output below.",
    imageQuestion: "Answer the question about the attached image. Extract any text the image shows exactly as written.",
  },
  include: { sourceText: true, userQuestion: true },
  rules: { maxItems: 8, requireVerbatimUrls: true, declaredContextOnly: true },
};

/** Merge a host's partial prompt configuration over the defaults. Pure. */
export function mergeAskPromptConfig(partial?: Partial<AskPromptConfig> | null): AskPromptConfig {
  if (!partial) return DEFAULT_ASK_PROMPT_CONFIG;
  return {
    templates: { ...DEFAULT_ASK_PROMPT_CONFIG.templates, ...(partial.templates ?? {}) },
    include: { ...DEFAULT_ASK_PROMPT_CONFIG.include, ...(partial.include ?? {}) },
    rules: { ...DEFAULT_ASK_PROMPT_CONFIG.rules, ...(partial.rules ?? {}) },
  };
}

export type AskPromptKind = "webSearch" | "feedDistill" | "imageQuestion";

/**
 * Build one of Ask's model prompts under ASK_PROMPT_RULES:
 * instruction first (the configured template, placeholders
 * filled), then the labeled context sections the configuration
 * includes, then the output constraints the rule settings impose.
 * Pure — the same builder runs in the library and in the demo
 * server's mirror, so both produce the same prompt shape.
 */
export function buildAskPrompt(
  kind: AskPromptKind,
  vars: { topic?: string; question?: string; sourceText?: string },
  config: AskPromptConfig = DEFAULT_ASK_PROMPT_CONFIG,
): string {
  const fill = (t: string) => t.replaceAll("{topic}", vars.topic ?? "").replaceAll("{question}", vars.question ?? "");
  const parts: string[] = [fill(config.templates[kind])];
  if (config.rules.declaredContextOnly) {
    parts.push("Use only what the context below actually contains; if it does not contain the answer, say so plainly instead of inventing it.");
  }
  if (kind !== "imageQuestion" && config.include.sourceText && vars.sourceText) {
    parts.push(`Source:\n${vars.sourceText}`);
  }
  if (kind === "imageQuestion" && config.include.userQuestion) {
    parts.push(`Question: ${vars.question?.trim() ? vars.question.trim() : "Describe the image and extract its text."}`);
  }
  if (kind !== "imageQuestion") {
    const constraints = [`Return at most ${config.rules.maxItems} items.`];
    if (config.rules.requireVerbatimUrls) constraints.push("Copy each item's URL exactly as it appears in the source — never construct, shorten, or guess a URL.");
    constraints.push("For each item give its headline/title, the URL, the source/publication name, and a short published-date label as shown in the source (empty when none is shown).");
    parts.push(`Output: ${constraints.join(" ")}`);
  } else {
    parts.push("Output: a direct answer in plain language; quote extracted text exactly.");
  }
  return parts.join("\n\n");
}


// ---------------------------------------------------------- panel engine
// The panel engine (library 0.7.0; workspace windows joined it in
// 0.8.0): Dockview, behind the library's own facade.
//
// EVERY panel on the surface — the dashboard's panels AND the form
// windows (record forms, the Example form, Settings-as-a-panel, the
// Query view) — is managed by Dockview (MIT, zero runtime
// dependencies of its own), consumed through the pinned
// `dockview-react` package. There is exactly ONE panel engine and
// no hand-rolled window manager beside it: the MDI workspace-window
// layer that hosted forms through 0.7.0 was removed in 0.8.0, and
// its saved state migrates into the versioned layout payload (v3 —
// see migrateWorkspaceToFormPanels below). Dockview is an
// INTERNAL implementation detail of the panel layer:
//
//   - Hosts and integrators keep calling the library's own panel
//     operations (open / focus / close / cascade / serialize /
//     restore — the PanelEngineFacade shape below). No Dockview type
//     appears anywhere in the library's public contract: the facade
//     speaks in panel ids, titles, and plain JSON only, so the engine
//     can be serviced or swapped without a host change.
//   - The deep event handling (pointer / drag, focus, resize,
//     active-panel) is the framework's job. Library behaviors are
//     built on the framework's events — the active panel comes from
//     its active-panel-change event, bring-to-front from its panel
//     identity / focus semantics — never from home-grown listeners.
//   - The renderer is ALWAYS-MOUNTED: hidden / inactive panels never
//     unmount, so a form's in-progress state survives every switch.
//     This is a deliberate engine configuration, not a default to
//     drift away from (Dockview's default renderer unmounts hidden
//     panels; the integration sets `defaultRenderer: "always"`).
//
// This module is the engine's pure core: the versioned layout
// payload, the panel-identity / reuse rule, the cascade routine over
// floating groups, the form hierarchy title, and the keyboard rule.
// It imports nothing — the React binding lives in the host UI layer
// that implements the facade over Dockview's API.

/** The pinned engine version. EXACT, in the library's and the root
 * package.json alike: bumps land only after the full test suite
 * passes (the upgrade policy in INTEGRATION.md). MIT core only —
 * the commercial dockview-enterprise edition is never a dependency. */
export const DOCKVIEW_VERSION = "7.0.4";
export const DOCKVIEW_PACKAGE = "dockview-react";

export const PANEL_ENGINE = {
  name: "dockview",
  package: DOCKVIEW_PACKAGE,
  version: DOCKVIEW_VERSION,
  license: "MIT",
  /** The renderer the integration MUST configure: panels stay
   * mounted while hidden, so form state is never lost on a switch. */
  renderer: "always",
  /** The content component name every dashboard panel mounts under
   * in the engine — one component, keyed by panel id. */
  contentComponent: "dashboardPanel",
  /** The content component name every FORM panel (a record form,
   * the Example form, Settings-as-a-panel, the Query view) mounts
   * under in the SAME engine instance — one engine, two content
   * components, keyed by panel id. */
  formContentComponent: "formPanel",
} as const;

/** The saved-layout payload version. Version 1 (pre-Dockview) was a
 * bare panel array with no engine arrangement; version 2 wraps the
 * panels in an envelope naming the engine, and the engine's own
 * serialized arrangement travels alongside (see
 * DockviewLayoutEnvelope). Version 3 (0.8.0) adds `formPanels` to
 * the envelope: the form windows that used to live in the separate
 * hand-rolled workspace state now persist HERE, as Dockview panel
 * descriptors in the same payload as the arrangement that places
 * them. Readers accept v1 and v2 and migrate them; unknown or
 * corrupt payloads reset gracefully — a dashboard never wedges on
 * an old payload. */
export const LAYOUT_PAYLOAD_VERSION = 3;

// ------------------------------------------------------------ facade
// The library's public panel operations. A host UI layer implements
// this over the engine; callers (the dashboard, Ask, integrators)
// see only this shape. Panel identity is the panel id; a record's
// panel id is derived by recordPanelId, which is what makes the
// reuse rule (one record, one panel) enforceable from every path.

export interface PanelEnginePanel {
  id: string;
  title: string;
}

export interface FloatingGroupGeometry {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PanelEngineFacade {
  /** Open a panel, or focus + refresh the existing one when a panel
   * with this id is already open (never a duplicate). */
  openPanel: (panel: PanelEnginePanel) => { action: "added" | "focused"; panelId: string };
  /** Bring an open panel to the front and make it the active panel. */
  focusPanel: (panelId: string) => boolean;
  /** Close a panel: it leaves the engine's layout; the dashboard's
   * own record of the panel (visible: false) is the caller's side. */
  closePanel: (panelId: string) => boolean;
  /** Close EVERY open panel (0.8.2): each close goes through
   * closePanel — the same path as a panel's own close control, with
   * the same activity entries and state cleanup — never a bulk
   * removal beside it. Returns the ids that were closed, in open
   * order. The target set is panelIdsForCloseAll. */
  closeAllPanels: () => string[];
  /** Close every open panel EXCEPT keepPanelId (0.8.2), each
   * through closePanel like closeAllPanels. Returns the ids that
   * were closed, in open order. The target set is
   * panelIdsForCloseOthers. */
  closeOtherPanels: (keepPanelId: string) => string[];
  /** The active panel's id, from the engine's active-panel event. */
  activePanelId: () => string | null;
  /** Cascade the floating groups: staggered offsets, restored sizes. */
  cascade: () => void;
  /** The engine's arrangement as a versioned envelope (JSON-safe). */
  serialize: () => DockviewLayoutEnvelope;
  /** Restore an arrangement produced by serialize (or migrated). */
  restore: (envelope: DockviewLayoutEnvelope) => void;
}

// ------------------------------------------------- form panels (0.8.0)
// A form panel: one form / view hosted as a Dockview panel in the
// SAME engine instance as the dashboard panels. This type replaces
// the old workspace window + screen pair: where a window used to
// hold screens under TWO title bars (the window's bar and the
// per-view ViewFrame bar), a form panel is exactly ONE panel with
// ONE title bar (the engine's tab) and ONE set of header controls
// (the framework's header-action slot). Multiple views live as
// multiple panels — as tabs in a group or as separate groups —
// never as nested window chrome.
//
// Panel identity is deterministic (the id builders below), which
// is what makes the reuse rule enforceable from every open path:
// opening a form or record that is already open resolves to the
// same id, so the engine focuses + refreshes the existing panel
// instead of adding a duplicate.

export type FormPanelKind = "record" | "form" | "settings" | "query" | "tree" | "panel";

export interface FormPanelDescriptor {
  /** Deterministic panel id — the engine's panel identity. */
  id: string;
  kind: FormPanelKind;
  title: string;
  /** For record panels: which record the form shows. */
  recordKind?: string;
  recordId?: number;
  /** For form panels: the declared form (action + entity). The
   * Example form is entity "example". */
  form?: { action: "create" | "edit"; entity: string };
  /** For panel-kind form panels: the dashboard panel hosted. */
  panelId?: string;
  /** For query panels: the search to run on open. */
  query?: { entity: string; text: string; field: string };
  /** For record panels: which sub-view the panel is showing —
   * "layout" (the record's layout page, form closed) or "form"
   * (the edit form open). Persisted with the descriptor in the
   * layout envelope (0.8.4), so a panel that was showing its form
   * restores to the form after a reload, not back to the layout.
   * Absent = the panel's landing rule decides (the entity click
   * target setting), exactly as before this field existed. */
  subView?: "layout" | "form";
}

/** The panel id for a record's form — the SAME id recordPanelId
 * has always produced, so dashboard panels and form panels share
 * one identity space and can never duplicate each other. */
export function formPanelIdForRecord(kind: string, id: number): string {
  return recordPanelId(kind, id);
}

/** The panel id for a declared form: one form (entity + action),
 * one panel. The Example form is `form-example`. */
export function formPanelIdForForm(entity: string, action: "create" | "edit"): string {
  return entity === "example" ? "form-example" : `form-${entity}-${action}`;
}

export const FORM_PANEL_ID_SETTINGS = "form-settings";
export const FORM_PANEL_ID_QUERY = "form-query";
export const FORM_PANEL_ID_TREE = "form-tree";

export function formPanelForRecord(kind: string, id: number, title: string): FormPanelDescriptor {
  return { id: formPanelIdForRecord(kind, id), kind: "record", title, recordKind: kind, recordId: id };
}

export function formPanelForForm(entity: string, action: "create" | "edit", title: string): FormPanelDescriptor {
  return { id: formPanelIdForForm(entity, action), kind: "form", title, form: { action, entity } };
}

export function formPanelForSettings(title = "Settings"): FormPanelDescriptor {
  return { id: FORM_PANEL_ID_SETTINGS, kind: "settings", title };
}

export type FormPanelAction = { action: "focus"; panelId: string } | { action: "add"; panelId: string };

/** Decide what opening a form panel means given the panels
 * currently open (their ids): focus the existing panel, or add a
 * new one. Every open path (tree, list, breadcrumb, Ask, the
 * open-forms list) runs through this rule. */
export function formPanelAction(openPanelIds: readonly string[], descriptor: FormPanelDescriptor): FormPanelAction {
  return openPanelIds.includes(descriptor.id) ? { action: "focus", panelId: descriptor.id } : { action: "add", panelId: descriptor.id };
}

/** De-duplicate a form-panel list by panel id (first wins — the
 * first descriptor is the one already on the desktop). Pure. */
export function dedupeFormPanels(panels: readonly FormPanelDescriptor[]): FormPanelDescriptor[] {
  const seen = new Set<string>();
  const out: FormPanelDescriptor[] = [];
  for (const p of panels) {
    if (!p || typeof p.id !== "string" || !p.id || seen.has(p.id)) continue;
    seen.add(p.id);
    out.push(p);
  }
  return out;
}

/** The one title bar rule, stated as data: a form panel renders
 * exactly ONE header — the engine's tab + header-action row. The
 * form content itself carries no window bar of its own (the old
 * ViewFrame bar is gone). */
export function formPanelHeaderCount(_descriptor: FormPanelDescriptor): 1 {
  return 1;
}

/** Validate + normalize an untrusted form-panel list (from a saved
 * payload): keeps only well-formed descriptors, de-duplicated. */
export function sanitizeFormPanels(raw: unknown): FormPanelDescriptor[] {
  if (!Array.isArray(raw)) return [];
  const kinds: readonly string[] = ["record", "form", "settings", "query", "tree", "panel"];
  const out: FormPanelDescriptor[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const d = item as Record<string, unknown>;
    if (typeof d.id !== "string" || !d.id || typeof d.title !== "string" || !kinds.includes(String(d.kind))) continue;
    const desc: FormPanelDescriptor = { id: d.id, kind: String(d.kind) as FormPanelKind, title: d.title };
    if (typeof d.recordKind === "string") desc.recordKind = d.recordKind;
    if (typeof d.recordId === "number") desc.recordId = d.recordId;
    if (d.form && typeof d.form === "object") {
      const f = d.form as Record<string, unknown>;
      if ((f.action === "create" || f.action === "edit") && typeof f.entity === "string") desc.form = { action: f.action, entity: f.entity };
    }
    if (typeof d.panelId === "string") desc.panelId = d.panelId;
    if (d.subView === "layout" || d.subView === "form") desc.subView = d.subView;
    if (d.query && typeof d.query === "object") {
      const q = d.query as Record<string, unknown>;
      if (typeof q.entity === "string") desc.query = { entity: q.entity, text: typeof q.text === "string" ? q.text : "", field: typeof q.field === "string" ? q.field : "" };
    }
    out.push(desc);
  }
  return dedupeFormPanels(out);
}

/** The data tree's "Open forms" list, derived from the form
 * panels: one entry per open record / form panel — clicking an
 * entry focuses that panel (the reuse rule: focus, never a
 * duplicate). Derived from the panel list alone, so the list
 * updates by construction as forms open and close. */
export interface OpenFormPanelEntry {
  panelId: string;
  title: string;
  detail: string;
  active: boolean;
}

export function openFormEntriesFromFormPanels(panels: readonly FormPanelDescriptor[], activePanelId: string): OpenFormPanelEntry[] {
  return panels
    .filter((p) => p.kind === "record" || p.kind === "form")
    .map((p) => ({
      panelId: p.id,
      title: p.title,
      detail:
        p.kind === "record" && p.recordKind
          ? `${p.recordKind} record${p.recordId != null ? ` #${p.recordId}` : ""}`
          : p.kind === "form" && p.form
            ? `${p.form.entity} form · ${p.form.action}`
            : "",
      active: p.id === activePanelId,
    }));
}

// --------------------------------------- workspace migration (0.8.0)
// The pre-0.8.0 workspace state: windows holding screens, persisted
// in its own column. Its structural shape, declared locally so this
// module stays import-free (the facade rule).

export interface LegacyWorkspaceScreen {
  key: string;
  kind: string;
  panelId?: string;
  recordKind?: string;
  recordId?: number;
  title: string;
  form?: { action: "create" | "edit"; entity: string };
  query?: { entity: string; text: string; field: string };
}

export interface LegacyWorkspaceWindow {
  id: string;
  title: string;
  open: boolean;
  screens: LegacyWorkspaceScreen[];
}

export interface LegacyWorkspaceState {
  windows: LegacyWorkspaceWindow[];
  maximizedWindowId?: string;
}

/** Map ONE legacy workspace screen to its form-panel descriptor.
 * The descriptor id is derived from the screen's CONTENT (record /
 * form / kind), never from the window it sat in — so two windows
 * that both held the same record migrate to ONE panel. */
export function formPanelForLegacyScreen(screen: LegacyWorkspaceScreen): FormPanelDescriptor {
  if (screen.kind === "record" && screen.recordKind && screen.recordId != null) {
    return formPanelForRecord(screen.recordKind, screen.recordId, screen.title);
  }
  if (screen.kind === "form" && screen.form) {
    return formPanelForForm(screen.form.entity, screen.form.action, screen.title);
  }
  if (screen.kind === "settings") return { id: FORM_PANEL_ID_SETTINGS, kind: "settings", title: screen.title || "Settings" };
  if (screen.kind === "query") {
    return {
      id: `form-query-${screen.key}`.slice(0, 80),
      kind: "query",
      title: screen.title,
      ...(screen.query ? { query: { entity: screen.query.entity, text: screen.query.text, field: screen.query.field } } : {}),
    };
  }
  if (screen.kind === "tree") return { id: FORM_PANEL_ID_TREE, kind: "tree", title: screen.title };
  if (screen.kind === "panel" && screen.panelId) return { id: `form-panel-${screen.panelId}`, kind: "panel", title: screen.title, panelId: screen.panelId };
  // An unrecognized screen kind still migrates — as a panel keyed
  // by its own screen key — rather than wedging the migration.
  return { id: `form-screen-${screen.key}`.slice(0, 80), kind: "panel", title: screen.title };
}

/** Migrate a saved legacy workspace state into form panels: every
 * OPEN window's screens become form panels, de-duplicated by panel
 * id (a record open in two windows becomes one panel). Closed
 * windows and empty windows contribute nothing — no empty panels
 * are ever created. Never throws on a malformed state. */
export function migrateWorkspaceToFormPanels(workspace: LegacyWorkspaceState | null | undefined): FormPanelDescriptor[] {
  if (!workspace || !Array.isArray(workspace.windows)) return [];
  const out: FormPanelDescriptor[] = [];
  for (const w of workspace.windows) {
    if (!w || w.open !== true || !Array.isArray(w.screens)) continue;
    for (const s of w.screens) {
      if (!s || typeof s.title !== "string") continue;
      out.push(formPanelForLegacyScreen(s as LegacyWorkspaceScreen));
    }
  }
  return dedupeFormPanels(out);
}

// ------------------------------------------------- layout payload v3

/** The versioned envelope around the engine's serialized layout.
 * `dockview` is the engine's own serialization, treated as opaque
 * JSON by the facade: it is arrangement only (grid + floating
 * groups). The dashboard's panel list stays the content source of
 * truth for dashboard panels, and `formPanels` is the content
 * source of truth for form panels — a missing or stale arrangement
 * is rebuilt from them, never the other way round. */
export interface DockviewLayoutEnvelope {
  version: typeof LAYOUT_PAYLOAD_VERSION;
  engine: "dockview";
  engineVersion: string;
  activePanelId: string;
  dockview: unknown | null;
  /** The form panels open on the desktop (0.8.0): descriptors for
   * the record forms, declared forms, Settings panel, and Query
   * views that used to live in the legacy workspace state. */
  formPanels: FormPanelDescriptor[];
}

export function serializeDockviewLayout(dockview: unknown | null, activePanelId: string, formPanels: readonly FormPanelDescriptor[] = []): DockviewLayoutEnvelope {
  return {
    version: LAYOUT_PAYLOAD_VERSION,
    engine: "dockview",
    engineVersion: DOCKVIEW_VERSION,
    activePanelId,
    dockview: dockview ?? null,
    formPanels: dedupeFormPanels(formPanels),
  };
}

export interface ParsedDockviewLayout {
  envelope: DockviewLayoutEnvelope;
  /** A pre-v3 payload (v1 / v2 / unversioned) was read and migrated:
   * no v3 arrangement exists yet, so one is built from the panels —
   * and any legacy workspace state the caller still holds migrates
   * through migrateWorkspaceToFormPanels. */
  migrated: boolean;
  /** The payload was unreadable or of an unknown version: the
   * arrangement resets (empty) instead of wedging the dashboard. */
  reset: boolean;
}

/** Parse a saved engine-layout payload (the dashboard state's
 * dockviewLayout string, or an already-parsed value). Never throws. */
export function parseDockviewLayout(raw: string | unknown): ParsedDockviewLayout {
  const empty = serializeDockviewLayout(null, "");
  if (raw == null || raw === "") return { envelope: empty, migrated: false, reset: false };
  let value: unknown = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      return { envelope: empty, migrated: false, reset: true };
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    // A bare array / scalar is a pre-Dockview payload shape: migrate.
    return { envelope: empty, migrated: true, reset: false };
  }
  const v = value as { version?: unknown; engine?: unknown; dockview?: unknown; activePanelId?: unknown; formPanels?: unknown };
  if (v.version === LAYOUT_PAYLOAD_VERSION && v.engine === "dockview") {
    return {
      envelope: {
        version: LAYOUT_PAYLOAD_VERSION,
        engine: "dockview",
        engineVersion: DOCKVIEW_VERSION,
        activePanelId: typeof v.activePanelId === "string" ? v.activePanelId : "",
        dockview: v.dockview ?? null,
        formPanels: sanitizeFormPanels(v.formPanels),
      },
      migrated: false,
      reset: false,
    };
  }
  if (v.version === 2 && v.engine === "dockview") {
    // v2 → v3: the arrangement and active panel carry over; the
    // form panels start empty here — the caller folds in any
    // legacy workspace state it still holds (the migration path
    // for copies saved by 0.7.0).
    return {
      envelope: {
        version: LAYOUT_PAYLOAD_VERSION,
        engine: "dockview",
        engineVersion: DOCKVIEW_VERSION,
        activePanelId: typeof v.activePanelId === "string" ? v.activePanelId : "",
        dockview: v.dockview ?? null,
        formPanels: [],
      },
      migrated: true,
      reset: false,
    };
  }
  if (v.version == null || v.version === 1) {
    // Unversioned / v1 payload: panels survive (they are stored
    // separately); the arrangement is rebuilt from them.
    return { envelope: empty, migrated: true, reset: false };
  }
  return { envelope: empty, migrated: false, reset: true };
}

/** Parse a saved PANEL-list payload: a v1 bare array, or the
 * versioned envelope { v, engine: "dockview", panels } (v2 or v3).
 * Returns the panel list plus how it was read, so a caller can
 * tell a migration from a reset. Never throws; unknown shapes read
 * as an empty list + reset. */
export function parsePanelListPayload<T>(raw: string | unknown): { panels: T[]; migrated: boolean; reset: boolean } {
  if (raw == null || raw === "") return { panels: [], migrated: false, reset: false };
  let value: unknown = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      return { panels: [], migrated: false, reset: true };
    }
  }
  if (Array.isArray(value)) return { panels: value as T[], migrated: true, reset: false };
  if (value && typeof value === "object" && Array.isArray((value as { panels?: unknown }).panels)) {
    const v = (value as { v?: unknown }).v;
    if (v === LAYOUT_PAYLOAD_VERSION) return { panels: (value as { panels: T[] }).panels, migrated: false, reset: false };
    if (v === 2) return { panels: (value as { panels: T[] }).panels, migrated: true, reset: false };
  }
  return { panels: [], migrated: false, reset: true };
}

export function serializePanelListPayload<T>(panels: T[]): string {
  return JSON.stringify({ v: LAYOUT_PAYLOAD_VERSION, engine: "dockview", panels });
}

// ------------------------------------------------- panel identity
// One record, one panel: every open path (tree, list, linked record,
// search result, Ask, the tree's open-forms list) derives the SAME
// panel id for a record, so opening an already-open record resolves
// to focus + refresh of the existing panel — the engine's panel
// identity / focus semantics do the rest.

export function recordPanelId(kind: string, id: number): string {
  return `record-${kind}-${id}`;
}

export type RecordPanelAction =
  | { action: "focus"; panelId: string }
  | { action: "add"; panelId: string };

/** Decide what opening a record means given the panels currently
 * open (their ids): focus the existing panel, or add a new one. */
export function recordPanelAction(openPanelIds: readonly string[], kind: string, id: number): RecordPanelAction {
  const panelId = recordPanelId(kind, id);
  return openPanelIds.includes(panelId) ? { action: "focus", panelId } : { action: "add", panelId };
}

// ---------------------------------------------------------- cascade
// Cascade is not an engine built-in: it is a positioning routine
// over the floating groups. Each group keeps its restored size
// (width / height are NEVER changed by cascading — restore returns a
// group to exactly the size it had); only its position staggers from
// the origin by the step, wrapping after `wrapAfter` groups so a
// long cascade stays on the desktop.
//
// With a viewport (0.8.2), each cascaded position is additionally
// CLAMPED so the whole group lies inside the visible dashboard
// area: a cascade always brings every floating panel fully into
// view, however far out a saved position had drifted (a layout
// saved on a wider screen, a group dragged past the edge). Without
// a viewport the historical slot math applies unchanged.

export interface CascadeOptions {
  originPx: number;
  stepPx: number;
  wrapAfter: number;
  /** The visible dashboard area's width, when known: cascaded
   * groups are clamped fully inside it (see the note above). */
  viewportWidth?: number;
  /** The visible dashboard area's height, when known. */
  viewportHeight?: number;
}

export const CASCADE_DEFAULTS: CascadeOptions = { originPx: 24, stepPx: 36, wrapAfter: 6 };

export function cascadeFloatingGroups<T extends FloatingGroupGeometry>(groups: readonly T[], options: CascadeOptions = CASCADE_DEFAULTS): T[] {
  return groups.map((g, i) => {
    const slot = i % Math.max(1, options.wrapAfter);
    const placed = { ...g, x: options.originPx + slot * options.stepPx, y: options.originPx + slot * options.stepPx };
    if (options.viewportWidth != null || options.viewportHeight != null) {
      return clampFloatingGeometry(placed, { width: options.viewportWidth ?? 0, height: options.viewportHeight ?? 0 });
    }
    return placed;
  });
}

// ------------------------------------------- floating viewport geometry
// The geometry rules for floating groups against the visible
// dashboard area (0.8.2). The engine's own maximize covers GRID
// groups only — for a floating group it is a no-op — so a floating
// panel's maximize / restore is the dashboard's own geometry pair,
// built on these pure rules:
//
//   - maximize: the group fills the whole dashboard area exactly
//     (maximizedFloatingGeometry) — its header, and with it the
//     close control, sits at the area's top edge, always reachable.
//   - restore: the group returns to the EXACT geometry it had
//     before maximizing (restoredFloatingGeometry), clamped into
//     view only if the area has shrunk since it was saved.
//   - neither direction ever writes the panel's saved geometry:
//     the pre-maximize geometry is held by the caller for the
//     duration of the maximized state, exactly like the grid
//     engine's maximize keeps its own restore state.

/** A floating group's position + size, without its identity. */
export interface FloatingGeometry {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The visible dashboard area a floating group lives in. */
export interface FloatingViewport {
  width: number;
  height: number;
}

/** Clamp a floating geometry so the whole group lies inside the
 * viewport: the position moves the minimum amount needed (a group
 * hanging off the right / bottom edge is pulled back; a negative
 * position returns to 0). Sizes are NEVER changed — a group wider
 * or taller than the viewport keeps its size and pins to the
 * origin on that axis (the closest "fully inside" placement there
 * is). A non-positive viewport dimension leaves that axis
 * untouched, so callers without a measured area get the input
 * back unchanged on that axis. Pure. */
export function clampFloatingGeometry<T extends FloatingGeometry>(geometry: T, viewport: FloatingViewport): T {
  const clampAxis = (pos: number, size: number, span: number): number => {
    if (!(span > 0)) return pos;
    return Math.min(Math.max(0, pos), Math.max(0, span - size));
  };
  return {
    ...geometry,
    x: clampAxis(geometry.x, geometry.width, viewport.width),
    y: clampAxis(geometry.y, geometry.height, viewport.height),
  };
}

/** The geometry of a maximized floating group: it fills the whole
 * dashboard area — origin 0,0 at the area's full size, so the
 * group's header (and its close control) is at the top of the
 * area, inside the visible dashboard by construction. */
export function maximizedFloatingGeometry(viewport: FloatingViewport): FloatingGeometry {
  return { x: 0, y: 0, width: Math.max(0, viewport.width), height: Math.max(0, viewport.height) };
}

/** The geometry Restore returns a floating group to: the exact
 * position and size it had before maximizing, clamped into the
 * current viewport (a no-op clamp when the area is unchanged, so
 * restore is exact; a real clamp only when the area shrank while
 * the group was maximized). */
export function restoredFloatingGeometry<T extends FloatingGeometry>(saved: T, viewport: FloatingViewport): T {
  return clampFloatingGeometry(saved, viewport);
}

// ------------------------------------------- desktop-area geometry
// The desktop area (0.8.3): the element the panels live in — the
// area below the app's top bar — MEASURED at runtime (its bounding
// box, e.g. from getBoundingClientRect), never assumed. The rules
// above take a bare width / height and treat the origin as 0,0;
// that is only correct when the desktop area starts at the page
// origin, which a hosted app's chrome (a top bar, a sidebar) makes
// false — geometry computed against the page then places the first
// cascaded panel under the top bar, and a "full" panel starts at
// the page top and ends short of the desktop's bottom by however
// much chrome surrounds it. These rules take the measured area
// itself and work in the SAME (page) coordinate space the box was
// measured in:
//
//   - cascade slots start at the area's own top-left corner plus
//     the origin offset, and clamp fully inside the area box;
//   - maximize fill IS the area box — its top edge is the area's
//     top (below the top bar, header and close control reachable)
//     and its bottom edge is the area's bottom, exactly;
//   - restore returns the exact geometry captured at maximize
//     time, clamped only if the area has since shrunk or moved.
//
// A caller whose engine speaks in area-relative coordinates (the
// engine's floating positions are relative to the desktop element)
// converts at the boundary with desktopSpaceGeometry /
// pageSpaceGeometry, measuring the area fresh at each conversion
// so a moved or scrolled area never skews the round trip.

/** The desktop area's measured bounding box, in page coordinates:
 * the position of the area's top-left corner plus its size. */
export interface DesktopArea {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Clamp a page-space floating geometry so the whole group lies
 * inside the desktop area box: the position moves the minimum
 * amount needed — a group above the area (under the app top bar)
 * is pulled DOWN to the area's top; a group hanging off the right
 * / bottom edge is pulled back to the area's edge. Sizes are NEVER
 * changed — a group wider or taller than the area keeps its size
 * and pins to the area's corner on that axis. A non-positive area
 * dimension leaves that axis untouched. Pure. */
export function clampFloatingGeometryToArea<T extends FloatingGeometry>(geometry: T, area: DesktopArea): T {
  const clampAxis = (pos: number, size: number, start: number, span: number): number => {
    if (!(span > 0)) return pos;
    return Math.min(Math.max(start, pos), Math.max(start, start + span - size));
  };
  return {
    ...geometry,
    x: clampAxis(geometry.x, geometry.width, area.left, area.width),
    y: clampAxis(geometry.y, geometry.height, area.top, area.height),
  };
}

/** Cascade the floating groups within a measured desktop area:
 * positions stagger from the AREA's top-left corner (plus the
 * origin offset) by the step, wrapping as cascadeFloatingGroups
 * does, and every position is clamped so the whole group lies
 * inside the area box — the first panel lands at the top of the
 * desktop area, never above it under the app chrome. Groups and
 * the result are in page coordinates; sizes are never changed.
 * Pure. */
export function cascadeFloatingGroupsInArea<T extends FloatingGroupGeometry>(groups: readonly T[], area: DesktopArea, options: CascadeOptions = CASCADE_DEFAULTS): T[] {
  return groups.map((g, i) => {
    const slot = i % Math.max(1, options.wrapAfter);
    const placed = { ...g, x: area.left + options.originPx + slot * options.stepPx, y: area.top + options.originPx + slot * options.stepPx };
    return clampFloatingGeometryToArea(placed, area);
  });
}

/** The geometry of a maximized floating group against a measured
 * desktop area: the area box itself — the group starts exactly at
 * the area's top-left (below the app top bar, so its header and
 * close control are reachable) and ends exactly at the area's
 * bottom-right, however the surrounding chrome offsets it. */
export function maximizedFloatingGeometryInArea(area: DesktopArea): FloatingGeometry {
  return { x: area.left, y: area.top, width: Math.max(0, area.width), height: Math.max(0, area.height) };
}

/** The geometry Restore returns a floating group to, against a
 * measured desktop area: the exact position and size captured at
 * the moment of maximizing, clamped into the area only if the
 * area has shrunk or moved since (a no-op clamp when the area is
 * unchanged, so restore is exact). Pure. */
export function restoredFloatingGeometryInArea<T extends FloatingGeometry>(saved: T, area: DesktopArea): T {
  return clampFloatingGeometryToArea(saved, area);
}

/** Convert a page-space geometry into desktop-area space (the
 * coordinate space an engine's floating positions use: origin at
 * the area's top-left corner). Size is unchanged. Pure. */
export function desktopSpaceGeometry<T extends FloatingGeometry>(geometry: T, area: DesktopArea): T {
  return { ...geometry, x: geometry.x - area.left, y: geometry.y - area.top };
}

/** Convert a desktop-area-space geometry into page space (the
 * space a measured bounding box uses). Size is unchanged. Pure. */
export function pageSpaceGeometry<T extends FloatingGeometry>(geometry: T, area: DesktopArea): T {
  return { ...geometry, x: geometry.x + area.left, y: geometry.y + area.top };
}

/** The self-correcting maximize step (0.8.4): a maximize attempt
 * requested `requested` (in the engine's own coordinates) and the
 * panel's LIVE overlay then measured `measuredOverlay` in page
 * coordinates — but the target is the desktop `area` box, and on
 * a hosted copy the two can disagree (the element a host measures
 * as "the desktop area" is not always the element the engine
 * positions overlays against: chrome between them shifts the
 * rendered box off the measured one, which is how 0.8.3's fill —
 * exact in the space preview — landed ~24px above the desktop
 * area and ~142px short of its bottom on the hosted demo). The
 * correction assumes the engine's mapping is a constant offset +
 * size delta between requested and rendered geometry (true for a
 * positioned overlay in an untransformed layout): shifting the
 * request by the measured error makes the rendered box land
 * exactly on the target. Applied once, from a fresh measurement,
 * it converges by construction — and when the first attempt was
 * already exact, every delta is 0 and the request comes back
 * unchanged. Pure. */
export function correctedFloatingGeometry<T extends FloatingGeometry>(requested: T, measuredOverlay: FloatingGeometry, area: DesktopArea): T {
  return {
    ...requested,
    x: requested.x + (area.left - measuredOverlay.x),
    y: requested.y + (area.top - measuredOverlay.y),
    width: Math.max(0, requested.width + (area.width - measuredOverlay.width)),
    height: Math.max(0, requested.height + (area.height - measuredOverlay.height)),
  };
}

/** The maximize REQUEST for a target desktop-area box, in the
 * engine's own coordinates (0.8.5): the target is the VISIBLE
 * desktop area (the element the user sees as the desktop), while
 * the engine positions overlays against its own shell — and on a
 * hosted copy the shell's box can extend ABOVE the visible area
 * (the live demo measured the maximized panel's left / right /
 * bottom within 1px of the desktop area but its top exactly 24px
 * above it, height 24px over: the fill had targeted the shell
 * box, so the correction compared the live overlay against the
 * shell, saw an exact match, and never moved the top edge). The
 * request is therefore the target box converted through the
 * ENGINE area's origin — when the two boxes coincide this is the
 * plain {0, 0, width, height} fill; when the shell sits above
 * the visible area the request starts that far DOWN inside the
 * shell, so the rendered top lands on the visible area's top.
 * Pure. */
export function maximizedRequestGeometry(targetArea: DesktopArea, engineArea: DesktopArea): FloatingGeometry {
  return desktopSpaceGeometry(maximizedFloatingGeometryInArea(targetArea), engineArea);
}

/** Whether a measured overlay box already IS the target area box,
 * every edge within `tolerancePx` (0.8.5) — the maximize
 * correction loop's stop condition. The TOP edge is checked
 * exactly like the other three: a panel 24px too high with the
 * other edges flush does NOT match. Pure. */
export function floatingGeometryMatchesArea(measuredOverlay: FloatingGeometry, area: DesktopArea, tolerancePx = 1): boolean {
  return (
    Math.abs(measuredOverlay.x - area.left) <= tolerancePx &&
    Math.abs(measuredOverlay.y - area.top) <= tolerancePx &&
    Math.abs(measuredOverlay.width - area.width) <= tolerancePx &&
    Math.abs(measuredOverlay.height - area.height) <= tolerancePx
  );
}

/** One step of the maximize correction LOOP (0.8.5): null when
 * the live overlay already matches the target area box (stop —
 * nothing moves), otherwise the next request, corrected from the
 * LAST request by the measured error on every edge, top
 * included. The caller re-anchors, re-measures on the next
 * frame, and steps again (bounded): a constant mapping error
 * converges in one step, and a non-linear one (an engine clamp,
 * a title-bar height added to the overlay, a bottom anchor)
 * converges over the following steps instead of leaving the
 * residual on whichever edge the single 0.8.4 correction could
 * not move. Pure. */
export function nextMaximizeCorrection<T extends FloatingGeometry>(requested: T, measuredOverlay: FloatingGeometry, targetArea: DesktopArea, tolerancePx = 1): T | null {
  if (floatingGeometryMatchesArea(measuredOverlay, targetArea, tolerancePx)) return null;
  return correctedFloatingGeometry(requested, measuredOverlay, targetArea);
}

// --------------------------------- maximize session + resize (0.8.6)
// A floating maximize is a SESSION: the panel's id, the EXACT
// geometry Restore returns it to (captured at the moment of
// maximizing, in desktop-area space), and the desktop area's size
// at capture. Through 0.8.5 the fill was computed ONCE from that
// session's area and never re-applied: closing the data tree (or
// resizing the window) widened the shell, and the maximized panel
// kept its old width — the live demo measured the panel at ~1250
// wide against a shell widened to ~1563. The session rules below
// are what a host drives on container resize:
//
//   - `remaximizedRequest` — while the session is live, EVERY
//     container resize re-derives the fill from the CURRENT shell
//     box, so the maximized panel tracks the shell on all four
//     edges (it is `maximizedRequestGeometry` over the fresh
//     boxes: when the shell fills its container, target and
//     engine area are the same box and the request is the plain
//     {0, 0, width, height} fill of the NEW box).
//   - `sessionRestoreGeometry` — Restore is unaffected by any
//     number of resizes: it returns the captured geometry
//     EXACTLY while the area's size is the size at capture, and
//     clamps it into the area only when the area has a DIFFERENT
//     size at restore time (the panel still lands fully inside
//     the desktop it returns to; its size is never changed).
//   - neither direction ever writes the panel's saved geometry:
//     the session is held by the caller for the duration of the
//     maximized state, exactly as before. Pure.

/** One floating-maximize session (0.8.6): which panel is
 * maximized, the exact geometry Restore returns it to (in
 * desktop-area space, captured at maximize time), and the
 * desktop area's size at capture. */
export interface FloatingMaximizeSession {
  panelId: string;
  restore: FloatingGeometry;
  areaWidth: number;
  areaHeight: number;
}

/** Open a maximize session: capture the panel's pre-maximize
 * geometry (desktop-area space) and the area's size at capture. */
export function floatingMaximizeSession(panelId: string, restore: FloatingGeometry, area: FloatingViewport): FloatingMaximizeSession {
  return { panelId, restore: { ...restore }, areaWidth: area.width, areaHeight: area.height };
}

/** The fill request for a live session against the CURRENT
 * boxes (0.8.6): re-derived on every container resize, so a
 * maximized panel tracks the shell box it must fill — the data
 * tree closing beside it widens the shell and the panel widens
 * with it, on all four edges. Pure. */
export function remaximizedRequest(session: FloatingMaximizeSession, targetArea: DesktopArea, engineArea: DesktopArea): FloatingGeometry {
  void session;
  return maximizedRequestGeometry(targetArea, engineArea);
}

/** Whether the desktop area's size differs from the size the
 * session captured at maximize time (0.8.6) — the one condition
 * under which Restore clamps instead of returning the captured
 * geometry unchanged. Pure. */
export function sessionAreaResized(session: FloatingMaximizeSession, area: FloatingViewport): boolean {
  return area.width !== session.areaWidth || area.height !== session.areaHeight;
}

/** The geometry Restore returns the session's panel to, in
 * desktop-area space (0.8.6): the EXACT captured geometry while
 * the area still has its capture size — any resizes in between
 * (each re-applied to the fill by `remaximizedRequest`) leave
 * it untouched — and the captured geometry clamped into the
 * area, via a page-space round trip against the current area,
 * only when the area's size at restore time differs from the
 * capture size. Pure. */
export function sessionRestoreGeometry(session: FloatingMaximizeSession, area: DesktopArea): FloatingGeometry {
  if (!sessionAreaResized(session, area)) return { ...session.restore };
  return desktopSpaceGeometry(restoredFloatingGeometryInArea(pageSpaceGeometry(session.restore, area), area), area);
}

// --------------------------------------------- close all / close others
// The target sets for the bulk closes (0.8.2), as pure functions
// over the open panel ids, in open order. Every entry point — the
// View menu's "Close all panels", the Data Tree's "Open forms"
// Close all, a tab's right-click "Close others" / "Close all" —
// resolves its target set here and then closes each id through
// the facade's closePanel, so a bulk close produces exactly the
// per-panel close's activity entries and state cleanup, and the
// open-forms list empties by construction.

/** Close-all's target set: every open panel id, in open order.
 * Returns a fresh array; the input is never mutated. */
export function panelIdsForCloseAll(openPanelIds: readonly string[]): string[] {
  return [...openPanelIds];
}

/** Close-others' target set: every open panel id except the one
 * being kept (the tab the context menu was opened on), in open
 * order. A keep id that is not open keeps nothing — every open
 * panel is a target. Returns a fresh array; the input is never
 * mutated. */
export function panelIdsForCloseOthers(openPanelIds: readonly string[], keepPanelId: string): string[] {
  return openPanelIds.filter((id) => id !== keepPanelId);
}

// --------------------------------------------- hierarchy title (forms)
// A form panel's header shows its hierarchy — entity › record — as
// clickable segments. Dockview titles are flat tab labels, so the
// breadcrumb is the library's own header content, built on the panel
// header: each segment names a level, and clicking a level navigates
// up to / brings forward that level.

export interface HierarchySegment {
  /** "entity" — the level up (the entity's list / panel);
   * "record" — this form's own record. */
  level: "entity" | "record";
  label: string;
}

export function formHierarchy(entityLabel: string, recordTitle: string): HierarchySegment[] {
  return [
    { level: "entity", label: entityLabel },
    { level: "record", label: recordTitle },
  ];
}

/** The breadcrumb as it renders in a header: "Entity › Record". */
export function hierarchyTitle(segments: readonly HierarchySegment[]): string {
  return segments.map((s) => s.label).join(" › ");
}

// ------------------------------------------------- front / z-order
// The front rule (0.8.4): a panel that is OPENED — newly added or
// focused through an open path — comes to the FRONT of the
// floating z-order and becomes the active panel; it never opens
// behind a panel that was already there. The z-order is kept as a
// list of panel ids, back to front (the LAST id is the front-most
// panel): opening or focusing a panel moves its id to the end.
// Restore applies the same rule to the saved active panel, so the
// panel that was active when the layout was saved is the front
// panel after a reload. Pure.

export function bringPanelToFront(zOrder: readonly string[], panelId: string): string[] {
  if (!panelId) return [...zOrder];
  return [...zOrder.filter((id) => id !== panelId), panelId];
}

/** The front-most panel in a z-order (the last id), or null when
 * no panel is open. */
export function frontPanelId(zOrder: readonly string[]): string | null {
  return zOrder.length > 0 ? zOrder[zOrder.length - 1]! : null;
}

// --------------------------------------------------------- keyboard
// The keyboard layer rides the engine's focus events: focus order is
// the panels' own order (no roving tabindex), and Escape closes the
// ACTIVE panel. Escape closes it regardless of which field inside
// the panel has focus (0.8.4) — focus inside a form input or
// textarea does not swallow it; the only things that take Escape
// first are Ask (when open) and an open overlay (a menu, a dialog,
// or the engine's own context-menu popover), whose own Escape
// handling runs instead.

export function escapeClosesPanel(args: { overlayOpen: boolean; askOpen: boolean; activePanelId: string | null }): boolean {
  if (args.overlayOpen || args.askOpen) return false;
  return args.activePanelId != null && args.activePanelId !== "";
}

// ------------------------------------------------- header actions
// The panel header's declared action set, in order. The framework
// provides the chrome (tab, close cross, group maximize/restore);
// the library's own controls render in the framework's header-action
// slot. `own` actions are the library's; `framework` actions are
// driven through the engine's panel API, never re-implemented.

export interface PanelHeaderAction {
  action: "back" | "dockLeft" | "dockRight" | "undock" | "editQuery" | "refresh" | "export" | "maximize" | "close";
  label: string;
  providedBy: "library" | "framework";
}

export const PANEL_HEADER_ACTIONS: PanelHeaderAction[] = [
  { action: "back", label: "Back", providedBy: "library" },
  { action: "dockLeft", label: "Dock left", providedBy: "library" },
  { action: "dockRight", label: "Dock right", providedBy: "library" },
  { action: "undock", label: "Undock", providedBy: "library" },
  { action: "editQuery", label: "Edit query", providedBy: "library" },
  { action: "refresh", label: "Refresh", providedBy: "library" },
  { action: "export", label: "Export", providedBy: "library" },
  { action: "maximize", label: "Maximize / restore", providedBy: "framework" },
  { action: "close", label: "Close", providedBy: "framework" },
];

// ------------------------------------------- hierarchy navigation
// What clicking a hierarchy segment does: the entity level navigates
// UP (the entity opens as its own panel / comes forward); the record
// level brings THIS form forward (focus, never a duplicate).

export type HierarchySegmentAction = "open-entity" | "focus-form";

export function hierarchySegmentAction(segment: HierarchySegment): HierarchySegmentAction {
  return segment.level === "entity" ? "open-entity" : "focus-form";
}

// ------------------------------------------------------ focus order
// The panels' focus order is their layout order — visible panels
// only, in the order the layout lists them. The keyboard layer and
// the framework's focus events both ride this order; there is no
// separate tab sequence to maintain.

export function panelFocusOrder(panels: readonly { id: string; visible: boolean }[]): string[] {
  return panels.filter((p) => p.visible).map((p) => p.id);
}

// ------------------------------------------------- docked grid rule
// How the builder places panels in the docked / desktop grid: a
// two-column arrangement filled column-wise. Panel 0 stands alone;
// panel 1 opens the second column (right of panel 0); every later
// panel stacks BELOW the panel two back — in its own column. The
// rule only ever references an earlier panel in the same column,
// so building any number of panels yields exactly two balanced
// columns of top-level groups: no panel ever splits another
// panel's cell sideways, and no group is squeezed into a sliver.

export interface DockedPanelPosition {
  direction: "right" | "below";
  /** Index (into the visible panel list) of the panel to place
   * relative to — always an earlier panel in the same column. */
  referenceIndex: number;
}

export function dockedPanelPosition(index: number): DockedPanelPosition | null {
  if (index <= 0) return null;
  if (index === 1) return { direction: "right", referenceIndex: 0 };
  return { direction: "below", referenceIndex: index - 2 };
}
