// Public data contract for @ojaskulkarni/dashboard-ui.
//
// These types are the shapes the dashboard UI renders and the shapes a
// host project's API must return. They mirror the JSON the reference
// implementation serves from its `getDashboard` action. See
// INTEGRATION.md for the full contract.

export type RecordKind = "master" | "linked" | "transaction" | "activity";

/** Which API entity a panel is bound to; "none" = the panel's own content. */
export type EntityKind = "none" | "master" | "linked" | "transactions" | "activity";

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
  | "query";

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
}

export type Accent = "indigo" | "teal" | "amber" | "rose" | "slate";
export type ColorScheme = Accent;
export type LayoutMode = "docked" | "stacked" | "overlap";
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
  kind: "panel" | "record" | "query" | "tree" | "form";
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
  arrangement: "tabbed" | "docked" | "stacked";
  zoom: number;
  /** Overlap desktop geometry (layoutMode "overlap"): position, size, stacking order. */
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  z?: number;
}

/** The whole MDI workspace, persisted with the layout. */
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
  dataTreeOpen?: boolean;
  dataTreeState?: DataTreeState;
  maximizedPanelId?: string;
  workspaceState?: WorkspaceState;
  entityGroups?: EntityGroups;
  layoutFilter?: string;
}
