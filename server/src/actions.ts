// Actions for the React Dashboard Template.
//
// The dashboard's live state (active template, current panel layout,
// density, and how many panels to show) is stored in a singleton
// `dashboard_state` row, so the layout the user builds is exactly what
// they find when they come back. Built-in templates live here as layout
// definitions; templates the user saves from their own layout are stored
// as rows in `custom_templates`.

import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { asc, eq, sql } from "drizzle-orm";
import { privileged } from "@space/privileged";
import * as schema from "./schema";

// ----------------------------------------------------------------
// Ask prompt configuration — the demo host's mirror of the library's
// AskPromptConfig (library/src/ask.ts). Ask's model prompts are
// built by buildAskPrompt under ASK_PROMPT_RULES: instruction first,
// declared context only (the contract, the caller's question, the
// retrieved source text), labeled sections, constrained output
// (item cap, verbatim URLs). A deployed host adjusts the templates,
// the included context, and the rule settings through its contract
// document's askPromptConfig — configuration, no code change; this
// mirror is the demo host's copy of those defaults, and in this demo
// the configuration itself is editable in Settings → Ask prompt
// configuration (persisted on the dashboard_state row's
// ask_prompt_config column via saveAskPromptConfig and read back by
// effectiveAskPromptConfig for every prompt the server builds).
const ASK_PROMPT_CONFIG = {
  templates: {
    webSearch: "Extract the real items about \"{topic}\" from the web search output below.",
    feedDistill: "Extract the latest real items about \"{topic}\" from the web search output below.",
    imageQuestion: "Answer the question about the attached image. Extract any text the image shows exactly as written.",
  },
  include: { sourceText: true, userQuestion: true },
  rules: { maxItems: 8, requireVerbatimUrls: true, declaredContextOnly: true },
};
type AskPromptConfigT = typeof ASK_PROMPT_CONFIG;

// The stored prompt configuration's shape — the same AskPromptConfig
// the library declares, validated at the action boundary. Settings →
// Ask prompt configuration edits exactly this object; the
// saveAskPromptConfig action persists it on the dashboard_state row
// (ask_prompt_config column) and every Ask prompt is then built from
// it, so the prompt feature is configurable in the app itself, not
// only in a host's contract document.
const askPromptConfigSchema = z.object({
  templates: z.object({
    webSearch: z.string().trim().min(1).max(500),
    feedDistill: z.string().trim().min(1).max(500),
    imageQuestion: z.string().trim().min(1).max(500),
  }),
  include: z.object({ sourceText: z.boolean(), userQuestion: z.boolean() }),
  rules: z.object({
    maxItems: z.number().int().min(1).max(20),
    requireVerbatimUrls: z.boolean(),
    declaredContextOnly: z.boolean(),
  }),
});

// Parse the stored JSON over the defaults: "" (never configured) and
// anything malformed fall back to the declared defaults, field by
// field, exactly like the library's mergeAskPromptConfig.
function parseAskPromptConfig(json: string): AskPromptConfigT {
  if (!json || !json.trim()) return ASK_PROMPT_CONFIG;
  try {
    const raw = JSON.parse(json) as Partial<AskPromptConfigT>;
    return {
      templates: { ...ASK_PROMPT_CONFIG.templates, ...(raw.templates ?? {}) },
      include: { ...ASK_PROMPT_CONFIG.include, ...(raw.include ?? {}) },
      rules: { ...ASK_PROMPT_CONFIG.rules, ...(raw.rules ?? {}) },
    };
  } catch {
    return ASK_PROMPT_CONFIG;
  }
}

async function effectiveAskPromptConfig(ctx: Ctx): Promise<AskPromptConfigT> {
  const state = await ensureState(ctx);
  return parseAskPromptConfig(state.askPromptConfig);
}

function buildAskPrompt(
  kind: "webSearch" | "feedDistill" | "imageQuestion",
  vars: { topic?: string; question?: string; sourceText?: string },
  config: AskPromptConfigT = ASK_PROMPT_CONFIG,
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

const askItemsSchema = z.object({
  items: z.array(
    z.object({
      title: z.string(),
      url: z.string(),
      source: z.string(),
      publishedLabel: z.string(),
    }),
  ),
});

// ---------------------------------------------------------------- panels

const itemSchema = z.object({
  label: z.string().max(120),
  done: z.boolean(),
});
const masterItemSchema = z.object({
  name: z.string().max(120),
  meta: z.string().max(120),
  linked: z.array(z.string().max(120)).max(12),
});
const rowSchema = z.object({
  date: z.string().max(40),
  label: z.string().max(160),
  amount: z.string().max(40),
  status: z.string().max(40),
});
const segmentSchema = z.object({
  label: z.string().max(80),
  value: z.number().min(0).max(100000),
});
const entrySchema = z.object({
  time: z.string().max(40),
  text: z.string().max(200),
});

// A query-result panel's declared spec: which declared table it queries
// (through the API controller's Lookup), the text/field search, an
// optional created-date condition (days ago), whether it currently
// shows its list or its grouped-statistics chart, and the chart group
// the list is filtered to ("" = all). Persisted with the layout like
// every other panel state.
const querySpecSchema = z.object({
  entity: z.enum(["master", "linked", "transaction", "activity"]),
  text: z.string().max(120).default(""),
  field: z.string().max(40).default(""),
  createdDaysAgo: z.number().int().min(0).max(3650).nullable().default(null),
  view: z.enum(["list", "chart"]).default("list"),
  group: z.string().max(80).default(""),
  sqlView: z.string().max(40).default(""),
  // The related entity this query pulls in through a relationship
  // mapping ("" = none) — set when a supervisor's saved view that
  // uses a relationship is opened or promoted to a panel.
  related: z.string().max(40).default(""),
  // The name of the saved view this panel was promoted from
  // ("" = not promoted from a saved view). The view itself stays in
  // the configuration data (dashboard_state.saved_views); the panel
  // only remembers its name.
  savedView: z.string().max(80).default(""),
  // Query-builder conditions (field / comparison / value) built in
  // the per-panel query builder: every condition must match (AND).
  // The panel's results are its query's results — editing the
  // conditions in the panel's builder updates the panel.
  conditions: z
    .array(
      z.object({
        field: z.string().max(40),
        op: z.enum(["contains", "equals", "starts", "notcontains", "empty", "notempty"]),
        value: z.string().max(120),
      }),
    )
    .max(8)
    .default([]),
});

export const panelSchema = z.object({
  id: z.string().min(1).max(64),
  type: z.enum([
    "master",
    "transactions",
    "pie",
    "activity",
    "stat",
    "chart",
    "notes",
    "tasks",
    "progress",
    "text",
    "clock",
    "list",
    "query",
    "feed",
    "itinerary",
  ]),
  title: z.string().min(1).max(80),
  body: z.string().max(800).default(""),
  metric: z.string().max(60).default(""),
  accent: z.enum(["indigo", "teal", "amber", "rose", "slate"]).default("indigo"),
  // Which API entity this panel is bound to. Configurable per panel in
  // Settings; stored in the layout JSON, so it persists and travels with
  // any template saved from the layout. "none" = the panel's own content.
  entity: z.enum(["none", "master", "linked", "transactions", "activity"]).default("none"),
  // Typed exactly as the library contract types it (Panel.span in
  // library/src/types.ts): the literal union 1 | 2 — 1 = standard
  // width, 2 = wide — not a general number. The two typings were
  // aligned in library 0.6.0 (the contract's typing won).
  span: z.union([z.literal(1), z.literal(2)]).default(1),
  height: z.enum(["normal", "tall"]).default("normal"),
  visible: z.boolean().default(true),
  values: z.array(z.number().min(0).max(100)).max(24).default([]),
  progressValue: z.number().min(0).max(100).default(0),
  items: z.array(itemSchema).max(30).default([]),
  masterItems: z.array(masterItemSchema).max(20).default([]),
  rows: z.array(rowSchema).max(30).default([]),
  segments: z.array(segmentSchema).max(10).default([]),
  entries: z.array(entrySchema).max(30).default([]),
  // Only for type "query": the declared query this result panel runs.
  querySpec: querySpecSchema.nullable().default(null),
  // Only for type "feed": the live-feed topic configured for the
  // panel (in Settings / the panel editor) — e.g. "ODA food safety".
  // The panel shows real items fetched from the web for this topic.
  feedTopic: z.string().max(120).default(""),
  // Persisted panel-mode settings, restored on reload like the rest
  // of the panel: the Search (lookup) mode's field + text, and the
  // Graph mode's group-by field + chart style.
  lookupField: z.string().max(60).default(""),
  lookupText: z.string().max(120).default(""),
  graphField: z.string().max(60).default(""),
  graphStyle: z.enum(["pie", "bars"]).default("pie"),
  // For a SQL-configured entity: the KEY of the config view picked
  // for this panel — a selection only; the SQL itself lives in the
  // separate entity/SQL config, never in the dashboard settings.
  sqlView: z.string().max(40).default(""),
  // How this panel's rows render when it shows a grid: "list" — the
  // regular list built into the dashboard; "kendo" — the third-party
  // Telerik Kendo grid, when the host has registered a Kendo renderer
  // (the library's grid seam). When Kendo is requested but not
  // available, the panel falls back to the regular list and says so.
  gridEngine: z.enum(["list", "kendo"]).default("list"),
  // The supervisor's per-panel ownership scope, chosen from the
  // panel's own dropdown: "" = the default for the caller (a
  // supervisor sees all users' data; a non-supervisor sees their
  // own), "all" = all users explicitly, or a username = show that
  // user's ownership scope in this panel. Only a supervisor caller
  // gets the dropdown; the stored value is inert for anyone else.
  ownerScope: z.string().max(60).default(""),
  // Overlap-desktop geometry for the panel itself: in the Overlap
  // layout the dashboard's own panels float as windows on the desktop
  // (position, size, stacking order), and — like every other layout
  // state — this is stored in the layout JSON and restored exactly as
  // left when the app is reopened. The defaults (24,24 / z 1) mean
  // "not placed yet": the client cascades unplaced panels by index.
  // The panel's mode: how an entity-bound panel presents its entity.
  // "view" — the MVC view itself, loaded from the controller action;
  // "lookup" — a Lookup over the entity's declared fields; "graph" —
  // grouped statistics over the entity's fields. The list is
  // extensible: a new mode is a new enum value plus a renderer.
  // Stored with the layout like everything else.
  mode: z.enum(["view", "lookup", "graph", "search"]).default("view"),
  posX: z.number().min(-200).max(4000).default(24),
  posY: z.number().min(-100).max(4000).default(24),
  winWidth: z.number().min(280).max(2400).default(560),
  winHeight: z.number().min(200).max(2000).default(360),
  z: z.number().int().min(0).max(9999).default(1),
});
export type Panel = z.infer<typeof panelSchema>;

const panelListSchema = z.array(panelSchema).max(12);

// ------------------------------------------------------- built-in layouts

function p(partial: Partial<Panel> & Pick<Panel, "id" | "type" | "title">): Panel {
  return {
    body: "",
    metric: "",
    accent: "indigo",
    entity: "none",
    span: 1,
    height: "normal",
    visible: true,
    values: [],
    progressValue: 0,
    items: [],
    masterItems: [],
    rows: [],
    segments: [],
    entries: [],
    querySpec: null,
    feedTopic: "",
    lookupField: "",
    lookupText: "",
    graphField: "",
    graphStyle: "pie" as const,
    sqlView: "",
    gridEngine: "list" as const,
    ownerScope: "",
    mode: "view",
    posX: 24,
    posY: 24,
    winWidth: 560,
    winHeight: 360,
    z: 1,
    ...partial,
  };
}

const masterPanel = (id: string, title = "Master Data & Linked Records") =>
  p({
    id,
    type: "master",
    title,
    span: 2,
    accent: "indigo",
    entity: "master",
    body: "Everything the API returns, in one place: master records first, each with its linked records underneath. Edit this panel to rename the groups for your own data.",
    masterItems: [
      {
        name: "Master: Clients",
        meta: "Primary table · from API",
        linked: ["Linked: Contacts", "Linked: Addresses", "Linked: Tags"],
      },
      {
        name: "Master: Products",
        meta: "Primary table · from API",
        linked: ["Linked: Variants / SKUs", "Linked: Categories", "Linked: Suppliers"],
      },
      {
        name: "Master: Projects",
        meta: "Primary table · from API",
        linked: ["Linked: Tasks", "Linked: Files", "Linked: Members"],
      },
    ],
  });

const transactionsPanel = (id: string, title = "Transactions · Subsidiary Detail") =>
  p({
    id,
    type: "transactions",
    title,
    span: 2,
    accent: "teal",
    entity: "transactions",
    body: "Ledger-style detail lines that sit under the master data. Replace these sample lines with your own entries.",
    rows: [
      { date: "Entry 01", label: "Subsidiary line — opening entry", amount: "0.00", status: "Sample" },
      { date: "Entry 02", label: "Subsidiary line — linked to Master: Clients", amount: "0.00", status: "Sample" },
      { date: "Entry 03", label: "Subsidiary line — linked to Master: Products", amount: "0.00", status: "Sample" },
      { date: "Entry 04", label: "Subsidiary line — adjustment", amount: "0.00", status: "Sample" },
    ],
  });

const piePanel = (id: string, title = "Breakdown") =>
  p({
    id,
    type: "pie",
    title,
    accent: "amber",
    entity: "master",
    body: "Linked records + transactions per master record, computed live from the API data.",
    segments: [
      { label: "Category A", value: 40 },
      { label: "Category B", value: 30 },
      { label: "Category C", value: 20 },
      { label: "Category D", value: 10 },
    ],
  });

const activityPanel = (id: string, title = "Activity Log") =>
  p({
    id,
    type: "activity",
    title,
    accent: "rose",
    entity: "activity",
    entries: [
      { time: "Start", text: "Dashboard created from the template" },
      { time: "Next", text: "Connect your data or edit the panels to make it yours" },
      { time: "Tip", text: "Open Settings to switch templates or change how many panels show" },
    ],
  });

const colorSchemeSchema = z.enum(["indigo", "teal", "amber", "rose", "slate"]);
export type ColorScheme = z.infer<typeof colorSchemeSchema>;

// The page background, independent of the accent color scheme: "light"
// forces the white / light palette, "dark" forces the dark palette, and
// "system" follows the device's light/dark setting.
const backgroundSchema = z.enum(["light", "dark", "system"]);
export type Background = z.infer<typeof backgroundSchema>;

const layoutModeSchema = z.enum(["docked", "stacked", "desktop", "overlap"]);
export type LayoutMode = z.infer<typeof layoutModeSchema>;

const entityClickTargetSchema = z.enum(["form", "layout"]);
export type EntityClickTarget = z.infer<typeof entityClickTargetSchema>;

// The data tree's view state, stored as JSON with the layout: whether it
// is maximized, which sections are expanded, and which master nodes are
// expanded (null = every master expanded, the first-run default).
const dataTreeStateSchema = z.object({
  maximized: z.boolean(),
  openSections: z.array(z.string().max(40)).max(12),
  openMasters: z.array(z.number().int()).max(500).nullable(),
});
export type DataTreeState = z.infer<typeof dataTreeStateSchema>;
const DATA_TREE_STATE_DEFAULT: DataTreeState = {
  maximized: false,
  openSections: ["root", "transactions", "activity"],
  openMasters: null,
};
function parseTreeState(json: string): DataTreeState {
  try {
    const parsed = dataTreeStateSchema.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : DATA_TREE_STATE_DEFAULT;
  } catch {
    return DATA_TREE_STATE_DEFAULT;
  }
}

// The MDI workspace state, stored as JSON with the layout. A screen is an
// MVC controller view opened inside the layout (rendered in the page as a
// component — never an iframe): a panel view, a record's Details/Edit
// view, the Query view, or the Data Tree view.
const workspaceScreenSchema = z.object({
  key: z.string().min(1).max(80),
  kind: z.enum(["panel", "record", "query", "tree", "form", "settings"]),
  panelId: z.string().max(64).optional(),
  recordKind: z.enum(["master", "linked", "transaction", "activity"]).optional(),
  recordId: z.number().int().optional(),
  title: z.string().max(120),
  // For form screens (the demo MVC form pages): the form's action and
  // the entity it works on — its fields come from the declared form
  // metadata (SCREEN_FORMS).
  form: z
    .object({
      action: z.enum(["create", "edit"]),
      // "example" is the standalone example form (interface showcase +
      // form builder) — it renders locally and posts nothing.
      entity: z.enum(["master", "linked", "transaction", "activity", "example"]),
    })
    .optional(),
  // For query screens opened by an Ask command: the search to run on
  // open — entity, term, and the named field to search on.
  query: z
    .object({
      entity: z.enum(["master", "linked", "transaction", "activity"]),
      text: z.string().max(120),
      field: z.string().max(40),
    })
    .optional(),
});
// Multiple windows can be open at once — each window is its own layout
// with its own tabs, arrangement, and zoom. Windows get the same window
// management as panels: they can be closed (open = false — the window
// and its screens stay saved and can be reopened from Settings) and one
// window at a time can be maximized.
const workspaceWindowSchema = z.object({
  id: z.string().min(1).max(40),
  title: z.string().min(1).max(60),
  open: z.boolean(),
  // Minimized windows collapse to their title bar; the windows array
  // order is the windows' position, so moving a window persists too.
  minimized: z.boolean(),
  // Summary presentation: instead of its live screens, the window shows
  // a read-only summary (totals, a breakdown chart, and a simple search)
  // of the data its screens work with.
  summary: z.boolean(),
  screens: z.array(workspaceScreenSchema).max(12),
  activeKey: z.string().max(80),
  // Per-panel navigation history (the screens themselves): navigating
  // to another view closes the current one and pushes it here, and
  // Back pops it back open — Back navigates WITHIN the same
  // panel/window and never leaves it. Defaults keep windows saved
  // before this field existed valid.
  history: z.array(workspaceScreenSchema).max(25).default([]),
  arrangement: z.enum(["tabbed", "docked", "stacked"]),
  zoom: z.number().min(0.5).max(1.5),
  // Overlap (free-floating desktop) geometry — used when the layout
  // mode is "overlap": the window's position and size on the desktop
  // canvas and its stacking order (z). Clicking a window raises its z
  // above every other window; dragging its title bar moves x/y;
  // dragging its corner resizes width/height. All persist with the
  // layout like every other window state. Defaults keep windows saved
  // before this field existed valid — they cascade on first overlap.
  x: z.number().min(-200).max(4000).default(24),
  y: z.number().min(-100).max(4000).default(24),
  width: z.number().min(300).max(2400).default(640),
  height: z.number().min(240).max(2000).default(520),
  z: z.number().int().min(0).max(9999).default(1),
});
const workspaceStateSchema = z.object({
  windows: z.array(workspaceWindowSchema).max(24),
  maximizedWindowId: z.string().max(40),
});
export type WorkspaceState = z.infer<typeof workspaceStateSchema>;
export type WorkspaceWindow = z.infer<typeof workspaceWindowSchema>;
const WORKSPACE_STATE_DEFAULT: WorkspaceState = { windows: [], maximizedWindowId: "" };
function parseWorkspaceState(json: string): WorkspaceState {
  try {
    const parsed = workspaceStateSchema.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : WORKSPACE_STATE_DEFAULT;
  } catch {
    return WORKSPACE_STATE_DEFAULT;
  }
}

// Entity groups: named groups plus an assignment map from a record key
// ("master-3", "linked-7", "transaction-2", "activity-5") to a group id.
// Records with no assignment are ungrouped.
const entityGroupsSchema = z.object({
  groups: z
    .array(
      z.object({
        id: z.string().min(1).max(40),
        name: z.string().min(1).max(60),
        // Roles that see this group in the layout (tree, Lookup). Empty =
        // every role sees it. Roles filter the layout only — they never
        // lock a function or a record.
        roles: z.array(z.string().max(40)).max(12).default([]),
      }),
    )
    .max(24),
  assignments: z.record(z.string().max(80), z.string().max(40)),
  // The user → role table. One user is added by default; a user has a
  // role, and the signed-in user's role decides which groups the layout
  // shows.
  users: z
    .array(z.object({ username: z.string().min(1).max(60), role: z.string().min(1).max(40) }))
    .max(24)
    .default([]),
});
export type EntityGroups = z.infer<typeof entityGroupsSchema>;
const ENTITY_GROUPS_DEFAULT: EntityGroups = {
  groups: [],
  assignments: {},
  users: [{ username: "owner", role: "Admin" }],
};
function parseEntityGroups(json: string): EntityGroups {
  try {
    const parsed = entityGroupsSchema.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : ENTITY_GROUPS_DEFAULT;
  } catch {
    return ENTITY_GROUPS_DEFAULT;
  }
}

// ------------------------------------------------- query configuration
// The query configuration data — relationship mappings, the
// per-entity filter configuration, and saved views — stored with the
// dashboard state (its own columns, separate from the layout JSON),
// managed in Settings → Relationships & filters, and exportable /
// importable between users as one JSON file. Supervisor queries and
// the metadata views are built from these mappings.

const entityKindSchema = z.enum(["master", "linked", "transaction", "activity"]);

const relationshipMappingSchema = z.object({
  id: z.string().min(1).max(40),
  from: entityKindSchema,
  to: entityKindSchema,
  // The field on the TO entity that points back at the FROM entity
  // (the foreign key, e.g. linked.masterId).
  via: z.string().min(1).max(60),
  description: z.string().max(200).default(""),
});
export type RelationshipMapping = z.infer<typeof relationshipMappingSchema>;

// The contract's declared default mappings — what a copy uses until
// its own mappings are saved in Settings. Mirrors RELATIONSHIPS in
// the client contract / the library.
const RELATIONSHIP_DEFAULTS: RelationshipMapping[] = [
  { id: "rel-master-linked", from: "master", to: "linked", via: "masterId", description: "A master record owns its linked records." },
  { id: "rel-master-transaction", from: "master", to: "transaction", via: "masterId", description: "Transactions may belong to a master record (nullable — unassigned transactions exist)." },
];
function parseRelationships(json: string): RelationshipMapping[] {
  if (!json || !json.trim()) return RELATIONSHIP_DEFAULTS;
  try {
    const parsed = z.array(relationshipMappingSchema).max(40).safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : RELATIONSHIP_DEFAULTS;
  } catch {
    return RELATIONSHIP_DEFAULTS;
  }
}

// Per-entity filter configuration: entity kind → the field the
// entity's ownership (created-by) filter uses. A kind absent from
// the record uses the contract default (the created-by field); a
// kind mapped to "" has NO ownership filter. Managed in Settings →
// Relationships & filters; adjustable or removable per entity.
const ownershipConfigSchema = z.record(z.string().max(40), z.object({ field: z.string().max(60) }));
export type OwnershipConfig = z.infer<typeof ownershipConfigSchema>;
function parseOwnershipConfig(json: string): OwnershipConfig {
  try {
    const parsed = ownershipConfigSchema.safeParse(JSON.parse(json || "{}"));
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

// A saved view: a named query a supervisor wrote — through the
// relationship mappings where it pulls in a related entity — stored
// in the configuration data. It is NOT a panel: it opens as a view
// when needed, and a supervisor may promote it to a permanent panel
// (the panel then carries the query spec plus this view's name).
const savedViewSchema = z.object({
  id: z.string().min(1).max(40),
  name: z.string().min(1).max(80),
  // The username of the supervisor who saved the view — provenance
  // that travels with the view when it is exported and imported by
  // another user.
  owner: z.string().max(60).default(""),
  entity: entityKindSchema,
  // The related entity pulled in through a relationship mapping
  // ("" = the query stands on its own entity).
  related: z.string().max(40).default(""),
  field: z.string().max(40).default(""),
  text: z.string().max(120).default(""),
  createdDaysAgo: z.number().int().min(0).max(3650).nullable().default(null),
  sqlView: z.string().max(40).default(""),
  // Query-builder conditions the view was built with (AND
  // semantics) — opening the view rebuilds the same query, and
  // promoting it to a panel carries the conditions into the panel.
  conditions: z
    .array(
      z.object({
        field: z.string().max(40),
        op: z.enum(["contains", "equals", "starts", "notcontains", "empty", "notempty"]),
        value: z.string().max(120),
      }),
    )
    .max(8)
    .default([]),
});
export type SavedView = z.infer<typeof savedViewSchema>;
function parseSavedViews(json: string): SavedView[] {
  try {
    const parsed = z.array(savedViewSchema).max(60).safeParse(JSON.parse(json || "[]"));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

interface BuiltinTemplate {
  key: string;
  name: string;
  description: string;
  panelCount: number;
  colorScheme: ColorScheme;
  panels: Panel[];
}

const BUILTIN_TEMPLATES: BuiltinTemplate[] = [
  {
    // The start layout — the main dashboard: the Data Tree docked on
    // the left as a thin menu (the dock is part of the dashboard, not
    // a panel), and the desktop on the right holding the panels. The
    // first screen is useful on its own: a row of four chart panels
    // with sensible defaults (each bound to a declared entity, each
    // clickable through to the underlying records), then the Query
    // View panel. Both the tree and the panels can be hidden and
    // reopened from the View menu. It is the fallback template, so a
    // fresh copy and a reset land here.
    key: "desktop-start",
    name: "Desktop — Start",
    description:
      "The main dashboard: the Data Tree docked on the left as a thin menu, the desktop on the right opening on a row of four charts — records per master, transaction amounts, transactions by status, and activity over time — each clickable through to its records, with the Query View panel below. Hide the Data Tree or any panel and reopen it from the View menu.",
    panelCount: 5,
    colorScheme: "indigo",
    panels: [
      p({
        id: "ds-pie-masters",
        type: "pie",
        title: "Records by master",
        span: 1,
        accent: "indigo",
        entity: "master",
        body: "Linked records + transactions per master record, computed live. Click a slice to open the master record.",
      }),
      p({
        id: "ds-chart-transactions",
        type: "chart",
        title: "Transaction amounts",
        span: 1,
        accent: "teal",
        entity: "transactions",
        body: "One bar per transaction, from the amount on each record. Click a bar to open the transaction.",
      }),
      p({
        id: "ds-pie-status",
        type: "pie",
        title: "Transactions by status",
        span: 1,
        accent: "amber",
        entity: "transactions",
        body: "Transactions grouped by their status. Click a slice to open the record behind it.",
      }),
      p({
        id: "ds-chart-activity",
        type: "chart",
        title: "Activity over time",
        span: 1,
        accent: "rose",
        entity: "activity",
        body: "Activity entries grouped by when they happened. Click a bar to open the entry.",
      }),
      p({
        id: "ds-query",
        type: "query",
        title: "Query View",
        span: 2,
        accent: "teal",
        body: "The Query View — a panel of its own on the desktop. Search any declared table here and open records from the results; their forms open on the desktop.",
        querySpec: { entity: "master", text: "", field: "", createdDaysAgo: null, view: "list" as const, group: "", sqlView: "", related: "", savedView: "", conditions: [] },
      }),
    ],
  },
  {
    key: "desktop-overview",
    name: "Desktop Overview",
    description:
      "The base layout: four panels in four boxes on the desktop — master data top-left, the breakdown top-right, transaction / subsidiary detail bottom-left, and the activity log bottom-right.",
    panelCount: 4,
    colorScheme: "indigo",
    panels: [
      { ...masterPanel("ov-master"), span: 1 },
      { ...piePanel("ov-pie"), span: 1 },
      { ...transactionsPanel("ov-transactions"), span: 1 },
      { ...activityPanel("ov-activity"), span: 1 },
    ],
  },
  {
    key: "compact-pair",
    name: "Compact Pair",
    description: "Just two sections: the master + linked data panel and the activity log beside it.",
    panelCount: 2,
    colorScheme: "teal",
    panels: [masterPanel("cp-master"), activityPanel("cp-activity")],
  },
  {
    key: "full-board",
    name: "Full Board · Six Panels",
    description:
      "The full six-section board: master + linked data, pie breakdown, bar chart, transactions, activity log, and a progress panel.",
    panelCount: 6,
    colorScheme: "rose",
    panels: [
      masterPanel("fb-master"),
      piePanel("fb-pie"),
      p({
        id: "fb-chart",
        type: "chart",
        title: "Trend",
        accent: "teal",
        entity: "transactions",
        body: "One bar per transaction, from the amount on each API record.",
        values: [32, 48, 41, 63, 55, 72, 66, 84],
      }),
      transactionsPanel("fb-transactions"),
      activityPanel("fb-activity"),
      p({
        id: "fb-progress",
        type: "progress",
        title: "Completion",
        accent: "indigo",
        body: "How far along the current goal or period is.",
        progressValue: 62,
      }),
    ],
  },
  {
    key: "blank-canvas",
    name: "Blank Canvas",
    description: "One starter panel. Add the rest from the panel library and make it your own.",
    panelCount: 2,
    colorScheme: "slate",
    panels: [
      p({
        id: "bc-start",
        type: "text",
        title: "Start here",
        span: 2,
        accent: "slate",
        body: "This is your canvas. Turn on Customize to edit this panel, add more from the library, then save the layout as your own template in Settings.",
      }),
    ],
  },
];

// ------------------------------------------------- role templates
// Roles are defined per user (Settings → Groups & roles carries the
// user → role table). Each role has a mapping to the tables and forms
// its users most commonly use — that mapping PRIORITIZES: it puts the
// common tables and forms first and creates the role's sample
// entities. It never restricts: by default every table, form, and
// view is accessible and customizable in the panel and the Settings
// layout, whatever the role. A role template bundles that mapping
// with a starting layout; applying one loads the layout AND creates
// the role's sample entities (idempotently — existing rows by name
// are left untouched).
interface RoleTemplate {
  role: string;
  name: string;
  description: string;
  commonEntities: string[];
  templateKey: string;
  sampleMasters: { name: string; meta: string; detail: string; linked: { label: string; detail: string }[] }[];
}

const ROLE_TEMPLATES: RoleTemplate[] = [
  {
    role: "Admin",
    name: "Admin — full board",
    description:
      "Everything up front: master data, charts, transactions, and activity. Common tables for an admin: all of them — the mapping lists them first, nothing is held back.",
    commonEntities: ["master", "linked", "transactions", "activity"],
    templateKey: "full-board",
    sampleMasters: [
      {
        name: "Admin workspace — sample",
        meta: "Role sample · Admin",
        detail: "Created by the Admin role template so the role's common tables and forms can be tried right away.",
        linked: [
          { label: "Sample linked record", detail: "A linked record under the Admin sample master." },
          { label: "Sample checklist", detail: "Second linked record for the Admin sample." },
        ],
      },
    ],
  },
  {
    role: "Manager",
    name: "Manager — overview",
    description:
      "The overview layout: master data with linked records, transactions, and the activity log. A manager's common tables come first; every other table and form stays available.",
    commonEntities: ["master", "transactions", "activity"],
    templateKey: "desktop-overview",
    sampleMasters: [
      {
        name: "Manager workspace — sample",
        meta: "Role sample · Manager",
        detail: "Created by the Manager role template so the role's common tables and forms can be tried right away.",
        linked: [{ label: "Sample team record", detail: "A linked record under the Manager sample master." }],
      },
    ],
  },
  {
    role: "Viewer",
    name: "Viewer — compact pair",
    description:
      "The compact pair: master data and the activity log. A viewer's common tables come first; every other table and form stays available and customizable.",
    commonEntities: ["master", "activity"],
    templateKey: "compact-pair",
    sampleMasters: [
      {
        name: "Viewer workspace — sample",
        meta: "Role sample · Viewer",
        detail: "Created by the Viewer role template so the role's common tables and forms can be tried right away.",
        linked: [{ label: "Sample reference", detail: "A linked record under the Viewer sample master." }],
      },
    ],
  },
];

// ---------------------------------------------------------------- helpers

type Db = ReturnType<Ctx["db"]>;

async function ensureState(ctx: Ctx) {
  const db = ctx.db<typeof schema>() as Db;
  const rows = await db.select().from(schema.dashboardState);
  const existing = rows[0];
  if (existing) return existing;
  const fallback = BUILTIN_TEMPLATES[0]!;
  const [inserted] = await db
    .insert(schema.dashboardState)
    .values({
      id: 1,
      activeTemplateKey: fallback.key,
      activeTemplateName: fallback.name,
      layoutJson: serializePanels(fallback.panels),
      density: "comfortable",
      panelCount: fallback.panelCount,
      serviceBase: "http://localhost:5000",
      colorScheme: fallback.colorScheme,
      layoutMode: "docked",
      entityClickTarget: "layout",
      openViewsInPanels: true,
      dataTreeOpen: true,
      dataTreeState: JSON.stringify(DATA_TREE_STATE_DEFAULT),
      maximizedPanelId: "",
      workspaceState: JSON.stringify(WORKSPACE_STATE_DEFAULT),
      entityGroups: JSON.stringify(ENTITY_GROUPS_DEFAULT),
      layoutFilter: "",
      deploymentMode: "demo",
      loginUser: "",
      loginPass: "",
    })
    .returning();
  if (!inserted) throw new Error("Could not initialise the dashboard state.");
  return inserted;
}

// ---------------------------------------------------- layout payloads
// Saved panel layouts are VERSIONED payloads (library 0.7.0, the
// Dockview engine round; v3 in 0.8.0). Version 1 — every payload
// written before the engine round — is a bare JSON array of
// panels. Version 2 wraps the same panel list in an envelope that
// names the panel engine: { v: 2, engine: "dockview", panels }.
// Version 3 is the same envelope at v: 3 — the payload version the
// form-panel migration (0.8.0) writes; the Dockview arrangement
// envelope (dashboard_state.dockview_layout) is where v3 adds the
// formPanels list. Reading accepts v1, v2, AND v3: older payloads
// migrate in place (their panels load exactly as before and the
// next save rewrites at the current version); an unparseable or
// unknown-version payload resets gracefully to no panels rather
// than wedging the dashboard. The Dockview arrangement itself
// (grid + floating groups) travels separately in
// dashboard_state.dockview_layout — the panels stay the content
// source of truth, the engine layout is arrangement only, so a
// lost or stale engine layout never loses a panel: the client
// rebuilds the arrangement from the panels.
export const LAYOUT_PAYLOAD_VERSION = 3;

export function serializePanels(panels: Panel[]): string {
  return JSON.stringify({ v: LAYOUT_PAYLOAD_VERSION, engine: "dockview", panels });
}

function parsePanels(json: string): Panel[] {
  try {
    const raw: unknown = JSON.parse(json);
    const version = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as { v?: unknown }).v : undefined;
    const list = Array.isArray(raw)
      ? raw
      : raw && typeof raw === "object" && (version === LAYOUT_PAYLOAD_VERSION || version === 2) && Array.isArray((raw as { panels?: unknown }).panels)
        ? (raw as { panels: unknown }).panels
        : null;
    if (!list) return [];
    const parsed = panelListSchema.safeParse(list);
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

async function writeState(
  ctx: Ctx,
  values: Partial<{
    activeTemplateKey: string;
    activeTemplateName: string;
    layoutJson: string;
    density: "comfortable" | "compact";
    panelCount: number;
    lastOpenedKey: string;
    serviceBase: string;
    colorScheme: string;
    background: "light" | "dark" | "system";
    layoutMode: string;
    entityClickTarget: "form" | "layout";
    openViewsInPanels: boolean;
    dataTreeOpen: boolean;
    dataTreeState: string;
    maximizedPanelId: string;
    activePanelId: string;
    workspaceState: string;
    entityGroups: string;
    layoutFilter: string;
    deploymentMode: string;
    loginUser: string;
    loginPass: string;
    askPromptConfig: string;
    dockviewLayout: string;
  }>,
) {
  const db = ctx.db<typeof schema>();
  await ensureState(ctx);
  await db
    .update(schema.dashboardState)
    .set({ ...values, updatedAt: new Date() })
    .where(eq(schema.dashboardState.id, 1));
}

const customTemplateSchema = z.object({
  id: z.number(),
  name: z.string(),
  description: z.string(),
  panels: panelListSchema,
  colorScheme: z.string(),
  updated_at: z.string(),
});

// ------------------------------------------------------------- API records

const linkedRecordSchema = z.object({
  id: z.number(),
  label: z.string(),
  detail: z.string(),
});
const masterRecordSchema = z.object({
  id: z.number(),
  name: z.string(),
  meta: z.string(),
  detail: z.string(),
  linked: z.array(linkedRecordSchema),
  // Creation instant (ISO) — declared in the contract, so the Query
  // window and the agentic interface can run created-date conditions
  // ("created five days ago") through the API controller's Lookup.
  createdAt: z.string(),
});
const transactionSchema = z.object({
  id: z.number(),
  masterId: z.number().nullable(),
  dateLabel: z.string(),
  label: z.string(),
  amount: z.string(),
  status: z.string(),
  detail: z.string(),
  createdAt: z.string(),
});
const activitySchema = z.object({
  id: z.number(),
  timeLabel: z.string(),
  text: z.string(),
  detail: z.string(),
  createdAt: z.string(),
});

// ------------------------------------------------------------ demo dataset
// The demo copy's mock database: a fuller set of demo tables — six master
// tables, their related/linked tables, a dozen transactions tied to the
// masters they belong to, and an activity log — so every feature (panels,
// tree view, lookup, query window and its related charts, Ask) has enough
// related demo data to show. This dataset is demo-only content, requested
// for the public demo copy; the login copy connects to the live API's
// tables instead. Every row stays editable and deletable from its record
// page.

interface DemoMaster {
  name: string;
  meta: string;
  detail: string;
  linked: { label: string; detail: string }[];
}

const DEMO_MASTERS: DemoMaster[] = [
  {
    name: "Master: Clients",
    meta: "Primary table · demo data",
    detail: "The master record for client data. Its linked records hold the contact, address, and tag detail that belongs to each client.",
    linked: [
      { label: "Linked: Contacts", detail: "People at each client: names, roles, and how to reach them. Three contacts are on file for Acme Corp, two for Globex." },
      { label: "Linked: Addresses", detail: "Billing and shipping addresses per client, with the primary address flagged." },
      { label: "Linked: Tags", detail: "Client tags used for grouping: enterprise, priority, and west-region." },
    ],
  },
  {
    name: "Master: Products",
    meta: "Primary table · demo data",
    detail: "The master record for product data, with variants, categories, and suppliers linked underneath.",
    linked: [
      { label: "Linked: Variants / SKUs", detail: "Each product's variants and SKUs, with stock counts per variant." },
      { label: "Linked: Categories", detail: "Category tree the products sit in: Hardware, Software, and Services." },
      { label: "Linked: Suppliers", detail: "Suppliers per product, with lead times in days." },
    ],
  },
  {
    name: "Master: Projects",
    meta: "Primary table · demo data",
    detail: "The master record for project data, with tasks, files, and members linked underneath.",
    linked: [
      { label: "Linked: Tasks", detail: "Open and completed tasks per project, with owners and due dates." },
      { label: "Linked: Files", detail: "Files attached to each project: specs, drawings, and sign-offs." },
      { label: "Linked: Members", detail: "Team members assigned to each project and their roles." },
    ],
  },
  {
    name: "Master: Orders",
    meta: "Primary table · demo data",
    detail: "The master record for customer orders, with order items, shipments, invoices, and returns linked underneath.",
    linked: [
      { label: "Linked: Order Items", detail: "Line items per order: product, quantity, and unit price." },
      { label: "Linked: Shipments", detail: "Shipments per order, with carrier and tracking status." },
      { label: "Linked: Invoices", detail: "Invoices issued per order and their payment state." },
      { label: "Linked: Returns", detail: "Returns per order, with reason codes and refund state." },
    ],
  },
  {
    name: "Master: Employees",
    meta: "Primary table · demo data",
    detail: "The master record for employee data, with departments, roles, and timesheets linked underneath.",
    linked: [
      { label: "Linked: Departments", detail: "Departments and headcount per department." },
      { label: "Linked: Roles", detail: "Roles per employee, with start dates." },
      { label: "Linked: Timesheets", detail: "Weekly timesheet totals per employee." },
    ],
  },
  {
    name: "Master: Vendors",
    meta: "Primary table · demo data",
    detail: "The master record for vendor data, with contracts, purchase orders, and payments linked underneath.",
    linked: [
      { label: "Linked: Contracts", detail: "Active vendor contracts, with renewal dates." },
      { label: "Linked: Purchase Orders", detail: "Purchase orders issued per vendor." },
      { label: "Linked: Payments", detail: "Payments made per vendor and their schedule." },
    ],
  },
];

const DEMO_TRANSACTIONS: { masterName: string | null; dateLabel: string; label: string; amount: string; status: string; detail: string }[] = [
  { masterName: "Master: Clients", dateLabel: "Dec 02", label: "Invoice payment — Acme Corp", amount: "1250.00", status: "Paid", detail: "Payment received against invoice INV-2091 for the Acme Corp onboarding project." },
  { masterName: "Master: Clients", dateLabel: "Dec 03", label: "Subscription renewal — Globex", amount: "499.00", status: "Paid", detail: "Annual subscription renewal for Globex, billed to their primary contact." },
  { masterName: "Master: Products", dateLabel: "Dec 03", label: "Stock purchase — 200 units, Widget Pro", amount: "3400.00", status: "Pending", detail: "Purchase of 200 Widget Pro units from the primary supplier; delivery expected in five days." },
  { masterName: "Master: Projects", dateLabel: "Dec 04", label: "Milestone billing — Website rebuild", amount: "2750.00", status: "Paid", detail: "Second milestone of the website rebuild project, billed on design sign-off." },
  { masterName: "Master: Orders", dateLabel: "Dec 05", label: "Order #1042 — checkout total", amount: "189.99", status: "Paid", detail: "Online order #1042: two items, shipped the same day." },
  { masterName: "Master: Orders", dateLabel: "Dec 05", label: "Order #1043 — checkout total", amount: "259.50", status: "Refunded", detail: "Order #1043 was returned in full; the refund posted to the original payment method." },
  { masterName: "Master: Orders", dateLabel: "Dec 06", label: "Order #1044 — checkout total", amount: "99.00", status: "Pending", detail: "Order #1044 is awaiting payment confirmation." },
  { masterName: "Master: Employees", dateLabel: "Dec 06", label: "Payroll run — December, week 1", amount: "8420.00", status: "Paid", detail: "Weekly payroll for 14 employees across four departments." },
  { masterName: "Master: Vendors", dateLabel: "Dec 07", label: "Vendor payment — office supplies", amount: "640.75", status: "Paid", detail: "Monthly office-supplies payment under the current vendor contract." },
  { masterName: "Master: Products", dateLabel: "Dec 08", label: "Stock purchase — packaging materials", amount: "312.40", status: "Paid", detail: "Packaging materials restock for the warehouse." },
  { masterName: "Master: Projects", dateLabel: "Dec 08", label: "Contractor invoice — QA support", amount: "960.00", status: "Pending", detail: "Contractor invoice for QA support on the website rebuild project." },
  { masterName: null, dateLabel: "Dec 09", label: "Adjustment — bank fee", amount: "15.00", status: "Posted", detail: "Monthly account maintenance fee, not tied to a single master record." },
];

const DEMO_ACTIVITY: { timeLabel: string; text: string; detail: string }[] = [
  { timeLabel: "Dec 05", text: "Order #1042 checked out and shipped", detail: "The shipment for order #1042 left the warehouse with next-day delivery." },
  { timeLabel: "Dec 06", text: "Payroll run completed for December week 1", detail: "Fourteen employees paid; the run is recorded as a transaction under Master: Employees." },
  { timeLabel: "Dec 07", text: "New vendor contract signed — office supplies", detail: "A twelve-month contract with a renewal date next December." },
  { timeLabel: "Dec 08", text: "Inventory count finished for Widget Pro", detail: "Count matched the system total; variants were updated under Master: Products." },
  { timeLabel: "Dec 08", text: "Website rebuild reached its design milestone", detail: "Milestone billing was issued from Master: Projects." },
  { timeLabel: "Dec 09", text: "Invoice INV-2091 issued to Acme Corp", detail: "Issued under Master: Clients and linked to their invoice records." },
  { timeLabel: "Dec 09", text: "Return received for order #1043", detail: "The return is recorded under Master: Orders, with the refund as a transaction." },
  { timeLabel: "Dec 10", text: "Demo database refreshed with the full sample tables", detail: "Six master tables with their linked tables, transactions, and activity — the demo copy's mock data." },
];

// Demo rows carry staggered creation dates so created-date queries
// ("created five days ago") have something to find on a fresh copy:
// masters are created one per day back from today; transactions and
// activity take the date their label names (falling back to a
// days-ago stagger when that date would be in the future).
const demoDateFor = (label: string, fallbackDaysAgo: number): Date => {
  const parsed = new Date(`${label}, ${new Date().getFullYear()} 12:00:00`);
  if (!Number.isNaN(parsed.getTime()) && parsed.getTime() <= Date.now()) return parsed;
  return new Date(Date.now() - fallbackDaysAgo * 86_400_000);
};

// Demo rows carry a creator — the "Created by" extended-profile line
// folded into the record's detail, the same way every extended field
// is stored — so the ownership (created-by) filter has real values to
// bite on in the demo: about half the rows belong to "owner" (the
// demo's default signed-in user) and the rest to two other demo
// users. Rows seeded before this line existed simply have no creator
// recorded, and the filter's rule keeps those visible to everyone.
const DEMO_CREATORS = ["owner", "alex", "priya"];
const demoCreator = (i: number, salt = 0): string => DEMO_CREATORS[(i + salt) % DEMO_CREATORS.length]!;
const withCreator = (detail: string, creator: string): string => `${detail}\nCreated by: ${creator}`;

// Inserts any demo rows that are missing (matched by name / label / text),
// resolving transaction → master relationships by master name. Returns how
// many rows were added. Used for the first-run seed and by the seedDemoData
// action, so both paths share one dataset definition.
async function insertMissingDemoData(ctx: Ctx): Promise<number> {
  const db = ctx.db<typeof schema>();
  let added = 0;
  const masters = await db.select().from(schema.masterRecords);
  const byName = new Map(masters.map((m) => [m.name, m.id]));
  for (const [mi, m] of DEMO_MASTERS.entries()) {
    let masterId = byName.get(m.name);
    if (masterId == null) {
      const [row] = await db
        .insert(schema.masterRecords)
        .values({ name: m.name, meta: m.meta, detail: withCreator(m.detail, demoCreator(mi)), createdAt: new Date(Date.now() - mi * 86_400_000) })
        .returning();
      if (!row) continue;
      masterId = row.id;
      byName.set(m.name, masterId);
      added += 1;
    }
    const existingLinked = await db.select().from(schema.linkedRecords);
    const haveLabels = new Set(existingLinked.filter((l) => l.masterId === masterId).map((l) => l.label));
    for (const [li, l] of m.linked.entries()) {
      if (haveLabels.has(l.label)) continue;
      await db.insert(schema.linkedRecords).values({ masterId, label: l.label, detail: withCreator(l.detail, demoCreator(mi + li, 1)) });
      added += 1;
    }
  }
  const existingTxns = await db.select().from(schema.transactions);
  const haveTxnLabels = new Set(existingTxns.map((t) => t.label));
  for (const [ti, t] of DEMO_TRANSACTIONS.entries()) {
    if (haveTxnLabels.has(t.label)) continue;
    await db.insert(schema.transactions).values({
      masterId: t.masterName ? (byName.get(t.masterName) ?? null) : null,
      dateLabel: t.dateLabel,
      label: t.label,
      amount: t.amount,
      status: t.status,
      detail: withCreator(t.detail, demoCreator(ti, ti % 2)),
      createdAt: demoDateFor(t.dateLabel, ti + 1),
    });
    added += 1;
  }
  const existingActs = await db.select().from(schema.activityEntries);
  const haveActTexts = new Set(existingActs.map((a) => a.text));
  for (const [ai, a] of DEMO_ACTIVITY.entries()) {
    if (haveActTexts.has(a.text)) continue;
    await db.insert(schema.activityEntries).values({ timeLabel: a.timeLabel, text: a.text, detail: withCreator(a.detail, demoCreator(ai, 2)), createdAt: demoDateFor(a.timeLabel, ai + 1) });
    added += 1;
  }
  return added;
}

// First-run seed for the API record tables: when the tables are empty a
// fresh copy starts with the full demo dataset, so the demo copy shows
// the complete mock database from its first open.
async function ensureRecordSeed(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const existing = await db.select().from(schema.masterRecords);
  if (existing.length > 0) return;
  await insertMissingDemoData(ctx);
}

const dashboardResponse = z.object({
  activeTemplateKey: z.string(),
  activeTemplateName: z.string(),
  panels: panelListSchema,
  density: z.enum(["comfortable", "compact"]),
  panelCount: z.number(),
  updatedAt: z.string(),
  builtinTemplates: z.array(
    z.object({
      key: z.string(),
      name: z.string(),
      description: z.string(),
      panelCount: z.number(),
      colorScheme: z.string(),
      panels: panelListSchema,
    }),
  ),
  customTemplates: z.array(customTemplateSchema),
  roleTemplates: z.array(
    z.object({
      role: z.string(),
      name: z.string(),
      description: z.string(),
      commonEntities: z.array(z.string()),
      sampleNames: z.array(z.string()),
    }),
  ),
  masterRecords: z.array(masterRecordSchema),
  transactions: z.array(transactionSchema),
  activity: z.array(activitySchema),
  lastOpenedKey: z.string(),
  serviceBase: z.string(),
  colorScheme: z.string(),
  background: z.string(),
  layoutMode: z.string(),
  entityClickTarget: z.string(),
  openViewsInPanels: z.boolean(),
  dataTreeOpen: z.boolean(),
  dataTreeState: dataTreeStateSchema,
  maximizedPanelId: z.string(),
  activePanelId: z.string(),
  workspaceState: workspaceStateSchema,
  entityGroups: entityGroupsSchema,
  layoutFilter: z.string(),
  deploymentMode: z.string(),
  loginUser: z.string(),
  loginConfigured: z.boolean(),
  entityFormUrls: z.record(z.string(), z.object({ url: z.string(), open: z.enum(["panel", "window"]), printUrl: z.string().optional() })),
  relationships: z.array(relationshipMappingSchema),
  ownershipConfig: ownershipConfigSchema,
  savedViews: z.array(savedViewSchema),
  askPromptConfig: askPromptConfigSchema,
  dockviewLayout: z.string(),
});

type DashboardResponse = z.infer<typeof dashboardResponse>;

async function loadDashboard(ctx: Ctx): Promise<DashboardResponse> {
  const db = ctx.db<typeof schema>();
  const state = await ensureState(ctx);
  await ensureRecordSeed(ctx);
  // Legacy layouts saved by earlier versions: the old "master-preview"
  // start (no panels, a preview concept that no longer exists) reads
  // as today's Desktop — Start with its default Query View panel. The
  // "overlap" layout mode is a real mode: panels and windows float on
  // the desktop at their saved geometry, beside the docked Data Tree.
  const legacyStart = state.activeTemplateKey === "master-preview";
  const savedPanels = parsePanels(state.layoutJson);
  const dashboardPanels = legacyStart && savedPanels.length === 0 ? BUILTIN_TEMPLATES[0]!.panels : savedPanels;
  const customs = await db
    .select()
    .from(schema.customTemplates)
    .orderBy(asc(schema.customTemplates.id));
  const masters = await db
    .select()
    .from(schema.masterRecords)
    .orderBy(asc(schema.masterRecords.id));
  const linked = await db
    .select()
    .from(schema.linkedRecords)
    .orderBy(asc(schema.linkedRecords.id));
  const txns = await db
    .select()
    .from(schema.transactions)
    .orderBy(asc(schema.transactions.id));
  const acts = await db
    .select()
    .from(schema.activityEntries)
    .orderBy(asc(schema.activityEntries.id));
  return {
    activeTemplateKey: legacyStart ? "desktop-start" : state.activeTemplateKey,
    activeTemplateName: legacyStart ? "Desktop — Start" : state.activeTemplateName,
    panels: dashboardPanels,
    density: state.density === "compact" ? "compact" : "comfortable",
    panelCount: state.panelCount,
    updatedAt: state.updatedAt.toISOString(),
    builtinTemplates: BUILTIN_TEMPLATES,
    customTemplates: customs.map((t) => ({
      id: t.id,
      name: t.name,
      description: t.description,
      panels: parsePanels(t.layoutJson),
      colorScheme: t.colorScheme,
      updated_at: t.updatedAt.toISOString(),
    })),
    roleTemplates: ROLE_TEMPLATES.map((r) => ({
      role: r.role,
      name: r.name,
      description: r.description,
      commonEntities: r.commonEntities,
      sampleNames: r.sampleMasters.map((s) => s.name),
    })),
    masterRecords: masters.map((m) => ({
      id: m.id,
      name: m.name,
      meta: m.meta,
      detail: m.detail,
      linked: linked
        .filter((l) => l.masterId === m.id)
        .map((l) => ({ id: l.id, label: l.label, detail: l.detail })),
      createdAt: m.createdAt.toISOString(),
    })),
    transactions: txns.map((t) => ({
      id: t.id,
      masterId: t.masterId,
      dateLabel: t.dateLabel,
      label: t.label,
      amount: t.amount,
      status: t.status,
      detail: t.detail,
      createdAt: t.createdAt.toISOString(),
    })),
    activity: acts.map((a) => ({
      id: a.id,
      timeLabel: a.timeLabel,
      text: a.text,
      detail: a.detail,
      createdAt: a.createdAt.toISOString(),
    })),
    lastOpenedKey: state.lastOpenedKey,
    serviceBase: state.serviceBase,
    colorScheme: state.colorScheme,
    background: state.background,
    layoutMode: state.layoutMode,
    entityClickTarget: state.entityClickTarget === "form" ? "form" : "layout",
    openViewsInPanels: state.openViewsInPanels,
    dataTreeOpen: state.dataTreeOpen,
    dataTreeState: parseTreeState(state.dataTreeState),
    maximizedPanelId: state.maximizedPanelId,
    activePanelId: state.activePanelId,
    workspaceState: parseWorkspaceState(state.workspaceState),
    entityGroups: parseEntityGroups(state.entityGroups),
    layoutFilter: state.layoutFilter,
    deploymentMode: state.deploymentMode,
    loginUser: state.loginUser,
    loginConfigured: state.loginUser !== "" && state.loginPass !== "",
    entityFormUrls: (() => {
      try {
        const parsed: unknown = JSON.parse(state.entityFormUrls || "{}");
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
        const out: Record<string, { url: string; open: "panel" | "window"; printUrl?: string }> = {};
        for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
          if (v && typeof v === "object" && typeof (v as { url?: unknown }).url === "string") {
            out[k] = { url: (v as { url: string }).url, open: (v as { open?: unknown }).open === "window" ? "window" : "panel", ...((v as { printUrl?: unknown }).printUrl ? { printUrl: String((v as { printUrl?: unknown }).printUrl) } : {}) };
          }
        }
        return out;
      } catch {
        return {};
      }
    })(),
    relationships: parseRelationships(state.relationships),
    ownershipConfig: parseOwnershipConfig(state.ownershipConfig),
    savedViews: parseSavedViews(state.savedViews),
    askPromptConfig: parseAskPromptConfig(state.askPromptConfig),
    dockviewLayout: state.dockviewLayout ?? "",
  };
}

// The library source download: the project files read live from this
// artifact's own folder by the privileged reader, returned so the
// client can zip them into the "Download library source (ZIP)" file.
// Text files travel as `files`; the one vendored binary — the
// @hatch/space-sdk tarball at vendor/space-sdk.tgz, which the root
// package.json references with a relative file: path because the SDK
// is not on npm — travels base64-encoded as `binaryFiles`, so the
// ZIP is fully self-contained for an off-runtime install.
const librarySourceResponse = z.object({
  files: z.array(z.object({ path: z.string(), content: z.string() })),
  binaryFiles: z.array(z.object({ path: z.string(), contentBase64: z.string() })),
  fileCount: z.number(),
  totalBytes: z.number(),
});
type LibrarySourceResponse = z.infer<typeof librarySourceResponse>;

// ---------------------------------------------------------------- actions


// ------------------------------------------------- generic table endpoint
// The server-side mirror of the contract's master list of entities
// (SERVICE_MODEL in the client contract / the library): each entity's
// table, its declared fields (name + label), and its optional
// configured SQL. The generic table endpoint (the queryEntityTable
// action below) resolves the entity from THIS list only: the client
// sends an entity kind, a field name, and query text — never a table
// name and never SQL. A requested field is validated against the
// entity's declared fields before anything runs.

interface TableRow {
  id: number;
  title: string;
  sub: string;
  values: Record<string, string>;
  createdMs: number | null;
}

interface EntityTableContract {
  label: string;
  tableName: string;
  fields: { name: string; label: string }[];
  sqlQuery?: SqlEntityConfig;
}

interface SqlEntityView {
  key: string;
  label: string;
  sql?: string;
}

// The entity/SQL configuration — a JSON-shaped object kept SEPARATE
// from the dashboard settings JSON (layout, panels, colors, user
// settings never contain SQL). Today it lives in this master list;
// later it can be read from a config table behind the same accessor
// (sqlQueryFor) without the endpoint or the dashboard changing.
interface SqlEntityConfig {
  sql: string;
  views?: SqlEntityView[];
  printUrl?: string;
  /** Graph mode's own query, when configured (see the client
   * contract's SqlEntityConfig): the endpoint runs it for purpose
   * "graph"; absent, Graph falls back to the base query. */
  graph?: { sql: string; views?: SqlEntityView[] };
}

function sqlQueryFor(kind: "master" | "linked" | "transaction" | "activity"): SqlEntityConfig | undefined {
  return ENTITY_TABLE_CONTRACT[kind].sqlQuery;
}

const F = (pairs: [string, string][]): { name: string; label: string }[] => pairs.map(([name, label]) => ({ name, label }));

const ENTITY_TABLE_CONTRACT: Record<"master" | "linked" | "transaction" | "activity", EntityTableContract> = {
  master: {
    label: "Master records",
    tableName: "master_records",
    fields: F([["name", "Name (business name)"], ["meta", "Meta"], ["detail", "Detail"], ["category", "Category"], ["status", "Status"], ["priority", "Priority"], ["email", "Email"], ["phone", "Phone"], ["website", "Website"], ["startDate", "Start date"], ["referenceCode", "Reference code"], ["contactPerson", "Contact person"], ["city", "City"], ["state", "State / province"], ["region", "Region"], ["annualValue", "Annual value (USD)"], ["reviewDate", "Next review date"], ["createdBy", "Created by"], ["createdAt", "Created date"]]),
  },
  linked: {
    label: "Linked records",
    tableName: "linked_records",
    fields: F([["label", "Label"], ["detail", "Detail"], ["masterId", "Master record"], ["linkType", "Link type"], ["contactName", "Contact name"], ["contactEmail", "Contact email"], ["contactPhone", "Contact phone"], ["createdBy", "Created by"]]),
  },
  transaction: {
    label: "Transactions",
    tableName: "transactions",
    fields: F([["label", "Label"], ["dateLabel", "Date"], ["amount", "Amount"], ["status", "Status"], ["detail", "Detail"], ["category", "Category"], ["paymentMethod", "Payment method"], ["reference", "Reference"], ["account", "Account"], ["dueDate", "Due date"], ["createdBy", "Created by"], ["createdAt", "Created date"]]),
  },
  activity: {
    label: "Activity entries",
    tableName: "activity_entries",
    fields: F([["text", "Text"], ["timeLabel", "When"], ["detail", "Detail"], ["category", "Category"], ["priority", "Priority"], ["owner", "Owner"], ["location", "Location"], ["dueDate", "Follow-up date"], ["createdBy", "Created by"], ["createdAt", "Created date"]]),
    // The entity's configured SQL, from the same master list: a
    // single SELECT the endpoint runs server-side, with :text and
    // :limit bound as parameters.
    sqlQuery: {
      sql: "SELECT id AS id, text AS title, time_label AS sub, text AS \"text\", time_label AS \"timeLabel\", detail AS \"detail\", created_at AS \"createdAt\" FROM activity_entries WHERE (:text = '' OR text LIKE '%' || :text || '%' OR detail LIKE '%' || :text || '%') ORDER BY id LIMIT :limit",
      views: [
        { key: "all", label: "All entries" },
        { key: "orders", label: "Orders & shipments", sql: "SELECT id AS id, text AS title, time_label AS sub, text AS \"text\", time_label AS \"timeLabel\", detail AS \"detail\", created_at AS \"createdAt\" FROM activity_entries WHERE (text LIKE '%order%' OR text LIKE '%shipment%' OR text LIKE '%invoice%' OR detail LIKE '%order%') AND (:text = '' OR text LIKE '%' || :text || '%' OR detail LIKE '%' || :text || '%') ORDER BY id LIMIT :limit" },
      ],
      printUrl: "/Activity/Print/{id}",
      // Graph mode's own query: the same rows, newest first, with
      // its own pair of views. Lookup/Query keep the base query
      // above; only purpose "graph" runs this one.
      graph: {
        sql: "SELECT id AS id, text AS title, time_label AS sub, text AS \"text\", time_label AS \"timeLabel\", detail AS \"detail\", created_at AS \"createdAt\" FROM activity_entries WHERE (:text = '' OR text LIKE '%' || :text || '%' OR detail LIKE '%' || :text || '%') ORDER BY created_at DESC, id DESC LIMIT :limit",
        views: [
          { key: "all", label: "All entries, newest first" },
          { key: "orders", label: "Orders & shipments, newest first", sql: "SELECT id AS id, text AS title, time_label AS sub, text AS \"text\", time_label AS \"timeLabel\", detail AS \"detail\", created_at AS \"createdAt\" FROM activity_entries WHERE (text LIKE '%order%' OR text LIKE '%shipment%' OR text LIKE '%invoice%' OR detail LIKE '%order%') AND (:text = '' OR text LIKE '%' || :text || '%' OR detail LIKE '%' || :text || '%') ORDER BY created_at DESC, id DESC LIMIT :limit" },
        ],
      },
    },
  },
};

// Extended-profile values live in a record's detail as "Label: value"
// lines (the same rule the forms and the client Lookup use): parse
// them back into the declared fields the core columns don't cover.
function tableExtras(fields: { name: string; label: string }[], detail: string, into: Record<string, string>): void {
  for (const line of (detail ?? "").split("\n")) {
    const f = fields.find((x) => line.startsWith(`${x.label}: `));
    if (f && into[f.name] === undefined) into[f.name] = line.slice(f.label.length + 2);
  }
}

async function defaultTableRows(ctx: Ctx, kind: "master" | "linked" | "transaction" | "activity"): Promise<TableRow[]> {
  const db = ctx.db<typeof schema>();
  const entry = ENTITY_TABLE_CONTRACT[kind];
  if (kind === "master") {
    const ms = await db.select().from(schema.masterRecords).orderBy(asc(schema.masterRecords.id));
    return ms.map((m) => {
      const values: Record<string, string> = { name: m.name, meta: m.meta, detail: m.detail };
      tableExtras(entry.fields, m.detail, values);
      values.createdAt = m.createdAt.toISOString();
      return { id: m.id, title: m.name, sub: m.meta, values, createdMs: m.createdAt.getTime() };
    });
  }
  if (kind === "linked") {
    const ms = await db.select().from(schema.masterRecords);
    const byId = new Map(ms.map((m) => [m.id, m]));
    const ls = await db.select().from(schema.linkedRecords).orderBy(asc(schema.linkedRecords.id));
    return ls.map((l) => {
      const master = byId.get(l.masterId);
      const values: Record<string, string> = { label: l.label, detail: l.detail, masterId: String(l.masterId) };
      tableExtras(entry.fields, l.detail, values);
      return { id: l.id, title: l.label, sub: master ? `under ${master.name}` : "", values, createdMs: master ? master.createdAt.getTime() : null };
    });
  }
  if (kind === "transaction") {
    const ts = await db.select().from(schema.transactions).orderBy(asc(schema.transactions.id));
    return ts.map((t) => {
      const values: Record<string, string> = { label: t.label, dateLabel: t.dateLabel, amount: t.amount, status: t.status, detail: t.detail };
      tableExtras(entry.fields, t.detail, values);
      values.createdAt = t.createdAt.toISOString();
      return { id: t.id, title: t.label, sub: t.dateLabel, values, createdMs: t.createdAt.getTime() };
    });
  }
  const acts = await db.select().from(schema.activityEntries).orderBy(asc(schema.activityEntries.id));
  return acts.map((a) => {
    const values: Record<string, string> = { text: a.text, timeLabel: a.timeLabel, detail: a.detail };
    tableExtras(entry.fields, a.detail, values);
    values.createdAt = a.createdAt.toISOString();
    return { id: a.id, title: a.text, sub: a.timeLabel, values, createdMs: a.createdAt.getTime() };
  });
}

// Runs an entity's configured SQL (from the master list above). The
// SQL is server-side configuration, never client input; it must be a
// single SELECT, and its :text / :limit tokens are bound as
// parameters — the query text itself is never interpolated.
async function configuredSqlRows(ctx: Ctx, kind: "master" | "linked" | "transaction" | "activity", sqlText: string, text: string, limit: number): Promise<TableRow[]> {
  const entry = ENTITY_TABLE_CONTRACT[kind];
  const configured = sqlText;
  if (!/^\s*select\b/i.test(configured) || /;/.test(configured.replace(/;\s*$/, "")) || /\b(insert|update|delete|drop|alter|create|replace|attach|detach|pragma|vacuum)\b/i.test(configured)) {
    throw new Error(`The configured SQL for the ${entry.label} entity is not a single SELECT — the generic table endpoint only runs single SELECT statements from the server-side contract.`);
  }
  const db = ctx.db<typeof schema>();
  const parts = configured.split(/:(text|limit)\b/);
  let query = sql.raw(parts[0] ?? "");
  for (let i = 1; i < parts.length; i += 2) {
    const value = parts[i] === "limit" ? limit : text;
    query = sql`${query}${value}${sql.raw(parts[i + 1] ?? "")}`;
  }
  const raw = (await db.all(query)) as unknown as Record<string, unknown>[];
  return raw.map((r) => {
    const createdRaw = r.createdAt;
    const createdMs = typeof createdRaw === "number" ? createdRaw : createdRaw instanceof Date ? createdRaw.getTime() : typeof createdRaw === "string" ? (Number.isNaN(Date.parse(createdRaw)) ? null : Date.parse(createdRaw)) : null;
    const values: Record<string, string> = {};
    for (const f of entry.fields) {
      const v = r[f.name];
      if (v === undefined || v === null) continue;
      values[f.name] = f.name === "createdAt" && createdMs != null ? new Date(createdMs).toISOString() : v instanceof Date ? v.toISOString() : String(v);
    }
    tableExtras(entry.fields, typeof r.detail === "string" ? r.detail : "", values);
    return { id: Number(r.id ?? 0), title: String(r.title ?? ""), sub: String(r.sub ?? ""), values, createdMs };
  });
}

const queryEntityTableResponse = z.object({
  entity: z.enum(["master", "linked", "transaction", "activity"]),
  table: z.string(),
  source: z.literal("table"),
  total: z.number(),
  views: z.array(z.object({ key: z.string(), label: z.string() })).default([]),
  activeView: z.string().default(""),
  rows: z.array(z.object({ id: z.number(), title: z.string(), sub: z.string(), values: z.record(z.string(), z.string()) })),
});

export const Actions = {
  getDashboard: defineAction({
    description:
      "Returns the saved dashboard: active template, current panel layout, panel-count and density settings, built-in templates, and the user's saved templates.",
    request: z.object({}),
    response: dashboardResponse,
    handler: async (ctx): Promise<DashboardResponse> => loadDashboard(ctx),
  }),

  seedDemoData: defineAction({
    description:
      "Tops up the demo tables with the full demo dataset (extra master tables, their linked tables, transactions, and activity) wherever rows are missing. Idempotent: rows already present are left untouched.",
    request: z.object({}),
    response: z.object({ ok: z.literal(true), added: z.number() }),
    async handler(ctx): Promise<{ ok: true; added: number }> {
      const added = await insertMissingDemoData(ctx);
      if (added > 0) ctx.invalidateQueries();
      return { ok: true as const, added };
    },
  }),

  setDeployment: defineAction({
    description:
      "Sets which deployment copy this is — demo (no login, API restricted to the demo tables) or login (sign-in required, live API) — and optionally the copy's sign-in username and password.",
    request: z.object({
      mode: z.enum(["demo", "login"]),
      loginUser: z.string().trim().max(60).optional(),
      loginPass: z.string().max(120).optional(),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args) {
      await writeState(ctx, {
        deploymentMode: args.mode,
        ...(args.loginUser !== undefined ? { loginUser: args.loginUser } : {}),
        ...(args.loginPass !== undefined && args.loginPass !== "" ? { loginPass: args.loginPass } : {}),
      });
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  signIn: defineAction({
    description:
      "Checks a username and password against this copy's configured sign-in (login copies only). Succeeds immediately on demo copies, which have no sign-in.",
    request: z.object({
      username: z.string().trim().min(1).max(60),
      password: z.string().min(1).max(120),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args) {
      const state = await ensureState(ctx);
      if (state.deploymentMode !== "login") return { ok: true as const };
      if (state.loginUser === "" || state.loginPass === "") {
        throw new Error("This copy has no sign-in configured yet — an owner needs to set one in Settings → Deployment first.");
      }
      if (args.username !== state.loginUser || args.password !== state.loginPass) {
        throw new Error("That username or password doesn't match this copy's sign-in.");
      }
      return { ok: true as const };
    },
  }),

  saveLayout: defineAction({
    description:
      "Saves the current panel layout and display settings (density, how many panels to show, accent color scheme, and the page background — light, dark, or system), marking the layout as customized if a name is given. The panel list is stored as a versioned (v2) Dockview-engine payload; the engine's own serialized arrangement may travel as dockviewLayout.",
    request: z.object({
      panels: panelListSchema,
      density: z.enum(["comfortable", "compact"]),
      panelCount: z.number().int().min(1).max(6),
      markCustomized: z.boolean().default(false),
      serviceBase: z.string().trim().max(300).optional(),
      colorScheme: colorSchemeSchema.optional(),
      background: backgroundSchema.optional(),
      layoutMode: layoutModeSchema.optional(),
      entityClickTarget: entityClickTargetSchema.optional(),
      openViewsInPanels: z.boolean().optional(),
      dataTreeOpen: z.boolean().optional(),
      dataTreeState: dataTreeStateSchema.optional(),
      maximizedPanelId: z.string().max(64).optional(),
      activePanelId: z.string().max(64).optional(),
      workspaceState: workspaceStateSchema.optional(),
      entityGroups: entityGroupsSchema.optional(),
      layoutFilter: z.string().trim().max(120).optional(),
      entityFormUrls: z.record(z.string().max(40), z.object({ url: z.string().trim().max(300), open: z.enum(["panel", "window"]), printUrl: z.string().trim().max(300).optional() })).optional(),
      relationships: z.array(relationshipMappingSchema).max(40).optional(),
      ownershipConfig: ownershipConfigSchema.optional(),
      savedViews: z.array(savedViewSchema).max(60).optional(),
      // The Dockview engine's serialized arrangement (versioned
      // envelope, arrangement only — panels stay authoritative).
      dockviewLayout: z.string().max(200_000).optional(),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args) {
      const state = await ensureState(ctx);
      await writeState(ctx, {
        layoutJson: serializePanels(args.panels),
        density: args.density,
        panelCount: args.panelCount,
        ...(args.serviceBase !== undefined ? { serviceBase: args.serviceBase } : {}),
        ...(args.colorScheme !== undefined ? { colorScheme: args.colorScheme } : {}),
        ...(args.background !== undefined ? { background: args.background } : {}),
        ...(args.layoutMode !== undefined ? { layoutMode: args.layoutMode } : {}),
        ...(args.entityClickTarget !== undefined ? { entityClickTarget: args.entityClickTarget } : {}),
        ...(args.openViewsInPanels !== undefined ? { openViewsInPanels: args.openViewsInPanels } : {}),
        ...(args.dataTreeOpen !== undefined ? { dataTreeOpen: args.dataTreeOpen } : {}),
        ...(args.dataTreeState !== undefined ? { dataTreeState: JSON.stringify(args.dataTreeState) } : {}),
        ...(args.maximizedPanelId !== undefined ? { maximizedPanelId: args.maximizedPanelId } : {}),
        ...(args.activePanelId !== undefined ? { activePanelId: args.activePanelId } : {}),
        ...(args.workspaceState !== undefined ? { workspaceState: JSON.stringify(args.workspaceState) } : {}),
        ...(args.entityGroups !== undefined ? { entityGroups: JSON.stringify(args.entityGroups) } : {}),
        ...(args.layoutFilter !== undefined ? { layoutFilter: args.layoutFilter } : {}),
        ...(args.entityFormUrls !== undefined ? { entityFormUrls: JSON.stringify(args.entityFormUrls) } : {}),
        ...(args.relationships !== undefined ? { relationships: JSON.stringify(args.relationships) } : {}),
        ...(args.ownershipConfig !== undefined ? { ownershipConfig: JSON.stringify(args.ownershipConfig) } : {}),
        ...(args.savedViews !== undefined ? { savedViews: JSON.stringify(args.savedViews) } : {}),
        ...(args.dockviewLayout !== undefined ? { dockviewLayout: args.dockviewLayout } : {}),
        ...(args.markCustomized && state.activeTemplateKey !== "custom"
          ? {
              activeTemplateKey: "custom",
              activeTemplateName: `${state.activeTemplateName} · Customized`,
            }
          : {}),
      });
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  applyTemplate: defineAction({
    description:
      "Loads a template (built-in by key, or a saved custom template by id) as the active dashboard layout and persists it.",
    request: z.object({
      builtinKey: z.string().max(64).nullable().default(null),
      customId: z.number().int().positive().nullable().default(null),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args) {
      if (args.customId != null) {
        const db = ctx.db<typeof schema>();
        const rows = await db
          .select()
          .from(schema.customTemplates)
          .where(eq(schema.customTemplates.id, args.customId));
        const t = rows[0];
        if (!t) throw new Error("That saved template no longer exists.");
        const panels = parsePanels(t.layoutJson);
        await writeState(ctx, {
          activeTemplateKey: `custom-${t.id}`,
          activeTemplateName: t.name,
          layoutJson: serializePanels(panels),
          panelCount: Math.min(6, Math.max(1, panels.length || 1)),
          colorScheme: t.colorScheme,
        });
      } else {
        const t = BUILTIN_TEMPLATES.find((b) => b.key === args.builtinKey) ?? BUILTIN_TEMPLATES[0]!;
        await writeState(ctx, {
          activeTemplateKey: t.key,
          activeTemplateName: t.name,
          layoutJson: serializePanels(t.panels),
          panelCount: t.panelCount,
          colorScheme: t.colorScheme,
        });
      }
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  applyRoleTemplate: defineAction({
    description:
      "Applies a predefined role template: loads the role's starting layout and creates the role's sample entities (idempotently). The role's table/form mapping prioritizes its common tables and forms — it never restricts access to any table, form, or view.",
    request: z.object({ role: z.string().min(1).max(40) }),
    response: z.object({ ok: z.literal(true), created: z.number() }),
    async handler(ctx, args) {
      const rt = ROLE_TEMPLATES.find((r) => r.role.toLowerCase() === args.role.trim().toLowerCase());
      if (!rt) throw new Error(`No predefined template for the role “${args.role}”.`);
      const db = ctx.db<typeof schema>();
      const existing = await db.select().from(schema.masterRecords);
      const existingNames = new Set(existing.map((m) => m.name));
      let created = 0;
      for (const sample of rt.sampleMasters) {
        if (existingNames.has(sample.name)) continue;
        const [row] = await db
          .insert(schema.masterRecords)
          .values({ name: sample.name, meta: sample.meta, detail: sample.detail })
          .returning();
        if (!row) continue;
        created += 1;
        for (const l of sample.linked) {
          await db.insert(schema.linkedRecords).values({ masterId: row.id, label: l.label, detail: l.detail });
        }
      }
      const t = BUILTIN_TEMPLATES.find((b) => b.key === rt.templateKey) ?? BUILTIN_TEMPLATES[0]!;
      await writeState(ctx, {
        activeTemplateKey: `role-${rt.role.toLowerCase()}`,
        activeTemplateName: rt.name,
        layoutJson: serializePanels(t.panels),
        panelCount: t.panelCount,
        colorScheme: t.colorScheme,
      });
      ctx.invalidateQueries();
      return { ok: true as const, created };
    },
  }),

  getFeed: defineAction({
    description:
      "Returns the live feed for a topic: real items fetched from the web (web search, distilled to typed rows), cached per topic for an hour. Serves the cache when fresh; refreshes when stale or when forced. Never invents items — on failure it returns the stale cache labeled with its fetch time, or an honest empty result.",
    request: z.object({
      topic: z.string().trim().min(1).max(120),
      force: z.boolean().default(false),
    }),
    response: z.object({
      topic: z.string(),
      items: z.array(
        z.object({
          title: z.string(),
          url: z.string(),
          source: z.string(),
          publishedLabel: z.string(),
        }),
      ),
      asOf: z.string(),
      status: z.enum(["live", "empty", "error"]),
      message: z.string(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const topic = args.topic;
      const cached = await db
        .select()
        .from(schema.feedItems)
        .where(eq(schema.feedItems.topic, topic))
        .orderBy(asc(schema.feedItems.id));
      const latestFetch = cached.reduce((max, r) => Math.max(max, r.fetchedAt.getTime()), 0);
      const fresh = cached.length > 0 && Date.now() - latestFetch < 60 * 60 * 1000;
      const serveCache = (status: "live" | "empty" | "error", message: string) => ({
        topic,
        items: cached.map((r) => ({ title: r.title, url: r.url, source: r.source, publishedLabel: r.publishedLabel })),
        asOf: latestFetch ? new Date(latestFetch).toISOString() : "",
        status,
        message,
      });
      if (fresh && !args.force) return serveCache("live", "");
      try {
        const promptConfig = await effectiveAskPromptConfig(ctx);
        const search = await ctx.tool.web_search(`Latest news and updates: ${topic}`);
        const distilled = await ctx.inference.complete(
          buildAskPrompt("feedDistill", { topic, sourceText: JSON.stringify(search.content).slice(0, 24000) }, promptConfig),
          { schema: askItemsSchema },
        );
        const items = distilled.items.filter((i) => i.title.trim().length > 0).slice(0, promptConfig.rules.maxItems);
        if (items.length === 0) {
          return cached.length > 0 ? serveCache("live", "The latest search found nothing new — showing the last fetched items.") : serveCache("empty", "The web search returned no items for this topic yet.");
        }
        const now = new Date();
        await db.delete(schema.feedItems).where(eq(schema.feedItems.topic, topic));
        for (const i of items) {
          await db.insert(schema.feedItems).values({
            topic,
            title: i.title.slice(0, 300),
            url: i.url.slice(0, 1000),
            source: i.source.slice(0, 120),
            publishedLabel: i.publishedLabel.slice(0, 60),
            fetchedAt: now,
          });
        }
        return { topic, items, asOf: now.toISOString(), status: "live" as const, message: "" };
      } catch {
        return cached.length > 0
          ? serveCache("live", "Couldn't refresh just now — showing the last fetched items.")
          : serveCache("error", "The feed couldn't be fetched — check the topic and try Refresh.");
      }
    },
  }),

  askWebSearch: defineAction({
    description:
      "Ask's standard web-search task (Ask.WebSearch in the contract): searches the internet for a topic and returns distilled items with their sources, the prompt built under the library's prompt-engineering rules from the host's prompt configuration. Never invents items — a failed or empty search returns an honest status. The client gates the task on being online before calling.",
    request: z.object({
      query: z.string().trim().min(1).max(200),
    }),
    response: z.object({
      query: z.string(),
      items: z.array(
        z.object({
          title: z.string(),
          url: z.string(),
          source: z.string(),
          publishedLabel: z.string(),
        }),
      ),
      status: z.enum(["live", "empty", "error"]),
      message: z.string(),
    }),
    async handler(ctx, args) {
      try {
        const promptConfig = await effectiveAskPromptConfig(ctx);
        const search = await ctx.tool.web_search(args.query);
        const distilled = await ctx.inference.complete(buildAskPrompt("webSearch", { topic: args.query, sourceText: JSON.stringify(search.content).slice(0, 24000) }, promptConfig), {
          schema: askItemsSchema,
        });
        const items = distilled.items
          .filter((i) => i.title.trim().length > 0)
          .slice(0, promptConfig.rules.maxItems)
          .map((i) => ({ title: i.title.slice(0, 300), url: i.url.slice(0, 1000), source: i.source.slice(0, 120), publishedLabel: i.publishedLabel.slice(0, 60) }));
        if (items.length === 0) {
          return { query: args.query, items, status: "empty" as const, message: "The web search returned no items for that topic." };
        }
        return { query: args.query, items, status: "live" as const, message: "" };
      } catch {
        return { query: args.query, items: [], status: "error" as const, message: "The web search couldn't be completed just now — check the connection and try again." };
      }
    },
  }),

  askAboutImage: defineAction({
    description:
      "Ask's standard pasted-image task (Ask.ReadPastedImage in the contract): answers the caller's question about an image pasted into the Ask prompt (or describes it and extracts its text when no question is given), with the prompt built under the library's prompt-engineering rules from the host's prompt configuration.",
    request: z.object({
      dataBase64: z.string().min(1).max(8_000_000),
      mimeType: z.string().max(40),
      question: z.string().max(4000).default(""),
    }),
    response: z.object({
      answer: z.string(),
    }),
    async handler(ctx, args) {
      if (args.mimeType !== "image/jpeg" && args.mimeType !== "image/png") {
        throw new Error("Only a JPEG or PNG image can be read — paste a screenshot or photo in one of those formats.");
      }
      const promptConfig = await effectiveAskPromptConfig(ctx);
      const answer = await ctx.inference.complete(buildAskPrompt("imageQuestion", { question: args.question }, promptConfig), {
        schema: z.string(),
        images: [{ dataBase64: args.dataBase64, mimeType: args.mimeType, caption: "The image the caller pasted into the Ask prompt." }],
      });
      return { answer: answer.slice(0, 4000) };
    },
  }),

  saveAskPromptConfig: defineAction({
    description:
      "Saves the Ask prompt configuration (Settings → Ask prompt configuration): the templates, included context, and rule settings every Ask prompt (web search, pasted-image questions, feed distillation) is built from under ASK_PROMPT_RULES. Persisted on the dashboard state; takes effect on the next Ask prompt, with no code change.",
    request: z.object({ config: askPromptConfigSchema }),
    response: z.object({ ok: z.literal(true), askPromptConfig: askPromptConfigSchema }),
    handler: async (ctx, args): Promise<{ ok: true; askPromptConfig: z.infer<typeof askPromptConfigSchema> }> => {
      await writeState(ctx, { askPromptConfig: JSON.stringify(args.config) });
      ctx.invalidateQueries();
      return { ok: true as const, askPromptConfig: args.config };
    },
  }),

  queryEntityTable: defineAction({
    description: "Generic table query for any contract-declared entity — the table-only entity path: resolves the entity from the contract's master list, validates the requested field against that entity's declared fields only, runs the entity's configured SQL (from the same master list) or its default table query server-side, and returns JSON rows for Lookup, Query, and Graph. The client sends only the entity, a declared field name, and query text — never a table name or SQL.",
    request: z.object({
      entity: z.enum(["master", "linked", "transaction", "activity"]),
      field: z.string().max(60).default(""),
      text: z.string().max(200).default(""),
      createdDaysAgo: z.number().int().min(-1).max(3650).default(-1),
      limit: z.number().int().min(1).max(200).default(100),
      view: z.string().max(40).default(""),
      // What the rows are FOR: "lookup" (Lookup / Search / Query) or
      // "graph" (Graph mode). A SQL-configured entity may carry a
      // graph-specific query in its config; purpose "graph" runs it
      // when present and falls back to the base query when not.
      purpose: z.enum(["lookup", "graph"]).default("lookup"),
    }),
    response: queryEntityTableResponse,
    handler: async (ctx, args): Promise<z.infer<typeof queryEntityTableResponse>> => {
      const entry = ENTITY_TABLE_CONTRACT[args.entity];
      const field = args.field.trim();
      if (field && !entry.fields.some((f) => f.name === field)) {
        throw new Error(`"${field}" is not a declared field of the ${entry.label} entity — the generic table endpoint only queries fields declared in the contract.`);
      }
      // Resolve the SQL config (separate from the dashboard
      // settings): the base SELECT, or the requested view's own
      // predefined SELECT. A view key is validated against the
      // config's declared views, exactly like the field check.
      const cfg = sqlQueryFor(args.entity);
      // Graph mode's own query when the config gives one; otherwise
      // the entity's base query — for the SQL, the views, and the
      // view validation alike.
      const eff = args.purpose === "graph" && cfg?.graph ? cfg.graph : cfg;
      const declaredViews = (eff?.views ?? []).map((v) => ({ key: v.key, label: v.label }));
      let sqlText: string | undefined;
      let activeView = "";
      if (eff) {
        const wanted = args.view.trim();
        const chosen = wanted ? eff.views?.find((v) => v.key === wanted) : eff.views?.[0];
        if (wanted && !chosen) {
          throw new Error(`"${wanted}" is not a declared view of the ${entry.label} entity — the generic table endpoint only runs the views declared in the entity's SQL config.`);
        }
        activeView = chosen?.key ?? "";
        sqlText = chosen?.sql ?? eff.sql;
      }
      let rows = sqlText ? await configuredSqlRows(ctx, args.entity, sqlText, args.text, args.limit) : await defaultTableRows(ctx, args.entity);
      if (args.createdDaysAgo >= 0) {
        const now = new Date();
        const target = new Date(now.getFullYear(), now.getMonth(), now.getDate() - args.createdDaysAgo);
        rows = rows.filter((r) => {
          if (r.createdMs == null) return false;
          const d = new Date(r.createdMs);
          return d.getFullYear() === target.getFullYear() && d.getMonth() === target.getMonth() && d.getDate() === target.getDate();
        });
      }
      if (!sqlText) {
        const t = args.text.trim().toLowerCase();
        if (t) {
          rows = rows.filter((r) =>
            field
              ? (r.values[field] ?? "").toLowerCase().includes(t)
              : r.title.toLowerCase().includes(t) || Object.values(r.values).some((v) => v.toLowerCase().includes(t)),
          );
        }
      }
      const total = rows.length;
      return {
        entity: args.entity,
        table: entry.tableName,
        source: "table" as const,
        total,
        views: declaredViews,
        activeView,
        rows: rows.slice(0, args.limit).map((r) => ({ id: r.id, title: r.title, sub: r.sub, values: r.values })),
      };
    },
  }),

  importProfile: defineAction({
    description:
      "Imports a layout profile (the JSON file another user exported): replaces the current layout and settings with the profile's — panels (with their modes), density, color scheme, background, layout mode, click target, data-tree state, workspace state, and entity groups. Validated against the same schemas as saveLayout.",
    request: z.object({
      profile: z.object({
        version: z.number().int().min(1).max(99).default(1),
        name: z.string().trim().max(80).default("Imported layout profile"),
        panels: panelListSchema,
        density: z.enum(["comfortable", "compact"]).default("comfortable"),
        panelCount: z.number().int().min(1).max(6).default(4),
        colorScheme: colorSchemeSchema.optional(),
        background: backgroundSchema.optional(),
        layoutMode: layoutModeSchema.optional(),
        entityClickTarget: entityClickTargetSchema.optional(),
        openViewsInPanels: z.boolean().optional(),
        dataTreeOpen: z.boolean().optional(),
        dataTreeState: dataTreeStateSchema.optional(),
        workspaceState: workspaceStateSchema.optional(),
        entityGroups: entityGroupsSchema.optional(),
        layoutFilter: z.string().trim().max(120).optional(),
        relationships: z.array(relationshipMappingSchema).max(40).optional(),
        ownershipConfig: ownershipConfigSchema.optional(),
        savedViews: z.array(savedViewSchema).max(60).optional(),
      }),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args) {
      const pr = args.profile;
      await writeState(ctx, {
        activeTemplateKey: "imported",
        activeTemplateName: pr.name,
        layoutJson: serializePanels(pr.panels),
        density: pr.density,
        panelCount: pr.panelCount,
        ...(pr.colorScheme !== undefined ? { colorScheme: pr.colorScheme } : {}),
        ...(pr.background !== undefined ? { background: pr.background } : {}),
        ...(pr.layoutMode !== undefined ? { layoutMode: pr.layoutMode } : {}),
        ...(pr.entityClickTarget !== undefined ? { entityClickTarget: pr.entityClickTarget } : {}),
        ...(pr.openViewsInPanels !== undefined ? { openViewsInPanels: pr.openViewsInPanels } : {}),
        ...(pr.dataTreeOpen !== undefined ? { dataTreeOpen: pr.dataTreeOpen } : {}),
        ...(pr.dataTreeState !== undefined ? { dataTreeState: JSON.stringify(pr.dataTreeState) } : {}),
        ...(pr.workspaceState !== undefined ? { workspaceState: JSON.stringify(pr.workspaceState) } : {}),
        ...(pr.entityGroups !== undefined ? { entityGroups: JSON.stringify(pr.entityGroups) } : {}),
        ...(pr.layoutFilter !== undefined ? { layoutFilter: pr.layoutFilter } : {}),
        ...(pr.relationships !== undefined ? { relationships: JSON.stringify(pr.relationships) } : {}),
        ...(pr.ownershipConfig !== undefined ? { ownershipConfig: JSON.stringify(pr.ownershipConfig) } : {}),
        ...(pr.savedViews !== undefined ? { savedViews: JSON.stringify(pr.savedViews) } : {}),
      });
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  unloadTemplate: defineAction({
    description:
      "Unloads the active template without deleting it, returning the dashboard to its default layout. The saved template stays in the template list and can be loaded again, or a different template can be loaded in its place.",
    request: z.object({}),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx) {
      const fallback = BUILTIN_TEMPLATES[0]!;
      await writeState(ctx, {
        activeTemplateKey: "none",
        activeTemplateName: "Default dashboard (no template loaded)",
        layoutJson: serializePanels(fallback.panels),
        panelCount: fallback.panelCount,
        colorScheme: fallback.colorScheme,
      });
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  resetLayout: defineAction({
    description:
      "Resets the dashboard to a fresh copy of the currently active template, discarding customizations to the layout.",
    request: z.object({}),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx) {
      const state = await ensureState(ctx);
      const builtin = BUILTIN_TEMPLATES.find((b) => b.key === state.activeTemplateKey);
      if (builtin) {
        await writeState(ctx, {
          layoutJson: serializePanels(builtin.panels),
          panelCount: builtin.panelCount,
        });
      } else if (state.activeTemplateKey === "none" || state.activeTemplateKey === "custom") {
        // No template loaded (or a customized built-in): reset returns to
        // the default layout.
        const fallback = BUILTIN_TEMPLATES[0]!;
        await writeState(ctx, {
          layoutJson: serializePanels(fallback.panels),
          panelCount: fallback.panelCount,
        });
      } else if (state.activeTemplateKey.startsWith("custom-")) {
        const id = Number(state.activeTemplateKey.replace("custom-", ""));
        if (Number.isFinite(id)) {
          const db = ctx.db<typeof schema>();
          const rows = await db
            .select()
            .from(schema.customTemplates)
            .where(eq(schema.customTemplates.id, id));
          const t = rows[0];
          if (t) {
            const panels = parsePanels(t.layoutJson);
            await writeState(ctx, {
              layoutJson: serializePanels(panels),
              panelCount: Math.min(6, Math.max(1, panels.length || 1)),
            });
          }
        }
      }
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  saveAsTemplate: defineAction({
    description:
      "Saves the current panel layout as a new named template the user can load again from Settings.",
    request: z.object({
      name: z.string().trim().min(1).max(60),
      description: z.string().trim().max(200).default(""),
      panels: panelListSchema,
      colorScheme: colorSchemeSchema.default("indigo"),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [inserted] = await db
        .insert(schema.customTemplates)
        .values({
          name: args.name,
          description: args.description,
          layoutJson: serializePanels(args.panels),
          colorScheme: args.colorScheme,
        })
        .returning();
      if (!inserted) throw new Error("Could not save the template.");
      ctx.invalidateQueries();
      return { id: inserted.id };
    },
  }),

  updateTemplate: defineAction({
    description:
      "Renames a saved custom template or overwrites it with the current layout.",
    request: z.object({
      id: z.number().int().positive(),
      name: z.string().trim().min(1).max(60),
      description: z.string().trim().max(200).default(""),
      panels: panelListSchema.nullable().default(null),
      colorScheme: colorSchemeSchema.optional(),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.customTemplates)
        .set({
          name: args.name,
          description: args.description,
          updatedAt: new Date(),
          ...(args.panels ? { layoutJson: serializePanels(args.panels) } : {}),
          ...(args.colorScheme ? { colorScheme: args.colorScheme } : {}),
        })
        .where(eq(schema.customTemplates.id, args.id));
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  deleteTemplate: defineAction({
    description: "Deletes one of the user's saved custom templates.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.customTemplates).where(eq(schema.customTemplates.id, args.id));
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  // ---------------------------------------------------------- record CRUD

  setLastOpened: defineAction({
    description:
      "Remembers which record was last opened, so returning to the dashboard lands back on the same record.",
    request: z.object({ key: z.string().max(64) }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args) {
      await writeState(ctx, { lastOpenedKey: args.key });
      return { ok: true as const };
    },
  }),

  addMasterRecord: defineAction({
    description: "Adds a master record to the API data the master panel lists.",
    request: z.object({
      name: z.string().trim().min(1).max(120),
      meta: z.string().trim().max(120).default(""),
      detail: z.string().trim().max(1000).default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [row] = await db.insert(schema.masterRecords).values(args).returning();
      if (!row) throw new Error("Could not add the master record.");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  updateMasterRecord: defineAction({
    description: "Edits a master record's name, meta line, and detail text.",
    request: z.object({
      id: z.number().int().positive(),
      name: z.string().trim().min(1).max(120),
      meta: z.string().trim().max(120).default(""),
      detail: z.string().trim().max(1000).default(""),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.masterRecords)
        .set({ name: args.name, meta: args.meta, detail: args.detail })
        .where(eq(schema.masterRecords.id, args.id));
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  addLinkedRecord: defineAction({
    description: "Adds a linked record under a master record.",
    request: z.object({
      masterId: z.number().int().positive(),
      label: z.string().trim().min(1).max(120),
      detail: z.string().trim().max(1000).default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [row] = await db.insert(schema.linkedRecords).values(args).returning();
      if (!row) throw new Error("Could not add the linked record.");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  updateLinkedRecord: defineAction({
    description: "Edits a linked record's label and detail text.",
    request: z.object({
      id: z.number().int().positive(),
      label: z.string().trim().min(1).max(120),
      detail: z.string().trim().max(1000).default(""),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.linkedRecords)
        .set({ label: args.label, detail: args.detail })
        .where(eq(schema.linkedRecords.id, args.id));
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  addTransaction: defineAction({
    description: "Adds a transaction / subsidiary detail line to the API data.",
    request: z.object({
      dateLabel: z.string().trim().max(40).default(""),
      label: z.string().trim().min(1).max(160),
      amount: z.string().trim().max(40).default(""),
      status: z.string().trim().max(40).default(""),
      detail: z.string().trim().max(1000).default(""),
      masterId: z.number().int().positive().nullable().default(null),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [row] = await db.insert(schema.transactions).values(args).returning();
      if (!row) throw new Error("Could not add the transaction.");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  updateTransaction: defineAction({
    description: "Edits a transaction / subsidiary detail line.",
    request: z.object({
      id: z.number().int().positive(),
      dateLabel: z.string().trim().max(40).default(""),
      label: z.string().trim().min(1).max(160),
      amount: z.string().trim().max(40).default(""),
      status: z.string().trim().max(40).default(""),
      detail: z.string().trim().max(1000).default(""),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.transactions)
        .set({
          dateLabel: args.dateLabel,
          label: args.label,
          amount: args.amount,
          status: args.status,
          detail: args.detail,
        })
        .where(eq(schema.transactions.id, args.id));
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  addActivity: defineAction({
    description: "Adds an entry to the activity log data.",
    request: z.object({
      timeLabel: z.string().trim().max(40).default(""),
      text: z.string().trim().min(1).max(200),
      detail: z.string().trim().max(1000).default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [row] = await db.insert(schema.activityEntries).values(args).returning();
      if (!row) throw new Error("Could not add the activity entry.");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  updateActivity: defineAction({
    description: "Edits an activity log entry.",
    request: z.object({
      id: z.number().int().positive(),
      timeLabel: z.string().trim().max(40).default(""),
      text: z.string().trim().min(1).max(200),
      detail: z.string().trim().max(1000).default(""),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.activityEntries)
        .set({ timeLabel: args.timeLabel, text: args.text, detail: args.detail })
        .where(eq(schema.activityEntries.id, args.id));
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  deleteRecord: defineAction({
    description:
      "Deletes one API record: a master record (with its linked records), a linked record, a transaction, or an activity entry.",
    request: z.object({
      kind: z.enum(["master", "linked", "transaction", "activity"]),
      id: z.number().int().positive(),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      if (args.kind === "master") {
        await db.delete(schema.linkedRecords).where(eq(schema.linkedRecords.masterId, args.id));
        await db.delete(schema.masterRecords).where(eq(schema.masterRecords.id, args.id));
      } else if (args.kind === "linked") {
        await db.delete(schema.linkedRecords).where(eq(schema.linkedRecords.id, args.id));
      } else if (args.kind === "transaction") {
        await db.delete(schema.transactions).where(eq(schema.transactions.id, args.id));
      } else {
        await db.delete(schema.activityEntries).where(eq(schema.activityEntries.id, args.id));
      }
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  getLibrarySource: defineAction({
    description:
      "Returns the complete project source — React client, controller layer, server actions and migrations, the whole library folder (React library source, the .NET source, sample host, integration notes, and tests), and the vendored @hatch/space-sdk tarball (base64) the root package.json references relatively — read live from this artifact's own project folder, so the client can package it as a self-contained downloadable ZIP that installs and tests on the user's Mac with no Hatch runtime paths.",
    request: z.object({}),
    response: librarySourceResponse,
    privileged: [privileged.readProjectSource],
    async handler(ctx): Promise<LibrarySourceResponse> {
      const { files, binaryFiles } = await ctx.executePrivileged(privileged.readProjectSource, {});
      const totalBytes =
        files.reduce((sum, f) => sum + f.content.length, 0) +
        binaryFiles.reduce((sum, f) => sum + Math.floor((f.contentBase64.length * 3) / 4), 0);
      return { files, binaryFiles, fileCount: files.length + binaryFiles.length, totalBytes };
    },
  }),
} satisfies ActionsModule;
