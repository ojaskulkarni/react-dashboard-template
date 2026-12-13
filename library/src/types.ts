// Public data contract for @ojaskulkarni/dashboard-ui.
//
// These types are the shapes the dashboard UI renders and the shapes a
// host project's API must return. They mirror the JSON the reference
// implementation serves from its `getDashboard` action. See
// INTEGRATION.md for the full contract.

export type RecordKind = "master" | "linked" | "transaction" | "activity";

/** Which API entity a panel is bound to; "none" = the panel's own content. */
export type EntityKind = "none" | "master" | "linked" | "transactions" | "activity";

/** How a panel presents its entity. See Panel.mode and PANEL_MODES. */
export type PanelMode = "view" | "lookup" | "graph" | "search";

export type PanelType =
  | "master"
  | "transactions"
  | "pie"
  | "activity"
  | "stat"
  | "chart"
  | "notes"
  | "tasks"
  | "progress"
  | "text"
  | "clock"
  | "list"
  | "query"
  | "feed"
  | "itinerary";

/**
 * A query-result panel's declared spec: which declared table it queries
 * (through the API controller's Lookup), the text/field search, an
 * optional created-date condition (days ago), whether it currently
 * shows its list or its grouped-statistics chart, and the chart group
 * the list is filtered to ("" = all). Persisted with the layout.
 */
export interface QuerySpec {
  entity: RecordKind;
  text: string;
  field: string;
  createdDaysAgo: number | null;
  view: "list" | "chart";
  group: string;
  sqlView?: string;
  /** Related entity kind pulled in through a relationship mapping
   * ("" / absent = none) — set when a supervisor's saved view that
   * uses a relationship is opened or promoted to a panel. */
  related?: string;
  /** The name of the saved view this panel was promoted from
   * ("" / absent = not promoted). The view itself stays in the
   * configuration data; the panel only remembers its name. */
  savedView?: string;
  /** Query-builder conditions (declared field / comparison / value)
   * built in the per-panel query builder; every condition must
   * match (AND semantics). Empty = no conditions. Required
   * (0.8.5, aligned with the space's panel spec — every
   * construction site sets it, so app code needs no
   * `conditions ?? []` deviation when porting). */
  conditions: Array<{
    field: string;
    op: "contains" | "equals" | "starts" | "notcontains" | "empty" | "notempty";
    value: string;
  }>;
}

export type Accent = "indigo" | "teal" | "amber" | "rose" | "slate";
export type ColorScheme = Accent;
/**
 * How the panels on the desktop (right of the docked Data Tree) are
 * arranged. The Data Tree stays docked on the left in every mode —
 * switching modes rearranges only the desktop.
 * - "docked": a grid of panels.
 * - "stacked": one full-width column of panels.
 * - "desktop": the desktop view of the same panels (grid).
 * - "overlap": panels and windows float as windows on the desktop at
 *   their saved geometry (posX/posY/winWidth/winHeight/z on panels,
 *   x/y/width/height/z on windows), beside the docked Data Tree.
 *   Maximize is an overlay state that never writes the geometry, so
 *   Restore returns a panel/window to its exact previous overlap
 *   position and size (see DASHBOARD_BEHAVIOR in ./mvc).
 */
export type LayoutMode = "docked" | "stacked" | "desktop" | "overlap";
export type Density = "comfortable" | "compact";

/**
 * Where clicking an entity (a record in the data tree, a panel, Lookup,
 * Query, or Ask) lands. Chosen in Settings and saved with the layout.
 * - "layout": the record's layout page — its details and related records,
 *   with the edit form closed until the user opens it.
 * - "form": straight to the record's edit form.
 */
export type EntityClickTarget = "form" | "layout";

/**
 * The page background, chosen in Settings independently of the accent
 * color scheme (which only recolors buttons, title bars, and accents).
 * - "light": the white / light background everywhere — page, panels,
 *   window panels, and forms — whatever the device setting is.
 * - "dark": the dark background everywhere.
 * - "system": follow the device's own light/dark setting.
 * Saved with the layout; applied via the data-background attribute on
 * the app root.
 */
export type Background = "light" | "dark" | "system";

/**
 * One panel in the dashboard layout. The whole array is persisted as the
 * layout: array order is the panel position, and `visible`, `span`, and
 * `height` are the panel's open/closed and size state — a closed panel
 * does not render on start, and everything is restored as it was left.
 */
export interface Panel {
  id: string;
  type: PanelType;
  title: string;
  body: string;
  metric: string;
  accent: Accent;
  entity: EntityKind;
  /** 1 = standard width, 2 = wide. */
  span: 1 | 2;
  height: "normal" | "tall";
  visible: boolean;
  values: number[];
  progressValue: number;
  items: { label: string; done: boolean }[];
  masterItems: { name: string; meta: string; linked: string[] }[];
  rows: { date: string; label: string; amount: string; status: string }[];
  segments: { label: string; value: number }[];
  entries: { time: string; text: string }[];
  /** Only for type "query": the declared query this result panel runs. */
  querySpec: QuerySpec | null;
  /** Only for type "feed": the live-feed topic configured for the
   * panel — the panel shows real items fetched from the web for
   * this topic (cached per topic, with the fetch time shown). */
  feedTopic: string;
  /** Persisted panel-mode settings, restored on reload: the Search
   * mode's field + text and the Graph mode's group-by field + style. */
  lookupField: string;
  lookupText: string;
  graphField: string;
  graphStyle: "pie" | "bars";
  /** For a SQL-configured entity: the KEY of the config view the
   * user picked for this panel. Only the key is stored — the SQL
   * itself lives in the separate entity/SQL config, never in the
   * dashboard settings. */
  sqlView?: string;
  /** How this panel's rows render when it shows a grid: "list" —
   * the regular list built into the dashboard; "kendo" — the
   * third-party Telerik Kendo grid, when the host has registered a
   * Kendo renderer with the library (see registerGridRenderer in
   * ./mvc). When Kendo is requested but not available, the panel
   * falls back to the regular list and says so. */
  gridEngine?: "list" | "kendo";
  /** The supervisor's per-panel ownership scope, chosen from the
   * panel's own dropdown: "" = the default for the caller (a
   * supervisor sees all users' data; a non-supervisor sees their
   * own), "all" = all users explicitly, or a username = show that
   * user's ownership scope in this panel. Only a supervisor
   * caller gets the dropdown; the stored value is inert for
   * anyone else. */
  ownerScope?: string;
  /**
   * The panel's mode — how an entity-bound panel presents its entity:
   * "view" (the MVC view, loaded from the controller action),
   * "lookup" (a Lookup over the entity's declared fields), or "graph"
   * (grouped statistics over the entity's fields). Extensible: a new
   * mode is a new union member plus a renderer. Persisted with the
   * layout.
   */
  mode: PanelMode;
  /**
   * Overlap-desktop geometry for the panel itself (position, size,
   * stacking order) — used when the layout mode is "desktop", where
   * the dashboard's own panels float as windows on the desktop.
   * Persisted with the layout like every other panel state, so it is
   * restored exactly as left when the app is reopened. The defaults
   * (24, 24, z 1) mean "not placed yet" — the UI cascades unplaced
   * panels by index.
   */
  posX: number;
  posY: number;
  winWidth: number;
  winHeight: number;
  z: number;
}

/**
 * The caller context: WHO is calling, passed INTO the library's
 * methods — never determined by the library itself. The host MVC
 * app supplies all three values from its own sign-in and claims:
 * the logged-in user, their role, and the supervisor flag (the
 * additional flag that, with the role, marks a supervisor caller).
 * The query methods (Lookup and its variants, the table-row
 * filters), the saved-view methods, and the export/import helpers
 * all take a CallerContext, and the supervisor-gated behavior keys
 * strictly off `caller.supervisor` as passed.
 */
export interface CallerContext {
  /** The logged-in user, as the host supplies it. */
  user: string;
  /** The caller's role, as the host supplies it. */
  role: string;
  /** The supervisor flag, as the host supplies it. */
  supervisor: boolean;
}

/** The per-entity filter configuration, as stored with the
 * dashboard state: entity kind → the field its ownership
 * (created-by) filter uses ("" = no filter for that entity).
 * Managed in Settings → Relationships & filters; adjustable or
 * removable per entity. */
export type OwnershipConfig = Record<string, { field: string }>;

/** A saved view: a named query stored in the configuration data —
 * NOT a panel. A supervisor writes queries for the functions they
 * need, pulling a related entity in through a relationship
 * mapping where the query needs one, and saves them as views. A
 * saved view opens as a view when needed; a supervisor may also
 * promote it to a permanent panel (the panel carries the view's
 * query spec plus this view's name). */
export interface SavedView {
  id: string;
  name: string;
  /** The username of the supervisor who saved the view —
   * provenance that travels with exports/imports between users. */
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
 * how two entities join — the field on the TO entity that points
 * back at the FROM entity. Managed in Settings → Relationships &
 * filters; the contract's RELATIONSHIPS are the defaults a copy
 * starts from. Supervisor queries and the metadata views are
 * built from these mappings. */
export interface RelationshipMapping {
  id: string;
  from: RecordKind;
  to: RecordKind;
  via: string;
  description: string;
}

export interface LinkedRecord {
  id: number;
  label: string;
  detail: string;
}

export interface MasterRecord {
  id: number;
  name: string;
  meta: string;
  detail: string;
  linked: LinkedRecord[];
  /** Creation instant (ISO) — declared in the contract; powers created-date queries. */
  createdAt: string;
}

export interface TransactionRecord {
  id: number;
  masterId: number | null;
  dateLabel: string;
  label: string;
  amount: string;
  status: string;
  detail: string;
  createdAt: string;
}

export interface ActivityRecord {
  id: number;
  timeLabel: string;
  text: string;
  detail: string;
  createdAt: string;
}

export interface TemplateSummary {
  key: string;
  name: string;
  description: string;
  panelCount: number;
  colorScheme: string;
  panels: Panel[];
}

export interface CustomTemplate {
  id: number;
  name: string;
  description: string;
  panels: Panel[];
  colorScheme: string;
  updated_at: string;
}

/**
 * The data tree's view state, persisted with the layout: whether the
 * tree is maximized, which sections are expanded, and which master nodes
 * are expanded (`null` = every master expanded, the first-run default).
 */
export interface DataTreeState {
  maximized: boolean;
  openSections: string[];
  openMasters: number[] | null;
}

/** A screen open in an MDI window: an MVC controller view rendered in
 * the layout as a live component (never an iframe). */
export interface WorkspaceScreen {
  key: string;
  kind: "panel" | "record" | "query" | "tree" | "form" | "settings";
  panelId?: string;
  recordKind?: RecordKind;
  recordId?: number;
  title: string;
  /** For query screens opened by an Ask command: the search to run on open. */
  query?: { entity: RecordKind; text: string; field: string };
  /** For form screens (MVC form pages): the action and entity; the fields come from the declared form metadata.
   * "example" is the standalone example form (interface showcase + form builder) — it renders locally and posts nothing. */
  form?: { action: "create" | "edit"; entity: RecordKind | "example" };
}

/** One MDI window — its own layout of screens, with the same window
 * management as panels: the windows array order is its position, and
 * open / minimized / summary / arrangement / zoom all persist. */
export interface WorkspaceWindow {
  id: string;
  title: string;
  open: boolean;
  minimized: boolean;
  summary: boolean;
  screens: WorkspaceScreen[];
  activeKey: string;
  /** Per-panel navigation history (the screens themselves): Back
   * pops a closed view back open within the same panel — it never
   * leaves the panel. */
  history?: WorkspaceScreen[];
  arrangement: "tabbed" | "docked" | "stacked";
  zoom: number;
  /** Desktop geometry (layoutMode "desktop"): position and size saved with the layout. */
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  z?: number;
}

/** The whole MDI workspace, persisted with the layout.
 * LEGACY (0.8.0): the workspace windows were retired onto the
 * Dockview engine — forms now persist as form panels in the v3
 * layout envelope (see ./dockview: FormPanelDescriptor +
 * migrateWorkspaceToFormPanels). This shape remains in the
 * contract ONLY as the migration source: a host payload that still
 * carries it is read once, migrated into form panels, and never
 * rendered as windows again. New code must not build on it. */
export interface WorkspaceState {
  windows: WorkspaceWindow[];
  maximizedWindowId: string;
}

/** User-defined entity groups plus the user → role table. Records are
 * assigned to groups by key ("master-3", "linked-7", "transaction-2",
 * "activity-5"); a group's `roles` list filters whether the group
 * appears in the layout for the signed-in user's role (empty = all
 * roles). Roles filter the layout only — never a function or a record. */
export interface EntityGroups {
  groups: { id: string; name: string; roles: string[] }[];
  assignments: Record<string, string>;
  users: { username: string; role: string }[];
}

/**
 * Everything the dashboard renders, returned by the host's
 * `getDashboard` controller action. Layout state (panels, maximized
 * panel, tree state, click target, scheme, density) is part of this
 * payload and is written back through `saveLayout` — the host persists
 * it however it likes (the reference implementation uses one row).
 */
export interface DashboardData {
  activeTemplateKey: string;
  activeTemplateName: string;
  panels: Panel[];
  density: Density;
  panelCount: number;
  updatedAt: string;
  builtinTemplates: TemplateSummary[];
  customTemplates: CustomTemplate[];
  masterRecords: MasterRecord[];
  transactions: TransactionRecord[];
  activity: ActivityRecord[];
  lastOpenedKey: string;
  serviceBase: string;
  colorScheme: string;
  /** The chosen page background ("light" | "dark" | "system"). */
  background: string;
  layoutMode: LayoutMode | string;
  entityClickTarget: EntityClickTarget | string;
  /** Whether entity views open in panels; off = full-page, like a browser window, with the panel layout untouched in the background. */
  openViewsInPanels: boolean;
  dataTreeOpen: boolean;
  dataTreeState: DataTreeState;
  /** Id of the maximized panel, "" when none. Persisted with the layout. */
  maximizedPanelId: string;
  workspaceState: WorkspaceState;
  entityGroups: EntityGroups;
  /** Text filter applied to the record lists in the existing layout. */
  layoutFilter: string;
  deploymentMode: string;
  loginUser: string;
  loginConfigured: boolean;
  /** The query configuration data, stored with the dashboard
   * state: the relationship mappings, the per-entity filter
   * configuration, and the saved views. Optional in the type so a
   * host that predates them still satisfies the contract; the
   * helpers treat absent as the contract defaults / empty. */
  relationships?: RelationshipMapping[];
  ownershipConfig?: OwnershipConfig;
  savedViews?: SavedView[];
  /** The panel engine's serialized arrangement (a versioned
   * DockviewLayoutEnvelope JSON string; see ./dockview). Optional so
   * a host that predates the engine round still satisfies the
   * contract — absent/empty means the arrangement is built from the
   * panels. The panels remain the content source of truth. At
   * payload v3 (0.8.0) the envelope ALSO carries the form panels
   * (record forms, declared forms, Settings, Query views) — the
   * whole surface, dashboard panels and form windows alike, runs
   * on the one engine and persists in this one payload. */
  dockviewLayout?: string;
}

/** Arguments accepted by the `saveLayout` controller action. Only the
 * fields present are written; the rest of the saved state is untouched. */
export interface SaveLayoutArgs {
  panels: Panel[];
  density: Density;
  panelCount: number;
  markCustomized?: boolean;
  serviceBase?: string;
  colorScheme?: ColorScheme;
  background?: Background;
  layoutMode?: LayoutMode;
  entityClickTarget?: EntityClickTarget;
  openViewsInPanels?: boolean;
  dataTreeOpen?: boolean;
  dataTreeState?: DataTreeState;
  maximizedPanelId?: string;
  workspaceState?: WorkspaceState;
  entityGroups?: EntityGroups;
  layoutFilter?: string;
  /** The query configuration: relationship mappings, per-entity
   * filter configuration, and saved views (Settings →
   * Relationships & filters; the Query window's saved views). */
  relationships?: RelationshipMapping[];
  ownershipConfig?: OwnershipConfig;
  savedViews?: SavedView[];
  /** The panel engine's serialized arrangement (versioned envelope
   * JSON; arrangement only — the panels stay authoritative). */
  dockviewLayout?: string;
}
