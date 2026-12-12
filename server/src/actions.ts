// Actions for the React Dashboard Template.
//
// The dashboard's live state (active template, current panel layout,
// density, and how many panels to show) is stored in a singleton
// `dashboard_state` row, so the layout the user builds is exactly what
// they find when they come back. Built-in templates live here as layout
// definitions; templates the user saves from their own layout are stored
// as rows in `custom_templates`.

import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { asc, eq } from "drizzle-orm";
import { privileged } from "@space/privileged";
import * as schema from "./schema";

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
  ]),
  title: z.string().min(1).max(80),
  body: z.string().max(800).default(""),
  metric: z.string().max(60).default(""),
  accent: z.enum(["indigo", "teal", "amber", "rose", "slate"]).default("indigo"),
  // Which API entity this panel is bound to. Configurable per panel in
  // Settings; stored in the layout JSON, so it persists and travels with
  // any template saved from the layout. "none" = the panel's own content.
  entity: z.enum(["none", "master", "linked", "transactions", "activity"]).default("none"),
  span: z.number().int().min(1).max(2).default(1),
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

const layoutModeSchema = z.enum(["docked", "stacked", "overlap"]);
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
  kind: z.enum(["panel", "record", "query", "tree", "form"]),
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
  windows: z.array(workspaceWindowSchema).max(6),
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
    key: "desktop-overview",
    name: "Desktop Overview",
    description:
      "Four big sections for a desktop screen: master data with its linked records on top, transaction / subsidiary detail at bottom-left, and a pie breakdown plus activity log down the right side.",
    panelCount: 4,
    colorScheme: "indigo",
    panels: [
      masterPanel("ov-master"),
      piePanel("ov-pie"),
      transactionsPanel("ov-transactions"),
      activityPanel("ov-activity"),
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
      layoutJson: JSON.stringify(fallback.panels),
      density: "comfortable",
      panelCount: fallback.panelCount,
      serviceBase: "http://localhost:5000",
      colorScheme: fallback.colorScheme,
      layoutMode: "docked",
      entityClickTarget: "layout",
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

function parsePanels(json: string): Panel[] {
  try {
    const parsed = panelListSchema.safeParse(JSON.parse(json));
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
    dataTreeOpen: boolean;
    dataTreeState: string;
    maximizedPanelId: string;
    workspaceState: string;
    entityGroups: string;
    layoutFilter: string;
    deploymentMode: string;
    loginUser: string;
    loginPass: string;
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
        .values({ name: m.name, meta: m.meta, detail: m.detail, createdAt: new Date(Date.now() - mi * 86_400_000) })
        .returning();
      if (!row) continue;
      masterId = row.id;
      byName.set(m.name, masterId);
      added += 1;
    }
    const existingLinked = await db.select().from(schema.linkedRecords);
    const haveLabels = new Set(existingLinked.filter((l) => l.masterId === masterId).map((l) => l.label));
    for (const l of m.linked) {
      if (haveLabels.has(l.label)) continue;
      await db.insert(schema.linkedRecords).values({ masterId, label: l.label, detail: l.detail });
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
      detail: t.detail,
      createdAt: demoDateFor(t.dateLabel, ti + 1),
    });
    added += 1;
  }
  const existingActs = await db.select().from(schema.activityEntries);
  const haveActTexts = new Set(existingActs.map((a) => a.text));
  for (const [ai, a] of DEMO_ACTIVITY.entries()) {
    if (haveActTexts.has(a.text)) continue;
    await db.insert(schema.activityEntries).values({ timeLabel: a.timeLabel, text: a.text, detail: a.detail, createdAt: demoDateFor(a.timeLabel, ai + 1) });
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
  masterRecords: z.array(masterRecordSchema),
  transactions: z.array(transactionSchema),
  activity: z.array(activitySchema),
  lastOpenedKey: z.string(),
  serviceBase: z.string(),
  colorScheme: z.string(),
  background: z.string(),
  layoutMode: z.string(),
  entityClickTarget: z.string(),
  dataTreeOpen: z.boolean(),
  dataTreeState: dataTreeStateSchema,
  maximizedPanelId: z.string(),
  workspaceState: workspaceStateSchema,
  entityGroups: entityGroupsSchema,
  layoutFilter: z.string(),
  deploymentMode: z.string(),
  loginUser: z.string(),
  loginConfigured: z.boolean(),
});

type DashboardResponse = z.infer<typeof dashboardResponse>;

async function loadDashboard(ctx: Ctx): Promise<DashboardResponse> {
  const db = ctx.db<typeof schema>();
  const state = await ensureState(ctx);
  await ensureRecordSeed(ctx);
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
    activeTemplateKey: state.activeTemplateKey,
    activeTemplateName: state.activeTemplateName,
    panels: parsePanels(state.layoutJson),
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
    dataTreeOpen: state.dataTreeOpen,
    dataTreeState: parseTreeState(state.dataTreeState),
    maximizedPanelId: state.maximizedPanelId,
    workspaceState: parseWorkspaceState(state.workspaceState),
    entityGroups: parseEntityGroups(state.entityGroups),
    layoutFilter: state.layoutFilter,
    deploymentMode: state.deploymentMode,
    loginUser: state.loginUser,
    loginConfigured: state.loginUser !== "" && state.loginPass !== "",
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
      "Saves the current panel layout and display settings (density, how many panels to show, accent color scheme, and the page background — light, dark, or system), marking the layout as customized if a name is given.",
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
      dataTreeOpen: z.boolean().optional(),
      dataTreeState: dataTreeStateSchema.optional(),
      maximizedPanelId: z.string().max(64).optional(),
      workspaceState: workspaceStateSchema.optional(),
      entityGroups: entityGroupsSchema.optional(),
      layoutFilter: z.string().trim().max(120).optional(),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args) {
      const state = await ensureState(ctx);
      await writeState(ctx, {
        layoutJson: JSON.stringify(args.panels),
        density: args.density,
        panelCount: args.panelCount,
        ...(args.serviceBase !== undefined ? { serviceBase: args.serviceBase } : {}),
        ...(args.colorScheme !== undefined ? { colorScheme: args.colorScheme } : {}),
        ...(args.background !== undefined ? { background: args.background } : {}),
        ...(args.layoutMode !== undefined ? { layoutMode: args.layoutMode } : {}),
        ...(args.entityClickTarget !== undefined ? { entityClickTarget: args.entityClickTarget } : {}),
        ...(args.dataTreeOpen !== undefined ? { dataTreeOpen: args.dataTreeOpen } : {}),
        ...(args.dataTreeState !== undefined ? { dataTreeState: JSON.stringify(args.dataTreeState) } : {}),
        ...(args.maximizedPanelId !== undefined ? { maximizedPanelId: args.maximizedPanelId } : {}),
        ...(args.workspaceState !== undefined ? { workspaceState: JSON.stringify(args.workspaceState) } : {}),
        ...(args.entityGroups !== undefined ? { entityGroups: JSON.stringify(args.entityGroups) } : {}),
        ...(args.layoutFilter !== undefined ? { layoutFilter: args.layoutFilter } : {}),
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
          layoutJson: JSON.stringify(panels),
          panelCount: Math.min(6, Math.max(1, panels.length || 1)),
          colorScheme: t.colorScheme,
        });
      } else {
        const t = BUILTIN_TEMPLATES.find((b) => b.key === args.builtinKey) ?? BUILTIN_TEMPLATES[0]!;
        await writeState(ctx, {
          activeTemplateKey: t.key,
          activeTemplateName: t.name,
          layoutJson: JSON.stringify(t.panels),
          panelCount: t.panelCount,
          colorScheme: t.colorScheme,
        });
      }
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
        layoutJson: JSON.stringify(fallback.panels),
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
          layoutJson: JSON.stringify(builtin.panels),
          panelCount: builtin.panelCount,
        });
      } else if (state.activeTemplateKey === "none" || state.activeTemplateKey === "custom") {
        // No template loaded (or a customized built-in): reset returns to
        // the default layout.
        const fallback = BUILTIN_TEMPLATES[0]!;
        await writeState(ctx, {
          layoutJson: JSON.stringify(fallback.panels),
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
              layoutJson: JSON.stringify(panels),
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
          layoutJson: JSON.stringify(args.panels),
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
          ...(args.panels ? { layoutJson: JSON.stringify(args.panels) } : {}),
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
