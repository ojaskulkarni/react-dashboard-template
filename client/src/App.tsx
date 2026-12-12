import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { AGENT_METHODS, dashboardController, entityController, SCREEN_FORMS, SERVICE_MODEL, type DashboardData, type FormEntity, type LookupHit, type ScreenForm, type ScreenFormField } from "./controller";
import {
AppWindow,
ArrowDown,
ArrowLeft,
ArrowUp,
Check,
ChevronDown,
ChevronRight,
ClipboardList,
Clock3,
Copy,
Download,
Expand,
Eye,
EyeOff,
GripVertical,
LayoutGrid,
Link2,
ListTree,
Maximize2,
MessageCircle,
Mic,
MicOff,
Minimize,
Minimize2,
Pencil,
Plus,
RotateCcw,
Save,
Send,
Settings,
Trash2,
Volume2,
VolumeX,
X,
ZoomIn,
ZoomOut,
} from "lucide-react";
import { Cell, Pie, PieChart, Tooltip } from "recharts";

const FIELDS = actionFields<typeof Actions>();

type Data = DashboardData;
type Panel = Data["panels"][number];
type PanelType = Panel["type"];
type Accent = Panel["accent"];
type MasterRecord = Data["masterRecords"][number];
type LinkedRecord = MasterRecord["linked"][number];
type Transaction = Data["transactions"][number];
type ActivityEntry = Data["activity"][number];
type RecordKind = "master" | "linked" | "transaction" | "activity";
type EntityKind = Panel["entity"];
const ENTITY_OPTIONS: { value: EntityKind; label: string }[] = [
  { value: "none", label: "Panel's own content" },
  { value: "master", label: "Master records" },
  { value: "linked", label: "Linked records" },
  { value: "transactions", label: "Transactions" },
  { value: "activity", label: "Activity entries" },
];
const entityLabel = (e: EntityKind) => ENTITY_OPTIONS.find((o) => o.value === e)?.label ?? e;
type Selected = { kind: RecordKind; id: number } | null;
// Where clicking an entity lands, chosen in Settings and saved with the
// layout: "layout" — the record's layout page (details and related
// records, the edit form closed until opened); "form" — straight to the
// record's edit form.
type EntityClickTarget = "form" | "layout";
const entityClickTargetOf = (value: string): EntityClickTarget => (value === "form" ? "form" : "layout");
type DataTreeState = Data["dataTreeState"];
// The MDI workspace: windows of screens (MVC controller views rendered
// in the layout as live components — never iframes), persisted with the
// layout exactly like the panels.
type WorkspaceState = Data["workspaceState"];
type EntityGroups = Data["entityGroups"];
type WorkspaceWindowState = WorkspaceState["windows"][number];
type WorkspaceScreen = WorkspaceWindowState["screens"][number];
const ZOOM_STEPS = [0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.5];
// The signed-in user and their role, from the user → role table in
// Settings. Roles filter which entity groups appear in the layout (the
// data tree and Lookup) — they do not lock any function or record.
function currentUserOf(data: Data): string {
  return data.loginUser || data.entityGroups.users[0]?.username || "owner";
}
function currentRoleOf(data: Data): string {
  const users = data.entityGroups.users;
  const me = currentUserOf(data);
  return users.find((u) => u.username === me)?.role ?? users[0]?.role ?? "Admin";
}
function visibleGroupsOf(data: Data): EntityGroups["groups"] {
  const role = currentRoleOf(data);
  return data.entityGroups.groups.filter((g) => g.roles.length === 0 || g.roles.includes(role));
}

type LayoutMode = "docked" | "stacked" | "overlap";
const layoutModeOf = (value: string): LayoutMode => (value === "overlap" ? "overlap" : value === "stacked" ? "stacked" : "docked");

interface WorkspaceActions {
  openScreen: (windowId: string, screen: WorkspaceScreen) => void;
  closeScreen: (windowId: string, key: string) => void;
  makeRecordScreen: (kind: RecordKind, id: number) => WorkspaceScreen;
  updateWindow: (id: string, fn: (w: WorkspaceWindowState) => WorkspaceWindowState) => void;
  closeWindow: (id: string) => void;
  toggleMaximizeWindow: (id: string) => void;
  moveWindow: (id: string, dir: -1 | 1) => void;
  dockWindow: (draggedId: string, targetId: string) => void;
  toggleSummary: (id: string) => void;
  toggleMinimize: (id: string) => void;
  toggleTask: (panelId: string, idx: number) => void;
  setPanel: (panel: Panel) => void;
  persistTreeState: (state: DataTreeState) => void;
  clickTargetForm: boolean;
  // Overlap desktop: clicking a window brings it to the front (raises
  // its z above every other window), dragging its title bar moves it,
  // and dragging its corner resizes it — each window still controls
  // its own content (its screens, tabs, arrangement, and zoom).
  bringToFront: (id: string) => void;
  setWindowGeometry: (id: string, geom: { x?: number; y?: number; width?: number; height?: number }) => void;
  cascadeWindows: () => void;
  tileWindows: () => void;
}
// Actions the Ask panel may take through the agentic interface — the
// same MVC controller methods the UI uses, exposed for agent use.
interface AskAgentActions {
  openInWorkspace: (kind: RecordKind, id: number) => void;
  openQueryInWorkspace: () => void;
  openQueryForEntity: (entity: RecordKind) => void;
  spawnRelatedLayout: (kind: RecordKind, id: number) => number;
  setEntityClickTarget: (target: EntityClickTarget) => void;
  setTreeOpen: (open: boolean) => void;
  createGroup: (name: string) => void;
  assignToGroup: (kind: RecordKind, id: number, groupName: string) => boolean;
  setLayoutFilter: (text: string) => void;
  openListWithSearch: (args: { kind: RecordKind; term: string; field: string }) => void;
  scrollPage: (where: "top" | "end") => void;
  focusField: (field: string) => boolean;
  openDemoForm: (action: "create" | "edit", entity: RecordKind) => void;
  addQueryPanel: (args: { kind: RecordKind; text: string; field: string; createdDaysAgo: number | null; title: string }) => boolean;
}

const ACCENT_HEX: Record<Accent, string> = {
  indigo: "#5B5BD6",
  teal: "#0E9594",
  amber: "#D97706",
  rose: "#E11D63",
  slate: "#64748B",
};

// Dashboard-wide color schemes, chosen in Settings. The choice is saved
// with the layout and into any template saved from it, and loading a
// template restores the scheme saved with it.
const COLOR_SCHEMES = [
  { key: "indigo", label: "Indigo", accent: "#5B5BD6", onAccent: "#ffffff" },
  { key: "teal", label: "Teal", accent: "#0E9594", onAccent: "#ffffff" },
  { key: "amber", label: "Amber", accent: "#D97706", onAccent: "#ffffff" },
  { key: "rose", label: "Rose", accent: "#E11D63", onAccent: "#ffffff" },
  { key: "slate", label: "Slate", accent: "#64748B", onAccent: "#ffffff" },
] as const;
type SchemeKey = (typeof COLOR_SCHEMES)[number]["key"];
const schemeKeyOf = (value: string): SchemeKey => COLOR_SCHEMES.find((s) => s.key === value)?.key ?? "indigo";

// Page backgrounds, chosen in Settings independently of the accent color
// scheme above: the scheme only recolors buttons, title bars, and other
// accents, while the background switches the actual page, panel, window,
// and form backgrounds. "light" is a white / light background, "dark" is
// the dark background, and "system" follows the device's own light/dark
// setting. The choice is saved with the layout; the theme applies it via
// the data-background attribute on the app root (see theme.css).
const BACKGROUNDS = [
  { key: "light", label: "Light", swatch: "#f4f5f7" },
  { key: "dark", label: "Dark", swatch: "#10131a" },
  { key: "system", label: "System", swatch: "linear-gradient(90deg, #f4f5f7 50%, #10131a 50%)" },
] as const;
type BackgroundMode = (typeof BACKGROUNDS)[number]["key"];
const backgroundOf = (value: string): BackgroundMode => BACKGROUNDS.find((b) => b.key === value)?.key ?? "light";
const PIE_COLORS = ["#5B5BD6", "#0E9594", "#D97706", "#E11D63", "#64748B", "#7C6BD9", "#2F9E6E"];
const TYPE_LABEL: Record<PanelType, string> = {
  master: "Master + Linked",
  transactions: "Transactions",
  pie: "Pie Chart",
  activity: "Activity Log",
  stat: "Stat",
  chart: "Bar Chart",
  notes: "Notes",
  tasks: "Checklist",
  progress: "Progress",
  text: "Text",
  clock: "Clock",
  list: "List",
  query: "Query results",
};

let uidCounter = 0;
function uid() {
  uidCounter += 1;
  return `p-${Date.now().toString(36)}-${uidCounter}`;
}

function makePanel(type: PanelType): Panel {
  const base: Panel = {
    id: uid(),
    type,
    title: TYPE_LABEL[type],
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
  };
  switch (type) {
    case "master":
      return { ...base, title: "Master Data & Linked Records", span: 2, entity: "master", body: "Master records first, each with its linked records underneath — fed live from the API." };
    case "transactions":
      return { ...base, title: "Transactions · Subsidiary Detail", span: 2, accent: "teal", entity: "transactions", body: "Ledger-style detail lines from the API." };
    case "pie":
      return { ...base, title: "Breakdown", accent: "amber", entity: "master", body: "Computed live from the API data for the entity this panel is bound to (Settings → Panel data sources).", segments: [] };
    case "activity":
      return { ...base, title: "Activity Log", accent: "rose", entity: "activity", body: "The latest activity from the API." };
    case "stat":
      return { ...base, title: "Headline Number", metric: "0", entity: "master", body: "Count of the entity this panel is bound to." };
    case "chart":
      return { ...base, title: "Trend", accent: "teal", values: [30, 45, 38, 60, 52, 71] };
    case "notes":
      return { ...base, title: "Notes", body: "Write something worth keeping here." };
    case "tasks":
      return { ...base, title: "Checklist", items: [{ label: "First task", done: false }] };
    case "progress":
      return { ...base, title: "Completion", progressValue: 40, body: "Progress toward the current goal." };
    case "text":
      return { ...base, title: "About", body: "A plain text panel for context, instructions, or a summary." };
    case "clock":
      return { ...base, title: "Now", accent: "slate" };
    case "list":
      return { ...base, title: "List", items: [{ label: "First item", done: false }] };
    case "query":
      return {
        ...base,
        title: "Query results",
        span: 2,
        accent: "teal",
        querySpec: { entity: "master", text: "", field: "", createdDaysAgo: null, view: "list", group: "" },
      };
  }
}

// The pie panel is computed live from the API records for the entity the
// panel is bound to: master → linked + transactions per master record;
// linked → linked records per master; transactions → grouped by status;
// activity → grouped by time label.
function apiPieSegments(data: Data, entity: EntityKind = "master"): { label: string; value: number }[] {
  if (entity === "linked") {
    return data.masterRecords
      .map((m) => ({ label: m.name.replace(/^Master:\s*/, ""), value: m.linked.length }))
      .filter((s) => s.value > 0);
  }
  if (entity === "transactions") {
    const groups = new Map<string, number>();
    for (const t of data.transactions) groups.set(t.status || "No status", (groups.get(t.status || "No status") ?? 0) + 1);
    return [...groups.entries()].map(([label, value]) => ({ label, value }));
  }
  if (entity === "activity") {
    const groups = new Map<string, number>();
    for (const a of data.activity) groups.set(a.timeLabel || "Untimed", (groups.get(a.timeLabel || "Untimed") ?? 0) + 1);
    return [...groups.entries()].map(([label, value]) => ({ label, value }));
  }
  const slices = data.masterRecords.map((m) => ({
    label: m.name.replace(/^Master:\s*/, ""),
    value: m.linked.length + data.transactions.filter((t) => t.masterId === m.id).length,
  }));
  const unassigned = data.transactions.filter((t) => t.masterId == null).length;
  if (unassigned > 0) slices.push({ label: "Unassigned transactions", value: unassigned });
  return slices.filter((s) => s.value > 0);
}

// Bar values for a chart panel bound to an entity; null means "use the
// panel's own values".
function entityBarValues(data: Data, entity: EntityKind): number[] | null {
  if (entity === "master") return data.masterRecords.map((m) => m.linked.length + data.transactions.filter((t) => t.masterId === m.id).length);
  if (entity === "linked") return data.masterRecords.map((m) => m.linked.length);
  if (entity === "transactions")
    return data.transactions.map((t) => {
      const n = Number(String(t.amount).replace(/[^0-9.]/g, ""));
      return Number.isFinite(n) && n > 0 ? n : 1;
    });
  if (entity === "activity") {
    const groups = new Map<string, number>();
    for (const a of data.activity) groups.set(a.timeLabel || "Untimed", (groups.get(a.timeLabel || "Untimed") ?? 0) + 1);
    return [...groups.values()];
  }
  return null;
}

function entityCount(data: Data, entity: EntityKind): number | null {
  if (entity === "master") return data.masterRecords.length;
  if (entity === "linked") return data.masterRecords.reduce((s, m) => s + m.linked.length, 0);
  if (entity === "transactions") return data.transactions.length;
  if (entity === "activity") return data.activity.length;
  return null;
}

// ------------------------------------------------------------- exporting

function csvCell(v: string | number) {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
function downloadFile(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// Minimal .xlsx writer (stored zip of OOXML parts, inline strings) —
// the common export-to-Excel the agentic interface offers for any
// table it can query, generated from the same Lookup results.
function xlsxBlob(rows: (string | number)[][], sheetName: string): Blob {
  const esc = (v: string | number) =>
    String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const colName = (i: number): string => {
    let s = "";
    let n = i + 1;
    while (n > 0) {
      s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  };
  const sheet =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>` +
    rows
      .map(
        (r, ri) =>
          `<row r="${ri + 1}">` +
          r.map((c, ci) => `<c r="${colName(ci)}${ri + 1}" t="inlineStr"><is><t>${esc(c)}</t></is></c>`).join("") +
          `</row>`,
      )
      .join("") +
    `</sheetData></worksheet>`;
  return zipBlob([
    {
      name: "[Content_Types].xml",
      content:
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
        `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
        `<Default Extension="xml" ContentType="application/xml"/>` +
        `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
        `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
        `</Types>`,
    },
    {
      name: "_rels/.rels",
      content:
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
        `</Relationships>`,
    },
    {
      name: "xl/workbook.xml",
      content:
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
        `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
        `<sheets><sheet name="${esc(sheetName.slice(0, 31) || "Sheet1")}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      content:
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
        `</Relationships>`,
    },
    { name: "xl/worksheets/sheet1.xml", content: sheet },
  ]);
}

// ------------------------------------------------- library integration pack
// The dashboard is packaged as a downloadable library,
// @ojaskulkarni/dashboard-ui — the same distribution pattern as
// @ojaskulkarni/portal-ui (a versioned library via GitHub Packages,
// pinned per project, never a hosted runtime). The full package lives
// in the repo's library/ folder; this pack is generated live from the
// app's own MVC contract (SERVICE_MODEL) so what ChatGPT — or a
// developer — receives to integrate against is always the contract this
// build actually uses: the VS/Program.cs host shape, the MVC endpoint
// map and controller actions, the data contract, and the persistence
// rules.
const LIBRARY_NAME = "@ojaskulkarni/dashboard-ui";
const LIBRARY_VERSION = "0.1.0";

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function zipBlob(files: { name: string; content: string | Uint8Array }[]): Blob {
  const enc = new TextEncoder();
  const u16 = (v: number) => new Uint8Array([v & 0xff, (v >> 8) & 0xff]);
  const u32 = (v: number) => new Uint8Array([v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff]);
  const concat = (...arrs: Uint8Array[]) => {
    const out = new Uint8Array(arrs.reduce((s, a) => s + a.length, 0));
    let o = 0;
    for (const a of arrs) {
      out.set(a, o);
      o += a.length;
    }
    return out;
  };
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const nameBytes = enc.encode(f.name);
    const dataBytes = typeof f.content === "string" ? enc.encode(f.content) : f.content;
    const crc = crc32(dataBytes);
    const local = concat(
      u32(0x04034b50), u16(20), u16(0), u16(0), u16(0), u16(0), u32(crc), u32(dataBytes.length), u32(dataBytes.length), u16(nameBytes.length), u16(0), nameBytes, dataBytes,
    );
    chunks.push(local);
    central.push(
      concat(
        u32(0x02014b50), u16(20), u16(20), u16(0), u16(0), u16(0), u16(0), u32(crc), u32(dataBytes.length), u32(dataBytes.length), u16(nameBytes.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(offset), nameBytes,
      ),
    );
    offset += local.length;
  }
  const centralBytes = concat(...central);
  const end = concat(u32(0x06054b50), u16(0), u16(0), u16(files.length), u16(files.length), u32(centralBytes.length), u32(offset), u16(0));
  return new Blob([concat(...chunks, centralBytes, end)], { type: "application/zip" });
}

function buildIntegrationPack(data: Data): { name: string; content: string }[] {
  const endpointRows = SERVICE_MODEL.map(
    (m) => `| ${m.label} | \`${m.controller}\` | \`${m.routes.view}\` | \`${m.routes.open}\` | \`${m.routes.add}\` | \`${m.routes.modify}\` | \`${m.routes.remove}\` |`,
  ).join("\n");
  const integration = `# Integrating ${LIBRARY_NAME}@${LIBRARY_VERSION}

Generated from the dashboard's live MVC contract. Hand this file and the
package to ChatGPT or GitHub Copilot Luna (or a developer) to integrate
the library into another project. It covers the contract, the declared
form metadata, layouts, groups & roles, the agentic interface and its
guardrails, and the hosting rules; INTEGRATION.md in the package opens
with a notes-for-agents summary of the invariants.

## Host shape — an existing Vite-hosted MVC app; no new hosting app

- The library drops into an MVC-based app hosted the standard Visual
  Studio way: \`Program.cs\` already sets up the React endpoint via the
  VS template's init method (\`AddControllersWithViews\`, static files,
  the standard SPA fallback \`MapFallbackToFile("index.html")\`).
  Keep that host and its fallback config exactly as they are.
- The library provides the dashboard layout inside that host and is the
  **main endpoint for the dashboard** in the host project: the
  dashboard mounts at the host's root React endpoint and is the app's
  default screen. The front end is the standard JS/Vite setup.

## Packaging

The library ships readable source code (the repo pattern), not a
compiled DLL: the React side as this JS package's source
(@ojaskulkarni/dashboard-ui), and the .NET side as C# source
(OjasKulkarni.Dashboard: Contract.cs + AskBridge.cs — in this repo at
library/dotnet/OjasKulkarni.Dashboard/) that is included in the host
project and builds with it — no separate DLL to host. The library
ships automated tests (library/tests/, run with bun test) covering
the contract, the controller dispatch, layout persistence, groups &
roles, and the helpers.
Integrators and ChatGPT read and adapt the actual code. The agent's
intelligence is not in the library: the library ships the
contract/metadata and the Ask-panel bridge code the agent works
through.

## Architecture rule

Views → MVC controllers → API → tables. Views never call the API or a
database directly; forms open and submit through the controllers'
actions (Index / Details / Create / Edit / Delete).

## MVC endpoint map (entity controllers)

| Entity | Controller | View | Open form | Add | Modify | Delete |
| --- | --- | --- | --- | --- | --- | --- |
${endpointRows}

Dashboard controller actions: getDashboard (GET /Dashboard/Index),
saveLayout, applyTemplate, unloadTemplate, resetLayout, saveAsTemplate,
updateTemplate, deleteTemplate, setLastOpened, setDeployment, signIn —
shapes are the DashboardApi interface in the package's
src/controller.ts; the normative data shapes are in src/types.ts.

Two kinds of controllers: the forms are backed by view-based MVC
controllers (actions return views; submits post back). The Query
window is backed by an API controller (GET /api/{controller}/Lookup)
that returns JSON for the query window; it is part of the library's
React side, served by the Vite hosting in the MVC host, and its
queries run through the controller layer like everything else.

## Persistence rules (all written via saveLayout, read via getDashboard)

- Panels: the panels array is the layout (order = position, visible =
  open/closed, span/height = size, maximizedPanelId = maximized panel).
  A closed panel does not load on start; everything restores as left.
- Data tree: dataTreeOpen + dataTreeState (maximized, openSections,
  openMasters) restore it exactly; its main node reopens it.
- Windows (MDI workspace): workspaceState — windows with their screens
  (MVC views rendered in the page, never iframes), tabs, arrangement
  (tabbed/docked/stacked), zoom, minimized (taskbar) and maximized
  state; closed windows reopen from Settings → Windows. Layout mode
  includes "overlap": a free-floating desktop where each window has
  persisted geometry (x, y, width, height, z), drags by its title
  bar, stacks/overlaps, comes to the front on click, and maximizes
  from its stacked position to full screen (Restore returns it).
- Entity click target: entityClickTarget — "layout" opens the layout
  for the form; "form" jumps straight to the edit form.
- Entity groups & roles: entityGroups — groups + record assignments +
  the user → role table; roles filter which groups appear in the
  layout (tree, Lookup) only, never a function or record.
- Layout filter: layoutFilter — a text filter applied to the record
  lists in the existing layout (panels, data tree). The Ask/agentic
  layer sets it through saveLayout.

## Hosted views: same browser context

Views run in the page as components — never iframes — in the same
browser context and origin as the layout, so cookies a view uses are
maintained from the layout panel exactly as in full-screen mode.

## Declared form metadata & the agentic interface

The agent never fills a text box — there is no endpoint for that. Each
screen declares its form metadata (contract.json: screenForms): its
fields and the controller action + parameters they submit to. The
agent maps a request ("open the master list of small businesses and
search on the business name") to calling the declared action with the
parameters filled in (Lookup with field=name, query="small
businesses"); the view re-renders with the result applied.

Forms are extensible by declaration: a field declares its type
(text, textarea, email, tel, url, date, number, select, radio,
checkbox), its section, whether it is required, its options, help
text, and layout span, and one renderer draws every form from that
declaration — so adding a feature or a field to the portal is a
declaration change, picked up by the form, the agent, and the Query
window at once. Fields beyond a record's own columns are
extended-profile fields, carried with the record's detail. The
contract's ExampleForm is a standalone showcase of every field type
with a small form builder, there to try out the interface; it posts
nothing. Settings, the Query window, and the MDI workspace windows
are window panels — a solid window background (--window-bg) with a
title bar tinted by the active color scheme (--window-header-bg),
a strong border and shadow, over a dimmed, blurred backdrop — never
the page showing through.

## Declared tables & forms are queryable

The contract declares the client app's tables (contract.json:
serviceModel — each with its fields, including createdAt) and its
forms (screenForms). Anything declared becomes queryable through the
Query window and the API controller's Lookup (JSON) — including
created-date conditions. Worked example: "give me the list of new
small businesses created five days ago" resolves the entity from the
contract (small businesses = the master table) and the condition from
the declared createdAt field, and runs Api.Lookup with
createdDaysAgo=5. A query result can be delivered as a panel in the
layout: a filtered list with a grouped-statistics chart that toggles
both ways (clicking the chart or a group brings up the list; records
in the list open the related form), and the export comes from that
panel.

## Loading roles & settings

All settings — including the user → role table, the entity groups,
and their record assignments — load from a single table setting in
the single (host) app itself, read with the dashboard payload; there
is no separate store. That loading is an integration seam: the
library ships the default loader, and an integrator (ChatGPT or
GitHub Copilot Luna) may adapt how the role is loaded to the actual
project — for example from the host app's existing sign-in claims —
in the host's code at integration time. The library stays standalone
and is improved on its own; project-specific adaptation does not fork
it. Roles filter which groups appear in the layout only.

## Plugging into a standalone MVC app

One-call registration in the host's Program.cs:
builder.Services.AddDashboardUi(); and app.MapDashboardUi(); — the
full snippet, the sample host project, contract discovery (the host
serves its contract — entities, forms, relationships — at
/api/dashboard/contract, read at runtime, so a table added to the
contract lights up in the tree, Lookup, and Query window with no
library change), auth pass-through (the host's own sign-in and
claims), and antiforgery/validation parity for agent posts are
documented in the library's INTEGRATION.md. The library carries a
version marker with upgrade notes (UPGRADING.md), since it ships as
source.

## Checklist

1. Keep the target app's Program.cs and fallback config; no new host.
2. Install the pinned package from GitHub Packages.
3. Implement the DashboardApi transport as fetch() calls to the routes
   above; add the MVC controllers to the existing host; persist the
   layout state.
4. Mount the dashboard at the host's root endpoint (the main endpoint
   for the dashboard) and refetch getDashboard after every mutation so
   a save in one view refreshes the related views.
`;
  const pkg = {
    name: LIBRARY_NAME,
    version: LIBRARY_VERSION,
    description:
      "Reusable dashboard template library: panels, data tree, record pages, and an MDI screens workspace, driven by an MVC controller layer. Integrates into an existing Vite-hosted MVC app as the dashboard's main endpoint — see INTEGRATION.md.",
    type: "module",
    main: "./dist/dashboard-ui.js",
    module: "./dist/dashboard-ui.js",
    types: "./dist/index.d.ts",
    exports: { ".": { types: "./dist/index.d.ts", import: "./dist/dashboard-ui.js" } },
    files: ["dist", "README.md", "INTEGRATION.md"],
    publishConfig: { registry: "https://npm.pkg.github.com" },
    peerDependencies: { react: "^18.3.1 || ^19.0.0", "react-dom": "^18.3.1 || ^19.0.0", recharts: "^2.15.0 || ^3.0.0" },
  };
  const contract = {
    library: { name: LIBRARY_NAME, version: LIBRARY_VERSION },
    hostShape:
      "Existing MVC app hosted the standard Visual Studio way (Program.cs with the React endpoint from the VS template init, standard SPA fallback). The library provides the dashboard layout inside that host and is the main endpoint for the dashboard in the project. No new hosting app.",
    serviceModel: SERVICE_MODEL,
    agentMethods: AGENT_METHODS,
    screenForms: SCREEN_FORMS,
    relationships: [
      { from: "master", to: "linked", via: "masterId", description: "A master record owns its linked records." },
      { from: "master", to: "transaction", via: "masterId", description: "Transactions may belong to a master record (nullable — unassigned transactions exist)." },
    ],
    contractDiscovery: {
      route: "GET /api/dashboard/contract",
      description:
        "The host serves its contract (entities, forms, relationships) at this endpoint and the library reads it at runtime: a table added to the host's contract lights up in the data tree, Lookup, and the Query window with no library change. This document is the same contract in file form.",
    },
    registration: {
      services: "builder.Services.AddDashboardUi();",
      endpoint: "app.MapDashboardUi();",
      description: "One-call registration in the host's Program.cs — one services call, one endpoint mapping. See the library's INTEGRATION.md and the sample host project.",
    },
    rolesLoading:
      "Roles and all other settings load from a single table setting in the single (host) app itself (the dashboard state row), read with the dashboard payload — no separate store. The loader is an integration seam an integrator may adapt to the project (e.g. host sign-in claims) without forking the library.",
    packaging:
      "Source, not a DLL: the library ships readable source code from the repo — the React side as the @ojaskulkarni/dashboard-ui package source, and the .NET side as C# source (OjasKulkarni.Dashboard) included in the host project so it builds with the host app; no separate DLL to host. The library ships the contract/metadata and the Ask-panel bridge; the agent's intelligence is not in the library.",
    currentSettings: {
      entityClickTarget: data.entityClickTarget,
      layoutMode: data.layoutMode,
      colorScheme: data.colorScheme,
      dataTreeOpen: data.dataTreeOpen,
      entityGroups: data.entityGroups.groups.length,
      workspaceWindows: data.workspaceState.windows.length,
    },
  };
  const readme = `# ${LIBRARY_NAME}

The dashboard template as a downloadable, versioned library (GitHub
Packages — pin a version per project, like @ojaskulkarni/portal-ui).
Start with INTEGRATION.md: the host shape, the MVC endpoint map and
controller actions, the data contract, and the integration checklist.
contract.json carries the same contract in machine-readable form,
generated from the live app.
`;
  return [
    { name: "package.json", content: JSON.stringify(pkg, null, 2) },
    { name: "README.md", content: readme },
    { name: "INTEGRATION.md", content: integration },
    { name: "contract.json", content: JSON.stringify(contract, null, 2) },
  ];
}

// ------------------------------------------- library source pack (ZIP)
// The complete project source, read live from the project's own folder
// by the getLibrarySource action and zipped here under one top-level
// folder, ready to unzip into ~/Projects on the user's MacBook Pro and
// run/test there. A generated README goes at the folder's root: what
// each part is and the exact commands to test the library and run the
// sample host.
const SOURCE_ROOT_FOLDER = "react-dashboard-template";

// The vendored SDK's pinned identity: @hatch/space-sdk is not published
// to npm, so the project carries the tarball at vendor/space-sdk.tgz
// and the root package.json references it with a relative file: path.
// lucide-react ships as its published npm version, 0.469.0.
const VENDORED_SDK_SPEC = "file:./vendor/space-sdk.tgz";
const LUCIDE_NPM_VERSION = "0.469.0";
const RUNTIME_SDK_PATH = "/opt/hatch/skills/spaces/ts-runtime/dist/space-sdk.tgz";
const RUNTIME_LUCIDE_TARBALL = /lucide-react@\/home\/hatch\/workspace\/space-deps\/[^\s",\]]+\.tgz/g;
const RUNTIME_LUCIDE_SPEC = /"lucide-react": "file:\/home\/hatch\/workspace\/space-deps\/[^"]+\.tgz"/g;

// The live artifact's own install records its two tarball dependencies
// under Hatch-runtime absolute paths (the runtime's space-deps store).
// Those paths exist only inside the runtime, so before the files are
// zipped they are rewritten to the maintainable forms the project
// itself declares: the vendored relative path for the SDK and the
// published npm version for lucide-react, in package.json and in
// bun.lock alike. When the project files already carry the fixed
// forms (the normal case) these replacements change nothing.
function fixRootDependencyRefs(path: string, content: string): string {
  if (path !== "package.json" && path !== "bun.lock") return content;
  return content
    .replaceAll(`file:${RUNTIME_SDK_PATH}`, VENDORED_SDK_SPEC)
    .replaceAll(`@hatch/space-sdk@${RUNTIME_SDK_PATH}`, "@hatch/space-sdk@vendor/space-sdk.tgz")
    .replace(RUNTIME_LUCIDE_SPEC, `"lucide-react": "${LUCIDE_NPM_VERSION}"`)
    .replace(RUNTIME_LUCIDE_TARBALL, `lucide-react@${LUCIDE_NPM_VERSION}`);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function buildSourcePack(
  files: { path: string; content: string }[],
  binaryFiles: { path: string; contentBase64: string }[] = [],
): { name: string; content: string | Uint8Array }[] {
  const readme = `# React Dashboard Template — complete project source

The full source of the dashboard template and its library,
${LIBRARY_NAME}@${LIBRARY_VERSION}, downloaded from the dashboard's
Settings → Library ("Download library source (ZIP)"). The files were
read from the live project at download time, so this ZIP is the code
exactly as it stands — unzip it into ~/Projects on your MacBook Pro and
start testing. Expect to iterate: change, test, repeat.

## What's inside

- \`client/\` — the React dashboard app: \`src/App.tsx\` (the dashboard
  UI), \`src/controller.ts\` (the controller layer every view goes
  through — views never call the API directly), \`src/api.ts\` (the
  typed action client), \`src/theme.css\`, \`index.html\`, \`build.mjs\`.
- \`server/\` — the backend half: \`src/actions.ts\` (the actions API the
  controllers call), \`src/schema.ts\`, \`src/privileged.ts\` (the
  host-side file reader behind this very download), and the Drizzle
  migrations in \`drizzle/\`. This half runs inside the Muse artifact
  runtime; it is included so the whole project travels as one ZIP.
- \`library/\` — the reusable library, the part built to integrate into
  another project:
  - \`src/\` — the React library source: the data contract (\`types.ts\`),
    the MVC endpoint map and declared form metadata (\`mvc.ts\`), the
    controller factory (\`controller.ts\`), and pure helpers.
  - \`dotnet/OjasKulkarni.Dashboard/\` — the .NET side as C# source
    (contract, Ask-panel bridge, one-call registration). Source, not a
    DLL: the project is included in a host MVC app's solution and
    builds with it — no separate DLL to host.
  - \`sample-host/\` — a minimal working host MVC app showing the
    one-call registration in its \`Program.cs\`.
  - \`tests/\` — the automated test suite (contract, controller
    dispatch, layout persistence, groups & roles, helpers).
  - \`INTEGRATION.md\` — the integration guide, written to be handed to
    ChatGPT or GitHub Copilot Luna; \`UPGRADING.md\` — upgrade notes
    keyed to the library's version marker; \`README.md\` — the package
    overview.
- \`vendor/\` — the one vendored dependency: \`space-sdk.tgz\`, the
  \`@hatch/space-sdk\` 0.21.0 tarball. The SDK is not published to npm,
  so the project carries its own copy and the root \`package.json\`
  references it with a relative path (\`file:./vendor/space-sdk.tgz\`);
  \`vendor/README.md\` records its version and integrity. Every other
  root dependency — \`lucide-react\` 0.469.0 included — is a published
  npm version.

## Install the root app

    bun install

at the project root installs everything from this ZIP: the npm
packages from the public registry and \`@hatch/space-sdk\` from the
vendored tarball — no Hatch runtime paths are referenced anywhere.
(The root app itself runs inside the Muse artifact runtime; the
install is what makes the full source buildable and type-checkable
off-runtime, and the library below needs no runtime at all.)

## Test the library

    cd library
    bun install
    bun test

(\`bun run build:lib\` type-checks and builds the library package;
\`bun run typecheck\` checks without emitting.)

## Try the .NET sample host

    cd library/sample-host
    dotnet run

See \`library/INTEGRATION.md\` for the full integration walkthrough —
the host shape, the endpoint map, contract discovery at
\`GET /api/dashboard/contract\`, and the roles/settings loading seam.
`;
  return [
    { name: `${SOURCE_ROOT_FOLDER}/README.md`, content: readme },
    ...files.map((f) => ({
      name: `${SOURCE_ROOT_FOLDER}/${f.path}`,
      content: fixRootDependencyRefs(f.path, f.content),
    })),
    ...binaryFiles.map((f) => ({
      name: `${SOURCE_ROOT_FOLDER}/${f.path}`,
      content: base64ToBytes(f.contentBase64),
    })),
  ];
}

function exportPanel(panel: Panel, data: Data) {
  const name = panel.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "panel";
  if (panel.type === "notes" || panel.type === "text") {
    downloadFile(`${name}.txt`, `${panel.title}\n\n${panel.body}`, "text/plain");
    return;
  }
  let rows: (string | number)[][] = [];
  if (panel.type === "master") {
    rows = [["Type", "Name / Label", "Meta", "Master Record"]];
    for (const m of data.masterRecords) {
      rows.push(["Master", m.name, m.meta, ""]);
      for (const l of m.linked) rows.push(["Linked", l.label, "", m.name]);
    }
  } else if (panel.type === "transactions") {
    rows = [["When", "Label", "Amount", "Status"], ...data.transactions.map((t) => [t.dateLabel, t.label, t.amount, t.status])];
  } else if (panel.type === "activity") {
    rows = [["When", "Entry"], ...data.activity.map((a) => [a.timeLabel, a.text])];
  } else if (panel.type === "pie") {
    rows = [["Segment", "Value"], ...apiPieSegments(data, panel.entity === "none" ? "master" : panel.entity).map((s) => [s.label, s.value])];
  } else if (panel.type === "chart") {
    const vals = entityBarValues(data, panel.entity) ?? panel.values;
    rows = [["Point", "Value"], ...vals.map((v, i) => [i + 1, v])];
  } else if (panel.type === "tasks" || panel.type === "list") {
    rows = [["Item", "Done"], ...panel.items.map((i) => [i.label, i.done ? "yes" : "no"])];
  } else if (panel.type === "stat") {
    const count = entityCount(data, panel.entity);
    rows = [["Metric", "Note"], [count != null ? count : panel.metric, panel.body]];
  } else if (panel.type === "progress") {
    rows = [["Progress %", "Note"], [panel.progressValue, panel.body]];
  } else if (panel.type === "clock") {
    rows = [["Now"], [new Date().toLocaleString()]];
  } else if (panel.type === "query" && panel.querySpec) {
    // The export comes from the panel: its current query results.
    const hits = queryHitsFor(data, panel.querySpec);
    const shown = panel.querySpec.group ? hits.filter((h) => queryGroupOf(data, panel.querySpec!, h) === panel.querySpec!.group) : hits;
    rows = [["Entity", "Key", "Title", "Detail", "Badge"], ...shown.map((h) => [panel.querySpec!.entity, h.id, h.title, h.subtitle, h.badge])];
  }
  downloadFile(`${name}.csv`, rows.map((r) => r.map(csvCell).join(",")).join("\n"), "text/csv");
}

// ------------------------------------------------------------------ app

export function App() {
  const queryClient = useQueryClient();
  const dash = useQuery({ queryKey: ["dashboard"], queryFn: () => dashboardController.load() });
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["dashboard"] });

  const [customizing, setCustomizing] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [editPanelId, setEditPanelId] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [selected, setSelected] = useState<Selected>(null);
  const [signedIn, setSignedIn] = useState(() => {
    try {
      return sessionStorage.getItem("rdt-signed-in") === "1";
    } catch {
      return false;
    }
  });
  const [askOpen, setAskOpen] = useState(false);
  const [queryOpen, setQueryOpen] = useState(false);
  // Whether the currently open record was opened straight to its edit
  // form (Settings → Clicking an entity opens → The form) rather than to
  // the layout for the form.
  const [recordFocusForm, setRecordFocusForm] = useState(false);
  // Whether the Screens workspace section is showing even with no window
  // open in it yet.
  const [workspaceShown, setWorkspaceShown] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropId, setDropId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");

  const saveLayout = useMutation({
    mutationFn: async (args: { panels: Panel[]; density: "comfortable" | "compact"; panelCount: number; markCustomized: boolean; serviceBase?: string; colorScheme?: SchemeKey; background?: BackgroundMode; layoutMode?: LayoutMode; entityClickTarget?: EntityClickTarget; dataTreeOpen?: boolean; dataTreeState?: DataTreeState; maximizedPanelId?: string; workspaceState?: WorkspaceState; entityGroups?: EntityGroups; layoutFilter?: string }) =>
      await dashboardController.saveLayout(args),
    onError: (e) => setNotice(`Couldn't save the layout: ${e.message}`),
    onSettled: invalidate,
  });
  const applyTemplate = useMutation({
    mutationFn: async (args: { builtinKey: string | null; customId: number | null }) => await dashboardController.applyTemplate(args),
    onError: (e) => setNotice(`Couldn't load that template: ${e.message}`),
    onSettled: invalidate,
  });
  const unloadTemplate = useMutation({
    mutationFn: async () => await dashboardController.unloadTemplate(),
    onError: (e) => setNotice(`Couldn't unload the template: ${e.message}`),
    onSettled: invalidate,
  });
  const resetLayout = useMutation({
    mutationFn: async () => await dashboardController.resetLayout(),
    onError: (e) => setNotice(`Couldn't reset the layout: ${e.message}`),
    onSettled: invalidate,
  });
  const setLastOpened = useMutation({
    mutationFn: async (key: string) => await dashboardController.setLastOpened(key),
    onError: () => {},
  });

  const data = dash.data;

  // Coming back from a record page: bring the same record back into view.
  useEffect(() => {
    if (selected || !data?.lastOpenedKey) return;
    const el = document.getElementById(`row-${data.lastOpenedKey}`);
    if (el) el.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [selected, data?.lastOpenedKey]);

  if (dash.isPending) {
    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
        <SafeAreaTopScrim backgroundColor="var(--bg)" />
        <p className="px-5 py-10 font-mono text-sm text-[var(--dim)]">Loading your dashboard…</p>
      </div>
    );
  }
  if (dash.error || !data) {
    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
        <SafeAreaTopScrim backgroundColor="var(--bg)" />
        <div className="px-5 py-10">
          <p className="font-medium">The dashboard couldn't load.</p>
          <button type="button" className="mt-4 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--on-accent)]" onClick={() => dash.refetch()}>
            Try again
          </button>
        </div>
      </div>
    );
  }

  const panels = data.panels;
  const visiblePanels = panels.filter((pn) => pn.visible);
  // No panel-count cap: every open panel renders, and the page scrolls
  // so they can all be seen together.
  const shownPanels = visiblePanels;
  const hiddenPanels = panels.filter((pn) => !pn.visible);
  const clickTarget = entityClickTargetOf(data.entityClickTarget);
  // Every panel's state is part of the saved layout: position, span,
  // height, and visibility live in the saved panels list, and the
  // maximized panel is saved alongside it — so on open, a closed panel
  // stays closed and a maximized panel comes back maximized, exactly
  // as everything was left.
  const maximizedId = data.maximizedPanelId !== "" ? data.maximizedPanelId : null;
  const setMaximizedId = (id: string | null) =>
    saveLayout.mutate({ panels, density: data.density, panelCount: data.panelCount, markCustomized: false, maximizedPanelId: id ?? "" });
  const editingPanel = editPanelId ? panels.find((pn) => pn.id === editPanelId) ?? null : null;
  const maximizedPanel = maximizedId ? panels.find((pn) => pn.id === maximizedId) ?? null : null;
  const scheme = COLOR_SCHEMES.find((s) => s.key === data.colorScheme) ?? COLOR_SCHEMES[0]!;

  // Login copies gate the dashboard behind the copy's sign-in; demo
  // copies (and login copies with no sign-in configured yet) open
  // straight in.
  if (data.deploymentMode === "login" && data.loginConfigured && !signedIn) {
    return (
      <SignInScreen
        background={backgroundOf(data.background)}
        onSignedIn={() => {
          try {
            sessionStorage.setItem("rdt-signed-in", "1");
          } catch {
            // storage unavailable — the state below still signs in for this view
          }
          setSignedIn(true);
        }}
      />
    );
  }

  const persist = (next: Panel[], markCustomized = true) =>
    saveLayout.mutate({ panels: next, density: data.density, panelCount: data.panelCount, markCustomized });
  const replacePanel = (id: string, fn: (pn: Panel) => Panel, mark = true) =>
    persist(panels.map((pn) => (pn.id === id ? fn(pn) : pn)), mark);
  const movePanel = (id: string, dir: -1 | 1) => {
    const idx = panels.findIndex((pn) => pn.id === id);
    const swap = idx + dir;
    if (idx < 0 || swap < 0 || swap >= panels.length) return;
    const next = [...panels];
    const [moved] = next.splice(idx, 1);
    if (moved) next.splice(swap, 0, moved);
    persist(next);
  };
  const dockPanel = (draggedId: string, targetId: string) => {
    if (draggedId === targetId) return;
    const from = panels.findIndex((pn) => pn.id === draggedId);
    const to = panels.findIndex((pn) => pn.id === targetId);
    if (from < 0 || to < 0) return;
    const next = [...panels];
    const [moved] = next.splice(from, 1);
    if (moved) next.splice(to, 0, moved);
    persist(next);
    setNotice("Panel moved. The new position is saved.");
  };
  const openRecord = (kind: RecordKind, id: number) => {
    setLastOpened.mutate(`${kind}-${id}`);
    // The Settings choice decides the landing: straight to the form, or
    // to the layout for the form.
    setRecordFocusForm(clickTarget === "form");
    setSelected({ kind, id });
  };
  const persistTreeOpen = (open: boolean) =>
    saveLayout.mutate({ panels, density: data.density, panelCount: data.panelCount, markCustomized: false, dataTreeOpen: open });
  const persistTreeState = (state: DataTreeState) =>
    saveLayout.mutate({ panels, density: data.density, panelCount: data.panelCount, markCustomized: false, dataTreeState: state });

  // ---------------------------------------------------------- workspace
  // The MDI workspace: multiple windows, each its own layout of screens
  // (MVC controller views rendered live in the page — never iframes).
  // Windows get the same management as panels: open/closed, movable
  // (array order), minimizable, maximizable, a summary presentation —
  // and all of it is saved with the layout.
  const ws = data.workspaceState;
  const persistWorkspace = (next: WorkspaceState) =>
    saveLayout.mutate({ panels, density: data.density, panelCount: data.panelCount, markCustomized: false, workspaceState: next });
  const updateWindow = (id: string, fn: (w: WorkspaceWindowState) => WorkspaceWindowState) =>
    persistWorkspace({ ...ws, windows: ws.windows.map((w) => (w.id === id ? fn(w) : w)) });
  const maxZ = () => ws.windows.reduce((m, w) => Math.max(m, w.z ?? 1), 0);
  const makeWindow = (): WorkspaceWindowState => {
    const n = ws.windows.length;
    const cascade = (n % 6) * 36;
    return {
      id: `w-${Date.now().toString(36)}-${n + 1}`,
      // A window starts out titled after the layout it was opened from;
      // its first screen retitles it (see openScreenIn), and that title is
      // what its taskbar chip, header, and Settings row all show.
      title: data.activeTemplateName.slice(0, 60) || `Window ${n + 1}`,
      open: true,
      minimized: false,
      summary: false,
      screens: [],
      activeKey: "",
      arrangement: "tabbed",
      zoom: 1,
      // Overlap geometry: cascade each new window so stacked windows
      // are visibly offset, and put the new window on top.
      x: 20 + cascade,
      y: 20 + cascade,
      width: 640,
      height: 520,
      z: maxZ() + 1,
    };
  };
  const addWindow = () => {
    const w = makeWindow();
    persistWorkspace({ ...ws, windows: [...ws.windows, w] });
    return w;
  };
  const recordTitle = (kind: RecordKind, id: number): string => {
    if (kind === "master") return data.masterRecords.find((m) => m.id === id)?.name ?? "Master record";
    if (kind === "linked") return data.masterRecords.flatMap((m) => m.linked).find((l) => l.id === id)?.label ?? "Linked record";
    if (kind === "transaction") return data.transactions.find((t) => t.id === id)?.label ?? "Transaction";
    return data.activity.find((a) => a.id === id)?.text ?? "Activity entry";
  };
  const makeRecordScreen = (kind: RecordKind, id: number): WorkspaceScreen => ({
    key: `record-${kind}-${id}`,
    kind: "record",
    recordKind: kind,
    recordId: id,
    title: recordTitle(kind, id),
  });
  const openScreenIn = (windowId: string, screen: WorkspaceScreen) =>
    updateWindow(windowId, (w) => ({
      ...w,
      open: true,
      minimized: false,
      // The first screen opened into a window gives the layout its title.
      title: w.screens.length === 0 ? screen.title.slice(0, 60) : w.title,
      screens: w.screens.some((s) => s.key === screen.key) ? w.screens : [...w.screens, screen].slice(-12),
      activeKey: screen.key,
    }));
  const closeScreenIn = (windowId: string, key: string) =>
    updateWindow(windowId, (w) => {
      const screens = w.screens.filter((s) => s.key !== key);
      return { ...w, screens, activeKey: w.activeKey === key ? (screens[screens.length - 1]?.key ?? "") : w.activeKey };
    });
  const moveWindow = (id: string, dir: -1 | 1) => {
    const idx = ws.windows.findIndex((w) => w.id === id);
    const swap = idx + dir;
    if (idx < 0 || swap < 0 || swap >= ws.windows.length) return;
    const next = [...ws.windows];
    const [moved] = next.splice(idx, 1);
    if (moved) next.splice(swap, 0, moved);
    persistWorkspace({ ...ws, windows: next });
  };
  const dockWindow = (draggedId: string, targetId: string) => {
    if (draggedId === targetId) return;
    const from = ws.windows.findIndex((w) => w.id === draggedId);
    const to = ws.windows.findIndex((w) => w.id === targetId);
    if (from < 0 || to < 0) return;
    const next = [...ws.windows];
    const [moved] = next.splice(from, 1);
    if (moved) next.splice(to, 0, moved);
    persistWorkspace({ ...ws, windows: next });
  };
  const workspaceActions: WorkspaceActions = {
    openScreen: openScreenIn,
    closeScreen: closeScreenIn,
    makeRecordScreen,
    updateWindow,
    closeWindow: (id) => updateWindow(id, (w) => ({ ...w, open: false })),
    toggleMaximizeWindow: (id) =>
      persistWorkspace({
        ...ws,
        maximizedWindowId: ws.maximizedWindowId === id ? "" : id,
        // Maximizing also brings the window to the front of the stack.
        windows: ws.windows.map((w) => (w.id === id ? { ...w, minimized: false, z: maxZ() + 1 } : w)),
      }),
    moveWindow,
    dockWindow,
    toggleSummary: (id) => updateWindow(id, (w) => ({ ...w, summary: !w.summary })),
    toggleMinimize: (id) => {
      const target = ws.windows.find((x) => x.id === id);
      const nextMinimized = !(target?.minimized ?? false);
      persistWorkspace({
        ...ws,
        // Minimizing the maximized window also un-maximizes it.
        maximizedWindowId: ws.maximizedWindowId === id && nextMinimized ? "" : ws.maximizedWindowId,
        windows: ws.windows.map((x) => (x.id === id ? { ...x, minimized: nextMinimized } : x)),
      });
    },
    toggleTask: (panelId, idx) =>
      replacePanel(panelId, (pn) => ({ ...pn, items: pn.items.map((it, i) => (i === idx ? { ...it, done: !it.done } : it)) }), false),
    setPanel: (panel) => replacePanel(panel.id, () => panel, false),
    persistTreeState,
    clickTargetForm: clickTarget === "form",
    bringToFront: (id) => {
      const target = ws.windows.find((w) => w.id === id);
      if (!target) return;
      const top = maxZ();
      if ((target.z ?? 1) >= top) return;
      persistWorkspace({ ...ws, windows: ws.windows.map((w) => (w.id === id ? { ...w, z: top + 1 } : w)) });
    },
    setWindowGeometry: (id, geom) =>
      persistWorkspace({
        ...ws,
        windows: ws.windows.map((w) =>
          w.id === id
            ? {
                ...w,
                x: geom.x !== undefined ? Math.round(Math.max(0, Math.min(2400, geom.x))) : (w.x ?? 24),
                y: geom.y !== undefined ? Math.round(Math.max(0, Math.min(2400, geom.y))) : (w.y ?? 24),
                width: geom.width !== undefined ? Math.round(Math.max(300, Math.min(1600, geom.width))) : (w.width ?? 640),
                height: geom.height !== undefined ? Math.round(Math.max(240, Math.min(1400, geom.height))) : (w.height ?? 520),
              }
            : w,
        ),
      }),
    cascadeWindows: () =>
      persistWorkspace({
        ...ws,
        windows: ws.windows.map((w, i) => ({ ...w, x: 20 + (i % 6) * 36, y: 20 + (i % 6) * 36, width: w.width ?? 640, height: w.height ?? 520, z: i + 1 })),
      }),
    tileWindows: () =>
      persistWorkspace({
        ...ws,
        windows: ws.windows.map((w, i) => ({ ...w, x: 16 + (i % 2) * 500, y: 16 + Math.floor(i / 2) * 280, width: 480, height: 260, z: i + 1 })),
      }),
  };
  const openWindows = ws.windows.filter((w) => w.open);
  const maximizedWindow = ws.maximizedWindowId ? openWindows.find((w) => w.id === ws.maximizedWindowId) ?? null : null;

  // The example form: a standalone form screen (declared as ExampleForm
  // in SCREEN_FORMS) opened in a workspace window so the form interface
  // can be tried out — every field type, sections, and the form builder.
  const openExampleForm = () => {
    const screen: WorkspaceScreen = {
      key: "form-example",
      kind: "form",
      title: "Example form — try the interface",
      form: { action: "create", entity: "example" },
    };
    const existing = openWindows[0];
    if (existing) {
      openScreenIn(existing.id, screen);
    } else {
      const w = makeWindow();
      persistWorkspace({ ...ws, windows: [...ws.windows, { ...w, title: screen.title.slice(0, 60), screens: [screen], activeKey: screen.key }] });
    }
    setWorkspaceShown(true);
    requestAnimationFrame(() => document.getElementById("workspace")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };

  // The Ask panel's agentic-interface actions: each one is one of the
  // AGENT_METHODS (controller.ts) carried out through the same state
  // and mutations the UI itself uses.
  const askAgentActions: AskAgentActions = {
    openInWorkspace: (kind, id) => {
      const screen = makeRecordScreen(kind, id);
      const existing = openWindows[0];
      if (existing) {
        openScreenIn(existing.id, screen);
      } else {
        const w = makeWindow();
        persistWorkspace({ ...ws, windows: [...ws.windows, { ...w, title: screen.title.slice(0, 60), screens: [screen], activeKey: screen.key }] });
      }
      setWorkspaceShown(true);
    },
    openQueryInWorkspace: () => {
      const screen: WorkspaceScreen = { key: "query", kind: "query", title: "Query view" };
      const existing = openWindows[0];
      if (existing) {
        openScreenIn(existing.id, screen);
      } else {
        const w = makeWindow();
        persistWorkspace({ ...ws, windows: [...ws.windows, { ...w, title: screen.title, screens: [screen], activeKey: screen.key }] });
      }
      setWorkspaceShown(true);
    },
    openQueryForEntity: (entity) => {
      const screen: WorkspaceScreen = {
        key: `query-${entity}`,
        kind: "query",
        title: `Query: ${entity}`,
        query: { entity, text: "", field: "" },
      };
      const existing = openWindows[0];
      if (existing) {
        openScreenIn(existing.id, screen);
      } else {
        const w = makeWindow();
        persistWorkspace({ ...ws, windows: [...ws.windows, { ...w, title: screen.title, screens: [screen], activeKey: screen.key }] });
      }
      setWorkspaceShown(true);
    },
    // Deliver a query result as a panel in the layout: a query-type
    // panel carrying the declared query spec (entity, search text /
    // field, created-date condition). It persists with the layout like
    // every panel; its list/chart toggle, group filter, and Excel
    // export live on the panel itself.
    addQueryPanel: ({ kind, text, field, createdDaysAgo, title }) => {
      const existing = panels.find((p) => p.type === "query" && p.title === title);
      if (existing) {
        persist(panels.map((p) => (p.id === existing.id ? { ...p, visible: true } : p)), false);
        return true;
      }
      let base = panels;
      if (base.length >= 12) {
        // The layout holds at most twelve panels; make room by
        // replacing the oldest query panel, never a user's own panel.
        const oldestQuery = base.find((p) => p.type === "query");
        if (!oldestQuery) return false;
        base = base.filter((p) => p.id !== oldestQuery.id);
      }
      const panel: Panel = {
        ...makePanel("query"),
        title,
        querySpec: { entity: kind, text, field, createdDaysAgo, view: "list", group: "" },
      };
      persist([...base, panel], false);
      return true;
    },
    setEntityClickTarget: (target) =>
      saveLayout.mutate({ panels, density: data.density, panelCount: data.panelCount, markCustomized: false, entityClickTarget: target }),
    setTreeOpen: (open) => persistTreeOpen(open),
    createGroup: (name) =>
      saveLayout.mutate({
        panels,
        density: data.density,
        panelCount: data.panelCount,
        markCustomized: false,
        entityGroups: { ...data.entityGroups, groups: [...data.entityGroups.groups, { id: `g-${Date.now().toString(36)}`, name, roles: [] }] },
      }),
    assignToGroup: (kind, id, groupName) => {
      const group = data.entityGroups.groups.find((g) => g.name.toLowerCase().includes(groupName.toLowerCase()));
      if (!group) return false;
      saveLayout.mutate({
        panels,
        density: data.density,
        panelCount: data.panelCount,
        markCustomized: false,
        entityGroups: { ...data.entityGroups, assignments: { ...data.entityGroups.assignments, [`${kind}-${id}`]: group.id } },
      });
      return true;
    },
    setLayoutFilter: (text) =>
      saveLayout.mutate({ panels, density: data.density, panelCount: data.panelCount, markCustomized: false, layoutFilter: text }),
    // The worked example: "open the master list of X and search on the
    // business name". Per the declared form metadata (SCREEN_FORMS), the
    // agent calls the Query screen's Lookup action with the entity,
    // query, and field parameters filled in — it never fills a text box.
    // The list opens as a panel view in a workspace window, the search
    // screen opens beside it with the search already run, and the same
    // term becomes the layout filter on the existing layout.
    openListWithSearch: ({ kind, term, field }) => {
      saveLayout.mutate({ panels, density: data.density, panelCount: data.panelCount, markCustomized: false, layoutFilter: term });
      const queryScreen: WorkspaceScreen = {
        key: `query-${kind}-${field}-${term}`.slice(0, 80),
        kind: "query",
        title: `Search: ${term}`,
        query: { entity: kind, text: term, field },
      };
      const panel =
        panels.find((p) =>
          kind === "master"
            ? p.type === "master" || p.entity === "master"
            : kind === "transaction"
              ? p.type === "transactions" || p.entity === "transactions"
              : kind === "activity"
                ? p.type === "activity" || p.entity === "activity"
                : p.entity === "linked",
        ) ?? (kind === "linked" ? panels.find((p) => p.type === "master") : undefined);
      const panelScreen: WorkspaceScreen | null = panel
        ? { key: `panel-${panel.id}`, kind: "panel", panelId: panel.id, title: panel.title }
        : null;
      const screens = [...(panelScreen ? [panelScreen] : []), queryScreen];
      const existing = openWindows[0];
      if (existing) {
        updateWindow(existing.id, (w) => ({
          ...w,
          open: true,
          minimized: false,
          screens: [...w.screens.filter((s) => !screens.some((n) => n.key === s.key)), ...screens].slice(-12),
          activeKey: queryScreen.key,
        }));
      } else {
        const w = makeWindow();
        persistWorkspace({
          ...ws,
          windows: [...ws.windows, { ...w, title: queryScreen.title.slice(0, 60), screens, activeKey: queryScreen.key }],
        });
      }
      setWorkspaceShown(true);
    },
    // Spawn a whole layout in one command: a new window holding the
    // record's own view plus its related data views (linked records,
    // the related transactions panel) — no clicking through windows
    // one by one.
    spawnRelatedLayout: (kind, id) => {
      const screens: WorkspaceScreen[] = [makeRecordScreen(kind, id)];
      if (kind === "master") {
        const master = data.masterRecords.find((x) => x.id === id);
        for (const l of master?.linked.slice(0, 4) ?? []) screens.push(makeRecordScreen("linked", l.id));
        const panel = panels.find((p) => p.type === "transactions");
        if (panel) screens.push({ key: `panel-${panel.id}`, kind: "panel", panelId: panel.id, title: panel.title });
      }
      if (kind === "linked") {
        const owner = data.masterRecords.find((x) => x.linked.some((l) => l.id === id));
        if (owner) screens.push(makeRecordScreen("master", owner.id));
      }
      const title = screens[0]?.title ?? "Layout";
      const w = makeWindow();
      persistWorkspace({
        ...ws,
        windows: [...ws.windows, { ...w, title: `${title} · related`.slice(0, 60), screens: screens.slice(0, 12), activeKey: screens[0]?.key ?? "" }],
      });
      setWorkspaceShown(true);
      return screens.length;
    },
    // The demo MVC form pages live in the layout like everything else:
    // the agent opens them as screens in a workspace window.
    openDemoForm: (action, entity) => {
      const screen: WorkspaceScreen = {
        key: `form-${action}-${entity}`,
        kind: "form",
        title: action === "create" ? `Add ${entity} — form` : `Modify ${entity} — form`,
        form: { action, entity },
      };
      const existing = openWindows[0];
      if (existing) {
        openScreenIn(existing.id, screen);
      } else {
        const w = makeWindow();
        persistWorkspace({ ...ws, windows: [...ws.windows, { ...w, title: screen.title.slice(0, 60), screens: [screen], activeKey: screen.key }] });
      }
      setWorkspaceShown(true);
    },
    // Layout-side actions on the hosted view: scroll the page, and
    // select (focus) a field identified through the declared form
    // metadata — matched against the live view's inputs by id, name,
    // aria-label, or label text.
    scrollPage: (where) =>
      window.scrollTo({ top: where === "top" ? 0 : document.documentElement.scrollHeight, behavior: "smooth" }),
    focusField: (fieldName) => {
      const target = fieldName.toLowerCase().trim();
      const els = Array.from(document.querySelectorAll<HTMLElement>("input, textarea, select"));
      const score = (el: HTMLElement): number => {
        const id = (el.id || "").toLowerCase();
        const name = (el.getAttribute("name") || "").toLowerCase();
        const aria = (el.getAttribute("aria-label") || "").toLowerCase();
        const lab = el.id ? (document.querySelector(`label[for="${el.id}"]`)?.textContent ?? "").toLowerCase() : "";
        const parentLabel = (el.closest("label")?.textContent ?? "").toLowerCase();
        const hay = [id, name, aria, lab, parentLabel];
        if (hay.some((h) => h === target)) return 3;
        if (target.length > 2 && hay.some((h) => h.includes(target))) return 2;
        return 0;
      };
      const best = els
        .map((el) => ({ el, s: score(el) }))
        .filter((x) => x.s > 0)
        .sort((a, b) => b.s - a.s)[0];
      if (!best) return false;
      best.el.scrollIntoView({ behavior: "smooth", block: "center" });
      best.el.focus({ preventScroll: true });
      return true;
    },
  };

  return (
    <div
      className="min-h-screen bg-[var(--bg)] text-[var(--text)]"
      data-background={backgroundOf(data.background) === "system" ? undefined : backgroundOf(data.background)}
      style={{ "--accent": scheme.accent, "--on-accent": scheme.onAccent } as React.CSSProperties}
    >
      <SafeAreaTopScrim backgroundColor="var(--bg)" />

      {/* Toolbar: active template + customize + settings */}
      <header className="sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--bg)]/95 pt-safe backdrop-blur">
        <MenuBar
          data={data}
          customizing={customizing}
          onToggleCustomize={() => setCustomizing((v) => !v)}
          onAddPanel={() => {
            setCustomizing(true);
            setAddOpen(true);
          }}
          onReset={() => resetLayout.mutate()}
          onDashboardHome={() => {
            // Dashboard menu item: reset the view back to the dashboard
            // homepage — leave any record page, maximized panel, sheet,
            // or customize mode, and return to the top of the dashboard.
            setSelected(null);
            setMaximizedId(null);
            setSettingsOpen(false);
            setEditPanelId(null);
            setAddOpen(false);
            setCustomizing(false);
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
          onApplyBuiltin={(key) => {
            setSelected(null);
            applyTemplate.mutate({ builtinKey: key, customId: null });
          }}
          onApplyCustom={(id) => {
            setSelected(null);
            applyTemplate.mutate({ builtinKey: null, customId: id });
          }}
          onUnload={() => {
            setSelected(null);
            setMaximizedId(null);
            unloadTemplate.mutate();
          }}
          onDensity={(density) => saveLayout.mutate({ panels, density, panelCount: data.panelCount, markCustomized: false })}
          onLayoutMode={(layoutMode) => saveLayout.mutate({ panels, density: data.density, panelCount: data.panelCount, markCustomized: false, layoutMode })}
          onOpenSettings={() => setSettingsOpen(true)}
          onOpenQuery={() => setQueryOpen(true)}
          onLookupOpen={(kind, id) => openRecord(kind, id)}
        />
        <div className="mx-auto flex max-w-[1560px] flex-wrap items-center gap-2 px-4 py-2.5 sm:px-6 sm:py-3">
          {/* On phones the title takes its own full-width row: sharing a
              row with the toolbar buttons squeezed it until the label
              wrapped mid-word and the name truncated to a few letters.
              From sm up it goes back to sharing the row, truncated. */}
          <div className="min-w-0 basis-full sm:flex-1 sm:basis-auto">
            <p className="font-mono text-[11px] tracking-widest whitespace-nowrap text-[var(--dim)] uppercase">Active template</p>
            <h1 className="font-display text-lg leading-tight font-semibold break-words sm:truncate">{data.activeTemplateName}</h1>
          </div>
          <button
            type="button"
            aria-pressed={customizing}
            onClick={() => setCustomizing((v) => !v)}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium ${customizing ? "bg-[var(--accent)] text-[var(--on-accent)]" : "border border-[var(--border)] bg-[var(--surface)]"}`}
          >
            <LayoutGrid size={16} aria-hidden /> {customizing ? "Done" : "Customize"}
          </button>
          <div className="flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-1" role="group" aria-label="Panel layout arrangement">
            <span className="hidden px-1.5 font-mono text-[11px] tracking-wider text-[var(--dim)] uppercase sm:inline">Layout</span>
            {(["docked", "stacked", "overlap"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={layoutModeOf(data.layoutMode) === mode}
                aria-label={mode === "overlap" ? "Overlap layout — windows drag, stack and maximize" : undefined}
                title={
                  mode === "docked"
                    ? "Panels docked in a multi-column grid"
                    : mode === "stacked"
                      ? "Panels stacked in one full-width column"
                      : "Overlap — windows float on a desktop, drag by the title bar, click to bring to front, maximize to full screen"
                }
                onClick={() => {
                  saveLayout.mutate({ panels, density: data.density, panelCount: data.panelCount, markCustomized: false, layoutMode: mode });
                  if (mode === "overlap") {
                    setWorkspaceShown(true);
                    if (ws.windows.length === 0) addWindow();
                    requestAnimationFrame(() => document.getElementById("workspace")?.scrollIntoView({ behavior: "smooth", block: "start" }));
                  }
                }}
                className={`rounded-md px-3 py-1.5 text-sm capitalize ${layoutModeOf(data.layoutMode) === mode ? "bg-[var(--accent)] font-medium text-[var(--on-accent)]" : ""}`}
              >
                {mode}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-sm font-medium"
          >
            <Settings size={16} aria-hidden /> Settings
          </button>
          <button
            type="button"
            onClick={openExampleForm}
            aria-label="Open the example form to try out the form interface"
            title="Open the example form — every field type, sections, and a form builder to add your own fields"
            className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-sm font-medium"
          >
            <ClipboardList size={16} aria-hidden /> Try form
          </button>
          <button
            type="button"
            aria-label="Open the Screens workspace"
            title="Open screens (MVC views) as windows inside the layout"
            onClick={() => {
              if (ws.windows.length === 0) addWindow();
              setWorkspaceShown(true);
              requestAnimationFrame(() => document.getElementById("workspace")?.scrollIntoView({ behavior: "smooth", block: "start" }));
            }}
            className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-sm font-medium"
          >
            <AppWindow size={16} aria-hidden /> Screens
            {openWindows.length > 0 && <span className="font-mono text-[11px] text-[var(--dim)]">{openWindows.length} open</span>}
          </button>
          {data.deploymentMode === "login" && (
            <button
              type="button"
              onClick={() => {
                try {
                  sessionStorage.removeItem("rdt-signed-in");
                } catch {
                  // storage unavailable — the state change still signs out
                }
                setSignedIn(false);
              }}
              className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-sm font-medium"
            >
              Sign out
            </button>
          )}
        </div>
        {customizing && (
          <p className="mx-auto max-w-[1560px] px-4 pb-3 font-mono text-xs text-[var(--dim)] sm:px-6">
            Drag a panel by its body to dock it in a new position — or use the arrows. Resize with the wide / tall toggles. Everything saves as you go.
          </p>
        )}
      </header>

      <main className="canvas-grid mx-auto max-w-[1560px] px-3 py-4 pb-safe sm:px-6 sm:py-5">
        {notice && (
          <p role="status" className="mb-4 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm">
            {notice}
          </p>
        )}

        {selected ? (
          <RecordPage
            key={`${selected.kind}-${selected.id}`}
            data={data}
            selected={selected}
            focusForm={recordFocusForm}
            onBack={() => setSelected(null)}
            onOpen={openRecord}
          />
        ) : (
          <>
          {data.layoutFilter.trim() && (
            <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2" role="status">
              <span className="text-sm">
                Layout filter: <span className="font-medium">“{data.layoutFilter}”</span>
                <span className="text-[var(--dim)]"> — applied to the record lists in the panels and the data tree.</span>
              </span>
              <button
                type="button"
                aria-label="Clear layout filter"
                onClick={() =>
                  saveLayout.mutate({ panels, density: data.density, panelCount: data.panelCount, markCustomized: false, layoutFilter: "" })
                }
                className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-xs font-medium"
              >
                <X size={13} aria-hidden /> Clear filter
              </button>
            </div>
          )}
          <div className={data.layoutMode === "stacked" ? "" : "lg:flex lg:items-start lg:gap-5"}>
            {data.dataTreeOpen ? (
              <DashboardTree data={data} onOpen={openRecord} stacked={data.layoutMode === "stacked"} onClose={() => persistTreeOpen(false)} onStateChange={persistTreeState} />
            ) : (
              // The tree is closed: only its main node stays on the
              // dashboard — clicking it opens the tree again. Everything
              // else on the dashboard works exactly the same without it.
              <aside aria-label="Data tree panel (closed)" className={data.layoutMode === "stacked" ? "mb-4 shrink-0" : "mb-4 shrink-0 lg:mb-0"}>
                <button
                  type="button"
                  aria-label="Open Data Tree"
                  aria-expanded={false}
                  title="Open the data tree"
                  onClick={() => persistTreeOpen(true)}
                  className="bs-card inline-flex items-center gap-2 px-3 py-2.5"
                >
                  <ListTree size={16} aria-hidden className="shrink-0 text-[var(--accent)]" />
                  <span className="font-display text-sm font-semibold whitespace-nowrap">Data Tree</span>
                  <span className="font-mono text-[11px] whitespace-nowrap text-[var(--dim)]">{data.masterRecords.length} masters</span>
                  <ChevronRight size={15} aria-hidden className="text-[var(--dim)]" />
                </button>
              </aside>
            )}
            <div className="min-w-0 flex-1">
            {shownPanels.length > 1 && (
              <nav aria-label="Open panels" className="mb-4 flex flex-wrap items-center gap-2">
                <span className="font-mono text-[11px] tracking-widest text-[var(--dim)] uppercase">Open panels · jump to</span>
                {shownPanels.map((pn) => (
                  <button
                    key={pn.id}
                    type="button"
                    aria-label={`Jump to panel ${pn.title}`}
                    onClick={() => document.getElementById(`panel-${pn.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" })}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-sm"
                  >
                    <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: ACCENT_HEX[pn.accent] }} />
                    {pn.title}
                  </button>
                ))}
              </nav>
            )}
            <div className={data.layoutMode === "stacked" ? "grid grid-cols-1 gap-4" : "grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3"}>
              {shownPanels.map((panel) => (
                <PanelCard
                  key={panel.id}
                  panel={panel}
                  data={data}
                  customizing={customizing}
                  isDropTarget={dropId === panel.id && dragId !== panel.id}
                  onOpenRecord={openRecord}
                  onClose={() => replacePanel(panel.id, (pn) => ({ ...pn, visible: false }))}
                  onMaximize={() => setMaximizedId(panel.id)}
                  onEdit={() => setEditPanelId(panel.id)}
                  onMove={(dir) => movePanel(panel.id, dir)}
                  onToggleWidth={() => replacePanel(panel.id, (pn) => ({ ...pn, span: pn.span === 2 ? 1 : 2 }))}
                  onToggleHeight={() => replacePanel(panel.id, (pn) => ({ ...pn, height: pn.height === "tall" ? "normal" : "tall" }))}
                  onDuplicate={() => {
                    const idx = panels.findIndex((pn) => pn.id === panel.id);
                    const copy: Panel = { ...panel, id: uid(), title: `${panel.title} copy` };
                    const next = [...panels];
                    next.splice(idx + 1, 0, copy);
                    persist(next);
                  }}
                  onHide={() => replacePanel(panel.id, (pn) => ({ ...pn, visible: false }))}
                  onDelete={() => persist(panels.filter((pn) => pn.id !== panel.id))}
                  onToggleTask={(itemIdx) =>
                    replacePanel(
                      panel.id,
                      (pn) => ({ ...pn, items: pn.items.map((it, i) => (i === itemIdx ? { ...it, done: !it.done } : it)) }),
                      false,
                    )
                  }
                  onPanelChange={(pn) => replacePanel(pn.id, () => pn, false)}
                  onDragStart={() => setDragId(panel.id)}
                  onDragEnter={() => setDropId(panel.id)}
                  onDrop={() => {
                    if (dragId) dockPanel(dragId, panel.id);
                    setDragId(null);
                    setDropId(null);
                  }}
                  onDragEnd={() => {
                    setDragId(null);
                    setDropId(null);
                  }}
                />
              ))}
            </div>

            {shownPanels.length === 0 && (
              <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-5 py-10 text-center">
                <p className="font-display text-lg font-semibold">No panels showing</p>
                <p className="mx-auto mt-1 max-w-md text-sm text-[var(--dim)]">
                  Every panel is closed right now. Reopen one in Settings, or add a panel below.
                </p>
              </div>
            )}

            {customizing && (
              <div className="mt-5 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => setAddOpen(true)}
                  className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2.5 text-sm font-medium text-[var(--on-accent)]"
                >
                  <Plus size={16} aria-hidden /> Add panel
                </button>
                {hiddenPanels.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-mono text-xs text-[var(--dim)]">Hidden:</span>
                    {hiddenPanels.map((pn) => (
                      <button
                        key={pn.id}
                        type="button"
                        onClick={() => replacePanel(pn.id, (x) => ({ ...x, visible: true }))}
                        className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5"
                      >
                        <Eye size={14} aria-hidden /> {pn.title}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            </div>
          </div>

          {(workspaceShown || openWindows.length > 0 || layoutModeOf(data.layoutMode) === "overlap") && (
            <section id="workspace" aria-label={layoutModeOf(data.layoutMode) === "overlap" ? "Overlap desktop — draggable windows" : "Screens workspace"} className="mt-6 scroll-mt-32">
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <h2 className="font-display text-lg font-semibold">{layoutModeOf(data.layoutMode) === "overlap" ? "Overlap desktop" : "Screens workspace"}</h2>
                <span className="text-sm text-[var(--dim)]">
                  {layoutModeOf(data.layoutMode) === "overlap"
                    ? "Each window controls its own content. Drag a window by its title bar, click any window to bring it to the front, drag its corner to resize, and use Maximize (or double-click the title bar) to bring a stacked window to full screen."
                    : "MVC views running live inside the layout, in windows you can arrange, zoom, minimize, and maximize. Switch Layout to Overlap for a free-floating desktop."}
                </span>
                <span className="ml-auto flex flex-wrap gap-2">
                  {layoutModeOf(data.layoutMode) === "overlap" && openWindows.filter((w) => !w.minimized).length > 1 && (
                    <>
                      <button type="button" onClick={() => workspaceActions.cascadeWindows()} className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-sm font-medium" aria-label="Cascade windows">
                        Cascade
                      </button>
                      <button type="button" onClick={() => workspaceActions.tileWindows()} className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-sm font-medium" aria-label="Tile windows">
                        Tile
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => addWindow()}
                    className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-3.5 py-2 text-sm font-medium text-[var(--on-accent)]"
                  >
                    <Plus size={15} aria-hidden /> New window
                  </button>
                  <button
                    type="button"
                    onClick={() => setWorkspaceShown(false)}
                    className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-sm font-medium"
                  >
                    Hide workspace
                  </button>
                </span>
              </div>
              {openWindows.filter((w) => !w.minimized).length === 0 && (
                <p className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-4 py-5 text-sm text-[var(--dim)]">
                  {openWindows.length === 0
                    ? "No windows open. Use New window, then open screens into it — a panel, the Query view, the Data Tree, or a record. In Overlap, windows stack on the desktop below; click one to bring it to the front. Closed windows reopen from Settings → Windows."
                    : "Every window is minimized — restore one from the taskbar at the bottom of the layout."}
                </p>
              )}
              {layoutModeOf(data.layoutMode) === "overlap" ? (
                <div
                  data-testid="overlap-desktop"
                  aria-label="Overlap desktop canvas"
                  className="relative w-full overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface-alt)]/60"
                  style={{ height: "min(78dvh, 760px)", minHeight: 520 }}
                >
                  <div className="canvas-grid pointer-events-none absolute inset-0" aria-hidden />
                  {openWindows
                    .filter((w) => !w.minimized && w.id !== maximizedWindow?.id)
                    .slice()
                    .sort((a, b) => (a.z ?? 1) - (b.z ?? 1))
                    .map((w) => (
                      <WorkspaceWindow key={w.id} win={w} data={data} actions={workspaceActions} overlap />
                    ))}
                  {openWindows.filter((w) => !w.minimized && w.id !== maximizedWindow?.id).length === 0 && (
                    <div className="absolute inset-0 flex items-center justify-center p-6 text-center">
                      <p className="max-w-sm text-sm text-[var(--dim)]">The desktop is empty. Use <span className="font-medium text-[var(--text)]">New window</span> above — the window will appear here, draggable and stackable.</p>
                    </div>
                  )}
                </div>
              ) : (
                <div className={openWindows.filter((w) => !w.minimized).length > 1 ? "grid grid-cols-1 gap-4 xl:grid-cols-2" : "grid grid-cols-1 gap-4"}>
                  {openWindows
                    .filter((w) => !w.minimized && w.id !== maximizedWindow?.id)
                    .map((w) => (
                      <WorkspaceWindow key={w.id} win={w} data={data} actions={workspaceActions} />
                    ))}
                </div>
              )}
              {layoutModeOf(data.layoutMode) === "overlap" && openWindows.filter((w) => !w.minimized).length > 0 && (
                <p className="mt-2 text-xs text-[var(--dim)]" role="status">
                  Front window: <span className="font-medium text-[var(--text)]">{openWindows.filter((w) => !w.minimized).slice().sort((a, b) => (b.z ?? 1) - (a.z ?? 1))[0]?.title ?? "—"}</span> · {openWindows.filter((w) => !w.minimized).length} window{openWindows.filter((w) => !w.minimized).length === 1 ? "" : "s"} on the desktop · Maximize is on each window's title bar (expand icon) and by double-clicking the title bar.
                </p>
              )}
            </section>
          )}

          {openWindows.some((w) => w.minimized) && (
            <div aria-label="Minimized windows taskbar" className="sticky bottom-2 z-30 mt-6 flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 shadow-lg">
              <span className="font-mono text-[11px] tracking-wider text-[var(--dim)] uppercase">Minimized</span>
              {openWindows
                .filter((w) => w.minimized)
                .map((w) => (
                  <button
                    key={w.id}
                    type="button"
                    aria-label={`Restore window ${w.title}`}
                    title={`Restore ${w.title}`}
                    onClick={() => {
                      workspaceActions.toggleMinimize(w.id);
                      requestAnimationFrame(() => document.getElementById(`window-${w.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" }));
                    }}
                    className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-1.5 text-sm font-medium"
                  >
                    <AppWindow size={14} aria-hidden className="text-[var(--accent)]" />
                    {w.title}
                    <span className="font-mono text-[11px] text-[var(--dim)]">{w.screens.length} view{w.screens.length === 1 ? "" : "s"}</span>
                  </button>
                ))}
            </div>
          )}
        </>
        )}
      </main>

      {maximizedWindow && !maximizedWindow.minimized && (
        <div className="fixed inset-0 z-[80] overflow-y-auto bg-[var(--bg)] pt-safe" role="dialog" aria-modal="true" aria-label={`${maximizedWindow.title} maximized`}>
          <div className="mx-auto max-w-[1560px] px-4 py-4 sm:px-6">
            <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
              <span className="font-display text-sm font-semibold">{maximizedWindow.title} — maximized to full screen</span>
              <span className="text-sm text-[var(--dim)]">This stacked window is now full screen. Restore returns it to the desktop / layout at its previous size.</span>
              <button
                type="button"
                aria-label={`Restore ${maximizedWindow.title}`}
                onClick={() => workspaceActions.toggleMaximizeWindow(maximizedWindow.id)}
                className="ml-auto inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-3.5 py-2 text-sm font-medium text-[var(--on-accent)]"
              >
                <Minimize size={15} aria-hidden /> Restore window
              </button>
            </div>
            <WorkspaceWindow win={maximizedWindow} data={data} actions={workspaceActions} maximized />
          </div>
        </div>
      )}

      {settingsOpen && (
        <SettingsSheet
          data={data}
          onClose={() => setSettingsOpen(false)}
          onApplyBuiltin={(key) => applyTemplate.mutate({ builtinKey: key, customId: null })}
          onApplyCustom={(id) => applyTemplate.mutate({ builtinKey: null, customId: id })}
          onUnload={() => unloadTemplate.mutate()}
          onDensity={(density) => saveLayout.mutate({ panels, density, panelCount: data.panelCount, markCustomized: false })}
          onColorScheme={(colorScheme) => saveLayout.mutate({ panels, density: data.density, panelCount: data.panelCount, markCustomized: false, colorScheme })}
          onBackground={(background) => saveLayout.mutate({ panels, density: data.density, panelCount: data.panelCount, markCustomized: false, background })}
          onEntityClickTarget={(target) => saveLayout.mutate({ panels, density: data.density, panelCount: data.panelCount, markCustomized: false, entityClickTarget: target })}
          onPanelEntity={(id, entity) => replacePanel(id, (pn) => ({ ...pn, entity }))}
          onToggleVisible={(id, visible) => replacePanel(id, (pn) => ({ ...pn, visible }))}
          onServiceBase={(base) => saveLayout.mutate({ panels, density: data.density, panelCount: data.panelCount, markCustomized: false, serviceBase: base })}
          onReset={() => resetLayout.mutate()}
          onWindowToggle={(id, open) => updateWindow(id, (w) => ({ ...w, open }))}
          onEntityGroups={(groups) => saveLayout.mutate({ panels, density: data.density, panelCount: data.panelCount, markCustomized: false, entityGroups: groups })}
          onOpenExampleForm={() => {
            setSettingsOpen(false);
            openExampleForm();
          }}
          onLayoutMode={(layoutMode) => saveLayout.mutate({ panels, density: data.density, panelCount: data.panelCount, markCustomized: false, layoutMode })}
        />
      )}

      {addOpen && (
        <Sheet title="Add a panel" onClose={() => setAddOpen(false)}>
          <div className="grid grid-cols-2 gap-2">
            {(Object.keys(TYPE_LABEL) as PanelType[]).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => {
                  persist([...panels, makePanel(t)]);
                  setAddOpen(false);
                }}
                className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-3 text-left"
              >
                <span className="font-display text-sm font-semibold">{TYPE_LABEL[t]}</span>
                <span className="mt-0.5 block font-mono text-[11px] text-[var(--dim)]">{t}</span>
              </button>
            ))}
          </div>
        </Sheet>
      )}

      {maximizedPanel && (
        <div className="fixed inset-0 z-50 bg-[var(--bg)]" role="dialog" aria-modal="true" aria-label={`${maximizedPanel.title} maximized`}>
          {/* Floating title + controls: overlaid at the top, staying fixed
              and visible while the maximized content scrolls underneath. */}
          <div className="pointer-events-none absolute inset-x-0 top-0 z-20 pt-safe">
            <div className="mx-auto flex w-full max-w-7xl items-start gap-2 px-4 py-3 sm:px-6">
              <div className="pointer-events-auto flex min-w-0 items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 shadow-md">
                <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: ACCENT_HEX[maximizedPanel.accent] }} />
                <div className="min-w-0">
                  <h2 className="truncate font-display text-lg leading-tight font-semibold">{maximizedPanel.title}</h2>
                  <p className="font-mono text-[11px] tracking-wider text-[var(--dim)] uppercase">{TYPE_LABEL[maximizedPanel.type]} · maximized</p>
                </div>
              </div>
              <div className="ml-auto flex shrink-0 gap-1.5">
                <button
                  type="button"
                  aria-label={`Export ${maximizedPanel.title}`}
                  onClick={() => exportPanel(maximizedPanel, data)}
                  className="pointer-events-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 shadow-md"
                >
                  <Download size={16} aria-hidden />
                </button>
                <button
                  type="button"
                  onClick={() => setMaximizedId(null)}
                  className="pointer-events-auto inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-3.5 py-2 text-sm font-medium text-[var(--on-accent)] shadow-md"
                >
                  <Minimize size={15} aria-hidden /> Restore
                </button>
                <button
                  type="button"
                  aria-label={`Close ${maximizedPanel.title} maximized view`}
                  title="Close the maximized view"
                  onClick={() => setMaximizedId(null)}
                  className="pointer-events-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 shadow-md"
                >
                  <X size={16} aria-hidden />
                </button>
              </div>
            </div>
          </div>
          <div className="h-full overflow-y-auto px-4 pt-28 pb-8 sm:px-6">
            <div className="mx-auto w-full max-w-7xl rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-7">
              <div className="mx-auto max-w-4xl text-base">
                <PanelBody
                  panel={maximizedPanel}
                  data={data}
                  customizing={false}
                  onOpenRecord={(kind, id) => {
                    setMaximizedId(null);
                    openRecord(kind, id);
                  }}
                  onToggleTask={(itemIdx) =>
                    replacePanel(
                      maximizedPanel.id,
                      (pn) => ({ ...pn, items: pn.items.map((it, i) => (i === itemIdx ? { ...it, done: !it.done } : it)) }),
                      false,
                    )
                  }
                  onPanelChange={(pn) => replacePanel(pn.id, () => pn, false)}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {editingPanel && (
        <EditPanelSheet
          panel={editingPanel}
          onClose={() => setEditPanelId(null)}
          onSave={(next) => {
            replacePanel(next.id, () => next);
            setEditPanelId(null);
          }}
        />
      )}

      {queryOpen && (
        <QueryWindow
          data={data}
          onClose={() => setQueryOpen(false)}
          onOpen={(kind, id) => {
            setQueryOpen(false);
            openRecord(kind, id);
          }}
        />
      )}

      {askOpen ? (
        <AskPanel
          data={data}
          agent={askAgentActions}
          onClose={() => setAskOpen(false)}
          onOpenRecord={openRecord}
          onLoadBuiltin={(key) => {
            setSelected(null);
            applyTemplate.mutate({ builtinKey: key, customId: null });
          }}
          onLoadCustom={(id) => {
            setSelected(null);
            applyTemplate.mutate({ builtinKey: null, customId: id });
          }}
          onUnload={() => unloadTemplate.mutate()}
          onTogglePanel={(id, visible) => replacePanel(id, (pn) => ({ ...pn, visible }))}
          onMaximizePanel={(id) => setMaximizedId(id)}
        />
      ) : (
        <button
          type="button"
          aria-label="Open Ask panel"
          onClick={() => setAskOpen(true)}
          className="fixed right-4 bottom-safe-offset-4 z-[90] inline-flex items-center gap-2 rounded-full bg-[var(--accent)] px-4 py-3 text-sm font-medium text-[var(--on-accent)] shadow-lg"
        >
          <MessageCircle size={17} aria-hidden /> Ask
        </button>
      )}
    </div>
  );
}

// -------------------------------------------------------------- panel card

interface PanelCardProps {
  panel: Panel;
  data: Data;
  customizing: boolean;
  isDropTarget: boolean;
  onOpenRecord: (kind: RecordKind, id: number) => void;
  onClose: () => void;
  onMaximize: () => void;
  onEdit: () => void;
  onMove: (dir: -1 | 1) => void;
  onToggleWidth: () => void;
  onToggleHeight: () => void;
  onDuplicate: () => void;
  onHide: () => void;
  onDelete: () => void;
  onToggleTask: (idx: number) => void;
  onPanelChange?: (panel: Panel) => void;
  onDragStart: () => void;
  onDragEnter: () => void;
  onDrop: () => void;
  onDragEnd: () => void;
}

function PanelCard(props: PanelCardProps) {
  const { panel, data, customizing } = props;
  const accent = ACCENT_HEX[panel.accent];
  const bodyPad = data.density === "compact" ? "px-3.5 pb-3.5" : "px-5 pb-5";
  const chipCls = "pointer-events-auto shrink-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 shadow-md";
  return (
    <article
      id={`panel-${panel.id}`}
      aria-label={panel.title}
      draggable={customizing}
      onDragStart={props.onDragStart}
      onDragEnter={props.onDragEnter}
      onDragOver={(e) => e.preventDefault()}
      onDrop={props.onDrop}
      onDragEnd={props.onDragEnd}
      className={`bs-card relative flex flex-col overflow-hidden ${panel.span === 2 ? "md:col-span-2" : ""} ${props.isDropTarget ? "ring-2 ring-[var(--accent)]" : ""} ${customizing ? "cursor-grab" : ""}`}
    >
      {/* Floating title + controls: overlaid on the panel, not in a header
          strip. They stay fixed and visible while the panel's content
          scrolls underneath them, so the close control never scrolls away. */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-start gap-2 p-2.5">
        <div className="pointer-events-auto flex min-w-0 items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 shadow-md">
          <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: accent }} />
          <div className="min-w-0">
            <h2 className="truncate font-display text-base leading-tight font-semibold">{panel.title}</h2>
            <p className="truncate font-mono text-[11px] tracking-wider text-[var(--dim)] uppercase">
              {TYPE_LABEL[panel.type]} · {panel.span === 2 ? "wide" : "standard"} · {panel.height}
              {panel.entity !== "none" && <> · source: {entityLabel(panel.entity)}</>}
            </p>
          </div>
        </div>
        <div className="ml-auto flex shrink-0 gap-1.5">
          <button
            type="button"
            aria-label={`Maximize ${panel.title}`}
            title="Maximize this panel"
            onClick={props.onMaximize}
            className={chipCls}
          >
            <Expand size={15} aria-hidden />
          </button>
          <button
            type="button"
            aria-label={`Export ${panel.title}`}
            title="Export this panel's data"
            onClick={() => exportPanel(panel, data)}
            className={chipCls}
          >
            <Download size={15} aria-hidden />
          </button>
          <button
            type="button"
            aria-label={`Close ${panel.title}`}
            title="Close this panel — removes it from the view only; reopen it in Settings"
            onClick={props.onClose}
            className={chipCls}
          >
            <X size={15} aria-hidden />
          </button>
        </div>
      </div>

      <div className={`overflow-y-auto pt-20 ${bodyPad} ${panel.height === "tall" ? "max-h-[38rem]" : "max-h-[26rem]"}`}>
        <PanelBody panel={panel} data={data} customizing={customizing} onOpenRecord={props.onOpenRecord} onToggleTask={props.onToggleTask} onPanelChange={props.onPanelChange} />
      </div>

      {customizing && (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--border)] px-3 py-2.5">
          <span className="mr-1 inline-flex items-center gap-1 font-mono text-[11px] text-[var(--dim)]">
            <GripVertical size={13} aria-hidden /> drag to dock
          </span>
          <ToolBtn label={`Move ${panel.title} earlier`} onClick={() => props.onMove(-1)}>
            <ArrowUp size={15} aria-hidden />
          </ToolBtn>
          <ToolBtn label={`Move ${panel.title} later`} onClick={() => props.onMove(1)}>
            <ArrowDown size={15} aria-hidden />
          </ToolBtn>
          <ToolBtn label={`${panel.span === 2 ? "Make narrow" : "Make wide"}: ${panel.title}`} onClick={props.onToggleWidth}>
            {panel.span === 2 ? <Minimize2 size={15} aria-hidden /> : <Maximize2 size={15} aria-hidden />}
          </ToolBtn>
          <ToolBtn label={`Toggle height: ${panel.title}`} onClick={props.onToggleHeight}>
            <span className="font-mono text-[11px]">{panel.height === "tall" ? "TALL" : "STD"}</span>
          </ToolBtn>
          <ToolBtn label={`Edit ${panel.title}`} onClick={props.onEdit}>
            <Pencil size={15} aria-hidden />
          </ToolBtn>
          <ToolBtn label={`Duplicate ${panel.title}`} onClick={props.onDuplicate}>
            <Copy size={15} aria-hidden />
          </ToolBtn>
          <ToolBtn label={`Hide ${panel.title}`} onClick={props.onHide}>
            <EyeOff size={15} aria-hidden />
          </ToolBtn>
          <ToolBtn label={`Delete ${panel.title}`} onClick={props.onDelete}>
            <Trash2 size={15} aria-hidden />
          </ToolBtn>
        </div>
      )}
    </article>
  );
}

function ToolBtn({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2">
      {children}
    </button>
  );
}

// ------------------------------------------------------------- panel body

// The layout filter (set by hand in the filter bar, or by the Ask panel
// through the agentic interface) narrows the record lists in the existing
// layout: panels, the data tree, and bound-entity lists.
const matchesText = (query: string, ...fields: (string | number)[]) => {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return fields.some((f) => String(f).toLowerCase().includes(q));
};

// Resolves a spoken/typed entity word to a table, tolerating plurals
// and small typos — the standard assistance the agentic interface gives
// when helping write a query: the user names the table loosely and the
// agent tidies the phrasing up instead of demanding exact words.
function resolveEntityWord(raw: string): RecordKind | null {
  const w = raw.toLowerCase().replace(/s$/, "");
  const names: Record<string, RecordKind> = {
    master: "master",
    linked: "linked",
    transaction: "transaction",
    activity: "activity",
    activitie: "activity",
    // The user's own word for the master table: small businesses are
    // master records.
    business: "master",
    businesse: "master",
  };
  if (names[w]) return names[w];
  const dist = (a: string, b: string): number => {
    const row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      let prev = row[0]!;
      row[0] = i;
      for (let j = 1; j <= b.length; j++) {
        const cur = row[j]!;
        row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
        prev = cur;
      }
    }
    return row[b.length]!;
  };
  const best = (["master", "linked", "transaction", "activity"] as RecordKind[])
    .map((k) => ({ k, d: dist(w, k) }))
    .sort((a, b) => a.d - b.d)[0];
  return best && best.d <= 2 ? best.k : null;
}

// Spelled-out or numeric day counts for created-date conditions
// ("five days ago", "5 days ago").
function parseDayCount(raw: string): number | null {
  const words: Record<string, number> = {
    one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
    eleven: 11, twelve: 12, fourteen: 14, thirty: 30,
  };
  const t = raw.trim().toLowerCase();
  const n = /^\d+$/.test(t) ? Number(t) : words[t];
  return n != null && Number.isFinite(n) ? n : null;
}

// Maps a spoken field name ("the business name") to the declared field
// parameter for the entity — the name-like field per kind by default.
function normalizeField(raw: string, kind: RecordKind): string {
  const f = raw.toLowerCase().replace(/ field$/, "").trim();
  if (f.includes("status")) return "status";
  if (f.includes("detail")) return "detail";
  if (f.includes("meta")) return "meta";
  if (f.includes("amount")) return "amount";
  if (f.includes("date") || f.includes("when") || f.includes("time")) return kind === "activity" ? "timeLabel" : "dateLabel";
  return kind === "master" ? "name" : kind === "activity" ? "text" : "label";
}

// ------------------------------------------------------- query panels
// A query-result panel runs one declared query (its querySpec) through
// the API controller's Lookup and delivers the result in the layout —
// not only as an Ask answer or a file. The result is a filtered list in
// the panel; shown as a chart, the chart carries grouped statistics
// over the same results (e.g. master records grouped by their type)
// and is linked to the list behind it: clicking the chart, or one of
// its groups, brings up the list (filtered to that group when a group
// was clicked), and the toggle runs both ways — from the list you can
// go back to the chart. Records in the list open the related form
// through the usual entity-open path, and the export comes from the
// panel. The view and group are part of the panel's saved state.

type QuerySpec = NonNullable<Panel["querySpec"]>;

function queryHitsFor(data: Data, spec: QuerySpec): LookupHit[] {
  let hits =
    spec.createdDaysAgo != null
      ? entityController.lookupCreated(data, spec.entity, spec.createdDaysAgo)
      : spec.field
        ? entityController.lookupField(data, spec.entity, spec.field, spec.text)
        : entityController.lookup(data, spec.entity, spec.text);
  if (spec.createdDaysAgo != null && spec.text.trim()) {
    const t = spec.text.trim().toLowerCase();
    hits = hits.filter((h) => `${h.title} ${h.subtitle}`.toLowerCase().includes(t));
  }
  return hits;
}

// The group a result belongs to, for the panel's grouped statistics:
// master records by their meta (their type), linked records by the
// master they sit under, transactions by status, activity by when.
function queryGroupOf(data: Data, spec: QuerySpec, hit: LookupHit): string {
  switch (spec.entity) {
    case "master": {
      const m = data.masterRecords.find((x) => x.id === hit.id);
      return m?.meta || "Master records";
    }
    case "linked":
      return hit.subtitle.replace(/^under /, "") || "Linked records";
    case "transaction": {
      const t = data.transactions.find((x) => x.id === hit.id);
      return t?.status || "No status";
    }
    case "activity": {
      const a = data.activity.find((x) => x.id === hit.id);
      return a?.timeLabel || "Untimed";
    }
  }
}

function queryChartSegments(data: Data, spec: QuerySpec, hits: LookupHit[]): { label: string; value: number }[] {
  const groups = new Map<string, number>();
  for (const h of hits) {
    const g = queryGroupOf(data, spec, h);
    groups.set(g, (groups.get(g) ?? 0) + 1);
  }
  return [...groups.entries()].map(([label, value]) => ({ label, value }));
}

function createdPhrase(days: number | null): string {
  if (days == null) return "";
  return days === 0 ? "created today" : days === 1 ? "created yesterday" : `created ${days} days ago`;
}

function QueryResultPanel({
  panel,
  data,
  onOpenRecord,
  onPanelChange,
}: {
  panel: Panel;
  data: Data;
  onOpenRecord: (kind: RecordKind, id: number) => void;
  onPanelChange?: (panel: Panel) => void;
}) {
  const spec: QuerySpec = panel.querySpec ?? { entity: "master", text: "", field: "", createdDaysAgo: null, view: "list", group: "" };
  // With a change handler the saved spec is the source of truth; without
  // one (a panel hosted in a workspace view) the toggle still works for
  // the session from local state.
  const [localView, setLocalView] = useState<"list" | "chart">(spec.view);
  const [localGroup, setLocalGroup] = useState(spec.group);
  const view = onPanelChange ? spec.view : localView;
  const group = onPanelChange ? spec.group : localGroup;
  const apply = (next: Partial<QuerySpec>) => {
    if (next.view) setLocalView(next.view);
    if (next.group !== undefined) setLocalGroup(next.group);
    onPanelChange?.({ ...panel, querySpec: { ...spec, ...next } });
  };
  const allHits = queryHitsFor(data, spec);
  const segments = queryChartSegments(data, spec, allHits);
  const total = segments.reduce((s, x) => s + x.value, 0) || 1;
  const hits = group ? allHits.filter((h) => queryGroupOf(data, spec, h) === group) : allHits;
  const model = SERVICE_MODEL.find((s) => s.kind === spec.entity);
  const describe = [
    model?.label ?? spec.entity,
    spec.text.trim() ? `matching “${spec.text.trim()}”${spec.field ? ` on the ${spec.field} field` : ""}` : null,
    createdPhrase(spec.createdDaysAgo) || null,
  ]
    .filter(Boolean)
    .join(" · ");
  const toggleBtn = (active: boolean) =>
    `rounded-full px-3 py-1.5 text-xs font-medium ${active ? "bg-[var(--accent)] text-[var(--on-accent)]" : "border border-[var(--border)] bg-[var(--surface)]"}`;
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-1 text-sm text-[var(--dim)]">
          {describe} — {hits.length} result{hits.length === 1 ? "" : "s"}
          {group && (
            <>
              {" "}
              in group “{group}” (
              <button type="button" className="font-medium text-[var(--accent)] underline-offset-2 hover:underline" onClick={() => apply({ group: "" })}>
                show all
              </button>
              )
            </>
          )}
          <span className="block font-mono text-[11px]">served by the API controller's Lookup (JSON) · {model?.controller ?? ""}</span>
        </p>
        <div className="flex shrink-0 gap-1.5" role="group" aria-label={`View for ${panel.title}`}>
          <button type="button" aria-pressed={view === "list"} onClick={() => apply({ view: "list" })} className={toggleBtn(view === "list")}>
            List
          </button>
          <button type="button" aria-pressed={view === "chart"} onClick={() => apply({ view: "chart" })} className={toggleBtn(view === "chart")}>
            Chart
          </button>
        </div>
        <button
          type="button"
          aria-label={`Export ${panel.title} to Excel`}
          onClick={() => {
            const rows: (string | number)[][] = [["Entity", "Key", "Title", "Detail", "Badge"]];
            for (const h of hits) rows.push([spec.entity, h.id, h.title, h.subtitle, h.badge]);
            downloadBlob(`${spec.entity}-query-results.xlsx`, xlsxBlob(rows, spec.entity));
          }}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-medium"
        >
          <Download size={13} aria-hidden /> Export (Excel)
        </button>
      </div>
      {view === "chart" ? (
        segments.length === 0 ? (
          <p className="text-sm text-[var(--dim)]">No results to chart for this query yet.</p>
        ) : (
          <div>
            <div
              className="flex cursor-pointer justify-center"
              role="button"
              tabIndex={0}
              aria-label="Show the list behind this chart"
              title="Show the list behind this chart"
              onClick={() => apply({ view: "list", group: "" })}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  apply({ view: "list", group: "" });
                }
              }}
            >
              <PieChart width={264} height={176}>
                <Pie data={segments} dataKey="value" nameKey="label" innerRadius={42} outerRadius={68} paddingAngle={2} strokeWidth={0} isAnimationActive={false}>
                  {segments.map((s, i) => (
                    <Cell key={s.label} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip formatter={(value, name) => [`${value} records (${Math.round((Number(value) / total) * 100)}%)`, name]} />
              </PieChart>
            </div>
            <ul className="mt-1 space-y-1">
              {segments.map((s, i) => (
                <li key={s.label}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 rounded px-1 py-0.5 text-left text-sm hover:bg-[var(--surface-alt)]"
                    onClick={() => apply({ view: "list", group: s.label })}
                    aria-label={`Show the ${s.label} records in the list`}
                  >
                    <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: PIE_COLORS[i % PIE_COLORS.length] }} />
                    <span className="flex-1">{s.label}</span>
                    <span className="font-mono text-xs text-[var(--dim)]">
                      {s.value} · {Math.round((s.value / total) * 100)}%
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <p className="mt-2 font-mono text-[11px] text-[var(--dim)]">Grouped statistics over the query results — click the chart for the whole list, or a group for its records.</p>
          </div>
        )
      ) : hits.length === 0 ? (
        <p className="text-sm text-[var(--dim)]">No records match this query.</p>
      ) : (
        <ul className="divide-y divide-[var(--border)]">
          {hits.map((h) => (
            <li key={`${h.kind}-${h.id}`}>
              <button
                type="button"
                className="flex w-full items-baseline gap-3 px-1 py-2 text-left hover:bg-[var(--surface-alt)]"
                onClick={() => onOpenRecord(h.kind, h.id)}
                aria-label={`Open ${h.title}`}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{h.title}</span>
                  {h.subtitle && <span className="block truncate text-xs text-[var(--dim)]">{h.subtitle}</span>}
                </span>
                {h.badge && <span className="shrink-0 font-mono text-[11px] text-[var(--dim)]">{h.badge}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PanelBody({
  panel,
  data,
  customizing,
  onOpenRecord,
  onToggleTask,
  onPanelChange,
}: {
  panel: Panel;
  data: Data;
  customizing: boolean;
  onOpenRecord: (kind: RecordKind, id: number) => void;
  onToggleTask: (idx: number) => void;
  onPanelChange?: (panel: Panel) => void;
}) {
  const lastKey = data.lastOpenedKey;
  const rowCls = (key: string) =>
    `w-full text-left rounded-lg px-2 py-2 -mx-2 transition-colors hover:bg-[var(--surface-alt)] ${lastKey === key ? "bg-[var(--surface-alt)] ring-1 ring-[var(--accent)]" : ""}`;

  // Layout filter applied to this panel's record lists.
  const lf = data.layoutFilter;
  const mastersF = lf.trim()
    ? data.masterRecords.filter((m) => matchesText(lf, m.name, m.meta) || m.linked.some((l) => matchesText(lf, l.label)))
    : data.masterRecords;
  const txnsF = lf.trim()
    ? data.transactions.filter((t) => matchesText(lf, t.label, t.status, t.dateLabel, t.amount))
    : data.transactions;
  const actsF = lf.trim() ? data.activity.filter((a) => matchesText(lf, a.text, a.timeLabel)) : data.activity;
  const noMatch = <p className="text-sm text-[var(--dim)]">No records match the layout filter “{data.layoutFilter}”.</p>;

  // A record-list panel bound (in Settings) to a different entity than its
  // own lists that entity's records instead, in the same generic list.
  if (panel.type === "query") {
    return <QueryResultPanel panel={panel} data={data} onOpenRecord={onOpenRecord} onPanelChange={onPanelChange} />;
  }

  const NATURAL: Partial<Record<PanelType, EntityKind>> = { master: "master", transactions: "transactions", activity: "activity" };
  const natural = NATURAL[panel.type];
  if (natural && panel.entity !== "none" && panel.entity !== natural) {
    return (
      <div>
        <p className="mb-3 text-sm text-[var(--dim)]">
          This panel is bound to <span className="font-medium text-[var(--text)]">{entityLabel(panel.entity)}</span> — change it any time in Settings → Panel data sources.
        </p>
        <EntityRecordList entity={panel.entity} data={data} lastKey={lastKey} onOpenRecord={onOpenRecord} />
      </div>
    );
  }

  switch (panel.type) {
    case "master":
      return (
        <div>
          {panel.body && <p className="mb-3 text-sm text-[var(--dim)]">{panel.body}</p>}
          {data.masterRecords.length === 0 && <p className="text-sm text-[var(--dim)]">No master records yet. Turn on Customize and add the first one below.</p>}
          {data.masterRecords.length > 0 && mastersF.length === 0 && noMatch}
          <div className="space-y-2">
            {mastersF.map((m) => (
              <div key={m.id} id={`row-master-${m.id}`} className="rounded-lg border border-[var(--border)] px-3 py-2">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <button
                    type="button"
                    className="font-display text-sm font-semibold text-[var(--accent)] underline-offset-2 hover:underline"
                    onClick={() => onOpenRecord("master", m.id)}
                    aria-label={`Open master record ${m.name}`}
                  >
                    {m.name}
                  </button>
                  {m.meta && <span className="font-mono text-[11px] text-[var(--dim)]">{m.meta}</span>}
                  <span className={`ml-auto font-mono text-[11px] ${lastKey === `master-${m.id}` ? "rounded bg-[var(--surface-alt)] px-1.5 py-0.5 ring-1 ring-[var(--accent)]" : "text-[var(--dim)]"}`}>
                    {m.linked.length} linked
                  </span>
                </div>
                {m.linked.length > 0 && (
                  <ul className="mt-1.5 flex flex-wrap gap-1.5">
                    {(lf.trim() && !matchesText(lf, m.name, m.meta) ? m.linked.filter((l) => matchesText(lf, l.label)) : m.linked).map((l) => (
                      <li key={l.id} id={`row-linked-${l.id}`}>
                        <button
                          type="button"
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs hover:bg-[var(--surface-alt)] ${lastKey === `linked-${l.id}` ? "border-[var(--accent)] ring-1 ring-[var(--accent)]" : "border-[var(--border)]"}`}
                          onClick={() => onOpenRecord("linked", l.id)}
                          aria-label={`Open linked record ${l.label}`}
                        >
                          <Link2 size={11} aria-hidden className="text-[var(--dim)]" />
                          {l.label}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
          {customizing && <AddRecordForm kind="master" />}
        </div>
      );

    case "transactions":
      return (
        <div>
          {panel.body && <p className="mb-3 text-sm text-[var(--dim)]">{panel.body}</p>}
          {data.transactions.length === 0 && <p className="text-sm text-[var(--dim)]">No transactions yet. Turn on Customize and add the first line below.</p>}
          {data.transactions.length > 0 && txnsF.length === 0 && noMatch}
          <div role="table" aria-label="Transactions" className="divide-y divide-[var(--border)]">
            {txnsF.map((t) => (
              <div key={t.id} id={`row-transaction-${t.id}`} role="row">
                <button
                  type="button"
                  className={`${rowCls(`transaction-${t.id}`)} grid grid-cols-[64px_1fr_auto] items-baseline gap-2 py-2.5`}
                  onClick={() => onOpenRecord("transaction", t.id)}
                  aria-label={`Open transaction ${t.label}`}
                >
                  <span className="font-mono text-[11px] text-[var(--dim)]">{t.dateLabel}</span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm">{t.label}</span>
                    {t.status && (
                      <span className="mt-0.5 inline-block rounded-full bg-[var(--surface-alt)] px-2 py-0.5 font-mono text-[10px] tracking-wide text-[var(--dim)] uppercase">{t.status}</span>
                    )}
                  </span>
                  <span className="font-mono text-sm">{t.amount}</span>
                </button>
              </div>
            ))}
          </div>
          {customizing && <AddRecordForm kind="transaction" />}
        </div>
      );

    case "activity":
      return (
        <div>
          {panel.body && <p className="mb-3 text-sm text-[var(--dim)]">{panel.body}</p>}
          {data.activity.length === 0 && <p className="text-sm text-[var(--dim)]">No activity yet. Turn on Customize and add the first entry below.</p>}
          {data.activity.length > 0 && actsF.length === 0 && noMatch}
          <ol className="relative space-y-1 border-l border-[var(--border)] pl-4">
            {actsF.map((a) => (
              <li key={a.id} id={`row-activity-${a.id}`} className="relative">
                <span aria-hidden className="absolute top-3 -left-[21px] h-2 w-2 rounded-full bg-[var(--accent)]" />
                <button type="button" className={rowCls(`activity-${a.id}`)} onClick={() => onOpenRecord("activity", a.id)} aria-label={`Open activity entry ${a.text}`}>
                  <span className="font-mono text-[11px] text-[var(--dim)]">{a.timeLabel}</span>
                  <span className="block text-sm">{a.text}</span>
                </button>
              </li>
            ))}
          </ol>
          {customizing && <AddRecordForm kind="activity" />}
        </div>
      );

    case "pie": {
      const segments = apiPieSegments(data, panel.entity === "none" ? "master" : panel.entity);
      const total = segments.reduce((s, x) => s + x.value, 0) || 1;
      return (
        <div>
          {panel.body && <p className="mb-2 text-sm text-[var(--dim)]">{panel.body}</p>}
          {segments.length === 0 ? (
            <p className="text-sm text-[var(--dim)]">No linked records or transactions yet — the breakdown appears as soon as the API has data under a master record.</p>
          ) : (
            <>
              <div className="flex justify-center">
                <PieChart width={264} height={176}>
                  <Pie data={segments} dataKey="value" nameKey="label" innerRadius={42} outerRadius={68} paddingAngle={2} strokeWidth={0} isAnimationActive={false}>
                    {segments.map((s, i) => (
                      <Cell key={s.label} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(value, name) => [`${value} records (${Math.round((Number(value) / total) * 100)}%)`, name]} />
                </PieChart>
              </div>
              <ul className="mt-1 space-y-1">
                {segments.map((s, i) => (
                  <li key={s.label} className="flex items-center gap-2 text-sm">
                    <span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ background: PIE_COLORS[i % PIE_COLORS.length] }} />
                    <span className="flex-1">{s.label}</span>
                    <span className="font-mono text-xs text-[var(--dim)]">{s.value} · {Math.round((s.value / total) * 100)}%</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      );
    }

    case "chart": {
      const values = entityBarValues(data, panel.entity) ?? panel.values;
      const max = Math.max(...values, 1);
      return (
        <div>
          {panel.body && <p className="mb-3 text-sm text-[var(--dim)]">{panel.body}</p>}
          {values.length === 0 ? (
            <p className="text-sm text-[var(--dim)]">No data for this panel's entity yet.</p>
          ) : (
            <>
              <div className="flex h-36 items-end gap-1.5" role="img" aria-label={`Bar chart with values ${values.join(", ")}`}>
                {values.map((v, i) => (
                  <div key={i} className="flex-1 rounded-t-md" style={{ height: `${Math.max(4, (v / max) * 100)}%`, background: ACCENT_HEX[panel.accent] }} title={`${v}`} />
                ))}
              </div>
              <div className="mt-2 flex justify-between font-mono text-[11px] text-[var(--dim)]">
                <span>min {Math.min(...values, 0)}</span>
                <span>max {Math.max(...values, 0)}</span>
              </div>
            </>
          )}
        </div>
      );
    }

    case "stat": {
      const count = entityCount(data, panel.entity);
      return (
        <div>
          <p className="font-display text-4xl font-bold tracking-tight" style={{ color: ACCENT_HEX[panel.accent] }}>{count != null ? count : panel.metric || "—"}</p>
          {count != null && <p className="mt-1 font-mono text-[11px] tracking-wider text-[var(--dim)] uppercase">{entityLabel(panel.entity)} in the API</p>}
          {panel.body && <p className="mt-2 text-sm text-[var(--dim)]">{panel.body}</p>}
        </div>
      );
    }

    case "progress":
      return (
        <div>
          <p className="font-display text-3xl font-bold">{panel.progressValue}%</p>
          <div className="mt-3 h-3 overflow-hidden rounded-full bg-[var(--surface-alt)]" role="progressbar" aria-valuenow={panel.progressValue} aria-valuemin={0} aria-valuemax={100} aria-label={panel.title}>
            <div className="h-full rounded-full" style={{ width: `${panel.progressValue}%`, background: ACCENT_HEX[panel.accent] }} />
          </div>
          {panel.body && <p className="mt-3 text-sm text-[var(--dim)]">{panel.body}</p>}
        </div>
      );

    case "tasks":
      return (
        <ul className="space-y-1">
          {panel.items.map((it, i) => (
            <li key={i}>
              <label className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-2 hover:bg-[var(--surface-alt)]">
                <input type="checkbox" checked={it.done} onChange={() => onToggleTask(i)} className="h-4.5 w-4.5 accent-[#5B5BD6]" aria-label={it.label} />
                <span className={`text-sm ${it.done ? "text-[var(--dim)] line-through" : ""}`}>{it.label}</span>
              </label>
            </li>
          ))}
          {panel.items.length === 0 && <li className="text-sm text-[var(--dim)]">Nothing on the list yet — edit the panel to add items.</li>}
        </ul>
      );

    case "list":
      return (
        <ul className="divide-y divide-[var(--border)]">
          {panel.items.map((it, i) => (
            <li key={i} className="py-2 text-sm">{it.label}</li>
          ))}
          {panel.items.length === 0 && <li className="py-2 text-sm text-[var(--dim)]">Empty list — edit the panel to add items.</li>}
        </ul>
      );

    case "clock":
      return <ClockBody />;

    case "notes":
    case "text":
    default:
      return <p className="text-sm leading-relaxed whitespace-pre-wrap">{panel.body || "Nothing written yet — edit this panel to add text."}</p>;
  }
}

function ClockBody() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <div>
      <p className="flex items-center gap-2 font-display text-3xl font-bold tabular-nums">
        <Clock3 size={22} aria-hidden className="text-[var(--dim)]" />
        {now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
      </p>
      <p className="mt-1 font-mono text-xs text-[var(--dim)]">{now.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric", year: "numeric" })}</p>
    </div>
  );
}

// ------------------------------------------------------------ add records

function AddRecordForm({ kind }: { kind: "master" | "transaction" | "activity" }) {
  const queryClient = useQueryClient();
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  // The quick add is one field; "More fields" opens the rest of the
  // record's declared fields (the same fields its full form declares),
  // so a record can be added completely from the panel.
  const [expanded, setExpanded] = useState(false);
  const [extra, setExtra] = useState<Record<string, string>>({});
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["dashboard"] });
  const addMaster = useMutation({
    mutationFn: async () =>
      await entityController.add("master", {
        name: value.trim(),
        meta: extra.meta ?? "",
        // Category is an extended-profile field: it travels with the
        // record's detail, the same way the full form carries it.
        detail: [extra.detail ?? "", extra.category ? `Category: ${extra.category}` : ""].filter(Boolean).join("\n"),
      }),
    onError: (e) => setError(e.message),
    onSuccess: () => {
      setValue("");
      setExtra({});
    },
    onSettled: invalidate,
  });
  const addTxn = useMutation({
    mutationFn: async () =>
      await entityController.add("transaction", {
        label: value.trim(),
        dateLabel: extra.dateLabel ?? "",
        amount: extra.amount ?? "",
        status: extra.status ?? "",
        detail: extra.detail ?? "",
      }),
    onError: (e) => setError(e.message),
    onSuccess: () => {
      setValue("");
      setExtra({});
    },
    onSettled: invalidate,
  });
  const addAct = useMutation({
    mutationFn: async () =>
      await entityController.add("activity", { text: value.trim(), timeLabel: extra.timeLabel ?? "", detail: extra.detail ?? "" }),
    onError: (e) => setError(e.message),
    onSuccess: () => {
      setValue("");
      setExtra({});
    },
    onSettled: invalidate,
  });
  const label = kind === "master" ? "New master record name" : kind === "transaction" ? "New transaction label" : "New activity entry";
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!value.trim()) {
      setError("Type a name first.");
      return;
    }
    setError("");
    if (kind === "master") addMaster.mutate();
    else if (kind === "transaction") addTxn.mutate();
    else addAct.mutate();
  };
  const shared = {
    "aria-label": label,
    value,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setValue(e.target.value),
    placeholder: label,
    className: "min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm",
  };
  const extraCls = "w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm";
  const extraLabelCls = "block font-mono text-[11px] tracking-wider text-[var(--dim)] uppercase mb-1";
  const set = (name: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setExtra((prev) => ({ ...prev, [name]: e.target.value }));
  return (
    <form onSubmit={submit} className="mt-3 border-t border-dashed border-[var(--border)] pt-3">
      <div className="flex items-center gap-2">
        {kind === "master" ? (
          <input {...FIELDS.addMasterRecord.name} {...shared} />
        ) : kind === "transaction" ? (
          <input {...FIELDS.addTransaction.label} {...shared} />
        ) : (
          <input {...FIELDS.addActivity.text} {...shared} />
        )}
        <button
          type="button"
          aria-expanded={expanded}
          aria-label={expanded ? "Hide the extra fields" : "Show more fields for the new record"}
          onClick={() => setExpanded((v) => !v)}
          className="shrink-0 rounded-lg border border-[var(--border)] px-3 py-2 text-sm font-medium"
        >
          {expanded ? "Fewer fields" : "More fields"}
        </button>
        <button type="submit" className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[var(--accent)] px-3 py-2 text-sm font-medium text-[var(--on-accent)]">
          <Plus size={14} aria-hidden /> Add
        </button>
      </div>
      {expanded && (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {kind === "master" && (
            <>
              <div>
                <label htmlFor="add-master-meta" className={extraLabelCls}>Meta line</label>
                <input id="add-master-meta" {...FIELDS.addMasterRecord.meta} value={extra.meta ?? ""} onChange={set("meta")} className={extraCls} placeholder="Short line shown under the name" />
              </div>
              <div>
                <label htmlFor="add-master-category" className={extraLabelCls}>Category</label>
                <select id="add-master-category" aria-label="Category for the new master record" value={extra.category ?? ""} onChange={set("category")} className={extraCls}>
                  <option value="">— Select —</option>
                  {["Client", "Product", "Project", "Vendor", "Partner", "Other"].map((o) => (
                    <option key={o} value={o}>{o}</option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="add-master-detail" className={extraLabelCls}>Detail</label>
                <textarea id="add-master-detail" {...FIELDS.addMasterRecord.detail} value={extra.detail ?? ""} onChange={set("detail")} rows={2} className={extraCls} />
              </div>
            </>
          )}
          {kind === "transaction" && (
            <>
              <div>
                <label htmlFor="add-txn-date" className={extraLabelCls}>Date</label>
                <input id="add-txn-date" {...FIELDS.addTransaction.dateLabel} value={extra.dateLabel ?? ""} onChange={set("dateLabel")} className={extraCls} />
              </div>
              <div>
                <label htmlFor="add-txn-amount" className={extraLabelCls}>Amount</label>
                <input id="add-txn-amount" {...FIELDS.addTransaction.amount} value={extra.amount ?? ""} onChange={set("amount")} className={extraCls} placeholder="0.00" />
              </div>
              <div>
                <label htmlFor="add-txn-status" className={extraLabelCls}>Status</label>
                <select id="add-txn-status" aria-label="Status for the new transaction" value={extra.status ?? ""} onChange={set("status")} className={extraCls}>
                  <option value="">— Select —</option>
                  {["Pending", "Posted", "Cleared", "Sample"].map((o) => (
                    <option key={o} value={o}>{o}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="add-txn-detail" className={extraLabelCls}>Detail</label>
                <input id="add-txn-detail" {...FIELDS.addTransaction.detail} value={extra.detail ?? ""} onChange={set("detail")} className={extraCls} />
              </div>
            </>
          )}
          {kind === "activity" && (
            <>
              <div>
                <label htmlFor="add-act-when" className={extraLabelCls}>When</label>
                <input id="add-act-when" {...FIELDS.addActivity.timeLabel} value={extra.timeLabel ?? ""} onChange={set("timeLabel")} className={extraCls} placeholder="e.g. Today · 9:00 AM" />
              </div>
              <div>
                <label htmlFor="add-act-detail" className={extraLabelCls}>Detail</label>
                <input id="add-act-detail" {...FIELDS.addActivity.detail} value={extra.detail ?? ""} onChange={set("detail")} className={extraCls} />
              </div>
            </>
          )}
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-xs text-red-600">{error}</p>}
    </form>
  );
}

// ------------------------------------------------------------ record page

function RecordPage({
  data,
  selected,
  focusForm,
  onBack,
  onOpen,
  embedded = false,
}: {
  data: Data;
  selected: NonNullable<Selected>;
  // True when the click that opened this record was set (in Settings) to
  // jump straight to the form; false lands on the layout for the form —
  // the record's details and related records — with the form closed.
  focusForm: boolean;
  onBack: () => void;
  onOpen: (kind: RecordKind, id: number) => void;
  // True when rendered inside a workspace view instead of full-page:
  // the page itself is not scrolled on open.
  embedded?: boolean;
}) {
  const queryClient = useQueryClient();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["dashboard"] });
  const [notice, setNotice] = useState("");
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [formOpen, setFormOpen] = useState(focusForm);

  // Landing on the layout starts at the top of the record's page; landing
  // on the form is handled by the form itself, which scrolls into view.
  useEffect(() => {
    if (!focusForm && !embedded) window.scrollTo({ top: 0 });
  }, [focusForm, embedded]);

  const del = useMutation({
    mutationFn: async () => await entityController.remove(selected.kind, selected.id),
    onError: (e) => setNotice(`Couldn't delete: ${e.message}`),
    onSuccess: onBack,
    onSettled: invalidate,
  });

  let title = "";
  let meta = "";
  let detail = "";
  let kindLabel = "";
  let master: MasterRecord | undefined;
  let linkedParent: MasterRecord | undefined;
  let txn: Transaction | undefined;
  if (selected.kind === "master") {
    master = data.masterRecords.find((m) => m.id === selected.id);
    title = master?.name ?? "";
    meta = master?.meta ?? "";
    detail = master?.detail ?? "";
    kindLabel = "Master record";
  } else if (selected.kind === "linked") {
    linkedParent = data.masterRecords.find((m) => m.linked.some((l) => l.id === selected.id));
    const l = linkedParent?.linked.find((x) => x.id === selected.id);
    title = l?.label ?? "";
    detail = l?.detail ?? "";
    meta = linkedParent ? `Linked to ${linkedParent.name}` : "";
    kindLabel = "Linked record";
  } else if (selected.kind === "transaction") {
    txn = data.transactions.find((t) => t.id === selected.id);
    title = txn?.label ?? "";
    meta = [txn?.dateLabel, txn?.amount, txn?.status].filter(Boolean).join(" · ");
    detail = txn?.detail ?? "";
    kindLabel = "Transaction · subsidiary detail";
  } else {
    const a = data.activity.find((x) => x.id === selected.id);
    title = a?.text ?? "";
    meta = a?.timeLabel ?? "";
    detail = a?.detail ?? "";
    kindLabel = "Activity entry";
  }

  if (!title) {
    return (
      <div>
        <BackButton onBack={onBack} />
        <p className="mt-6 text-sm text-[var(--dim)]">That record no longer exists.</p>
      </div>
    );
  }

  const linkedTxns = master ? data.transactions.filter((t) => t.masterId === master.id) : [];
  const txnMaster = txn?.masterId ? data.masterRecords.find((m) => m.id === txn.masterId) : undefined;

  return (
    <div className="mx-auto max-w-3xl" id="record-layout">
      <BackButton onBack={onBack} />
      <p className="mt-5 font-mono text-[11px] tracking-widest text-[var(--dim)] uppercase">
        {kindLabel} · {focusForm ? "opened to the form" : "layout for the form"}
      </p>
      <h2 className="mt-1 font-display text-2xl font-bold">{title}</h2>
      {meta && <p className="mt-1 font-mono text-sm text-[var(--dim)]">{meta}</p>}
      {detail && <p className="mt-4 leading-relaxed whitespace-pre-wrap">{detail}</p>}

      {master && master.linked.length > 0 && (
        <section className="mt-6">
          <h3 className="font-display text-base font-semibold">Linked records</h3>
          <ul className="mt-2 divide-y divide-[var(--border)] rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4">
            {master.linked.map((l) => (
              <li key={l.id}>
                <button type="button" className="flex w-full items-center gap-2 py-3 text-left text-sm" onClick={() => onOpen("linked", l.id)} aria-label={`Open linked record ${l.label}`}>
                  <Link2 size={14} aria-hidden className="text-[var(--dim)]" />
                  <span className="flex-1">{l.label}</span>
                  <span className="font-mono text-[11px] text-[var(--accent)]">open →</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {linkedParent && (
        <p className="mt-6 text-sm">
          Part of{" "}
          <button type="button" className="font-medium text-[var(--accent)] underline" onClick={() => onOpen("master", linkedParent!.id)}>
            {linkedParent.name}
          </button>
        </p>
      )}

      {txnMaster && (
        <p className="mt-6 text-sm">
          Belongs to master record{" "}
          <button type="button" className="font-medium text-[var(--accent)] underline" onClick={() => onOpen("master", txnMaster.id)}>
            {txnMaster.name}
          </button>
        </p>
      )}

      {linkedTxns.length > 0 && (
        <section className="mt-6">
          <h3 className="font-display text-base font-semibold">Transactions under this record</h3>
          <ul className="mt-2 divide-y divide-[var(--border)] rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4">
            {linkedTxns.map((t) => (
              <li key={t.id}>
                <button type="button" className="flex w-full items-baseline gap-2 py-3 text-left text-sm" onClick={() => onOpen("transaction", t.id)} aria-label={`Open transaction ${t.label}`}>
                  <span className="flex-1">{t.label}</span>
                  <span className="font-mono text-xs">{t.amount}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {formOpen ? (
        <RecordEditForm
          data={data}
          selected={selected}
          onSaved={() => setNotice("Saved.")}
          onError={(msg) => setNotice(msg)}
        />
      ) : (
        <div className="mt-8 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <h3 className="font-display text-base font-semibold">Edit this record</h3>
          <p className="mt-1 text-sm text-[var(--dim)]">
            You landed on the layout for this record's form — its details and related records above. The form itself is closed; open it when you're ready to change something.
          </p>
          <button
            type="button"
            onClick={() => setFormOpen(true)}
            aria-label={`Open the edit form for ${title}`}
            className="mt-3 inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--on-accent)]"
          >
            <Pencil size={15} aria-hidden /> Open the form
          </button>
        </div>
      )}
      {notice && <p role="status" className="mt-3 text-sm text-[var(--dim)]">{notice}</p>}

      <div className="mt-8 border-t border-[var(--border)] pt-4">
        {confirmingDelete ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm">Delete this record{selected.kind === "master" ? " and its linked records" : ""}?</span>
            <button type="button" className="rounded-lg bg-red-600 px-3 py-2 text-sm font-medium text-white" onClick={() => del.mutate()} disabled={del.isPending}>
              Yes, delete
            </button>
            <button type="button" className="rounded-lg border border-[var(--border)] px-3 py-2 text-sm" onClick={() => setConfirmingDelete(false)}>
              Keep it
            </button>
          </div>
        ) : (
          <button type="button" className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] px-3 py-2 text-sm text-red-600" onClick={() => setConfirmingDelete(true)}>
            <Trash2 size={14} aria-hidden /> Delete this record
          </button>
        )}
      </div>
    </div>
  );
}

function BackButton({ onBack }: { onBack: () => void }) {
  return (
    <button type="button" onClick={onBack} className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-sm font-medium">
      <ArrowLeft size={16} aria-hidden /> Back to dashboard
    </button>
  );
}

function RecordEditForm({
  data,
  selected,
  onSaved,
  onError,
}: {
  data: Data;
  selected: NonNullable<Selected>;
  onSaved: () => void;
  onError: (msg: string) => void;
}) {
  const queryClient = useQueryClient();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["dashboard"] });

  const master = selected.kind === "master" ? data.masterRecords.find((m) => m.id === selected.id) : undefined;
  const linkedRec: LinkedRecord | undefined =
    selected.kind === "linked" ? data.masterRecords.flatMap((m) => m.linked).find((l) => l.id === selected.id) : undefined;
  const txn = selected.kind === "transaction" ? data.transactions.find((t) => t.id === selected.id) : undefined;
  const act: ActivityEntry | undefined = selected.kind === "activity" ? data.activity.find((a) => a.id === selected.id) : undefined;

  const [f1, setF1] = useState(master?.name ?? linkedRec?.label ?? txn?.label ?? act?.text ?? "");
  const [f2, setF2] = useState(master?.meta ?? txn?.dateLabel ?? act?.timeLabel ?? "");
  const [f3, setF3] = useState(txn?.amount ?? "");
  const [f4, setF4] = useState(txn?.status ?? "");
  const [detail, setDetail] = useState(master?.detail ?? linkedRec?.detail ?? txn?.detail ?? act?.detail ?? "");

  const updMaster = useMutation({
    mutationFn: async () => await entityController.modify("master", selected.id, { name: f1, meta: f2, detail }),
    onError: (e) => onError(`Couldn't save: ${e.message}`),
    onSuccess: onSaved,
    onSettled: invalidate,
  });
  const updLinked = useMutation({
    mutationFn: async () => await entityController.modify("linked", selected.id, { label: f1, detail }),
    onError: (e) => onError(`Couldn't save: ${e.message}`),
    onSuccess: onSaved,
    onSettled: invalidate,
  });
  const updTxn = useMutation({
    mutationFn: async () => await entityController.modify("transaction", selected.id, { label: f1, dateLabel: f2, amount: f3, status: f4, detail }),
    onError: (e) => onError(`Couldn't save: ${e.message}`),
    onSuccess: onSaved,
    onSettled: invalidate,
  });
  const updAct = useMutation({
    mutationFn: async () => await entityController.modify("activity", selected.id, { text: f1, timeLabel: f2, detail }),
    onError: (e) => onError(`Couldn't save: ${e.message}`),
    onSuccess: onSaved,
    onSettled: invalidate,
  });

  // Ask bridge: while this form is open it registers itself, so the
  // Ask panel stays usable alongside it and can fill and save its
  // controls ("set name to …", "save the form") — through this form's
  // own mutations, exactly as its Save button does. The api ref is
  // refreshed every render so the bridge always reads live values.
  const formUid = useId();
  const formApiRef = useRef<{
    fields: OpenFormFieldInfo[];
    getValues: () => Record<string, string>;
    setValue: (name: string, value: string) => void;
    save: () => Promise<string>;
  } | null>(null);
  formApiRef.current = {
    fields:
      selected.kind === "master"
        ? [
            { name: "name", label: "Name" },
            { name: "meta", label: "Meta line" },
            { name: "detail", label: "Detail" },
          ]
        : selected.kind === "linked"
          ? [
              { name: "label", label: "Label" },
              { name: "detail", label: "Detail" },
            ]
          : selected.kind === "transaction"
            ? [
                { name: "label", label: "Name" },
                { name: "dateLabel", label: "When" },
                { name: "amount", label: "Amount" },
                { name: "status", label: "Status" },
                { name: "detail", label: "Detail" },
              ]
            : [
                { name: "text", label: "Entry text" },
                { name: "timeLabel", label: "When" },
                { name: "detail", label: "Detail" },
              ],
    getValues: () => {
      const v: Record<string, string> = { detail };
      if (selected.kind === "master") {
        v.name = f1;
        v.meta = f2;
      } else if (selected.kind === "linked") {
        v.label = f1;
      } else if (selected.kind === "transaction") {
        v.label = f1;
        v.dateLabel = f2;
        v.amount = f3;
        v.status = f4;
      } else {
        v.text = f1;
        v.timeLabel = f2;
      }
      return v;
    },
    setValue: (name, value) => {
      const focusId =
        name === "detail"
          ? "rec-detail"
          : name === "meta" || name === "dateLabel" || name === "timeLabel"
            ? "rec-meta"
            : name === "amount"
              ? "rec-amount"
              : name === "status"
                ? "rec-status"
                : "rec-name";
      if (name === "detail") setDetail(value);
      else if (name === "meta" || name === "dateLabel" || name === "timeLabel") setF2(value);
      else if (name === "amount") setF3(value);
      else if (name === "status") setF4(value);
      else setF1(value);
      requestAnimationFrame(() => document.getElementById(focusId)?.focus({ preventScroll: true }));
    },
    save: async () => {
      if (!f1.trim()) throw new Error("The name can't be empty.");
      if (selected.kind === "master") await updMaster.mutateAsync();
      else if (selected.kind === "linked") await updLinked.mutateAsync();
      else if (selected.kind === "transaction") await updTxn.mutateAsync();
      else await updAct.mutateAsync();
      return `the ${selected.kind} record was updated through the form's own Edit submit, and every related view refreshed.`;
    },
  };
  useEffect(
    () =>
      registerOpenForm({
        id: `record-form-${formUid}`,
        title: `Edit ${selected.kind} record — form`,
        getFields: () => formApiRef.current?.fields ?? [],
        getValues: () => formApiRef.current?.getValues() ?? {},
        setValue: (name, value) => formApiRef.current?.setValue(name, value),
        save: async () => (formApiRef.current ? await formApiRef.current.save() : "the form is no longer open."),
      }),
    // The form's identity is fixed for its mounted life (the record
    // page remounts the form per record), so registering once is right.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!f1.trim()) {
      onError("The name can't be empty.");
      return;
    }
    if (selected.kind === "master") updMaster.mutate();
    else if (selected.kind === "linked") updLinked.mutate();
    else if (selected.kind === "transaction") updTxn.mutate();
    else updAct.mutate();
  };

  // The form is the jump target: whenever it appears — opened straight
  // from a click, or opened from the record's layout — it scrolls into
  // view and its first field takes focus.
  useEffect(() => {
    document.getElementById("record-edit-form")?.scrollIntoView({ block: "start", behavior: "smooth" });
    document.getElementById("rec-name")?.focus({ preventScroll: true });
  }, []);

  const inputCls = "w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm";
  const labelCls = "block font-mono text-[11px] tracking-wider text-[var(--dim)] uppercase mb-1";

  return (
    <form id="record-edit-form" onSubmit={submit} className="mt-8 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
      <h3 className="font-display text-base font-semibold">Edit this record</h3>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label htmlFor="rec-name" className={labelCls}>{selected.kind === "linked" ? "Label" : selected.kind === "activity" ? "Entry text" : "Name"}</label>
          {selected.kind === "master" ? (
            <input id="rec-name" {...FIELDS.updateMasterRecord.name} value={f1} onChange={(e) => setF1(e.target.value)} className={inputCls} />
          ) : selected.kind === "linked" ? (
            <input id="rec-name" {...FIELDS.updateLinkedRecord.label} value={f1} onChange={(e) => setF1(e.target.value)} className={inputCls} />
          ) : selected.kind === "transaction" ? (
            <input id="rec-name" {...FIELDS.updateTransaction.label} value={f1} onChange={(e) => setF1(e.target.value)} className={inputCls} />
          ) : (
            <input id="rec-name" {...FIELDS.updateActivity.text} value={f1} onChange={(e) => setF1(e.target.value)} className={inputCls} />
          )}
        </div>
        {selected.kind !== "linked" && (
          <div>
            <label htmlFor="rec-meta" className={labelCls}>{selected.kind === "master" ? "Meta line" : "When"}</label>
            {selected.kind === "master" ? (
              <input id="rec-meta" {...FIELDS.updateMasterRecord.meta} value={f2} onChange={(e) => setF2(e.target.value)} className={inputCls} />
            ) : selected.kind === "transaction" ? (
              <input id="rec-meta" {...FIELDS.updateTransaction.dateLabel} value={f2} onChange={(e) => setF2(e.target.value)} className={inputCls} />
            ) : (
              <input id="rec-meta" {...FIELDS.updateActivity.timeLabel} value={f2} onChange={(e) => setF2(e.target.value)} className={inputCls} />
            )}
          </div>
        )}
        {selected.kind === "transaction" && (
          <>
            <div>
              <label htmlFor="rec-amount" className={labelCls}>Amount</label>
              <input id="rec-amount" {...FIELDS.updateTransaction.amount} value={f3} onChange={(e) => setF3(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label htmlFor="rec-status" className={labelCls}>Status</label>
              <input id="rec-status" {...FIELDS.updateTransaction.status} value={f4} onChange={(e) => setF4(e.target.value)} className={inputCls} />
            </div>
          </>
        )}
        <div className="sm:col-span-2">
          <label htmlFor="rec-detail" className={labelCls}>Detail</label>
          {selected.kind === "master" ? (
            <textarea id="rec-detail" {...FIELDS.updateMasterRecord.detail} value={detail} onChange={(e) => setDetail(e.target.value)} rows={3} className={inputCls} />
          ) : selected.kind === "linked" ? (
            <textarea id="rec-detail" {...FIELDS.updateLinkedRecord.detail} value={detail} onChange={(e) => setDetail(e.target.value)} rows={3} className={inputCls} />
          ) : selected.kind === "transaction" ? (
            <textarea id="rec-detail" {...FIELDS.updateTransaction.detail} value={detail} onChange={(e) => setDetail(e.target.value)} rows={3} className={inputCls} />
          ) : (
            <textarea id="rec-detail" {...FIELDS.updateActivity.detail} value={detail} onChange={(e) => setDetail(e.target.value)} rows={3} className={inputCls} />
          )}
        </div>
      </div>
      <button type="submit" className="mt-3 inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--on-accent)]">
        <Save size={15} aria-hidden /> Save changes
      </button>
    </form>
  );
}

// ------------------------------------------------------------------ sheet

function Sheet({
  title,
  subtitle,
  onClose,
  wide = false,
  children,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  /** Wider window (Settings) — a window panel, not a narrow sheet. */
  wide?: boolean;
  children: React.ReactNode;
}) {
  // A window panel, not an overlay of the page: the backdrop dims and
  // blurs the dashboard behind it, and the panel itself is a solid
  // elevated surface (--window-bg) with its own tinted title bar
  // (--window-header-bg, following the active color scheme), a strong
  // border, and a deep shadow — so it reads as one window floating
  // above the dashboard instead of the dashboard showing through it.
  return (
    <div className="window-backdrop fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className={`window-panel flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-b-none sm:rounded-b-[0.875rem] ${wide ? "max-w-2xl" : "max-w-lg"}`}>
        <div className="window-titlebar flex items-center gap-2.5 px-4 py-3">
          <span aria-hidden className="flex shrink-0 items-center gap-1.5">
            <span className="h-3 w-3 rounded-full bg-[#e0655a]" />
            <span className="h-3 w-3 rounded-full bg-[#e8b64c]" />
            <span className="h-3 w-3 rounded-full bg-[#5cb85c]" />
          </span>
          <span className="min-w-0 flex-1">
            <h2 className="truncate font-display text-base leading-tight font-semibold">{title}</h2>
            {subtitle && <span className="block truncate font-mono text-[11px] text-[var(--dim)]">{subtitle}</span>}
          </span>
          <button type="button" aria-label={`Close ${title}`} onClick={onClose} className="shrink-0 rounded-lg border border-[var(--window-border)] bg-[var(--window-bg)] p-2">
            <X size={16} aria-hidden />
          </button>
        </div>
        <div className="overflow-y-auto p-5 pb-safe">{children}</div>
      </div>
    </div>
  );
}

// --------------------------------------------------------------- settings

function SettingsSheet({
  data,
  onClose,
  onApplyBuiltin,
  onApplyCustom,
  onUnload,
  onDensity,
  onColorScheme,
  onBackground,
  onEntityClickTarget,
  onPanelEntity,
  onToggleVisible,
  onServiceBase,
  onReset,
  onWindowToggle,
  onEntityGroups,
  onOpenExampleForm,
  onLayoutMode,
}: {
  data: Data;
  onClose: () => void;
  onApplyBuiltin: (key: string) => void;
  onApplyCustom: (id: number) => void;
  onUnload: () => void;
  onDensity: (d: "comfortable" | "compact") => void;
  onColorScheme: (scheme: SchemeKey) => void;
  onBackground: (background: BackgroundMode) => void;
  onEntityClickTarget: (target: EntityClickTarget) => void;
  onPanelEntity: (id: string, entity: EntityKind) => void;
  onToggleVisible: (id: string, visible: boolean) => void;
  onServiceBase: (base: string) => void;
  onReset: () => void;
  onWindowToggle: (id: string, open: boolean) => void;
  onEntityGroups: (groups: EntityGroups) => void;
  onOpenExampleForm: () => void;
  onLayoutMode: (mode: LayoutMode) => void;
}) {
  const queryClient = useQueryClient();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["dashboard"] });
  const [tplName, setTplName] = useState("");
  const [tplDesc, setTplDesc] = useState("");
  const [tplError, setTplError] = useState("");
  const [renamingId, setRenamingId] = useState<number | null>(null);
  const [renameName, setRenameName] = useState("");
  const [renameError, setRenameError] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [newGroupName, setNewGroupName] = useState("");
  const [groupError, setGroupError] = useState("");
  const [renamingGroupId, setRenamingGroupId] = useState<string | null>(null);
  const [groupRenameName, setGroupRenameName] = useState("");
  const [newUserName, setNewUserName] = useState("");
  const [newUserRole, setNewUserRole] = useState("");
  const [userError, setUserError] = useState("");

  const saveAs = useMutation({
    mutationFn: async () =>
      await dashboardController.saveAsTemplate({ name: tplName.trim(), description: tplDesc.trim(), panels: data.panels, colorScheme: schemeKeyOf(data.colorScheme) }),
    onError: (e) => setTplError(`Couldn't save the template: ${e.message}`),
    onSuccess: () => {
      setTplName("");
      setTplDesc("");
      setTplError("");
    },
    onSettled: invalidate,
  });
  const rename = useMutation({
    mutationFn: async (args: { id: number; name: string }) =>
      await dashboardController.updateTemplate({ id: args.id, name: args.name, description: data.customTemplates.find((t) => t.id === args.id)?.description ?? "", panels: null }),
    onError: (e) => setTplError(`Couldn't rename: ${e.message}`),
    onSettled: invalidate,
  });
  const overwrite = useMutation({
    mutationFn: async (id: number) => {
      const t = data.customTemplates.find((x) => x.id === id);
      return await dashboardController.updateTemplate({ id, name: t?.name ?? "Template", description: t?.description ?? "", panels: data.panels, colorScheme: schemeKeyOf(data.colorScheme) });
    },
    onError: (e) => setTplError(`Couldn't update the template: ${e.message}`),
    onSettled: invalidate,
  });
  const del = useMutation({
    mutationFn: async (id: number) => await dashboardController.deleteTemplate(id),
    onError: (e) => setTplError(`Couldn't delete: ${e.message}`),
    onSettled: invalidate,
  });
  const [sourceError, setSourceError] = useState("");
  const [sourceNote, setSourceNote] = useState("");
  const librarySource = useMutation({
    mutationFn: async () => await dashboardController.getLibrarySource(),
    onError: (e) => {
      setSourceNote("");
      setSourceError(`Couldn't build the source ZIP: ${e.message}`);
    },
    onSuccess: (res) => {
      setSourceError("");
      downloadBlob(`dashboard-ui-${LIBRARY_VERSION}-source.zip`, zipBlob(buildSourcePack(res.files, res.binaryFiles)));
      setSourceNote(
        `${res.fileCount} files (${Math.max(1, Math.round(res.totalBytes / 1024))} KB of source) zipped under ${SOURCE_ROOT_FOLDER}/ — unzip it into ~/Projects on your MacBook Pro and see the README.md inside for the test commands.`,
      );
    },
  });

  const sectionTitle = "font-mono text-[11px] tracking-widest text-[var(--dim)] uppercase";

  // Entity groups & roles helpers (this section's data is one saved
  // setting: groups, record assignments, and the user → role table).
  const eg = data.entityGroups;
  const effectiveUsers = eg.users.length > 0 ? eg.users : [{ username: data.loginUser || "owner", role: "Admin" }];
  const me = currentUserOf(data);
  const myRole = currentRoleOf(data);
  const saveGroups = (next: EntityGroups) => onEntityGroups({ ...next, users: next.users.length > 0 ? next.users : effectiveUsers });
  const allRecords: { key: string; label: string; sub: string }[] = [
    ...data.masterRecords.map((m) => ({ key: `master-${m.id}`, label: m.name, sub: "Master record" })),
    ...data.masterRecords.flatMap((m) => m.linked.map((l) => ({ key: `linked-${l.id}`, label: l.label, sub: `Linked · under ${m.name}` }))),
    ...data.transactions.map((t) => ({ key: `transaction-${t.id}`, label: t.label, sub: "Transaction" })),
    ...data.activity.map((a) => ({ key: `activity-${a.id}`, label: a.text, sub: "Activity entry" })),
  ];

  return (
    <Sheet title="Settings" subtitle="window panel · its background follows the color scheme below" onClose={onClose} wide>
      <div className="space-y-7">
        <section>
          <h3 className={sectionTitle}>Panels on dashboard</h3>
          <p className="mt-1 text-sm text-[var(--dim)]">
            Every open panel shows — there is no limit on how many. Open as many as you like below and scroll the page to see them all together. Closing a panel removes it from the view; reopen it here any time.
          </p>
        </section>

        <section>
          <h3 className={sectionTitle}>Density</h3>
          <div className="mt-2 flex gap-2" role="group" aria-label="Density">
            {(["comfortable", "compact"] as const).map((d) => (
              <button
                key={d}
                type="button"
                aria-pressed={data.density === d}
                onClick={() => onDensity(d)}
                className={`rounded-lg px-3.5 py-2 text-sm capitalize ${data.density === d ? "bg-[var(--accent)] text-[var(--on-accent)]" : "border border-[var(--border)] bg-[var(--surface)]"}`}
              >
                {d}
              </button>
            ))}
          </div>
        </section>

        <section>
          <h3 className={sectionTitle}>Layout — Docked / Stacked / Overlap</h3>
          <p className="mt-1 text-sm text-[var(--dim)]">
            <span className="font-medium text-[var(--text)]">Docked</span> is the multi-column grid, <span className="font-medium text-[var(--text)]">Stacked</span> is one full-width column, and{" "}
            <span className="font-medium text-[var(--text)]">Overlap</span> is a free-floating desktop for the Screens windows: each window controls its own content, windows drag by their title bar, they overlap and stack on each other, clicking a window brings it to the front, and a stacked window's Maximize button (or double-clicking its title bar) brings it to full screen — Restore returns it to its stacked size and position. Window position, size, and stacking order save with the layout.
          </p>
          <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Layout mode">
            {(["docked", "stacked", "overlap"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={layoutModeOf(data.layoutMode) === mode}
                onClick={() => onLayoutMode(mode)}
                className={`rounded-lg px-3.5 py-2 text-sm capitalize ${layoutModeOf(data.layoutMode) === mode ? "bg-[var(--accent)] font-medium text-[var(--on-accent)]" : "border border-[var(--border)] bg-[var(--surface)]"}`}
              >
                {mode}
              </button>
            ))}
          </div>
        </section>

        <section>
          <h3 className={sectionTitle}>Clicking an entity opens</h3>
          <p className="mt-1 text-sm text-[var(--dim)]">
            Choose where a click on an entity — in the data tree, a panel, Lookup, Query, or Ask — lands.{" "}
            <span className="font-medium text-[var(--text)]">The layout for the form</span> opens the record's layout page: its details and related
            records first, with the edit form closed until you open it. <span className="font-medium text-[var(--text)]">The form</span> jumps
            straight to the record's edit form. The choice saves with your layout.
          </p>
          <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Entity click destination">
            <button
              type="button"
              aria-pressed={entityClickTargetOf(data.entityClickTarget) === "layout"}
              onClick={() => onEntityClickTarget("layout")}
              className={`rounded-lg px-3.5 py-2 text-sm ${entityClickTargetOf(data.entityClickTarget) === "layout" ? "bg-[var(--accent)] font-medium text-[var(--on-accent)]" : "border border-[var(--border)] bg-[var(--surface)]"}`}
            >
              The layout for the form
            </button>
            <button
              type="button"
              aria-pressed={entityClickTargetOf(data.entityClickTarget) === "form"}
              onClick={() => onEntityClickTarget("form")}
              className={`rounded-lg px-3.5 py-2 text-sm ${entityClickTargetOf(data.entityClickTarget) === "form" ? "bg-[var(--accent)] font-medium text-[var(--on-accent)]" : "border border-[var(--border)] bg-[var(--surface)]"}`}
            >
              The form
            </button>
          </div>
        </section>

        <section>
          <h3 className={sectionTitle}>Background</h3>
          <p className="mt-1 text-sm text-[var(--dim)]">
            The actual background of the page, the panels, the window panels, and the forms — separate from the accent color below.{" "}
            <span className="font-medium text-[var(--text)]">Light</span> is a white / light background, <span className="font-medium text-[var(--text)]">Dark</span> is
            the dark background, and <span className="font-medium text-[var(--text)]">System</span> follows your device's own light/dark setting. The whole
            dashboard switches the moment you pick one, and the choice saves with your layout.
          </p>
          <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Background">
            {BACKGROUNDS.map((b) => (
              <button
                key={b.key}
                type="button"
                aria-pressed={backgroundOf(data.background) === b.key}
                onClick={() => onBackground(b.key)}
                className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm ${backgroundOf(data.background) === b.key ? "bg-[var(--accent)] font-medium text-[var(--on-accent)]" : "border border-[var(--border)] bg-[var(--surface)]"}`}
              >
                <span aria-hidden className="h-3.5 w-3.5 rounded border border-black/20" style={{ background: b.swatch }} />
                {b.label}
              </button>
            ))}
          </div>
        </section>

        <section>
          <h3 className={sectionTitle}>Color scheme</h3>
          <p className="mt-1 text-sm text-[var(--dim)]">
            The accent color — buttons, title bars, and highlights — across the whole dashboard, on whichever background you picked above. The choice saves with your layout, and into any template you save from it — loading that template brings its scheme back with it.
          </p>
          <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Color scheme">
            {COLOR_SCHEMES.map((s) => (
              <button
                key={s.key}
                type="button"
                aria-pressed={data.colorScheme === s.key}
                onClick={() => onColorScheme(s.key)}
                className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm ${data.colorScheme === s.key ? "bg-[var(--accent)] font-medium text-[var(--on-accent)]" : "border border-[var(--border)] bg-[var(--surface)]"}`}
              >
                <span aria-hidden className="h-3 w-3 rounded-full border border-black/10" style={{ background: s.accent }} />
                {s.label}
              </button>
            ))}
          </div>
        </section>

        <section>
          <h3 className={sectionTitle}>Window panels & appearance</h3>
          <p className="mt-1 text-sm text-[var(--dim)]">
            Settings itself, the Query window, and every Screens window are window panels: a solid background of their own, a title bar tinted
            with the active scheme's color, a strong border and shadow, over a dimmed, blurred dashboard — so a window never looks like the page
            showing through it. This preview is live: it uses the same background scheme as the window you're reading.
          </p>
          <div className="window-panel mt-3 overflow-hidden" aria-hidden>
            <div className="window-titlebar flex items-center gap-2 px-3 py-2">
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#e0655a]" />
                <span className="h-2.5 w-2.5 rounded-full bg-[#e8b64c]" />
                <span className="h-2.5 w-2.5 rounded-full bg-[#5cb85c]" />
              </span>
              <span className="font-display text-xs font-semibold">Window preview — {COLOR_SCHEMES.find((s) => s.key === data.colorScheme)?.label ?? "Indigo"} scheme</span>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1.5 px-3 py-2.5 font-mono text-[11px] text-[var(--dim)]">
              <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded border border-[var(--window-border)] bg-[var(--window-bg)]" /> window background</span>
              <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded border border-[var(--window-border)] bg-[var(--window-header-bg)]" /> title bar</span>
              <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded border border-[var(--border)] bg-[var(--bg)]" /> page behind</span>
              <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-full" style={{ background: COLOR_SCHEMES.find((s) => s.key === data.colorScheme)?.accent ?? "#5B5BD6" }} /> accent</span>
            </div>
          </div>
          <p className="mt-2 text-xs text-[var(--dim)]">Pick a different background or color scheme above and the window background, title bars, accents, and this preview all follow it — the 3D window look (tinted title bar, strong border, deep shadow) stays in both backgrounds.</p>
        </section>

        <section>
          <h3 className={sectionTitle}>Panel data sources</h3>
          <p className="mt-1 text-sm text-[var(--dim)]">
            Choose which API entity each panel shows. Record panels list that entity's records; pie, bar, and stat panels compute from it. The choice saves with the layout — and into any template you save from it.
          </p>
          <p className="mt-1 text-sm text-[var(--dim)]">
            Closing a panel (the × on its header) removes it from the dashboard view only — the layout change is saved, the underlying API data is untouched, and you can reopen the panel here.
          </p>
          <div className="mt-3 space-y-2">
            {data.panels.map((pn) => (
              <div key={pn.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5">
                <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: ACCENT_HEX[pn.accent] }} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-display text-sm font-semibold">{pn.title}</span>
                  <span className="block font-mono text-[11px] text-[var(--dim)]">{TYPE_LABEL[pn.type]} · {pn.visible ? "open" : "closed"}</span>
                </span>
                <select
                  aria-label={`Entity for panel ${pn.title}`}
                  value={pn.entity}
                  onChange={(e) => onPanelEntity(pn.id, e.target.value as EntityKind)}
                  className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 text-sm"
                >
                  {ENTITY_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
                <button
                  type="button"
                  aria-label={`${pn.visible ? "Close" : "Reopen"} panel ${pn.title}`}
                  onClick={() => onToggleVisible(pn.id, !pn.visible)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm ${pn.visible ? "border border-[var(--border)]" : "bg-[var(--accent)] font-medium text-[var(--on-accent)]"}`}
                >
                  {pn.visible ? <EyeOff size={14} aria-hidden /> : <Eye size={14} aria-hidden />}
                  {pn.visible ? "Close" : "Reopen"}
                </button>
              </div>
            ))}
            {data.panels.length === 0 && <p className="text-sm text-[var(--dim)]">This layout has no panels yet.</p>}
          </div>
        </section>

        <section>
          <h3 className={sectionTitle}>Windows</h3>
          <p className="mt-1 text-sm text-[var(--dim)]">
            The Screens workspace's windows get the same management as panels: close a window here or from its own header and it stays saved with
            its views; reopen it here any time. Minimized windows wait on the taskbar at the bottom of the layout. In Overlap layout each row also shows its desktop position, size, and stacking order (z) — the highest z is the front window.
          </p>
          <div className="mt-3 space-y-2">
            {data.workspaceState.windows.map((w) => (
              <div key={w.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5">
                <AppWindow size={15} aria-hidden className="shrink-0 text-[var(--accent)]" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-display text-sm font-semibold">{w.title}</span>
                  <span className="block font-mono text-[11px] text-[var(--dim)]">
                    {w.screens.length} view{w.screens.length === 1 ? "" : "s"} · {w.arrangement}
                    {w.minimized ? " · minimized" : ""} · {w.open ? "open" : "closed"}
                    {layoutModeOf(data.layoutMode) === "overlap" ? ` · at ${Math.round(w.x ?? 24)},${Math.round(w.y ?? 24)} · ${Math.round(w.width ?? 640)}×${Math.round(w.height ?? 520)} · z ${w.z ?? 1}` : ""}
                    {data.workspaceState.maximizedWindowId === w.id ? " · maximized" : ""}
                  </span>
                </span>
                <button
                  type="button"
                  aria-label={`${w.open ? "Close" : "Reopen"} window ${w.title}`}
                  onClick={() => onWindowToggle(w.id, !w.open)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm ${w.open ? "border border-[var(--border)]" : "bg-[var(--accent)] font-medium text-[var(--on-accent)]"}`}
                >
                  {w.open ? <EyeOff size={14} aria-hidden /> : <Eye size={14} aria-hidden />}
                  {w.open ? "Close" : "Reopen"}
                </button>
              </div>
            ))}
            {data.workspaceState.windows.length === 0 && (
              <p className="text-sm text-[var(--dim)]">No windows yet — open the Screens workspace from the dashboard's Screens button to create one.</p>
            )}
          </div>
        </section>

        <section>
          <h3 className={sectionTitle}>Entity groups & roles</h3>
          <p className="mt-1 text-sm text-[var(--dim)]">
            Relate the entities into groups — the data tree and Lookup present records by these groups. Create and rename groups here, and assign
            each record to a group. Groups can be limited to roles: you are signed in as{" "}
            <span className="font-medium text-[var(--text)]">{me}</span> with role <span className="font-medium text-[var(--text)]">{myRole}</span>, so
            the layout shows you {visibleGroupsOf(data).length} of {eg.groups.length} groups. Roles filter which groups appear in the layout only —
            every record and function stays available either way.
          </p>

          <form
            className="mt-3 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const name = newGroupName.trim();
              if (!name) {
                setGroupError("Give the group a name first.");
                return;
              }
              setGroupError("");
              saveGroups({ ...eg, groups: [...eg.groups, { id: `g-${Date.now().toString(36)}`, name, roles: [] }] });
              setNewGroupName("");
            }}
          >
            <input
              aria-label="New group name"
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              placeholder="New group name (e.g. Sales, Operations)"
              className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm"
            />
            <button type="submit" className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-2 text-sm font-medium text-[var(--on-accent)]">
              <Plus size={14} aria-hidden /> Create group
            </button>
          </form>
          {groupError && <p role="alert" className="mt-1 text-xs text-red-600">{groupError}</p>}

          <div className="mt-3 space-y-2">
            {eg.groups.map((g) => {
              const members = Object.values(eg.assignments).filter((gid) => gid === g.id).length;
              return (
                <div key={g.id} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5">
                  {renamingGroupId === g.id ? (
                    <form
                      className="flex gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!groupRenameName.trim()) return;
                        saveGroups({ ...eg, groups: eg.groups.map((x) => (x.id === g.id ? { ...x, name: groupRenameName.trim() } : x)) });
                        setRenamingGroupId(null);
                      }}
                    >
                      <input aria-label="Group name" value={groupRenameName} onChange={(e) => setGroupRenameName(e.target.value)} className="min-w-0 flex-1 rounded-lg border border-[var(--border)] px-3 py-2 text-sm" />
                      <button type="submit" className="rounded-lg bg-[var(--accent)] px-3 py-2 text-sm font-medium text-[var(--on-accent)]">Save name</button>
                      <button type="button" className="rounded-lg border border-[var(--border)] px-3 py-2 text-sm" onClick={() => setRenamingGroupId(null)}>Cancel</button>
                    </form>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-display text-sm font-semibold">{g.name}</span>
                        <span className="block font-mono text-[11px] text-[var(--dim)]">{members} record{members === 1 ? "" : "s"} · {g.roles.length === 0 ? "all roles" : `roles: ${g.roles.join(", ")}`}</span>
                      </span>
                      <button type="button" className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm" onClick={() => { setRenamingGroupId(g.id); setGroupRenameName(g.name); }}>
                        Rename
                      </button>
                      <button
                        type="button"
                        className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm text-red-600"
                        onClick={() =>
                          saveGroups({
                            ...eg,
                            groups: eg.groups.filter((x) => x.id !== g.id),
                            assignments: Object.fromEntries(Object.entries(eg.assignments).filter(([, gid]) => gid !== g.id)),
                          })
                        }
                      >
                        Delete
                      </button>
                    </div>
                  )}
                  <label className="mt-2 block">
                    <span className="mb-1 block font-mono text-[11px] tracking-wider text-[var(--dim)] uppercase">Visible to roles (comma-separated, blank = all roles)</span>
                    <input
                      aria-label={`Roles that see group ${g.name}`}
                      defaultValue={g.roles.join(", ")}
                      key={`${g.id}-${g.roles.join(",")}`}
                      onBlur={(e) => {
                        const roles = e.target.value.split(",").map((r) => r.trim()).filter(Boolean).slice(0, 12);
                        if (roles.join(",") !== g.roles.join(",")) saveGroups({ ...eg, groups: eg.groups.map((x) => (x.id === g.id ? { ...x, roles } : x)) });
                      }}
                      placeholder="e.g. Admin, Manager"
                      className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm"
                    />
                  </label>
                </div>
              );
            })}
            {eg.groups.length === 0 && <p className="text-sm text-[var(--dim)]">No groups yet — create the first one above.</p>}
          </div>

          {eg.groups.length > 0 && (
            <>
              <h4 className="mt-4 font-mono text-[11px] tracking-widest text-[var(--dim)] uppercase">Assign records to groups</h4>
              <div className="mt-2 max-h-72 space-y-1 overflow-y-auto pr-1">
                {allRecords.map((r) => (
                  <div key={r.key} className="flex items-center gap-2 rounded-lg px-1 py-1">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm">{r.label}</span>
                      <span className="block font-mono text-[10px] text-[var(--dim)]">{r.sub}</span>
                    </span>
                    <select
                      aria-label={`Group for ${r.label}`}
                      value={eg.assignments[r.key] ?? ""}
                      onChange={(e) => {
                        const next = { ...eg.assignments };
                        if (e.target.value) next[r.key] = e.target.value;
                        else delete next[r.key];
                        saveGroups({ ...eg, assignments: next });
                      }}
                      className="shrink-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-sm"
                    >
                      <option value="">Ungrouped</option>
                      {eg.groups.map((g) => (
                        <option key={g.id} value={g.id}>{g.name}</option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </>
          )}

          <h4 className="mt-5 font-mono text-[11px] tracking-widest text-[var(--dim)] uppercase">Users & roles</h4>
          <p className="mt-1 text-sm text-[var(--dim)]">One user is added by default. Each user has a role; the signed-in user's role decides which groups the layout shows.</p>
          <div className="mt-2 space-y-1.5">
            {effectiveUsers.map((u, i) => (
              <div key={`${u.username}-${i}`} className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-sm">
                  {u.username}
                  {u.username === me && <span className="ml-1.5 font-mono text-[11px] text-[var(--accent)]">(you)</span>}
                </span>
                <input
                  aria-label={`Role for ${u.username}`}
                  defaultValue={u.role}
                  key={`${u.username}-${u.role}`}
                  onBlur={(e) => {
                    const role = e.target.value.trim();
                    if (role && role !== u.role) saveGroups({ ...eg, users: effectiveUsers.map((x, xi) => (xi === i ? { ...x, role } : x)) });
                  }}
                  className="w-32 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-sm"
                />
                <button
                  type="button"
                  aria-label={`Remove user ${u.username}`}
                  disabled={effectiveUsers.length <= 1}
                  onClick={() => saveGroups({ ...eg, users: effectiveUsers.filter((_, xi) => xi !== i) })}
                  className="rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-sm text-red-600 disabled:opacity-40"
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
          <form
            className="mt-2 flex flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const username = newUserName.trim();
              const role = newUserRole.trim();
              if (!username || !role) {
                setUserError("Add both a username and a role.");
                return;
              }
              if (effectiveUsers.some((u) => u.username === username)) {
                setUserError("That user is already in the table.");
                return;
              }
              setUserError("");
              saveGroups({ ...eg, users: [...effectiveUsers, { username, role }] });
              setNewUserName("");
              setNewUserRole("");
            }}
          >
            <input aria-label="New user username" value={newUserName} onChange={(e) => setNewUserName(e.target.value)} placeholder="Username" className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm" />
            <input aria-label="New user role" value={newUserRole} onChange={(e) => setNewUserRole(e.target.value)} placeholder="Role (e.g. Manager)" className="w-36 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm" />
            <button type="submit" className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-2 text-sm font-medium text-[var(--on-accent)]">
              <Plus size={14} aria-hidden /> Add user
            </button>
          </form>
          {userError && <p role="alert" className="mt-1 text-xs text-red-600">{userError}</p>}
        </section>

        <section>
          <h3 className={sectionTitle}>Templates</h3>
          <p className="mt-1 text-sm text-[var(--dim)]">Loading a template replaces the current layout. Your choice is saved automatically.</p>
          {data.activeTemplateKey === "none" ? (
            <p className="mt-2 rounded-lg bg-[var(--surface-alt)] px-3 py-2 text-sm text-[var(--dim)]">
              No template is loaded right now — the dashboard is showing its default layout. Load any template below to use it.
            </p>
          ) : (
            <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-[var(--surface-alt)] px-3 py-2">
              <span className="min-w-0 flex-1 text-sm">
                Active: <span className="font-medium">{data.activeTemplateName}</span>
              </span>
              <button type="button" onClick={onUnload} className="shrink-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-sm font-medium">
                Unload template
              </button>
            </div>
          )}
          <p className="mt-1 text-sm text-[var(--dim)]">Unloading returns the dashboard to its default layout — the template itself stays saved here, ready to load again, and you can load a different one in its place.</p>
          <div className="mt-3 space-y-2">
            {data.builtinTemplates.map((t) => {
              const active = data.activeTemplateKey === t.key;
              return (
                <div key={t.key} className="bs-card p-3.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="font-display text-sm font-semibold">{t.name}</p>
                    <span className="font-mono text-[11px] text-[var(--dim)]">{t.panels.length} panels</span>
                  </div>
                  <p className="mt-1 text-sm text-[var(--dim)]">{t.description}</p>
                  {active ? (
                    <span className="mt-2 inline-flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[var(--accent)] uppercase"><Check size={13} aria-hidden /> Active</span>
                      <button type="button" className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm" onClick={onUnload}>
                        Unload
                      </button>
                    </span>
                  ) : (
                    <button type="button" className="mt-2 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-sm font-medium text-[var(--on-accent)]" onClick={() => onApplyBuiltin(t.key)}>
                      Load template
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {data.customTemplates.length > 0 && (
            <>
              <h4 className={`${sectionTitle} mt-5`}>Your saved templates</h4>
              <div className="mt-2 space-y-2">
                {data.customTemplates.map((t) => {
                  const active = data.activeTemplateKey === `custom-${t.id}`;
                  return (
                    <div key={t.id} className="bs-card p-3.5">
                      <div className="flex items-baseline justify-between gap-2">
                        <p className="font-display text-sm font-semibold">{t.name}</p>
                        <span className="font-mono text-[11px] text-[var(--dim)]">{t.panels.length} panels</span>
                      </div>
                      {t.description && <p className="mt-1 text-sm text-[var(--dim)]">{t.description}</p>}
                      {renamingId === t.id ? (
                        <form
                          className="mt-2 flex gap-2"
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (!renameName.trim()) {
                              setRenameError("The template still needs a name.");
                              return;
                            }
                            setRenameError("");
                            rename.mutate({ id: t.id, name: renameName.trim() });
                            setRenamingId(null);
                          }}
                        >
                          <input {...FIELDS.updateTemplate.name} aria-label="New template name" value={renameName} onChange={(e) => setRenameName(e.target.value)} className="min-w-0 flex-1 rounded-lg border border-[var(--border)] px-3 py-2 text-sm" />
                          <button type="submit" className="rounded-lg bg-[var(--accent)] px-3 py-2 text-sm font-medium text-[var(--on-accent)]">Save name</button>
                          {renameError && <span role="alert" className="w-full text-xs text-red-600">{renameError}</span>}
                        </form>
                      ) : (
                        <div className="mt-2 flex flex-wrap gap-2">
                          {active ? (
                            <>
                              <span className="inline-flex items-center gap-1 py-1.5 font-mono text-[11px] text-[var(--accent)] uppercase"><Check size={13} aria-hidden /> Active</span>
                              <button type="button" className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm" onClick={onUnload}>
                                Unload
                              </button>
                            </>
                          ) : (
                            <button type="button" className="rounded-lg bg-[var(--accent)] px-3 py-1.5 text-sm font-medium text-[var(--on-accent)]" onClick={() => onApplyCustom(t.id)}>
                              Load template
                            </button>
                          )}
                          <button type="button" className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm" onClick={() => { setRenamingId(t.id); setRenameName(t.name); }}>
                            Rename
                          </button>
                          <button type="button" className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm" onClick={() => overwrite.mutate(t.id)}>
                            Overwrite with current layout
                          </button>
                          {confirmDeleteId === t.id ? (
                            <>
                              <button type="button" className="rounded-lg bg-red-600 px-3 py-1.5 text-sm font-medium text-white" onClick={() => { del.mutate(t.id); setConfirmDeleteId(null); }}>
                                Confirm delete
                              </button>
                              <button type="button" className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm" onClick={() => setConfirmDeleteId(null)}>
                                Keep
                              </button>
                            </>
                          ) : (
                            <button type="button" className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm text-red-600" onClick={() => setConfirmDeleteId(t.id)}>
                              Delete
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </section>

        <section>
          <h3 className={sectionTitle}>Save current layout as a template</h3>
          <form
            className="mt-2 space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!tplName.trim()) {
                setTplError("Give the template a name first.");
                return;
              }
              saveAs.mutate();
            }}
          >
            <input {...FIELDS.saveAsTemplate.name} aria-label="Template name" value={tplName} onChange={(e) => setTplName(e.target.value)} placeholder="Template name" className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm" />
            <input {...FIELDS.saveAsTemplate.description} aria-label="Template description" value={tplDesc} onChange={(e) => setTplDesc(e.target.value)} placeholder="What is this layout for? (optional)" className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm" />
            {tplError && <p role="alert" className="text-sm text-red-600">{tplError}</p>}
            <button type="submit" disabled={saveAs.isPending} className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--on-accent)]">
              <Save size={15} aria-hidden /> Save template
            </button>
          </form>
        </section>

        <section>
          <h3 className={sectionTitle}>Forms & fields — extensible by declaration</h3>
          <p className="mt-1 text-sm text-[var(--dim)]">
            Every form in the portal is rendered from a declaration — its fields, their types, sections, options, and which controller parameter
            each submits to — not from hand-built markup. Adding a feature or a field is adding a line to that declaration (in the service
            contract, <span className="font-mono text-[13px]">SCREEN_FORMS</span>): the form, the Ask agent, and the Query window all pick it up
            from the same place. Field types: text, textarea, email, phone, website, date, number, dropdown, radio pills, and toggles.
          </p>
          <button
            type="button"
            onClick={onOpenExampleForm}
            className="mt-3 inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--on-accent)]"
          >
            <ClipboardList size={15} aria-hidden /> Open the example form — try the interface
          </button>
          <p className="mt-2 text-xs text-[var(--dim)]">
            The example form shows every field type and feature, grouped in sections — and carries a small form builder, so you can add your own
            fields to it and try them immediately. The record forms below are live: they save through their controllers.
          </p>
          <div className="mt-3 space-y-2">
            {SCREEN_FORMS.filter((f) => f.screen !== "Query").map((f) => (
              <div key={f.screen} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5">
                <p className="font-mono text-sm font-semibold">
                  {f.screen} <span className="font-normal text-[var(--dim)]">· {f.action} · {f.fields.length} fields</span>
                </p>
                <p className="mt-0.5 font-mono text-[11px] text-[var(--dim)]">
                  {f.fields.map((x) => `${x.label} (${x.type})`).join(" · ")}
                </p>
              </div>
            ))}
          </div>
        </section>

        <section>
          <h3 className={sectionTitle}>.NET service (MVC)</h3>
          <p className="mt-1 text-sm text-[var(--dim)]">
            The views never call the API directly — everything goes through the app's controller layer, designed against your own .NET Core MVC service (your GitHub repo, hosted on Azure). The chain is strict: the dashboard talks only to the MVC controllers, the controllers call the API, and nothing connects directly to the database — the MVC layer is the proxy in between. Form actions — open, submit/save, add, modify, delete — go through each entity's MVC controller actions:
          </p>
          <div className="mt-3 space-y-2">
            {SERVICE_MODEL.map((m) => (
              <div key={m.kind} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5">
                <p className="font-mono text-sm font-semibold">{m.controller}Controller <span className="font-normal text-[var(--dim)]">· {m.label}</span></p>
                <ul className="mt-1 space-y-0.5 font-mono text-[11px] text-[var(--dim)]">
                  <li>View: {m.routes.view}</li>
                  <li>Open form: {m.routes.open}</li>
                  <li>Add: {m.routes.add}</li>
                  <li>Modify: {m.routes.modify}</li>
                  <li>Delete: {m.routes.remove}</li>
                </ul>
              </div>
            ))}
          </div>
          <ServiceBaseForm initial={data.serviceBase} onSave={onServiceBase} />
          <p className="mt-2 text-xs text-[var(--dim)]">
            In this template build, the same MVC contract is served by the built-in backend so the dashboard runs standalone. The stored base is the address your .NET service answers at when you deploy it.
          </p>
        </section>

        <section>
          <h3 className={sectionTitle}>Library</h3>
          <p className="mt-1 text-sm text-[var(--dim)]">
            This dashboard is packaged as a downloadable library, <span className="font-mono text-[13px] font-medium text-[var(--text)]">{LIBRARY_NAME}@{LIBRARY_VERSION}</span> —
            the same distribution pattern as <span className="font-mono text-[13px]">@ojaskulkarni/portal-ui</span>: a versioned library published via
            GitHub Packages, pinned per project, never a hosted runtime. It drops into an existing Vite-hosted MVC app (the standard Visual Studio{" "}
            <span className="font-mono text-[13px]">Program.cs</span> shape with its React endpoint and fallback config) as the dashboard's main
            endpoint — no new hosting app. The integration contract — the MVC endpoint map and controller actions from the section above, the data
            contract, and the persistence rules — is documented so ChatGPT or GitHub Copilot Luna can integrate it into another project; the full package lives in this
            repo's <span className="font-mono text-[13px]">library/</span> folder.
          </p>
          <button
            type="button"
            onClick={() => downloadBlob(`dashboard-ui-${LIBRARY_VERSION}-integration-pack.zip`, zipBlob(buildIntegrationPack(data)))}
            className="mt-3 inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--on-accent)]"
          >
            <Download size={15} aria-hidden /> Download integration pack (.zip)
          </button>
          <p className="mt-2 text-xs text-[var(--dim)]">
            The pack (package.json, README, INTEGRATION.md, contract.json) is generated from this build's live MVC contract, so it always matches
            the contract above.
          </p>
          <button
            type="button"
            onClick={() => librarySource.mutate()}
            disabled={librarySource.isPending}
            className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--on-accent)] disabled:opacity-50"
          >
            <Download size={15} aria-hidden /> {librarySource.isPending ? "Reading the project source…" : "Download library source (ZIP)"}
          </button>
          <p className="mt-2 text-xs text-[var(--dim)]">
            The complete project source — the React client and its controller layer, the server actions and migrations, and the whole{" "}
            <span className="font-mono text-[11px]">library/</span> folder (library source, the .NET source in{" "}
            <span className="font-mono text-[11px]">library/dotnet</span>, the sample host, INTEGRATION.md, and the tests) — read from the project
            as it stands right now and zipped under one <span className="font-mono text-[11px]">{SOURCE_ROOT_FOLDER}/</span> folder. The ZIP is
            self-contained: every dependency is a published npm version except the private <span className="font-mono text-[11px]">@hatch/space-sdk</span>,
            which is vendored at <span className="font-mono text-[11px]">vendor/space-sdk.tgz</span> and referenced from the root{" "}
            <span className="font-mono text-[11px]">package.json</span> with a relative path, so a root{" "}
            <span className="font-mono text-[11px]">bun install</span> works with no Hatch runtime paths. Unzip it
            into <span className="font-mono text-[11px]">~/Projects</span> on your MacBook Pro to run and test it locally:{" "}
            <span className="font-mono text-[11px]">cd library && bun install && bun test</span>, and{" "}
            <span className="font-mono text-[11px]">dotnet run</span> in <span className="font-mono text-[11px]">library/sample-host</span>. The
            README.md inside the ZIP walks through it.
          </p>
          {sourceNote && <p className="mt-2 text-xs text-[var(--dim)]">{sourceNote}</p>}
          {sourceError && (
            <p role="alert" className="mt-2 text-sm text-red-600">
              {sourceError}
            </p>
          )}
        </section>

        <section>
          <h3 className={sectionTitle}>Deployment</h3>
          <p className="mt-1 text-sm text-[var(--dim)]">
            The same codebase ships as two copies. The <span className="font-medium text-[var(--text)]">login copy</span> requires the sign-in below and its controllers call the live API, connecting to all tables. The{" "}
            <span className="font-medium text-[var(--text)]">demo copy</span> has no login — it opens straight in, works through the API the same way, but its API access is restricted to the demo tables only.
          </p>
          <DeploymentForm data={data} />
        </section>

        <section className="border-t border-[var(--border)] pt-4">
          <button type="button" onClick={onReset} className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-sm">
            <RotateCcw size={15} aria-hidden /> Reset to a fresh copy of “{data.activeTemplateName.replace(/ · Customized$/, "")}”
          </button>
          <p className="mt-2 font-mono text-[11px] text-[var(--dim)]">Layout last saved {new Date(data.updatedAt).toLocaleString()}</p>
        </section>
      </div>
    </Sheet>
  );
}

// ----------------------------------------------------------- panel editor

function linesToItems(text: string, tasks: boolean): Panel["items"] {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) =>
      tasks
        ? { label: l.replace(/^\[(x| )\]\s*/i, ""), done: /^\[x\]/i.test(l) }
        : { label: l, done: false },
    );
}

function EditPanelSheet({ panel, onClose, onSave }: { panel: Panel; onClose: () => void; onSave: (p: Panel) => void }) {
  const [title, setTitle] = useState(panel.title);
  const [type, setType] = useState<PanelType>(panel.type);
  const [accent, setAccent] = useState<Accent>(panel.accent);
  const [entity, setEntity] = useState<EntityKind>(panel.entity);
  const [span, setSpan] = useState(panel.span);
  const [height, setHeight] = useState(panel.height);
  const [body, setBody] = useState(panel.body);
  const [metric, setMetric] = useState(panel.metric);
  const [valuesText, setValuesText] = useState(panel.values.join(", "));
  const [progress, setProgress] = useState(panel.progressValue);
  const [itemsText, setItemsText] = useState(
    panel.items.map((i) => (panel.type === "tasks" && i.done ? `[x] ${i.label}` : i.label)).join("\n"),
  );
  const [segmentsText] = useState(panel.segments.map((s) => `${s.label} | ${s.value}`).join("\n"));
  const [error, setError] = useState("");

  const inputCls = "w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm";
  const labelCls = "block font-mono text-[11px] tracking-wider text-[var(--dim)] uppercase mb-1 mt-4";

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError("The panel needs a title.");
      return;
    }
    const values = valuesText
      .split(",")
      .map((v) => Number(v.trim()))
      .filter((v) => Number.isFinite(v) && v >= 0 && v <= 100);
    const segments = segmentsText
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        const [label, raw] = l.split("|").map((x) => x?.trim() ?? "");
        return { label: label || "Category", value: Math.max(0, Number(raw) || 0) };
      });
    onSave({
      ...panel,
      title: title.trim(),
      type,
      accent,
      entity,
      span,
      height,
      body: body.trim(),
      metric: metric.trim(),
      values,
      progressValue: Math.min(100, Math.max(0, progress)),
      items: linesToItems(itemsText, type === "tasks"),
      segments,
    });
  };

  return (
    <Sheet title={`Edit panel`} onClose={onClose}>
      <form onSubmit={submit}>
        <label htmlFor="ep-title" className={labelCls}>Title</label>
        <input id="ep-title" {...FIELDS.saveLayout.panels.title} value={title} onChange={(e) => setTitle(e.target.value)} className={inputCls} />

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="ep-type" className={labelCls}>Type</label>
            <select id="ep-type" value={type} onChange={(e) => setType(e.target.value as PanelType)} className={inputCls}>
              {(Object.keys(TYPE_LABEL) as PanelType[]).map((t) => (
                <option key={t} value={t}>{TYPE_LABEL[t]}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="ep-accent" className={labelCls}>Accent</label>
            <select id="ep-accent" value={accent} onChange={(e) => setAccent(e.target.value as Accent)} className={inputCls}>
              {(Object.keys(ACCENT_HEX) as Accent[]).map((a) => (
                <option key={a} value={a}>{a}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="ep-entity" className={labelCls}>Shows entity</label>
            <select id="ep-entity" value={entity} onChange={(e) => setEntity(e.target.value as EntityKind)} className={inputCls}>
              {ENTITY_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <span className={labelCls}>Width</span>
            <div className="flex gap-2" role="group" aria-label="Panel width">
              {[1, 2].map((s) => (
                <button key={s} type="button" aria-pressed={span === s} onClick={() => setSpan(s)} className={`flex-1 rounded-lg px-3 py-2 text-sm ${span === s ? "bg-[var(--accent)] text-[var(--on-accent)]" : "border border-[var(--border)] bg-[var(--surface)]"}`}>
                  {s === 1 ? "Standard" : "Wide"}
                </button>
              ))}
            </div>
          </div>
          <div>
            <span className={labelCls}>Height</span>
            <div className="flex gap-2" role="group" aria-label="Panel height">
              {(["normal", "tall"] as const).map((h) => (
                <button key={h} type="button" aria-pressed={height === h} onClick={() => setHeight(h)} className={`flex-1 rounded-lg px-3 py-2 text-sm capitalize ${height === h ? "bg-[var(--accent)] text-[var(--on-accent)]" : "border border-[var(--border)] bg-[var(--surface)]"}`}>
                  {h}
                </button>
              ))}
            </div>
          </div>
        </div>

        {(type === "master" || type === "transactions" || type === "activity" || type === "notes" || type === "text" || type === "stat" || type === "chart" || type === "progress") && (
          <>
            <label htmlFor="ep-body" className={labelCls}>{type === "notes" || type === "text" ? "Text" : "Intro / note"}</label>
            <textarea id="ep-body" {...FIELDS.saveLayout.panels.body} value={body} onChange={(e) => setBody(e.target.value)} rows={3} className={inputCls} />
            {(type === "master" || type === "transactions" || type === "activity") && (
              <p className="mt-1 text-xs text-[var(--dim)]">This panel's records come live from the API — add and edit them from the panel itself or from a record's page.</p>
            )}
          </>
        )}

        {type === "stat" && (
          <>
            <label htmlFor="ep-metric" className={labelCls}>Metric</label>
            <input id="ep-metric" {...FIELDS.saveLayout.panels.metric} value={metric} onChange={(e) => setMetric(e.target.value)} className={inputCls} />
          </>
        )}

        {type === "chart" && (
          <>
            <label htmlFor="ep-values" className={labelCls}>Bar values (0–100, comma separated)</label>
            <input id="ep-values" value={valuesText} onChange={(e) => setValuesText(e.target.value)} className={inputCls} />
          </>
        )}

        {type === "progress" && (
          <>
            <label htmlFor="ep-progress" className={labelCls}>Progress: {progress}%</label>
            <input id="ep-progress" type="range" min={0} max={100} value={progress} onChange={(e) => setProgress(Number(e.target.value))} className="w-full" />
          </>
        )}

        {(type === "tasks" || type === "list") && (
          <>
            <label htmlFor="ep-items" className={labelCls}>{type === "tasks" ? "Items — one per line; start with [x] for done" : "Items — one per line"}</label>
            <textarea id="ep-items" value={itemsText} onChange={(e) => setItemsText(e.target.value)} rows={5} className={inputCls} />
          </>
        )}

        {type === "pie" && (
          <p className="mt-4 rounded-lg bg-[var(--surface-alt)] px-3 py-2 text-sm text-[var(--dim)]">
            This chart is computed live from the API data — one slice per master record, sized by its linked records and transactions — so there are no segments to edit here.
          </p>
        )}

        {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
        <button type="submit" className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2.5 text-sm font-medium text-[var(--on-accent)]">
          <Check size={16} aria-hidden /> Save panel
        </button>
      </form>
    </Sheet>
  );
}

// ------------------------------------------------------------- tree view

function DashboardTree({
  data,
  onOpen,
  stacked = false,
  onClose,
  onStateChange,
}: {
  data: Data;
  onOpen: (kind: RecordKind, id: number) => void;
  stacked?: boolean;
  onClose: () => void;
  onStateChange: (state: DataTreeState) => void;
}) {
  // The tree's view state comes from the saved layout, and every change
  // is saved straight back — so when the tree is closed and reopened, or
  // the dashboard is opened again, it comes back exactly as it was left:
  // same expanded sections and master nodes, same maximized state.
  const [maximized, setMaximized] = useState(data.dataTreeState.maximized);
  const [open, setOpen] = useState<Set<string>>(() => new Set(data.dataTreeState.openSections));
  const [mastersOpen, setMastersOpen] = useState<Set<number>>(() => new Set(data.dataTreeState.openMasters ?? data.masterRecords.map((m) => m.id)));
  const emit = (next: { maximized: boolean; openSections: Set<string>; openMasters: Set<number> }) =>
    onStateChange({ maximized: next.maximized, openSections: [...next.openSections], openMasters: [...next.openMasters] });
  const applyOpen = (s: Set<string>) => {
    setOpen(s);
    emit({ maximized, openSections: s, openMasters: mastersOpen });
  };
  const applyMastersOpen = (s: Set<number>) => {
    setMastersOpen(s);
    emit({ maximized, openSections: open, openMasters: s });
  };
  const applyMaximized = (v: boolean) => {
    setMaximized(v);
    emit({ maximized: v, openSections: open, openMasters: mastersOpen });
  };
  const toggle = (set: Set<string>, key: string, apply: (s: Set<string>) => void) => {
    const next = new Set(set);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    apply(next);
  };
  const lastKey = data.lastOpenedKey;
  const leafCls = (key: string) =>
    `flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-sm hover:bg-[var(--surface-alt)] ${lastKey === key ? "bg-[var(--surface-alt)] ring-1 ring-[var(--accent)]" : ""}`;

  // Entity groups visible to the signed-in user's role (Settings →
  // Entity groups & roles). Records resolve from the assignment map;
  // records whose group is hidden for this role still appear under
  // their kind below — the role filters the layout, not the data.
  const visibleGroups = visibleGroupsOf(data);
  // Layout filter: the tree's lists narrow to matches, like the panels.
  const lf = data.layoutFilter;
  const treeMasters = lf.trim()
    ? data.masterRecords.filter((m) => matchesText(lf, m.name, m.meta) || m.linked.some((l) => matchesText(lf, l.label)))
    : data.masterRecords;
  const treeTxns = lf.trim() ? data.transactions.filter((t) => matchesText(lf, t.label, t.status, t.dateLabel, t.amount)) : data.transactions;
  const treeActs = lf.trim() ? data.activity.filter((a) => matchesText(lf, a.text, a.timeLabel)) : data.activity;
  const groupRecords = (gid: string): { kind: RecordKind; id: number; title: string }[] =>
    Object.entries(data.entityGroups.assignments)
      .filter(([, g]) => g === gid)
      .flatMap(([key]) => {
        const [kindRaw, idRaw] = key.split("-");
        const kind = kindRaw as RecordKind;
        const id = Number(idRaw);
        if (!["master", "linked", "transaction", "activity"].includes(kind) || !Number.isFinite(id)) return [];
        const title =
          kind === "master"
            ? data.masterRecords.find((m) => m.id === id)?.name
            : kind === "linked"
              ? data.masterRecords.flatMap((m) => m.linked).find((l) => l.id === id)?.label
              : kind === "transaction"
                ? data.transactions.find((t) => t.id === id)?.label
                : data.activity.find((a) => a.id === id)?.text;
        return title && matchesText(lf, title) ? [{ kind, id, title }] : [];
      });

  const tree = (
    <nav aria-label="Data tree" className="text-sm">
      <ul>
        {visibleGroups.length > 0 && (
          <li className="mb-2">
            <p className="px-2 py-1 font-mono text-[11px] tracking-wider text-[var(--dim)] uppercase">Groups · role {currentRoleOf(data)}</p>
            <ul className="space-y-0.5">
              {visibleGroups.map((g) => {
                const gKey = `group-${g.id}`;
                const expanded = open.has(gKey);
                const recs = groupRecords(g.id);
                return (
                  <li key={g.id}>
                    <button
                      type="button"
                      aria-expanded={expanded}
                      onClick={() => toggle(open, gKey, applyOpen)}
                      className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left font-display font-semibold hover:bg-[var(--surface-alt)]"
                    >
                      {expanded ? <ChevronDown size={15} aria-hidden /> : <ChevronRight size={15} aria-hidden />}
                      {g.name}
                      <span className="font-mono text-[11px] font-normal text-[var(--dim)]">{recs.length}</span>
                    </button>
                    {expanded && (
                      <ul className="mt-0.5 ml-3 space-y-0.5 border-l border-[var(--border)] pl-2">
                        {recs.map((r) => (
                          <li key={`${r.kind}-${r.id}`}>
                            <button type="button" className={leafCls(`${r.kind}-${r.id}`)} onClick={() => onOpen(r.kind, r.id)}>
                              <span className="font-mono text-[10px] text-[var(--dim)] uppercase">{r.kind}</span>
                              <span className="flex-1 truncate">{r.title}</span>
                            </button>
                          </li>
                        ))}
                        {recs.length === 0 && <li className="px-2 py-1 text-[var(--dim)]">No records assigned yet — assign them in Settings → Entity groups & roles.</li>}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          </li>
        )}
        <li>
          <button
            type="button"
            aria-expanded={open.has("root")}
            onClick={() => toggle(open, "root", applyOpen)}
            className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left font-display font-semibold hover:bg-[var(--surface-alt)]"
          >
            {open.has("root") ? <ChevronDown size={15} aria-hidden /> : <ChevronRight size={15} aria-hidden />}
            Master Data
            <span className="font-mono text-[11px] font-normal text-[var(--dim)]">{treeMasters.length}</span>
          </button>
          {open.has("root") && (
            <ul className="mt-0.5 ml-3 space-y-0.5 border-l border-[var(--border)] pl-2">
              {treeMasters.map((m) => {
                const expanded = mastersOpen.has(m.id);
                return (
                  <li key={m.id} id={`tree-row-master-${m.id}`}>
                    <div className="flex items-center">
                      <button
                        type="button"
                        aria-label={`${expanded ? "Collapse" : "Expand"} ${m.name}`}
                        aria-expanded={expanded}
                        onClick={() => {
                          const next = new Set(mastersOpen);
                          if (next.has(m.id)) next.delete(m.id);
                          else next.add(m.id);
                          applyMastersOpen(next);
                        }}
                        className="rounded p-1"
                      >
                        {expanded ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
                      </button>
                      <button type="button" className={`${leafCls(`master-${m.id}`)} px-1`} onClick={() => onOpen("master", m.id)}>
                        <span className="flex-1 truncate">{m.name}</span>
                      </button>
                    </div>
                    {expanded && m.linked.length > 0 && (
                      <ul className="mt-0.5 ml-6 space-y-0.5 border-l border-dashed border-[var(--border)] pl-2">
                        {(lf.trim() && !matchesText(lf, m.name, m.meta) ? m.linked.filter((l) => matchesText(lf, l.label)) : m.linked).map((l) => (
                          <li key={l.id} id={`tree-row-linked-${l.id}`}>
                            <button type="button" className={leafCls(`linked-${l.id}`)} onClick={() => onOpen("linked", l.id)}>
                              <Link2 size={12} aria-hidden className="shrink-0 text-[var(--dim)]" />
                              <span className="flex-1 truncate">{l.label}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
              {data.masterRecords.length === 0 && <li className="px-2 py-1 text-[var(--dim)]">No master records yet.</li>}
              {data.masterRecords.length > 0 && treeMasters.length === 0 && <li className="px-2 py-1 text-[var(--dim)]">No records match the layout filter.</li>}
            </ul>
          )}
        </li>

        <li className="mt-2">
          <button
            type="button"
            aria-expanded={open.has("transactions")}
            onClick={() => toggle(open, "transactions", applyOpen)}
            className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left font-display font-semibold hover:bg-[var(--surface-alt)]"
          >
            {open.has("transactions") ? <ChevronDown size={15} aria-hidden /> : <ChevronRight size={15} aria-hidden />}
            Transactions
            <span className="font-mono text-[11px] font-normal text-[var(--dim)]">{treeTxns.length}</span>
          </button>
          {open.has("transactions") && (
            <ul className="mt-0.5 ml-3 space-y-0.5 border-l border-[var(--border)] pl-2">
              {treeTxns.map((t) => (
                <li key={t.id} id={`tree-row-transaction-${t.id}`}>
                  <button type="button" className={leafCls(`transaction-${t.id}`)} onClick={() => onOpen("transaction", t.id)}>
                    <span className="flex-1 truncate">{t.label}</span>
                    {t.amount && <span className="font-mono text-[11px] text-[var(--dim)]">{t.amount}</span>}
                  </button>
                </li>
              ))}
              {data.transactions.length === 0 && <li className="px-2 py-1 text-[var(--dim)]">No transactions yet.</li>}
              {data.transactions.length > 0 && treeTxns.length === 0 && <li className="px-2 py-1 text-[var(--dim)]">No records match the layout filter.</li>}
            </ul>
          )}
        </li>

        <li className="mt-2">
          <button
            type="button"
            aria-expanded={open.has("activity")}
            onClick={() => toggle(open, "activity", applyOpen)}
            className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left font-display font-semibold hover:bg-[var(--surface-alt)]"
          >
            {open.has("activity") ? <ChevronDown size={15} aria-hidden /> : <ChevronRight size={15} aria-hidden />}
            Activity
            <span className="font-mono text-[11px] font-normal text-[var(--dim)]">{treeActs.length}</span>
          </button>
          {open.has("activity") && (
            <ul className="mt-0.5 ml-3 space-y-0.5 border-l border-[var(--border)] pl-2">
              {treeActs.map((a) => (
                <li key={a.id} id={`tree-row-activity-${a.id}`}>
                  <button type="button" className={leafCls(`activity-${a.id}`)} onClick={() => onOpen("activity", a.id)}>
                    <span className="flex-1 truncate">{a.text}</span>
                  </button>
                </li>
              ))}
              {data.activity.length === 0 && <li className="px-2 py-1 text-[var(--dim)]">No activity yet.</li>}
              {data.activity.length > 0 && treeActs.length === 0 && <li className="px-2 py-1 text-[var(--dim)]">No records match the layout filter.</li>}
            </ul>
          )}
        </li>
      </ul>
    </nav>
  );

  const exportTree = () => {
    const rows: (string | number)[][] = [["Entity", "Key", "Name / Label", "Detail"]];
    for (const m of data.masterRecords) {
      rows.push(["Master", m.id, m.name, m.meta]);
      for (const l of m.linked) rows.push(["Linked", l.id, l.label, `under ${m.name}`]);
    }
    for (const t of data.transactions) rows.push(["Transaction", t.id, t.label, [t.dateLabel, t.amount, t.status].filter(Boolean).join(" · ")]);
    for (const a of data.activity) rows.push(["Activity", a.id, a.text, a.timeLabel]);
    downloadFile("data-tree.csv", rows.map((r) => r.map(csvCell).join(",")).join("\n"), "text/csv");
  };

  return (
    <aside aria-label="Data tree panel" className={stacked ? "mb-4 shrink-0" : "mb-4 shrink-0 lg:mb-0 lg:w-80"}>
      <div className="bs-card relative overflow-hidden">
        {/* Floating title + controls, overlaid on the panel: two fixed
            rows (title chip, then the Maximize / Export row) that stay
            visible while the tree scrolls underneath them. The scroll
            area's top padding matches their height, so no tree row is
            hidden behind them at rest. */}
        <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex flex-col items-start gap-1.5 p-2.5">
          <div className="pointer-events-auto flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 shadow-md">
            <ListTree size={16} aria-hidden className="shrink-0 text-[var(--accent)]" />
            <span className="font-display text-sm font-semibold whitespace-nowrap">Data Tree</span>
            <span className="font-mono text-[11px] whitespace-nowrap text-[var(--dim)]">{data.masterRecords.length} masters</span>
          </div>
          <div className="flex gap-1.5">
            <button type="button" aria-label="Maximize Data Tree" title="Maximize the data tree" onClick={() => applyMaximized(true)} className="pointer-events-auto inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 text-xs font-medium shadow-md">
              <Expand size={15} aria-hidden /> Maximize
            </button>
            <button type="button" aria-label="Export Data Tree" title="Export the data tree" onClick={exportTree} className="pointer-events-auto inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 text-xs font-medium shadow-md">
              <Download size={15} aria-hidden /> Export
            </button>
            <button type="button" aria-label="Close Data Tree" title="Close the data tree — the dashboard works without it, and its main node stays here to reopen it" onClick={onClose} className="pointer-events-auto inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 text-xs font-medium shadow-md">
              <X size={15} aria-hidden /> Close
            </button>
          </div>
        </div>
        <div className="max-h-[30rem] overflow-y-auto px-2 pt-[6.75rem] pb-2">{tree}</div>
      </div>
      {maximized && (
        <div className="fixed inset-0 z-50 bg-[var(--bg)]" role="dialog" aria-modal="true" aria-label="Data Tree maximized">
          {/* Floating title + controls over the scrolling tree. */}
          <div className="pointer-events-none absolute inset-x-0 top-0 z-20 pt-safe">
            <div className="mx-auto flex w-full max-w-7xl items-start gap-2 px-4 py-3 sm:px-6">
              <div className="pointer-events-auto flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 shadow-md">
                <ListTree size={18} aria-hidden className="text-[var(--accent)]" />
                <h2 className="font-display text-lg font-semibold">Data Tree</h2>
                <span className="font-mono text-[11px] tracking-wider text-[var(--dim)] uppercase">maximized</span>
              </div>
              <div className="ml-auto flex shrink-0 gap-1.5">
                <button type="button" aria-label="Export Data Tree" onClick={exportTree} className="pointer-events-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 shadow-md">
                  <Download size={16} aria-hidden />
                </button>
                <button type="button" onClick={() => applyMaximized(false)} className="pointer-events-auto inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-3.5 py-2 text-sm font-medium text-[var(--on-accent)] shadow-md">
                  <Minimize size={15} aria-hidden /> Restore
                </button>
                <button type="button" aria-label="Close Data Tree maximized view" title="Close the maximized view" onClick={() => applyMaximized(false)} className="pointer-events-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 shadow-md">
                  <X size={16} aria-hidden />
                </button>
              </div>
            </div>
          </div>
          <div className="h-full overflow-y-auto px-4 pt-28 pb-8 sm:px-6">
            <div className="bs-card mx-auto w-full max-w-2xl p-4">{tree}</div>
          </div>
        </div>
      )}
    </aside>
  );
}

// ------------------------------------------------------- demo MVC forms
// The demo page set (demo copy): MVC form pages hosted in the layout —
// an Add form and a Modify form for the demo table (master records) and
// its related transaction table, alongside the Query search screen.
// Each form is built from its declared form metadata (SCREEN_FORMS) and
// submits through the entity controller's Create / Edit / Delete
// actions; delete lives on the Modify form itself, next to edit-and-
// save. A save refreshes every related view, like full-screen mode.
// Hosting contract: these forms call controller actions ONLY (Search /
// Create / Edit / Delete through the controller layer, never the API
// directly), so they lift directly into MVC controller views hosted by
// the .NET MVC app at the repo step — same actions, same parameters.

// ------------------------------------------------------------ form fields
// One renderer for every declared field type. A form is its SCREEN_FORMS
// declaration rendered by these controls — so a new field type or a new
// field on any form is a declaration change, and every form (the record
// forms and the example form alike) renders it the same way.

const FORM_CORE_FIELDS: Record<string, string[]> = {
  master: ["name", "meta", "detail"],
  linked: ["label", "detail"],
  transaction: ["label", "dateLabel", "amount", "status", "detail"],
  activity: ["text", "timeLabel", "detail"],
  example: [],
};

// Extended-profile fields (declared on the form, not columns of the
// record) travel with the record's detail as "Label: value" lines, so a
// form can gain fields ahead of any table change — and editing the
// record reads them back out into their own controls.
function foldExtrasIntoDetail(entity: string, values: Record<string, string>, fields: ScreenFormField[]): Record<string, string> {
  const core = FORM_CORE_FIELDS[entity] ?? [];
  const extras = fields.filter((f) => !core.includes(f.name) && f.name !== "master");
  const lines = extras
    .filter((f) => (values[f.name] ?? "") !== "")
    .map((f) => `${f.label}: ${f.type === "checkbox" ? (values[f.name] === "true" ? "Yes" : "No") : values[f.name]}`);
  if (lines.length === 0) return values;
  const detail = [values.detail?.trim() ?? "", ...lines].filter(Boolean).join("\n");
  return { ...values, detail };
}

function parseExtrasFromDetail(detail: string, fields: ScreenFormField[], entity: string): { extras: Record<string, string>; detail: string } {
  const core = FORM_CORE_FIELDS[entity] ?? [];
  const extras: Record<string, string> = {};
  const kept: string[] = [];
  for (const line of (detail ?? "").split("\n")) {
    const hit = fields.find((f) => !core.includes(f.name) && line.startsWith(`${f.label}: `));
    if (hit && extras[hit.name] === undefined) {
      const raw = line.slice(hit.label.length + 2);
      extras[hit.name] = hit.type === "checkbox" ? (raw === "Yes" ? "true" : "") : raw;
    } else {
      kept.push(line);
    }
  }
  return { extras, detail: kept.join("\n").trim() };
}

function DeclaredFieldControl({
  field,
  value,
  onChange,
  idPrefix,
  onRemove,
}: {
  field: ScreenFormField;
  value: string;
  onChange: (value: string) => void;
  idPrefix: string;
  onRemove?: () => void;
}) {
  const id = `${idPrefix}-${field.name}`;
  const inputCls = "w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm";
  const labelRow = (
    <span className="mb-1 flex items-baseline gap-2">
      <label htmlFor={id} className="block font-mono text-[11px] tracking-wider text-[var(--dim)] uppercase">
        {field.label}
        {field.required && <span aria-hidden className="text-red-600"> *</span>}
      </label>
      {field.required && <span className="sr-only">(required)</span>}
      {onRemove && (
        <button type="button" aria-label={`Remove field ${field.label}`} onClick={onRemove} className="ml-auto font-mono text-[11px] text-red-600 underline">
          remove field
        </button>
      )}
    </span>
  );
  const help = field.helpText ? <span className="mt-1 block text-xs text-[var(--dim)]">{field.helpText}</span> : null;

  if (field.type === "checkbox") {
    return (
      <div>
        <label htmlFor={id} className="flex cursor-pointer items-center gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5">
          <input
            id={id}
            type="checkbox"
            aria-label={field.label}
            checked={value === "true"}
            onChange={(e) => onChange(e.target.checked ? "true" : "")}
            className="h-4 w-4 shrink-0 accent-[var(--accent)]"
          />
          <span className="flex-1 text-sm">{field.label}</span>
          <span aria-hidden className={`font-mono text-[11px] ${value === "true" ? "text-[var(--accent)]" : "text-[var(--dim)]"}`}>{value === "true" ? "ON" : "OFF"}</span>
          {onRemove && (
            <button type="button" aria-label={`Remove field ${field.label}`} onClick={(e) => { e.preventDefault(); onRemove(); }} className="font-mono text-[11px] text-red-600 underline">
              remove
            </button>
          )}
        </label>
        {help}
      </div>
    );
  }
  if (field.type === "radio") {
    return (
      <div>
        {labelRow}
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={field.label}>
          {(field.options ?? []).map((opt) => (
            <button
              key={opt}
              type="button"
              role="radio"
              aria-checked={value === opt}
              onClick={() => onChange(value === opt ? "" : opt)}
              className={`rounded-full px-3.5 py-1.5 text-sm ${value === opt ? "bg-[var(--accent)] font-medium text-[var(--on-accent)]" : "border border-[var(--border)] bg-[var(--surface)]"}`}
            >
              {opt}
            </button>
          ))}
        </div>
        {help}
      </div>
    );
  }
  if (field.type === "select") {
    const options = field.options ?? [];
    const withCurrent = value && !options.includes(value) ? [value, ...options] : options;
    return (
      <div>
        {labelRow}
        <select id={id} aria-label={field.label} className={inputCls} value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">— Select —</option>
          {withCurrent.map((opt) => (
            <option key={opt} value={opt}>{opt}</option>
          ))}
        </select>
        {help}
      </div>
    );
  }
  if (field.type === "textarea") {
    return (
      <div>
        {labelRow}
        <textarea
          id={id}
          aria-label={field.label}
          className={inputCls}
          rows={field.rows ?? 3}
          placeholder={field.placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        <span className="mt-1 flex items-baseline justify-between gap-2">
          {field.helpText ? <span className="text-xs text-[var(--dim)]">{field.helpText}</span> : <span />}
          <span className="font-mono text-[11px] text-[var(--dim)]">{value.length} characters</span>
        </span>
      </div>
    );
  }
  return (
    <div>
      {labelRow}
      <input
        id={id}
        aria-label={field.label}
        type={field.type}
        className={inputCls}
        placeholder={field.placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {help}
    </div>
  );
}

// Group a form's fields by their declared section, in declaration order.
function formSections(fields: ScreenFormField[]): { section: string; fields: ScreenFormField[] }[] {
  const out: { section: string; fields: ScreenFormField[] }[] = [];
  for (const f of fields) {
    const name = f.section ?? "";
    const group = out.find((g) => g.section === name);
    if (group) group.fields.push(f);
    else out.push({ section: name, fields: [f] });
  }
  return out;
}

function DemoFormScreen({
  data,
  form,
}: {
  data: Data;
  form: { action: "create" | "edit"; entity: FormEntity };
}) {
  const queryClient = useQueryClient();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["dashboard"] });
  const { action, entity } = form;
  const isExample = entity === "example";
  const meta = SCREEN_FORMS.find(
    (f) =>
      f.screen ===
      (isExample
        ? "ExampleForm"
        : action === "create"
          ? { master: "CreateMasterForm", linked: "CreateLinkedForm", transaction: "CreateTransactionForm", activity: "CreateActivityForm" }[entity as RecordKind]
          : { master: "MasterForm", linked: "LinkedForm", transaction: "TransactionForm", activity: "ActivityForm" }[entity as RecordKind]),
  );
  const declaredFields = (meta?.fields ?? []).filter((f) => f.name !== "master");
  // The form builder (example form): fields the user adds while trying
  // the interface. They are ordinary declared fields once added — same
  // renderer, same values, same summary.
  const [customFields, setCustomFields] = useState<ScreenFormField[]>([]);
  const [newFieldLabel, setNewFieldLabel] = useState("");
  const [newFieldType, setNewFieldType] = useState<ScreenFormField["type"]>("text");
  const [builderError, setBuilderError] = useState("");
  const fields = [...declaredFields, ...customFields];
  const records: { id: number; title: string; values: Record<string, string> }[] = isExample
    ? []
    : entity === "master"
      ? data.masterRecords.map((r) => ({ id: r.id, title: r.name, values: { name: r.name, meta: r.meta, detail: r.detail } }))
      : entity === "transaction"
        ? data.transactions.map((r) => ({
            id: r.id,
            title: r.label,
            values: { label: r.label, dateLabel: r.dateLabel, amount: r.amount, status: r.status, detail: r.detail },
          }))
        : entity === "activity"
          ? data.activity.map((r) => ({ id: r.id, title: r.text, values: { text: r.text, timeLabel: r.timeLabel, detail: r.detail } }))
          : data.masterRecords.flatMap((mstr) => mstr.linked.map((r) => ({ id: r.id, title: r.label, values: { label: r.label, detail: r.detail } })));
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const selected = action === "edit" && !isExample ? (records.find((r) => r.id === selectedId) ?? records[0]) : undefined;
  const [values, setValues] = useState<Record<string, string>>({});
  const [loadedFor, setLoadedFor] = useState<number | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [submitted, setSubmitted] = useState<Record<string, string> | null>(null);
  // Load the picked record into the form (in-flight local state only;
  // the record itself always renders from the dashboard query). The
  // extended-profile fields are read back out of the record's detail.
  if (action === "edit" && selected && loadedFor !== selected.id) {
    const parsed = parseExtrasFromDetail(selected.values.detail ?? "", declaredFields, entity);
    setLoadedFor(selected.id);
    setValues({ ...selected.values, detail: parsed.detail, ...parsed.extras });
    setConfirmingDelete(false);
    setStatus("");
  }
  const shown = isExample || action === "create" ? values : loadedFor === selected?.id ? values : (selected?.values ?? {});
  const filledCount = fields.filter((f) => (shown[f.name] ?? "") !== "").length;

  const save = useMutation({
    mutationFn: async () => {
      const folded = foldExtrasIntoDetail(entity, { ...shown }, declaredFields);
      if (action === "create") return await entityController.add(entity as RecordKind, { ...folded });
      if (!selected) throw new Error("Pick a record first.");
      return await entityController.modify(entity as RecordKind, selected.id, { ...folded });
    },
    onError: (e) => setError(e.message),
    onSuccess: () => {
      setError("");
      setStatus(action === "create" ? "Added through the controller's Create action — every related view refreshed." : "Saved through the controller's Edit action — every related view refreshed.");
      if (action === "create") setValues({});
    },
    onSettled: invalidate,
  });
  const remove = useMutation({
    mutationFn: async () => {
      if (!selected) throw new Error("Pick a record first.");
      return await entityController.remove(entity as RecordKind, selected.id);
    },
    onError: (e) => setError(e.message),
    onSuccess: () => {
      setError("");
      setConfirmingDelete(false);
      setSelectedId(null);
      setLoadedFor(null);
      setStatus("Deleted through the controller's Delete action — every related view refreshed.");
    },
    onSettled: invalidate,
  });
  const inputCls = "w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm";
  const labelCls = "block font-mono text-[11px] tracking-wider text-[var(--dim)] uppercase mb-1";
  const idPrefix = `demo-${entity}-${action}`;

  // Ask bridge: while this form screen is open it registers itself, so
  // Ask stays usable alongside it and can fill and save its controls
  // ("set <field> to …", "save the form") through this form's own
  // submit path — required-field validation included. The api ref is
  // refreshed every render so the bridge always reads live values
  // (including fields the builder adds while the form is open).
  const formUid = useId();
  const formApiRef = useRef<{
    fields: OpenFormFieldInfo[];
    getValues: () => Record<string, string>;
    setValue: (name: string, value: string) => void;
    save: () => Promise<string>;
  } | null>(null);
  formApiRef.current = {
    fields: fields.map((f) => ({ name: f.name, label: f.label, type: f.type })),
    getValues: () => ({ ...shown }),
    setValue: (name, value) => {
      setValues((prev) => ({ ...prev, [name]: value }));
      setSubmitted(null);
      requestAnimationFrame(() => document.getElementById(`${idPrefix}-${name}`)?.focus({ preventScroll: true }));
    },
    save: async () => {
      const missing = fields.find((f) => f.required && !(shown[f.name] ?? "").trim());
      if (missing) {
        document.getElementById(`${idPrefix}-${missing.name}`)?.focus();
        throw new Error(`Enter the ${missing.label.toLowerCase()} first — it's a required field.`);
      }
      if (isExample) {
        setSubmitted({ ...shown });
        setStatus("Preview submitted — nothing was posted. The summary below is exactly what a real submit would send, field by field.");
        return "the example form's preview submit ran — nothing was posted, and the summary of the entered values is showing in the form.";
      }
      await save.mutateAsync();
      return action === "create"
        ? "the new record was added through the form's own Create submit, and every related view refreshed."
        : "the record was saved through the form's own Edit submit, and every related view refreshed.";
    },
  };
  useEffect(
    () =>
      registerOpenForm({
        id: `screen-form-${formUid}`,
        title: isExample ? "Example form" : `${action === "create" ? "Add" : "Modify"} ${entity} form (${meta?.screen ?? "form"})`,
        getFields: () => formApiRef.current?.fields ?? [],
        getValues: () => formApiRef.current?.getValues() ?? {},
        setValue: (name, value) => formApiRef.current?.setValue(name, value),
        save: async () => (formApiRef.current ? await formApiRef.current.save() : "the form is no longer open."),
      }),
    // One registration per mounted form screen; the api ref keeps the
    // bridge current without re-registering on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const addCustomField = () => {
    const label = newFieldLabel.trim();
    if (!label) {
      setBuilderError("Name the field first — e.g. “Delivery date”.");
      return;
    }
    setBuilderError("");
    const name = `custom-${Date.now().toString(36)}`;
    setCustomFields((prev) => [
      ...prev,
      {
        name,
        label,
        parameter: name,
        type: newFieldType,
        section: "Your added fields",
        options: newFieldType === "select" || newFieldType === "radio" ? ["Option 1", "Option 2", "Option 3"] : undefined,
        rows: newFieldType === "textarea" ? 3 : undefined,
        span: newFieldType === "textarea" || newFieldType === "checkbox" || newFieldType === "radio" ? "full" : "half",
      },
    ]);
    setNewFieldLabel("");
  };

  return (
    <form
      aria-label={isExample ? "Example form" : `${action === "create" ? "Add" : "Modify"} ${entity} form`}
      onSubmit={(e) => {
        e.preventDefault();
        const missing = fields.find((f) => f.required && !(shown[f.name] ?? "").trim());
        if (missing) {
          setError(`Enter the ${missing.label.toLowerCase()} first — it's a required field.`);
          document.getElementById(`${idPrefix}-${missing.name}`)?.focus();
          return;
        }
        setError("");
        if (isExample) {
          setSubmitted({ ...shown });
          setStatus("Preview submitted — nothing was posted. The summary below is exactly what a real submit would send, field by field.");
          return;
        }
        save.mutate();
      }}
    >
      <div className="mb-1 flex flex-wrap items-baseline gap-x-3">
        <h3 className="font-display text-base font-semibold">
          {isExample ? "Example form — try the interface" : <>{action === "create" ? "Add" : "Modify"} {entity === "master" ? "master record" : entity}</>}
        </h3>
        <span className="font-mono text-[11px] text-[var(--dim)]">
          {meta?.screen} · {isExample ? "preview only" : `submits to ${meta?.action}`} — {meta?.route}
        </span>
      </div>
      <p className="mb-3 text-sm text-[var(--dim)]">
        {isExample
          ? "Every field type and feature the portal's forms support, in one form: sections, two-column rows, required fields, dropdowns, radio pills, toggles, date and number pickers. Fill it in and submit — you'll see a summary of exactly what was entered. Nothing is saved. Add your own fields with the builder below the form."
          : `An MVC form page hosted in the layout, wired through the controller layer${entity === "transaction" ? " — the transaction table, related to the master table." : " — the demo table."} Its fields come from its declaration: the record's own columns first, then the extended-profile fields, which are stored with the record's detail.${action === "edit" ? " Edit and save here, or delete the record from this same form." : ""}`}
      </p>

      <div className="mb-4" role="group" aria-label="Form progress">
        <div className="flex items-baseline justify-between gap-2">
          <span className="font-mono text-[11px] tracking-wider text-[var(--dim)] uppercase">
            {filledCount} of {fields.length} fields filled
          </span>
          <button
            type="button"
            aria-label="Clear the form"
            onClick={() => {
              setValues({});
              setSubmitted(null);
              setStatus("");
              setError("");
            }}
            className="font-mono text-[11px] text-[var(--accent)] underline"
          >
            Clear form
          </button>
        </div>
        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[var(--surface-alt)]">
          <div className="h-full rounded-full bg-[var(--accent)] transition-all" style={{ width: `${fields.length ? Math.round((filledCount / fields.length) * 100) : 0}%` }} />
        </div>
      </div>

      {action === "edit" && !isExample && (
        <div className="mb-3">
          <label className={labelCls} htmlFor={`demo-pick-${entity}`}>Record to modify</label>
          <select
            id={`demo-pick-${entity}`}
            aria-label={`Record to modify (${entity})`}
            className={inputCls}
            value={selected?.id ?? ""}
            onChange={(e) => setSelectedId(Number(e.target.value))}
          >
            {records.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title}
              </option>
            ))}
          </select>
          {records.length === 0 && <p className="mt-1 text-sm text-[var(--dim)]">No records to modify yet — add one with the Add form.</p>}
        </div>
      )}

      {formSections(fields).map((group) => (
        <fieldset key={group.section || "fields"} className="mb-5">
          {group.section && (
            <legend className="mb-2 w-full border-b border-[var(--border)] pb-1 font-mono text-[11px] tracking-widest text-[var(--dim)] uppercase">
              {group.section}
            </legend>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            {group.fields.map((f) => (
              <div key={f.name} className={f.span === "half" ? "" : "sm:col-span-2"}>
                <DeclaredFieldControl
                  field={f}
                  idPrefix={idPrefix}
                  value={shown[f.name] ?? ""}
                  onChange={(v) => {
                    setValues((prev) => ({ ...prev, [f.name]: v }));
                    setSubmitted(null);
                  }}
                  onRemove={f.name.startsWith("custom-") ? () => setCustomFields((prev) => prev.filter((x) => x.name !== f.name)) : undefined}
                />
              </div>
            ))}
          </div>
        </fieldset>
      ))}

      {isExample && (
        <div className="mb-4 rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface-alt)] p-3.5">
          <h4 className="font-display text-sm font-semibold">Form builder — add a field and try it</h4>
          <p className="mt-0.5 text-sm text-[var(--dim)]">
            This is how the portal grows: a field is a name plus a type. Add one here and it joins the form above immediately, under “Your added
            fields” — the same declaration step a developer makes in the contract to add a field to any real form.
          </p>
          <div className="mt-2.5 flex flex-wrap items-end gap-2">
            <span className="min-w-44 flex-1">
              <label htmlFor="builder-label" className={labelCls}>Field label</label>
              <input
                id="builder-label"
                aria-label="New field label"
                value={newFieldLabel}
                onChange={(e) => setNewFieldLabel(e.target.value)}
                placeholder="e.g. Delivery date"
                className={inputCls}
              />
            </span>
            <span className="w-40">
              <label htmlFor="builder-type" className={labelCls}>Field type</label>
              <select
                id="builder-type"
                aria-label="New field type"
                value={newFieldType}
                onChange={(e) => setNewFieldType(e.target.value as ScreenFormField["type"])}
                className={inputCls}
              >
                <option value="text">Text</option>
                <option value="textarea">Long text</option>
                <option value="email">Email</option>
                <option value="tel">Phone</option>
                <option value="url">Website</option>
                <option value="date">Date</option>
                <option value="number">Number</option>
                <option value="select">Dropdown</option>
                <option value="radio">Radio pills</option>
                <option value="checkbox">Toggle</option>
              </select>
            </span>
            <button type="button" onClick={addCustomField} className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-2 text-sm font-medium text-[var(--on-accent)]">
              <Plus size={14} aria-hidden /> Add field
            </button>
          </div>
          {builderError && <p role="alert" className="mt-2 text-xs text-red-600">{builderError}</p>}
          {customFields.length > 0 && (
            <p className="mt-2 text-xs text-[var(--dim)]">
              {customFields.length} field{customFields.length === 1 ? "" : "s"} added this session — remove one from its label row in the form.
            </p>
          )}
        </div>
      )}

      {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
      {status && <p role="status" className="mt-3 text-sm text-[var(--dim)]">{status}</p>}

      {isExample && submitted && (
        <div className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4" role="status" aria-label="Submitted values summary">
          <h4 className="font-display text-sm font-semibold">What the submit carried</h4>
          <dl className="mt-2 grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
            {fields.map((f) => (
              <div key={f.name} className="flex items-baseline gap-2 text-sm">
                <dt className="shrink-0 font-mono text-[11px] tracking-wider text-[var(--dim)] uppercase">{f.label}</dt>
                <dd className="min-w-0 flex-1 truncate font-medium">
                  {(submitted[f.name] ?? "") === "" ? <span className="font-normal text-[var(--dim)]">(empty)</span> : f.type === "checkbox" ? (submitted[f.name] === "true" ? "Yes" : "No") : submitted[f.name]}
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-2 text-xs text-[var(--dim)]">Preview only — these values stayed in this window. On a real form, the same values post to its controller action.</p>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button type="submit" disabled={!isExample && (save.isPending || (action === "edit" && !selected))} className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--on-accent)] disabled:opacity-50">
          <Check size={15} aria-hidden /> {isExample ? "Submit preview" : action === "create" ? "Add record" : "Save changes"}
        </button>
        {!isExample &&
          action === "edit" &&
          (confirmingDelete ? (
            <>
              <button
                type="button"
                aria-label={`Confirm delete ${selected?.title ?? "record"}`}
                disabled={remove.isPending}
                onClick={() => remove.mutate()}
                className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
              >
                <Trash2 size={15} aria-hidden /> Confirm delete
              </button>
              <button type="button" onClick={() => setConfirmingDelete(false)} className="rounded-lg border border-[var(--border)] px-3 py-2 text-sm">
                Keep it
              </button>
            </>
          ) : (
            <button
              type="button"
              aria-label={`Delete ${selected?.title ?? "record"} from this form`}
              disabled={!selected}
              onClick={() => setConfirmingDelete(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-red-300 px-4 py-2 text-sm font-medium text-red-600 disabled:opacity-50"
            >
              <Trash2 size={15} aria-hidden /> Delete this record
            </button>
          ))}
      </div>
    </form>
  );
}

// ------------------------------------------------------------- workspace
// MDI-style windows inside the layout. Each window is its own layout of
// screens; a screen is an MVC controller view (a panel view, a record's
// Details/Edit view, the Query view, the Data Tree view) rendered live
// in the page as a component — never an iframe — so it behaves exactly
// as it does full-screen: typing, filters, add-record forms, and saves
// all work, and a save refreshes every related view through the shared
// dashboard data. Windows get the panels' window management: they can
// be moved (drag the grip or use the arrows), closed and reopened from
// Settings, minimized to the taskbar, and maximized; each window also
// has a Summary presentation and its own zoom, so more content fits a
// smaller window, and every view scrolls on its own.

function ViewFrame({
  title,
  onClose,
  onMaximize,
  maximized,
  heightCls,
  zoom,
  children,
}: {
  title: string;
  onClose: () => void;
  onMaximize: () => void;
  maximized: boolean;
  heightCls: string;
  zoom: number;
  children: React.ReactNode;
}) {
  const zoomStyle: React.CSSProperties & { zoom?: number } = { zoom };
  return (
    <div className="window-panel flex flex-col overflow-hidden">
      <div className="window-titlebar flex items-center gap-1.5 px-3 py-1.5">
        <span className="min-w-0 flex-1 truncate font-display text-sm font-semibold">{title}</span>
        <button
          type="button"
          aria-label={maximized ? `Restore view ${title}` : `Maximize view ${title}`}
          title={maximized ? "Restore this view" : "Maximize this view to work on it full-screen"}
          onClick={onMaximize}
          className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-1.5"
        >
          {maximized ? <Minimize size={14} aria-hidden /> : <Expand size={14} aria-hidden />}
        </button>
        <button type="button" aria-label={`Close view ${title}`} title="Close this view" onClick={onClose} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-1.5">
          <X size={14} aria-hidden />
        </button>
      </div>
      <div className={`overflow-auto ${heightCls}`}>
        <div style={zoomStyle}>{children}</div>
      </div>
    </div>
  );
}

function WindowSummary({ win, data }: { win: WorkspaceWindowState; data: Data }) {
  const [q, setQ] = useState("");
  const segments = apiPieSegments(data, "master");
  const total = segments.reduce((s, x) => s + x.value, 0) || 1;
  const linkedTotal = data.masterRecords.reduce((s, m) => s + m.linked.length, 0);
  const hits = q.trim()
    ? (["master", "linked", "transaction", "activity"] as RecordKind[]).flatMap((k) => entityController.lookup(data, k, q)).slice(0, 12)
    : [];
  return (
    <div className="p-4">
      <p className="text-sm text-[var(--dim)]">
        Read-only summary of the data this window's {win.screens.length} view{win.screens.length === 1 ? "" : "s"} work with
        {win.screens.length > 0 && <>: {win.screens.map((s) => s.title).join(" · ")}</>}.
      </p>
      <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Summary totals">
        {[
          ["Master records", data.masterRecords.length],
          ["Linked records", linkedTotal],
          ["Transactions", data.transactions.length],
          ["Activity entries", data.activity.length],
        ].map(([label, n]) => (
          <span key={label} className="rounded-lg bg-[var(--surface-alt)] px-3 py-2 text-sm">
            <span className="font-display font-semibold">{n}</span> <span className="text-[var(--dim)]">{label}</span>
          </span>
        ))}
      </div>
      {segments.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-4">
          <PieChart width={220} height={150}>
            <Pie data={segments} dataKey="value" nameKey="label" innerRadius={36} outerRadius={58} paddingAngle={2} strokeWidth={0} isAnimationActive={false}>
              {segments.map((s, i) => (
                <Cell key={s.label} fill={PIE_COLORS[i % PIE_COLORS.length]} />
              ))}
            </Pie>
            <Tooltip formatter={(value, name) => [`${value} records (${Math.round((Number(value) / total) * 100)}%)`, name]} />
          </PieChart>
          <ul className="min-w-40 flex-1 space-y-1">
            {segments.map((s, i) => (
              <li key={s.label} className="flex items-center gap-2 text-sm">
                <span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ background: PIE_COLORS[i % PIE_COLORS.length] }} />
                <span className="flex-1">{s.label}</span>
                <span className="font-mono text-xs text-[var(--dim)]">{s.value} · {Math.round((s.value / total) * 100)}%</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="mt-4">
        <label htmlFor={`summary-search-${win.id}`} className="mb-1 block font-mono text-[11px] tracking-wider text-[var(--dim)] uppercase">
          Search the data (read-only)
        </label>
        <input
          id={`summary-search-${win.id}`}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Type to search master, linked, transaction, and activity records…"
          className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm"
        />
        {q.trim() && (
          <ul className="mt-2 divide-y divide-[var(--border)] rounded-xl border border-[var(--border)]">
            {hits.map((h) => (
              <li key={`${h.kind}-${h.id}`} className="flex items-baseline gap-2 px-3 py-2 text-sm">
                <span className="font-mono text-[11px] text-[var(--dim)]">{h.kind} #{h.id}</span>
                <span className="min-w-0 flex-1 truncate font-medium">{h.title}</span>
                {h.subtitle && <span className="truncate font-mono text-[11px] text-[var(--dim)]">{h.subtitle}</span>}
              </li>
            ))}
            {hits.length === 0 && <li className="px-3 py-2 text-sm text-[var(--dim)]">No records match “{q.trim()}”.</li>}
          </ul>
        )}
      </div>
    </div>
  );
}

function WorkspaceWindow({ win, data, actions, maximized = false, overlap = false }: { win: WorkspaceWindowState; data: Data; actions: WorkspaceActions; maximized?: boolean; overlap?: boolean }) {
  const [addOpen, setAddOpen] = useState(false);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [localGeom, setLocalGeom] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const active = win.screens.find((s) => s.key === win.activeKey) ?? win.screens[win.screens.length - 1];
  const focused = focusKey ? win.screens.find((s) => s.key === focusKey) ?? null : null;
  const geom = localGeom ?? { x: win.x ?? 24, y: win.y ?? 24, width: win.width ?? 640, height: win.height ?? 520 };

  const startDrag = (e: React.PointerEvent) => {
    if (!overlap || maximized) return;
    if ((e.target as HTMLElement).closest("button, select, input, a, [role='tab']")) return;
    actions.bringToFront(win.id);
    const startX = e.clientX;
    const startY = e.clientY;
    const orig = { ...geom };
    let last = orig;
    const move = (ev: PointerEvent) => {
      last = { ...orig, x: Math.max(0, Math.min(2200, orig.x + ev.clientX - startX)), y: Math.max(0, Math.min(1600, orig.y + ev.clientY - startY)) };
      setLocalGeom(last);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setLocalGeom(null);
      actions.setWindowGeometry(win.id, { x: last.x, y: last.y });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  const startResize = (e: React.PointerEvent) => {
    if (!overlap || maximized) return;
    e.stopPropagation();
    actions.bringToFront(win.id);
    const startX = e.clientX;
    const startY = e.clientY;
    const orig = { ...geom };
    let last = orig;
    const move = (ev: PointerEvent) => {
      last = { ...orig, width: Math.max(300, Math.min(1600, orig.width + ev.clientX - startX)), height: Math.max(240, Math.min(1400, orig.height + ev.clientY - startY)) };
      setLocalGeom(last);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setLocalGeom(null);
      actions.setWindowGeometry(win.id, { width: last.width, height: last.height });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const zoomIn = () => {
    const next = ZOOM_STEPS.find((z) => z > win.zoom + 0.001);
    if (next) actions.updateWindow(win.id, (w) => ({ ...w, zoom: next }));
  };
  const zoomOut = () => {
    const next = [...ZOOM_STEPS].reverse().find((z) => z < win.zoom - 0.001);
    if (next) actions.updateWindow(win.id, (w) => ({ ...w, zoom: next }));
  };

  const screenContent = (screen: WorkspaceScreen) => {
    if (screen.kind === "panel") {
      const panel = screen.panelId ? data.panels.find((p) => p.id === screen.panelId) : undefined;
      if (!panel) return <p className="p-4 text-sm text-[var(--dim)]">That panel is no longer in this layout. Close this view, or reopen the panel in Settings.</p>;
      return (
        <div className="p-4">
          <PanelBody
            panel={panel}
            data={data}
            customizing
            onOpenRecord={(k, id) => actions.openScreen(win.id, actions.makeRecordScreen(k, id))}
            onToggleTask={(i) => actions.toggleTask(panel.id, i)}
            onPanelChange={(pn) => actions.setPanel(pn)}
          />
        </div>
      );
    }
    if (screen.kind === "record" && screen.recordKind && screen.recordId != null) {
      return (
        <div className="p-4">
          <RecordPage
            key={screen.key}
            embedded
            data={data}
            selected={{ kind: screen.recordKind, id: screen.recordId }}
            focusForm={actions.clickTargetForm}
            onBack={() => actions.closeScreen(win.id, screen.key)}
            onOpen={(k, id) => actions.openScreen(win.id, actions.makeRecordScreen(k, id))}
          />
        </div>
      );
    }
    if (screen.kind === "query") {
      return (
        <QueryWindow
          key={screen.key}
          embedded
          data={data}
          initialEntity={screen.query?.entity}
          initialQuery={screen.query?.text}
          initialField={screen.query?.field}
          onClose={() => actions.closeScreen(win.id, screen.key)}
          onOpen={(k, id) => actions.openScreen(win.id, actions.makeRecordScreen(k, id))}
        />
      );
    }
    if (screen.kind === "form" && screen.form) {
      return (
        <div className="p-4">
          <DemoFormScreen key={screen.key} data={data} form={screen.form} />
        </div>
      );
    }
    return (
      <div className="p-3">
        <DashboardTree
          data={data}
          stacked
          onOpen={(k, id) => actions.openScreen(win.id, actions.makeRecordScreen(k, id))}
          onClose={() => actions.closeScreen(win.id, screen.key)}
          onStateChange={actions.persistTreeState}
        />
      </div>
    );
  };

  const renderView = (screen: WorkspaceScreen, heightCls: string) => (
    <div key={screen.key} id={`view-${win.id}-${screen.key}`}>
      <ViewFrame
        title={screen.title}
        heightCls={heightCls}
        zoom={win.zoom}
        maximized={focusKey === screen.key}
        onMaximize={() => setFocusKey(focusKey === screen.key ? null : screen.key)}
        onClose={() => {
          if (focusKey === screen.key) setFocusKey(null);
          actions.closeScreen(win.id, screen.key);
        }}
      >
        {screenContent(screen)}
      </ViewFrame>
    </div>
  );

  const viewHeight = maximized ? "h-[calc(100dvh-15rem)]" : overlap ? "h-64" : "h-[58vh]";
  const cellHeight = maximized ? "h-[calc(100dvh-15rem)]" : overlap ? "h-56" : "h-[42vh]";

  return (
    <section
      id={`window-${win.id}`}
      aria-label={`Window: ${win.title}`}
      data-window-title={win.title}
      data-z={win.z ?? 1}
      className={`window-panel scroll-mt-32 overflow-hidden ${overlap && !maximized ? "absolute flex flex-col shadow-2xl" : ""}`}
      style={overlap && !maximized ? { left: geom.x, top: geom.y, width: `min(${geom.width}px, calc(100% - 16px))`, height: geom.height, zIndex: win.z ?? 1 } : undefined}
      onPointerDownCapture={() => {
        if (overlap) actions.bringToFront(win.id);
      }}
      onMouseDown={() => {
        if (overlap) actions.bringToFront(win.id);
      }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const draggedId = e.dataTransfer.getData("text/plain");
        if (draggedId) actions.dockWindow(draggedId, win.id);
      }}
    >
      <div
        className={`window-titlebar flex flex-wrap items-center gap-1.5 px-3 py-2 ${overlap ? "cursor-grab touch-none select-none active:cursor-grabbing" : ""}`}
        onPointerDown={startDrag}
        onDoubleClick={(e) => {
          if ((e.target as HTMLElement).closest("button, select, input, a")) return;
          actions.toggleMaximizeWindow(win.id);
        }}
        title={overlap ? "Drag to move · double-click to maximize" : undefined}
        aria-label={overlap ? `Title bar for ${win.title} — drag to move, double-click to maximize` : undefined}
      >
        <span
          draggable
          onDragStart={(e) => {
            e.dataTransfer.setData("text/plain", win.id);
            e.dataTransfer.effectAllowed = "move";
          }}
          title="Drag to move this window"
          className="cursor-grab rounded p-1 text-[var(--dim)]"
          aria-hidden
        >
          <GripVertical size={15} />
        </span>
        <span aria-hidden className="hidden items-center gap-1.5 sm:flex">
          <span className="h-2.5 w-2.5 rounded-full bg-[#e0655a]" />
          <span className="h-2.5 w-2.5 rounded-full bg-[#e8b64c]" />
          <span className="h-2.5 w-2.5 rounded-full bg-[#5cb85c]" />
        </span>
        <span className="min-w-0">
          <span className="block truncate font-display text-sm leading-tight font-semibold">{win.title}</span>
          <span className="block font-mono text-[10px] tracking-wider text-[var(--dim)] uppercase">
            {win.screens.length} view{win.screens.length === 1 ? "" : "s"} · {win.summary ? "summary" : win.arrangement}
            {overlap ? ` · overlap · z ${win.z ?? 1}${maximized ? " · maximized" : ""}` : ""}
          </span>
        </span>
        <span className="ml-auto flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            aria-pressed={win.summary}
            onClick={() => actions.toggleSummary(win.id)}
            title="Switch this window between its live views and a read-only summary of its data"
            className={`rounded-lg px-2.5 py-1.5 text-xs font-medium ${win.summary ? "bg-[var(--accent)] text-[var(--on-accent)]" : "border border-[var(--border)]"}`}
          >
            Summary
          </button>
          {!win.summary && (
            <>
              <span className="flex items-center gap-0.5 rounded-lg border border-[var(--border)] p-0.5" role="group" aria-label={`View arrangement for ${win.title}`}>
                {(["tabbed", "docked", "stacked"] as const).map((a) => (
                  <button
                    key={a}
                    type="button"
                    aria-pressed={win.arrangement === a}
                    onClick={() => actions.updateWindow(win.id, (w) => ({ ...w, arrangement: a }))}
                    className={`rounded-md px-2 py-1 text-xs capitalize ${win.arrangement === a ? "bg-[var(--accent)] font-medium text-[var(--on-accent)]" : ""}`}
                  >
                    {a}
                  </button>
                ))}
              </span>
              <span className="flex items-center gap-0.5 rounded-lg border border-[var(--border)] p-0.5" role="group" aria-label={`Zoom for ${win.title}`}>
                <button type="button" aria-label={`Zoom out ${win.title}`} onClick={zoomOut} disabled={win.zoom <= ZOOM_STEPS[0]!} className="rounded-md p-1 disabled:opacity-40">
                  <ZoomOut size={14} aria-hidden />
                </button>
                <button type="button" aria-label={`Reset zoom for ${win.title} to 100%`} onClick={() => actions.updateWindow(win.id, (w) => ({ ...w, zoom: 1 }))} className="min-w-10 rounded-md px-1 py-1 font-mono text-[11px]">
                  {Math.round(win.zoom * 100)}%
                </button>
                <button type="button" aria-label={`Zoom in ${win.title}`} onClick={zoomIn} disabled={win.zoom >= ZOOM_STEPS[ZOOM_STEPS.length - 1]!} className="rounded-md p-1 disabled:opacity-40">
                  <ZoomIn size={14} aria-hidden />
                </button>
              </span>
              <span className="relative">
                <button
                  type="button"
                  aria-expanded={addOpen}
                  onClick={() => setAddOpen((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent)] px-2.5 py-1.5 text-xs font-medium text-[var(--on-accent)]"
                >
                  <Plus size={13} aria-hidden /> Add view
                </button>
                {addOpen && (
                  <span className="bs-card absolute top-full right-0 z-40 mt-1 block max-h-72 w-64 overflow-y-auto p-1 shadow-lg">
                    {[
                      { key: "query", kind: "query" as const, title: "Query view" },
                      { key: "tree", kind: "tree" as const, title: "Data Tree view" },
                    ].map((s) => (
                      <button
                        key={s.key}
                        type="button"
                        className="block w-full rounded-md px-3 py-2 text-left text-sm hover:bg-[var(--surface-alt)]"
                        onClick={() => {
                          actions.openScreen(win.id, { key: s.key, kind: s.kind, title: s.title });
                          setAddOpen(false);
                        }}
                      >
                        {s.title}
                      </button>
                    ))}
                    <span className="my-1 block border-t border-[var(--border)]" />
                    <span className="block px-3 pt-1 pb-0.5 font-mono text-[10px] tracking-wider text-[var(--dim)] uppercase">Forms — try the interface</span>
                    {(
                      [
                        { key: "form-example", title: "Example form — all field types + builder", form: { action: "create" as const, entity: "example" as const } },
                        { key: "form-create-master", title: "Add master record — form", form: { action: "create" as const, entity: "master" as const } },
                        { key: "form-create-linked", title: "Add linked record — form", form: { action: "create" as const, entity: "linked" as const } },
                        { key: "form-create-transaction", title: "Add transaction — form", form: { action: "create" as const, entity: "transaction" as const } },
                        { key: "form-create-activity", title: "Add activity entry — form", form: { action: "create" as const, entity: "activity" as const } },
                        { key: "form-edit-master", title: "Modify master record — form", form: { action: "edit" as const, entity: "master" as const } },
                        { key: "form-edit-linked", title: "Modify linked record — form", form: { action: "edit" as const, entity: "linked" as const } },
                        { key: "form-edit-transaction", title: "Modify transaction — form", form: { action: "edit" as const, entity: "transaction" as const } },
                        { key: "form-edit-activity", title: "Modify activity entry — form", form: { action: "edit" as const, entity: "activity" as const } },
                      ]
                    ).map((s) => (
                      <button
                        key={s.key}
                        type="button"
                        className="block w-full rounded-md px-3 py-2 text-left text-sm hover:bg-[var(--surface-alt)]"
                        onClick={() => {
                          actions.openScreen(win.id, { key: s.key, kind: "form", title: s.title, form: s.form });
                          setAddOpen(false);
                        }}
                      >
                        {s.title}
                      </button>
                    ))}
                    <span className="my-1 block border-t border-[var(--border)]" />
                    <span className="block px-3 pt-1 pb-0.5 font-mono text-[10px] tracking-wider text-[var(--dim)] uppercase">Panels as views</span>
                    {data.panels.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        className="block w-full rounded-md px-3 py-2 text-left text-sm hover:bg-[var(--surface-alt)]"
                        onClick={() => {
                          actions.openScreen(win.id, { key: `panel-${p.id}`, kind: "panel", panelId: p.id, title: p.title });
                          setAddOpen(false);
                        }}
                      >
                        {p.title}
                      </button>
                    ))}
                  </span>
                )}
              </span>
            </>
          )}
          <button type="button" aria-label={`Move ${win.title} earlier`} title="Move this window earlier" onClick={() => actions.moveWindow(win.id, -1)} className="rounded-lg border border-[var(--border)] p-1.5">
            <ArrowUp size={14} aria-hidden />
          </button>
          <button type="button" aria-label={`Move ${win.title} later`} title="Move this window later" onClick={() => actions.moveWindow(win.id, 1)} className="rounded-lg border border-[var(--border)] p-1.5">
            <ArrowDown size={14} aria-hidden />
          </button>
          {overlap && (
            <button type="button" aria-label={`Bring ${win.title} to front`} title="Bring this window to the front of the stack" onClick={() => actions.bringToFront(win.id)} className="rounded-lg border border-[var(--border)] px-2 py-1.5 text-xs font-medium">
              To front
            </button>
          )}
          <button type="button" aria-label={`Minimize ${win.title}`} title="Minimize to the taskbar at the bottom of the layout" onClick={() => actions.toggleMinimize(win.id)} className="rounded-lg border border-[var(--border)] p-1.5">
            <Minimize2 size={14} aria-hidden />
          </button>
          <button
            type="button"
            aria-label={maximized ? `Restore ${win.title}` : `Maximize ${win.title}`}
            title={maximized ? "Restore this window to its stacked size" : "Maximize this window to full screen"}
            onClick={() => actions.toggleMaximizeWindow(win.id)}
            className={`rounded-lg border border-[var(--border)] p-1.5 ${overlap && !maximized ? "bg-[var(--accent)] text-[var(--on-accent)]" : ""}`}
          >
            {maximized ? <Minimize size={14} aria-hidden /> : <Expand size={14} aria-hidden />}
            {overlap && <span className="sr-only">{maximized ? "Restore" : "Maximize to full screen"}</span>}
          </button>
          <button type="button" aria-label={`Close ${win.title}`} title="Close this window — reopen it in Settings → Windows" onClick={() => actions.closeWindow(win.id)} className="rounded-lg border border-[var(--border)] p-1.5">
            <X size={14} aria-hidden />
          </button>
        </span>
      </div>

      <div className={overlap && !maximized ? "min-h-0 flex-1 overflow-y-auto" : undefined}>
      {win.summary ? (
        <WindowSummary win={win} data={data} />
      ) : win.screens.length === 0 ? (
        <p className="px-4 py-6 text-sm text-[var(--dim)]">
          No views in this window yet. Use <span className="font-medium text-[var(--text)]">Add view</span> to open the Query view, the Data Tree, or
          any panel here — records you open from them appear as views in this window too. {overlap ? "This window is on the overlap desktop: drag its title bar to move it, click it to bring it to front, and maximize it from its title bar." : ""}
        </p>
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5 px-3 pt-2.5" role="tablist" aria-label={`Views in ${win.title}`}>
            {win.screens.map((s) => (
              <span
                key={s.key}
                className={`inline-flex items-center gap-1 rounded-full border py-1 pr-1 pl-3 text-sm ${active?.key === s.key ? "border-[var(--accent)] bg-[var(--surface-alt)] font-medium" : "border-[var(--border)]"}`}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={active?.key === s.key}
                  aria-label={`Switch to view ${s.title}`}
                  onClick={() => {
                    actions.updateWindow(win.id, (w) => ({ ...w, activeKey: s.key }));
                    if (win.arrangement !== "tabbed") document.getElementById(`view-${win.id}-${s.key}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
                  }}
                  className="max-w-44 truncate"
                >
                  {s.title}
                </button>
                <button type="button" aria-label={`Close view ${s.title}`} onClick={() => actions.closeScreen(win.id, s.key)} className="rounded-full p-1 hover:bg-[var(--surface)]">
                  <X size={12} aria-hidden />
                </button>
              </span>
            ))}
          </div>
          {win.arrangement === "tabbed" && active && active.key !== focusKey && <div className="p-3">{renderView(active, viewHeight)}</div>}
          {win.arrangement === "docked" && (
            <div className="grid gap-3 p-3 sm:grid-cols-2">
              {win.screens.filter((s) => s.key !== focusKey).map((s) => renderView(s, cellHeight))}
            </div>
          )}
          {win.arrangement === "stacked" && (
            <div className="space-y-3 p-3">{win.screens.filter((s) => s.key !== focusKey).map((s) => renderView(s, cellHeight))}</div>
          )}
        </>
      )}

      </div>
      {overlap && !maximized && (
        <div
          aria-hidden
          onPointerDown={startResize}
          className="absolute right-0 bottom-0 h-6 w-6 cursor-nwse-resize touch-none"
          style={{ background: "linear-gradient(135deg, transparent 50%, var(--border) 50%)" }}
          title="Drag to resize this window"
        />
      )}
      {focused && !win.summary && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-[var(--bg)] pt-safe" role="dialog" aria-modal="true" aria-label={`View ${focused.title} maximized`}>
          <div className="mx-auto max-w-[1200px] px-4 py-4 sm:px-6">{renderView(focused, "h-[calc(100dvh-9rem)]")}</div>
        </div>
      )}
    </section>
  );
}

// ------------------------------------------------------------- query window

// Chart data for the query results themselves: master results chart their
// linked-record counts, transaction results chart their amounts, and
// linked / activity results are grouped by the record they belong to.
function resultsChartData(entity: RecordKind, results: LookupHit[]): { label: string; value: number }[] {
  if (entity === "master") {
    return results.map((h) => ({ label: h.title.replace(/^Master:\s*/, ""), value: Number.parseInt(h.badge, 10) || 0 }));
  }
  if (entity === "transaction") {
    return results.map((h) => {
      const n = Number(String(h.badge).replace(/[^0-9.]/g, ""));
      return { label: h.title, value: Number.isFinite(n) && n > 0 ? n : 1 };
    });
  }
  const groups = new Map<string, number>();
  for (const h of results) {
    const key = h.subtitle || h.title;
    groups.set(key, (groups.get(key) ?? 0) + 1);
  }
  return [...groups.entries()].map(([label, value]) => ({ label, value }));
}

// Bar points for a related entity's chart, from the full API data.
function relatedBarPoints(data: Data, entity: EntityKind): { label: string; value: number }[] {
  if (entity === "transactions") {
    return data.transactions.map((t) => {
      const n = Number(String(t.amount).replace(/[^0-9.]/g, ""));
      return { label: t.label, value: Number.isFinite(n) && n > 0 ? n : 1 };
    });
  }
  if (entity === "activity") {
    const groups = new Map<string, number>();
    for (const a of data.activity) groups.set(a.timeLabel || "Untimed", (groups.get(a.timeLabel || "Untimed") ?? 0) + 1);
    return [...groups.entries()].map(([label, value]) => ({ label, value }));
  }
  if (entity === "linked") {
    return data.masterRecords.map((m) => ({ label: m.name.replace(/^Master:\s*/, ""), value: m.linked.length }));
  }
  return data.masterRecords.map((m) => ({
    label: m.name.replace(/^Master:\s*/, ""),
    value: m.linked.length + data.transactions.filter((t) => t.masterId === m.id).length,
  }));
}

function MiniBars({ points, caption }: { points: { label: string; value: number }[]; caption: string }) {
  const max = Math.max(...points.map((p) => p.value), 1);
  if (points.length === 0) return <p className="text-sm text-[var(--dim)]">No data to chart.</p>;
  return (
    <div>
      <div className="flex h-28 items-end gap-1.5" role="img" aria-label={`${caption}: ${points.map((p) => `${p.label} ${p.value}`).join(", ")}`}>
        {points.map((p, i) => (
          <div key={`${p.label}-${i}`} className="min-w-1 flex-1 rounded-t-md" style={{ height: `${Math.max(4, (p.value / max) * 100)}%`, background: "var(--accent)" }} title={`${p.label}: ${p.value}`} />
        ))}
      </div>
      <ul className="mt-2 space-y-0.5">
        {points.slice(0, 5).map((p, i) => (
          <li key={`${p.label}-${i}`} className="flex items-baseline gap-2 text-xs">
            <span className="min-w-0 flex-1 truncate">{p.label}</span>
            <span className="font-mono text-[11px] text-[var(--dim)]">{p.value}</span>
          </li>
        ))}
        {points.length > 5 && <li className="text-xs text-[var(--dim)]">+ {points.length - 5} more in the grid below</li>}
      </ul>
    </div>
  );
}

function MiniPie({ segments, caption }: { segments: { label: string; value: number }[]; caption: string }) {
  const total = segments.reduce((s, x) => s + x.value, 0) || 1;
  if (segments.length === 0) return <p className="text-sm text-[var(--dim)]">No related data to chart yet.</p>;
  return (
    <div>
      <div className="flex justify-center">
        <PieChart width={208} height={112}>
          <Pie data={segments} dataKey="value" nameKey="label" innerRadius={30} outerRadius={48} paddingAngle={2} strokeWidth={0} isAnimationActive={false}>
            {segments.map((s, i) => (
              <Cell key={s.label} fill={PIE_COLORS[i % PIE_COLORS.length]} />
            ))}
          </Pie>
          <Tooltip formatter={(value, name) => [`${value} (${Math.round((Number(value) / total) * 100)}%)`, name]} />
        </PieChart>
      </div>
      <ul className="mt-2 space-y-0.5">
        {segments.slice(0, 5).map((s, i) => (
          <li key={s.label} className="flex items-center gap-2 text-xs">
            <span aria-hidden className="h-2 w-2 shrink-0 rounded-sm" style={{ background: PIE_COLORS[i % PIE_COLORS.length] }} />
            <span className="min-w-0 flex-1 truncate">{s.label}</span>
            <span className="font-mono text-[11px] text-[var(--dim)]">{s.value}</span>
          </li>
        ))}
      </ul>
      <p className="sr-only">{caption}</p>
    </div>
  );
}

// A dedicated query window, separate from the key-based Lookup menu and
// from the Ask panel: pick an entity, run a query against it through the
// controller layer, and see the matching records in a grid — records open
// straight from the results.
function QueryWindow({
  data,
  onClose,
  onOpen,
  embedded = false,
  initialEntity,
  initialQuery,
  initialField,
}: {
  data: Data;
  onClose: () => void;
  onOpen: (kind: RecordKind, id: number) => void;
  // True when hosted as a view inside a workspace window instead of as a
  // modal: same view, same behavior, without the overlay chrome.
  embedded?: boolean;
  // A search to run on open — set when an Ask command opened this screen
  // through the declared form metadata (entity + query + field
  // parameters filled in; the view renders with the matches applied).
  initialEntity?: RecordKind;
  initialQuery?: string;
  initialField?: string;
}) {
  // The entities this window can query are the ones declared in the
  // contract (SERVICE_MODEL): every declared table — and every declared
  // form, through its entity — is queryable here and through the API
  // controller behind it. A table the host adds to its contract shows
  // up here with no change to the window.
  const ENTITY_LABEL: Record<RecordKind, string> = Object.fromEntries(SERVICE_MODEL.map((m) => [m.kind, m.label])) as Record<RecordKind, string>;
  const [entity, setEntity] = useState<RecordKind>(initialEntity ?? "master");
  const [queryText, setQueryText] = useState(initialQuery ?? "");
  const [field, setField] = useState(initialField ?? "");
  const [createdDays, setCreatedDays] = useState("");
  const [results, setResults] = useState(() =>
    initialField
      ? entityController.lookupField(data, initialEntity ?? "master", initialField, initialQuery ?? "")
      : entityController.lookup(data, initialEntity ?? "master", initialQuery ?? ""),
  );
  const [summary, setSummary] = useState(
    initialQuery
      ? `${ENTITY_LABEL[initialEntity ?? "master"]} matching “${initialQuery}”${initialField ? ` on the ${initialField} field` : ""}`
      : `All ${ENTITY_LABEL[initialEntity ?? "master"].toLowerCase()}`,
  );

  const run = (ent: RecordKind, text: string, fld: string = field, created: string = createdDays) => {
    let hits = created !== "" ? entityController.lookupCreated(data, ent, Number(created)) : fld ? entityController.lookupField(data, ent, fld, text) : entityController.lookup(data, ent, text);
    if (created !== "" && text.trim()) {
      const t = text.trim().toLowerCase();
      hits = hits.filter((h) => `${h.title} ${h.subtitle}`.toLowerCase().includes(t));
    }
    setResults(hits);
    setSummary(
      [
        text.trim() ? `${ENTITY_LABEL[ent]} matching “${text.trim()}”${fld ? ` on the ${fld} field` : ""}` : `All ${ENTITY_LABEL[ent].toLowerCase()}`,
        created !== "" ? createdPhrase(Number(created)) : null,
      ]
        .filter(Boolean)
        .join(" · "),
    );
  };

  // The window's own chart of the results, plus the related charts: the
  // pie for the related/linked data and a bar chart for the other related
  // entity, both computed from the API data through the same helpers the
  // dashboard panels use.
  const resultPoints = resultsChartData(entity, results);
  const relatedPieEntity: EntityKind = entity === "master" ? "linked" : "master";
  const relatedPie = apiPieSegments(data, relatedPieEntity);
  const relatedBarsEntity: EntityKind = entity === "transaction" ? "activity" : "transactions";
  const chartTitle = "mb-2 font-mono text-[11px] tracking-wider text-[var(--dim)] uppercase";

  return (
    <div
      className={embedded ? "flex h-full min-h-0 w-full flex-col" : "window-backdrop fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4"}
      role="dialog"
      aria-modal={embedded ? undefined : true}
      aria-label="Query window"
    >
      <div className={embedded ? "flex min-h-0 w-full flex-1 flex-col" : "window-panel flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-b-none sm:rounded-b-[0.875rem]"}>
        {!embedded && (
          <div className="window-titlebar flex items-center gap-2.5 px-4 py-3">
            <span aria-hidden className="flex shrink-0 items-center gap-1.5">
              <span className="h-3 w-3 rounded-full bg-[#e0655a]" />
              <span className="h-3 w-3 rounded-full bg-[#e8b64c]" />
              <span className="h-3 w-3 rounded-full bg-[#5cb85c]" />
            </span>
            <span className="min-w-0 flex-1">
              <h2 className="truncate font-display text-base leading-tight font-semibold">Query</h2>
              <span className="block truncate font-mono text-[11px] text-[var(--dim)]">window panel · runs through the controller layer · results open as records</span>
            </span>
            <button type="button" aria-label="Close Query window" onClick={onClose} className="shrink-0 rounded-lg border border-[var(--window-border)] bg-[var(--window-bg)] p-2">
              <X size={16} aria-hidden />
            </button>
          </div>
        )}
        <div className={embedded ? "flex min-h-0 w-full flex-1 flex-col p-4" : "flex min-h-0 flex-1 flex-col overflow-y-auto p-4 pb-safe sm:p-5"}>
        {embedded && (
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="font-display text-lg font-semibold">Query</h2>
              <p className="font-mono text-[11px] text-[var(--dim)]">runs through the controller layer · results open as records</p>
            </div>
            <button type="button" aria-label="Close Query window" onClick={onClose} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2">
              <X size={16} aria-hidden />
            </button>
          </div>
        )}

        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Entity to query">
          {SERVICE_MODEL.map((m) => (
            <button
              key={m.kind}
              type="button"
              aria-pressed={entity === m.kind}
              onClick={() => {
                setEntity(m.kind);
                setField("");
                run(m.kind, queryText, "");
              }}
              className={`rounded-full px-3 py-1.5 text-sm ${entity === m.kind ? "bg-[var(--accent)] font-medium text-[var(--on-accent)]" : "border border-[var(--border)] bg-[var(--surface)]"}`}
            >
              {m.label}
            </button>
          ))}
        </div>

        <form
          className="mt-3 flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(entity, queryText);
          }}
        >
          <label htmlFor="query-text" className="sr-only">
            Query text
          </label>
          <input
            id="query-text"
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            placeholder={`Query ${ENTITY_LABEL[entity].toLowerCase()} by name, detail, or #key — blank returns all`}
            className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm"
          />
          <button type="submit" className="shrink-0 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--on-accent)]">
            Run query
          </button>
        </form>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <label htmlFor="query-created" className="font-mono text-[11px] tracking-wider text-[var(--dim)] uppercase">
            Created
          </label>
          <select
            id="query-created"
            value={createdDays}
            onChange={(e) => {
              setCreatedDays(e.target.value);
              run(entity, queryText, field, e.target.value);
            }}
            className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-sm"
          >
            <option value="">Any time</option>
            <option value="0">Today</option>
            <option value="1">Yesterday</option>
            <option value="2">2 days ago</option>
            <option value="3">3 days ago</option>
            <option value="5">5 days ago</option>
            <option value="7">7 days ago</option>
            <option value="30">30 days ago</option>
          </select>
          <span className="text-xs text-[var(--dim)]">The declared createdAt condition — the same one Ask fills in for “created five days ago”.</span>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <p className="font-mono text-[11px] tracking-wider text-[var(--dim)] uppercase" role="status">
            {summary} · {results.length} result{results.length === 1 ? "" : "s"}
          </p>
          <button
            type="button"
            aria-label="Export query results as CSV"
            onClick={() => {
              const rows: (string | number)[][] = [["Entity", "Key", "Title", "Detail", "Badge"]];
              for (const h of results) rows.push([entity, h.id, h.title, h.subtitle, h.badge]);
              downloadFile(`${entity}-query-export.csv`, rows.map((r) => r.map(csvCell).join(",")).join("\n"), "text/csv");
            }}
            className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-medium"
          >
            <Download size={13} aria-hidden /> Export results (CSV)
          </button>
        </div>

        <div className="mt-3 grid shrink-0 gap-3 md:grid-cols-3">
          <section aria-label="Chart of the query results" className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
            <h3 className={chartTitle}>Results chart · {ENTITY_LABEL[entity]}</h3>
            <MiniBars points={resultPoints} caption={`Chart of the ${ENTITY_LABEL[entity].toLowerCase()} results`} />
          </section>
          <section aria-label="Related chart: linked data" className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
            <h3 className={chartTitle}>Related · {relatedPieEntity === "linked" ? "linked records per master" : "master breakdown"}</h3>
            <MiniPie segments={relatedPie} caption="Pie chart of the related data" />
          </section>
          <section aria-label="Related chart: the other related entity" className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
            <h3 className={chartTitle}>Related · {relatedBarsEntity === "transactions" ? "transactions" : "activity by time"}</h3>
            <MiniBars points={relatedBarPoints(data, relatedBarsEntity)} caption={`Related ${relatedBarsEntity} chart`} />
          </section>
        </div>

        <div className="mt-3 min-h-0 flex-1 overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--surface)]">
          <div className="grid grid-cols-[3.25rem_1fr_auto] gap-2 border-b border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2 font-mono text-[11px] tracking-wider text-[var(--dim)] uppercase" aria-hidden>
            <span>Key</span>
            <span>Record</span>
            <span>Info</span>
          </div>
          {results.map((hit) => (
            <button
              key={`${hit.kind}-${hit.id}`}
              type="button"
              onClick={() => onOpen(hit.kind, hit.id)}
              aria-label={`Open ${hit.title}`}
              className="grid w-full grid-cols-[3.25rem_1fr_auto] items-baseline gap-2 border-b border-[var(--border)] px-3 py-2.5 text-left last:border-b-0 hover:bg-[var(--surface-alt)]"
            >
              <span className="font-mono text-xs text-[var(--dim)]">#{hit.id}</span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">{hit.title}</span>
                {hit.subtitle && <span className="block truncate font-mono text-[11px] text-[var(--dim)]">{hit.subtitle}</span>}
              </span>
              <span className="font-mono text-[11px] text-[var(--accent)]">{hit.badge || "open →"}</span>
            </button>
          ))}
          {results.length === 0 && (
            <p className="px-4 py-8 text-center text-sm text-[var(--dim)]">
              No {ENTITY_LABEL[entity].toLowerCase()} match that query. Try different words, or clear the text and Run again to see them all.
            </p>
          )}
        </div>
        <p className="mt-2 text-xs text-[var(--dim)]">Results are from when the query ran — change the entity or text and Run again to refresh.</p>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- ask panel

interface AskMessage {
  role: "user" | "assistant";
  text: string;
}

const ASK_INTRO =
  "Ask me about this dashboard's data — master records and their linked (related) records, transactions, activity, panels, templates, groups, and workspace windows. I work through the agentic interface: the same MVC controller methods the UI uses, exposed for agent use (Index, Lookup, Details, Create, Edit, Delete per entity, plus the Dashboard methods) — say “methods” to see the full catalog. Ask: “how many …”, “find …”, “transactions for …”, “groups”, or just name a record. Tell me to act: “add master record …”, “add transaction …”, “add activity …”, “add linked … to …”, “open …”, “open … in a window”, “open query in a window”, “rename … to …”, “set status of … to …”, “set amount of … to …”, “delete transaction …”, “export all data”, “load template …”, “unload template”, “close / reopen / maximize panel …”, “open / close the data tree”, “set entity click to form / layout”, “create group …”, “assign … to group …”, “filter …”, “clear filter”, and searches like “open the master list of … and search on the business name” — I run those through the screen's declared form metadata, calling its Lookup action with the parameters filled in. I can also fill a form by dictation: “start new master form”, then “set … to …”, “type … in the next text box”, “make … selected”, and “save” posts it as one structured submit. And I can direct the layout itself: “scroll to the top / end”, “select the … field”. For reporting, name a table — “query transactions”, “export transactions”, “show transactions as a table” — and I'll open the Query window on it, draw its results as a table, or generate its Excel export; you don't have to spell things exactly, I tidy up the phrasing as I go. I can also spawn a whole layout in one command: “open the layout related to … and related data”. I work only through the declared contract — the listed entities, forms, and actions. Sound: tap Mic in the prompt to dictate instead of typing, and tap the speaker in my header to hear each reply read aloud as it arrives. I also stay available while a form is open: open a record's edit form or a form screen, then dictate or type here — “set <field> to <value>” fills that open form's controls, and “save the form” saves them through the form's own submit.";

function answerQuestion(raw: string, data: Data): string {
  const q = raw.toLowerCase();
  const linkedTotal = data.masterRecords.reduce((s, m) => s + m.linked.length, 0);
  const findMaster = (text: string) =>
    data.masterRecords.find((m) => text.includes(m.name.toLowerCase().replace(/^master:\s*/, "")) || text.includes(m.name.toLowerCase()));

  if (/how many/.test(q)) {
    if (q.includes("linked")) return `There are ${linkedTotal} linked records across the ${data.masterRecords.length} master records.`;
    if (q.includes("master")) return `There are ${data.masterRecords.length} master records.`;
    if (q.includes("transaction")) return `There are ${data.transactions.length} transactions.`;
    if (q.includes("activit")) return `There are ${data.activity.length} activity entries.`;
    if (q.includes("panel")) return `The layout has ${data.panels.length} panels, ${data.panels.filter((pn) => pn.visible).length} of them open.`;
    if (q.includes("template")) return `There are ${data.builtinTemplates.length} built-in templates and ${data.customTemplates.length} saved templates of your own.`;
  }

  const master = findMaster(q);
  if (master && (q.includes("linked") || q.includes("related") || q.includes("detail") || q.includes("about") || q.includes("show") || q.includes("what"))) {
    const txns = data.transactions.filter((t) => t.masterId === master.id);
    const lines = [
      `${master.name}${master.meta ? ` — ${master.meta}` : ""}.`,
      master.linked.length > 0
        ? `Linked (related) records (${master.linked.length}): ${master.linked.map((l) => l.label).join(", ")}.`
        : "It has no linked records yet.",
    ];
    if (txns.length > 0) lines.push(`Transactions under it (${txns.length}): ${txns.map((t) => `${t.label} (${t.amount})`).join("; ")}.`);
    if (master.detail) lines.push(master.detail);
    return lines.join("\n");
  }

  if (q.includes("master") || q.includes("linked") || q.includes("related")) {
    if (data.masterRecords.length === 0) return "There are no master records yet.";
    return (
      `Master records with their linked (related) data:\n` +
      data.masterRecords.map((m) => `• ${m.name} — ${m.linked.length} linked: ${m.linked.map((l) => l.label).join(", ") || "none"}`).join("\n")
    );
  }

  if (q.includes("transaction")) {
    if (data.transactions.length === 0) return "There are no transactions yet.";
    const total = data.transactions.reduce((s, t) => s + (Number(String(t.amount).replace(/[^0-9.]/g, "")) || 0), 0);
    return (
      `Transactions (${data.transactions.length}), amounts totalling ${total.toFixed(2)}:\n` +
      data.transactions.map((t) => `• ${t.dateLabel ? `${t.dateLabel} — ` : ""}${t.label} · ${t.amount}${t.status ? ` · ${t.status}` : ""}`).join("\n")
    );
  }

  if (q.includes("activit") || q.includes("recent") || q.includes("latest")) {
    if (data.activity.length === 0) return "There is no activity yet.";
    return `Activity log:\n` + data.activity.map((a) => `• ${a.timeLabel ? `${a.timeLabel} — ` : ""}${a.text}`).join("\n");
  }

  if (q.includes("template")) {
    const names = [...data.builtinTemplates.map((t) => t.name), ...data.customTemplates.map((t) => t.name)];
    return data.activeTemplateKey === "none"
      ? `No template is loaded — the dashboard is on its default layout. Available templates: ${names.join(", ")}. Say “load template <name>” to load one.`
      : `The active template is “${data.activeTemplateName}”. Available templates: ${names.join(", ")}. Say “load template <name>” to switch, or “unload template” to go back to the default layout.`;
  }

  if (q.includes("panel")) {
    return (
      `Panels in this layout:\n` +
      data.panels.map((pn) => `• ${pn.title} (${TYPE_LABEL[pn.type]}) — ${pn.visible ? "open" : "closed"}`).join("\n") +
      `\nSay “close panel <name>”, “reopen panel <name>”, or “maximize panel <name>” and I'll do it.`
    );
  }

  // Keyword search across every record.
  const words = q.split(/[^a-z0-9]+/).filter((w) => w.length > 2);
  const hits: string[] = [];
  for (const m of data.masterRecords) {
    if (words.some((w) => m.name.toLowerCase().includes(w) || m.meta.toLowerCase().includes(w)))
      hits.push(`${m.name} (master record) — linked: ${m.linked.map((l) => l.label).join(", ") || "none"}`);
    for (const l of m.linked) if (words.some((w) => l.label.toLowerCase().includes(w))) hits.push(`${l.label} (linked record under ${m.name})`);
  }
  for (const t of data.transactions) if (words.some((w) => t.label.toLowerCase().includes(w))) hits.push(`${t.label} (transaction) · ${t.amount} · ${t.status}`);
  for (const a of data.activity) if (words.some((w) => a.text.toLowerCase().includes(w))) hits.push(`${a.text} (activity)`);
  if (hits.length > 0) return `Here's what matches in the API data:\n` + hits.map((h) => `• ${h}`).join("\n");

  return "I couldn't find that in the dashboard's data. Try asking about master records and their linked records, transactions, activity, panels, or templates — or tell me to add, open, load, unload, close, reopen, or maximize something.";
}

// ------------------------------------------------------- open-form bridge
// Ask and form-save work together: a form that is open in the layout
// (the record page's edit form, or a declared form screen hosted in a
// workspace window) registers a handle here while it is mounted. The
// Ask panel floats above every sheet and window, stays usable while
// the form is open, and — through the handle — can read the form's
// controls, fill them, and save them by calling the form's OWN submit
// path, so the form's validation, posting, and refresh behave exactly
// as if the user had pressed Save in the form itself. The most
// recently registered still-mounted form is the current one.

interface OpenFormFieldInfo {
  name: string;
  label: string;
  type?: string;
}

interface OpenFormHandle {
  id: string;
  title: string;
  getFields: () => OpenFormFieldInfo[];
  getValues: () => Record<string, string>;
  setValue: (name: string, value: string) => void;
  save: () => Promise<string>;
}

const openFormHandles = new Map<string, OpenFormHandle>();
const openFormListeners = new Set<() => void>();

function notifyOpenFormsChanged() {
  openFormListeners.forEach((l) => l());
}

function registerOpenForm(handle: OpenFormHandle): () => void {
  openFormHandles.set(handle.id, handle);
  notifyOpenFormsChanged();
  return () => {
    if (openFormHandles.get(handle.id) === handle) openFormHandles.delete(handle.id);
    notifyOpenFormsChanged();
  };
}

function currentOpenForm(): OpenFormHandle | null {
  let last: OpenFormHandle | null = null;
  for (const h of openFormHandles.values()) last = h;
  return last;
}

// Re-render the Ask panel whenever a form opens or closes, so its
// "form open" strip and its form commands track the live layout.
function useOpenFormChanges(): void {
  const [, setTick] = useState(0);
  useEffect(() => {
    const listener = () => setTick((t) => t + 1);
    openFormListeners.add(listener);
    return () => {
      openFormListeners.delete(listener);
    };
  }, []);
}

// ------------------------------------------------------ speech (Ask sound)
// Voice in for the Ask prompt: the browser's speech recognition
// (SpeechRecognition / webkitSpeechRecognition), typed minimally so
// the panel can feature-detect it and degrade to typing where the
// browser has none. Voice out is the speech synthesizer (below).

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: { transcript: string };
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtorLike = new () => SpeechRecognitionLike;

function speechRecognitionCtor(): SpeechRecognitionCtorLike | null {
  const w = window as unknown as { SpeechRecognition?: SpeechRecognitionCtorLike; webkitSpeechRecognition?: SpeechRecognitionCtorLike };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

interface AskPanelProps {
  data: Data;
  agent: AskAgentActions;
  onClose: () => void;
  onOpenRecord: (kind: RecordKind, id: number) => void;
  onLoadBuiltin: (key: string) => void;
  onLoadCustom: (id: number) => void;
  onUnload: () => void;
  onTogglePanel: (id: string, visible: boolean) => void;
  onMaximizePanel: (id: string) => void;
}

function AskPanel(props: AskPanelProps) {
  const { data } = props;
  const queryClient = useQueryClient();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["dashboard"] });
  const [messages, setMessages] = useState<AskMessage[]>([{ role: "assistant", text: ASK_INTRO }]);
  const [input, setInput] = useState("");
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [maximized, setMaximized] = useState(false);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [size, setSize] = useState({ w: 400, h: 520 });
  const panelRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Sound on the Ask prompt. Voice in: microphone dictation through
  // the browser's speech recognition — the words land in the prompt
  // box (interim words included) and Send works exactly as for typed
  // text. Voice out: the speaker toggle in the header speaks each new
  // reply as it arrives (the per-answer Speak button stays, too).
  const [listening, setListening] = useState(false);
  const [voiceNote, setVoiceNote] = useState("");
  const [autoSpeak, setAutoSpeak] = useState(false);
  const autoSpeakRef = useRef(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const dictationBaseRef = useRef("");
  useEffect(() => () => recognitionRef.current?.abort(), []);

  const speakAnswer = (text: string) => {
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(new SpeechSynthesisUtterance(text));
    }
  };
  const toggleAutoSpeak = () => {
    const next = !autoSpeak;
    setAutoSpeak(next);
    autoSpeakRef.current = next;
    if (!next && "speechSynthesis" in window) window.speechSynthesis.cancel();
    if (next) setVoiceNote("Spoken replies are on — each answer is read aloud as it arrives. Tap the speaker in the header again to turn it off.");
  };
  const toggleDictation = () => {
    if (listening) {
      recognitionRef.current?.stop();
      return;
    }
    const Ctor = speechRecognitionCtor();
    if (!Ctor) {
      setVoiceNote("Voice input isn't available in this browser — it has no speech recognition. Typing still works, and replies can still be read aloud.");
      return;
    }
    setVoiceNote("");
    const rec = new Ctor();
    recognitionRef.current = rec;
    dictationBaseRef.current = input.trim() ? `${input.trim()} ` : "";
    rec.lang = navigator.language || "en-US";
    rec.interimResults = true;
    rec.continuous = false;
    rec.onresult = (e) => {
      let finals = "";
      let interim = "";
      for (let i = 0; i < e.results.length; i++) {
        const r = e.results[i];
        const t = r?.[0]?.transcript ?? "";
        if (r?.isFinal) finals += t;
        else interim += t;
      }
      setInput(dictationBaseRef.current + finals + interim);
    };
    rec.onend = () => setListening(false);
    rec.onerror = (e) => {
      setListening(false);
      if (e.error === "not-allowed" || e.error === "service-not-allowed")
        setVoiceNote("The microphone was blocked — allow microphone access for this page, or type your question instead.");
      else if (e.error === "no-speech") setVoiceNote("I didn't hear anything that time — tap Mic and speak again.");
      else if (e.error !== "aborted") setVoiceNote(`Voice input stopped (${e.error}) — typing still works.`);
    };
    try {
      rec.start();
      setListening(true);
    } catch {
      setVoiceNote("Voice input couldn't start just now — typing still works.");
    }
  };

  // The form currently open in the layout, if any (see the open-form
  // bridge): Ask works alongside it and can save its controls.
  useOpenFormChanges();
  const openForm = currentOpenForm();

  const addMaster = useMutation({ mutationFn: async (name: string) => await entityController.add("master", { name }), onSettled: invalidate });
  const addLinked = useMutation({
    mutationFn: async (args: { masterId: number; label: string }) => await entityController.add("linked", { masterId: args.masterId, label: args.label }),
    onSettled: invalidate,
  });
  const addTxn = useMutation({ mutationFn: async (label: string) => await entityController.add("transaction", { label }), onSettled: invalidate });
  const addAct = useMutation({ mutationFn: async (text: string) => await entityController.add("activity", { text }), onSettled: invalidate });
  const removeRecord = useMutation({
    mutationFn: async (args: { kind: RecordKind; id: number }) => await entityController.remove(args.kind, args.id),
    onSettled: invalidate,
  });
  const updMaster = useMutation({
    mutationFn: async (args: { id: number; name: string; meta: string; detail: string }) =>
      await entityController.modify("master", args.id, { name: args.name, meta: args.meta, detail: args.detail }),
    onSettled: invalidate,
  });
  const updLinked = useMutation({
    mutationFn: async (args: { id: number; label: string; detail: string }) => await entityController.modify("linked", args.id, { label: args.label, detail: args.detail }),
    onSettled: invalidate,
  });
  const updTxn = useMutation({
    mutationFn: async (args: { id: number; label: string; dateLabel: string; amount: string; status: string; detail: string }) =>
      await entityController.modify("transaction", args.id, { label: args.label, dateLabel: args.dateLabel, amount: args.amount, status: args.status, detail: args.detail }),
    onSettled: invalidate,
  });
  const updAct = useMutation({
    mutationFn: async (args: { id: number; text: string; timeLabel: string; detail: string }) =>
      await entityController.modify("activity", args.id, { text: args.text, timeLabel: args.timeLabel, detail: args.detail }),
    onSettled: invalidate,
  });

  // Form dictation: a Create form filled field by field against its
  // declared metadata (SCREEN_FORMS). Values stage in the draft — shown
  // live in the form card above the prompt — and post as ONE structured
  // submit to the form's Create action when the user says "save". The
  // agent never types into a box; there is no endpoint for that.
  interface FormDraft {
    kind: RecordKind;
    screen: string;
    values: Record<string, string>;
    cursor: number;
  }
  const [draft, setDraft] = useState<FormDraft | null>(null);
  const draftRef = useRef<FormDraft | null>(null);
  const setDraftBoth = (d: FormDraft | null) => {
    draftRef.current = d;
    setDraft(d);
  };
  const submitDraft = useMutation({
    mutationFn: async (d: FormDraft) => {
      const v = d.values;
      // Extended-profile fields declared on the form travel with the
      // record's detail — the same rule the form's own save follows.
      const formFields = SCREEN_FORMS.find((f) => f.screen === d.screen)?.fields ?? [];
      const folded = foldExtrasIntoDetail(d.kind, { ...v }, formFields);
      if (d.kind === "linked") {
        const masterName = (v.master ?? "").trim();
        const master = data.masterRecords.find((x) => x.name.toLowerCase().includes(masterName.toLowerCase()));
        if (!master) throw new Error(`no master record matches “${masterName || "(blank)"}” — set the Master record field first`);
        return await entityController.add("linked", { masterId: master.id, label: folded.label ?? "", detail: folded.detail ?? "" });
      }
      return await entityController.add(d.kind, { ...folded });
    },
    onSettled: invalidate,
  });
  const createFormFor = (kind: RecordKind): ScreenForm | undefined =>
    SCREEN_FORMS.find(
      (f) => f.screen === { master: "CreateMasterForm", linked: "CreateLinkedForm", transaction: "CreateTransactionForm", activity: "CreateActivityForm" }[kind],
    );
  const draftForm = draft ? SCREEN_FORMS.find((f) => f.screen === draft.screen) : undefined;
  // The draft form updates in place as changes are applied: each value
  // appears in its field, and focus moves to the next field — no refresh,
  // no loss of the values already entered, and nothing posts until save.
  const draftInputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const [focusNonce, setFocusNonce] = useState(0);
  useEffect(() => {
    if (draft) draftInputRefs.current[draft.cursor]?.focus({ preventScroll: true });
  }, [draft, focusNonce]);
  const saveDraft = async (): Promise<string> => {
    const d = draftRef.current;
    if (!d) return "No form is in progress — say “start new master form” to begin one.";
    const form = SCREEN_FORMS.find((f) => f.screen === d.screen);
    try {
      await submitDraft.mutateAsync(d);
      const filled = (form?.fields ?? [])
        .filter((f) => d.values[f.name])
        .map((f) => `${f.label}: ${d.values[f.name]}`)
        .join(" · ");
      setDraftBoth(null);
      return `Saved — posted the ${d.kind} form as one structured submit to ${form?.action ?? "Create"} (${form?.route ?? ""})${filled ? ` with ${filled}` : ""}. The new record is in the layout and related views refreshed.`;
    } catch (e) {
      return `Couldn't save the form: ${e instanceof Error ? e.message : "unknown error"} — the draft is still open; fix the field and say “save” again.`;
    }
  };

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [messages]);

  const findPanel = (text: string) => data.panels.find((pn) => text.includes(pn.title.toLowerCase()));

  async function runCommand(raw: string): Promise<string> {
    const q = raw.trim();
    const lower = q.toLowerCase();

    // ---- Form dictation & layout direction (agentic interface) ----
    {
      let dm =
        q.match(/^(?:start|begin|open)(?:\s+a)?\s+new\s+(master|linked|transaction|activity)(?:\s+record|\s+entry)?\s+form/i) ??
        q.match(/^new\s+(master|linked|transaction|activity)\s+form/i) ??
        q.match(/^(?:start|begin)(?:\s+a)?\s+new\s+form/i);
      if (dm) {
        const kind = (dm[1]?.toLowerCase() ?? "master") as RecordKind;
        const form = createFormFor(kind);
        if (form) {
          setDraftBoth({ kind, screen: form.screen, values: {}, cursor: 0 });
          return `Started a new ${kind} form (${form.screen} → ${form.action}: ${form.route}). Dictate field by field — “set <field> to <value>”, “type <value> in the next text box”, “make <option> selected” — and watch each value appear in the form card above the prompt, with focus moving to the next field and the values already entered kept. Nothing posts until you say “save”; then it goes as one structured submit. Say “discard the form” to throw it away.\nFields: ${form.fields.map((f) => f.label).join(" · ")}`;
        }
      }
      const d = draftRef.current;
      const form = d ? SCREEN_FORMS.find((f) => f.screen === d.screen) : undefined;
      if (d && form) {
        const progress = (vals: Record<string, string>) => {
          const filled = form.fields.filter((f) => vals[f.name]).length;
          const next = form.fields.find((f) => !vals[f.name]);
          return `${filled} of ${form.fields.length} fields filled${next ? `; next: ${next.label}` : " — say “save” when ready"}.`;
        };
        const applyField = (idx: number, value: string): string => {
          const f = form.fields[idx]!;
          const values = { ...d.values, [f.name]: value };
          const nextIdx = form.fields.findIndex((x, i) => i > idx && !values[x.name]);
          setDraftBoth({ ...d, values, cursor: nextIdx === -1 ? Math.min(idx + 1, form.fields.length - 1) : nextIdx });
          setFocusNonce((n) => n + 1);
          return `Set ${f.label} = “${value}” — it appears in the form above and focus moved to the next field; the other values are untouched, and nothing has posted. ${progress(values)}`;
        };
        if (/^save( the form| it| now| form)?[.!]?$/i.test(q)) return await saveDraft();
        if (/^(discard|cancel)( the)? form[.!]?$/i.test(q) || /^discard[.!]?$/i.test(q)) {
          setDraftBoth(null);
          return "Discarded the form draft — nothing was submitted.";
        }
        if (/^(show|review)( the)? form[.!]?$/i.test(q)) {
          return `The ${d.kind} form so far:\n${form.fields.map((f) => `• ${f.label}: ${d.values[f.name] ? `“${d.values[f.name]}”` : "(empty)"}`).join("\n")}\n${progress(d.values)}`;
        }
        dm = q.match(/^make (.+?) selected[.!]?$/i);
        if (dm?.[1]) {
          const idx = form.fields.findIndex((f) => f.type === "select");
          if (idx === -1) return `This form has no option field to select — its fields are: ${form.fields.map((f) => f.label).join(", ")}.`;
          return applyField(idx, dm[1].trim());
        }
        dm = q.match(/^type (.+?) in(?:to)? (?:the )?next(?: text)? ?box[.!]?$/i);
        if (dm?.[1]) {
          let idx = form.fields.findIndex((f, i) => i >= d.cursor && !d.values[f.name]);
          if (idx === -1) idx = form.fields.findIndex((f) => !d.values[f.name]);
          if (idx === -1) return "Every field is filled — say “save” to submit it, or “show form” to review.";
          return applyField(idx, dm[1].trim());
        }
        if (/^next( field| text ?box)?[.!]?$/i.test(q)) {
          let target = form.fields.findIndex((f, i) => i > d.cursor && !d.values[f.name]);
          if (target === -1) target = form.fields.findIndex((f) => !d.values[f.name]);
          if (target === -1) return "Every field is filled — say “save” to submit it.";
          setDraftBoth({ ...d, cursor: target });
          setFocusNonce((n) => n + 1);
          return `Next field: ${form.fields[target]!.label}. Dictate its value, or say “type <value> in the next text box”.`;
        }
        dm = q.match(/^set (?:the )?(.+?) to (.+)$/i);
        if (dm?.[1] && dm[2]) {
          const spoken = dm[1].toLowerCase().replace(/\s*(field|text ?box|box)$/, "").trim();
          const idx = form.fields.findIndex(
            (f) => f.name.toLowerCase() === spoken || f.label.toLowerCase().replace(/\s*\(.*\)$/, "") === spoken || f.label.toLowerCase().includes(spoken),
          );
          if (idx === -1) return `There's no “${dm[1].trim()}” field on this form. Fields: ${form.fields.map((x) => x.label).join(", ")}.`;
          return applyField(idx, dm[2].trim());
        }
        dm = q.match(/^add (.+?) (?:into|in) (?:the )?(.+)$/i);
        if (dm?.[1] && dm[2]) {
          const spoken = dm[2].toLowerCase().replace(/\s*(field|text ?box|box)$/, "").trim();
          const idx =
            spoken === "this" || spoken === "next"
              ? d.cursor
              : form.fields.findIndex(
                  (f) => f.name.toLowerCase() === spoken || f.label.toLowerCase().replace(/\s*\(.*\)$/, "") === spoken || f.label.toLowerCase().includes(spoken),
                );
          if (idx === -1 || !form.fields[idx]) return `I couldn't match that to a field on this form. Fields: ${form.fields.map((x) => x.label).join(", ")}.`;
          return applyField(idx, dm[1].trim());
        }
        return `You're filling a ${d.kind} form — dictate the next field (“set <field> to <value>”, “type <value> in the next text box”), or say “show form”, “save”, or “discard the form”.`;
      }
      // Layout direction: scroll the hosted view's page, or select
      // (focus) a field identified through the declared form metadata.
      if (/^scroll to (?:the )?(top|start)(?: of (?:the )?page)?[.!]?$/i.test(q)) {
        props.agent.scrollPage("top");
        return "Done — scrolled the layout to the top of the page.";
      }
      if (/^scroll to (?:the )?(end|bottom)(?: of (?:the )?page)?[.!]?$/i.test(q)) {
        props.agent.scrollPage("end");
        return "Done — scrolled the layout to the end of the page.";
      }
      dm = q.match(/^(?:select|focus|go to) (?:the )?(.+?)(?: field| text ?box)?[.!]?$/i);
      if (dm?.[1]) {
        const ok = props.agent.focusField(dm[1].trim());
        return ok
          ? `Done — selected the ${dm[1].trim()} field in the hosted view (identified through the declared form metadata).`
          : `I couldn't find a visible “${dm[1].trim()}” field in the current view — open the record or form that has it first, then ask again.`;
      }
    }

    // ---- The open form: Ask runs alongside a form that is open in
    // the layout (the record page's edit form, or a declared form
    // screen in a workspace window) and can fill and save ITS controls
    // through the form's registered bridge — the form's own submit
    // does the posting, so its validation and refresh behave exactly
    // as if the user had pressed Save in the form. Field commands
    // that don't match one of the open form's fields fall through to
    // the commands below (set status of …, set entity click …, …).
    {
      const of = currentOpenForm();
      if (of) {
        const ofields = of.getFields();
        const describeOpenForm = () =>
          `The open form is “${of.title}” — I'm working alongside it, and its controls save through the form's own submit:\n` +
          ofields.map((f) => `• ${f.label}: ${of.getValues()[f.name] ? `“${of.getValues()[f.name]}”` : "(empty)"}`).join("\n") +
          `\nSay “set <field> to <value>” to fill one of its controls, or “save the form” and I'll save it from here.`;
        const applyToOpenForm = (idx: number, value: string): string => {
          const f = ofields[idx]!;
          of.setValue(f.name, value);
          const merged = { ...of.getValues(), [f.name]: value };
          const filled = ofields.filter((x) => (merged[x.name] ?? "") !== "").length;
          return `Set ${f.label} = “${value}” in the open form (${of.title}) — the control itself shows it now. ${filled} of ${ofields.length} fields filled; nothing is saved until you say “save the form”.`;
        };
        if (/^save( the)?( open)? form[.!]?$/i.test(q) || /^save it[.!]?$/i.test(q)) {
          try {
            const msg = await of.save();
            return `Saved the open form from Ask — ${msg}`;
          } catch (e) {
            return `Couldn't save the open form: ${e instanceof Error ? e.message : "unknown error"} — the form is still open with its values; fix the field and say “save the form” again.`;
          }
        }
        if (/^(what form is open|show (the )?(open )?form|review (the )?(open )?form|open form)[.!]?$/i.test(q)) return describeOpenForm();
        let fm = q.match(/^make (.+?) selected[.!]?$/i);
        if (fm?.[1]) {
          const idx = ofields.findIndex((f) => f.type === "select" || f.type === "radio");
          if (idx !== -1) return applyToOpenForm(idx, fm[1].trim());
        }
        fm = q.match(/^type (.+?) in(?:to)? (?:the )?next(?: text)? ?box[.!]?$/i);
        if (fm?.[1]) {
          const idx = ofields.findIndex((f) => !(of.getValues()[f.name] ?? ""));
          if (idx === -1) return `Every field on the open form (${of.title}) is filled — say “save the form” to save it, or “show the form” to review it.`;
          return applyToOpenForm(idx, fm[1].trim());
        }
        fm = q.match(/^set (?:the )?(.+?) to (.+)$/i);
        if (fm?.[1] && fm[2]) {
          const spoken = fm[1].toLowerCase().replace(/\s*(field|text ?box|box)$/, "").trim();
          const idx = ofields.findIndex(
            (f) => f.name.toLowerCase() === spoken || f.label.toLowerCase().replace(/\s*\(.*\)$/, "") === spoken || f.label.toLowerCase().includes(spoken),
          );
          if (idx !== -1) return applyToOpenForm(idx, fm[2].trim());
        }
      }
    }

    let m = q.match(/^add\s+(?:a\s+)?master(?:\s+record)?[:\s]+(.+)$/i);
    if (m?.[1]) {
      try {
        await addMaster.mutateAsync(m[1].trim());
        return `Done — added master record “${m[1].trim()}” through the controller layer. It now appears in the master panel and the data tree.`;
      } catch (e) {
        return `Couldn't add that master record: ${e instanceof Error ? e.message : "unknown error"}`;
      }
    }
    m = q.match(/^add\s+linked\s+(.+?)\s+to\s+(.+)$/i);
    const linkedLabel = m?.[1]?.trim();
    const linkedMasterName = m?.[2]?.trim();
    if (linkedLabel && linkedMasterName) {
      const master = data.masterRecords.find((x) => x.name.toLowerCase().includes(linkedMasterName.toLowerCase().replace(/^master:\s*/, "")));
      if (!master) return `I couldn't find a master record matching “${linkedMasterName}”. Master records are: ${data.masterRecords.map((x) => x.name).join(", ") || "none yet"}.`;
      try {
        await addLinked.mutateAsync({ masterId: master.id, label: linkedLabel });
        return `Done — added linked record “${linkedLabel}” under ${master.name}.`;
      } catch (e) {
        return `Couldn't add that linked record: ${e instanceof Error ? e.message : "unknown error"}`;
      }
    }
    m = q.match(/^add\s+(?:a\s+)?transaction[:\s]+(.+)$/i);
    if (m?.[1]) {
      try {
        await addTxn.mutateAsync(m[1].trim());
        return `Done — added transaction “${m[1].trim()}” through the controller layer.`;
      } catch (e) {
        return `Couldn't add that transaction: ${e instanceof Error ? e.message : "unknown error"}`;
      }
    }
    m = q.match(/^add\s+(?:an\s+)?activity(?:\s+entry)?[:\s]+(.+)$/i);
    if (m?.[1]) {
      try {
        await addAct.mutateAsync(m[1].trim());
        return `Done — added activity entry “${m[1].trim()}” through the controller layer.`;
      } catch (e) {
        return `Couldn't add that activity entry: ${e instanceof Error ? e.message : "unknown error"}`;
      }
    }
    if (/^unload(\s+the)?\s+template/.test(lower)) {
      if (data.activeTemplateKey === "none") return "No template is loaded right now — the dashboard is already on its default layout.";
      props.onUnload();
      return `Done — unloaded “${data.activeTemplateName}”. The dashboard is back to its default layout; the template itself stays saved, and you can load it — or a different one — whenever you like.`;
    }
    m = q.match(/^(?:load|switch(?:\s+to)?)\s+template\s+(.+)$/i);
    if (m?.[1]) {
      const name = m[1].trim().toLowerCase();
      const builtin = data.builtinTemplates.find((t) => t.name.toLowerCase().includes(name));
      if (builtin) {
        props.onLoadBuiltin(builtin.key);
        return `Done — loaded the “${builtin.name}” template in place of the current one.`;
      }
      const custom = data.customTemplates.find((t) => t.name.toLowerCase().includes(name));
      if (custom) {
        props.onLoadCustom(custom.id);
        return `Done — loaded your saved template “${custom.name}” in place of the current one.`;
      }
      const names = [...data.builtinTemplates.map((t) => t.name), ...data.customTemplates.map((t) => t.name)];
      return `I couldn't find a template matching “${m[1].trim()}”. Templates are: ${names.join(", ")}.`;
    }
    m = q.match(/^(?:find|search|lookup)\s+(.+)$/i);
    if (m?.[1]) {
      const text = m[1].trim();
      const kinds: RecordKind[] = ["master", "linked", "transaction", "activity"];
      const lines: string[] = [];
      for (const kind of kinds) {
        for (const h of entityController.lookup(data, kind, text).slice(0, 5)) {
          lines.push(`• [${kind}] ${h.title}${h.subtitle ? ` — ${h.subtitle}` : ""}${h.badge ? ` · ${h.badge}` : ""}`);
        }
      }
      return lines.length > 0
        ? `Matches for “${text}” across all tables, through the Lookup method:\n${lines.join("\n")}\nSay “open <name>” to open one.`
        : `No records match “${text}” in any table.`;
    }
    m = q.match(/^transactions\s+(?:for|under|of)\s+(.+)$/i);
    if (m?.[1]) {
      const name = m[1].trim();
      const master = data.masterRecords.find((x) => x.name.toLowerCase().includes(name.toLowerCase().replace(/^master:\s*/, "")));
      if (!master) return `I couldn't find a master record matching “${name}”.`;
      const txns = data.transactions.filter((t) => t.masterId === master.id);
      if (txns.length === 0) return `${master.name} has no transactions under it yet.`;
      return `Transactions under ${master.name} (${txns.length}):\n` + txns.map((t) => `• ${t.dateLabel ? `${t.dateLabel} — ` : ""}${t.label} · ${t.amount} · ${t.status}`).join("\n");
    }
    m = q.match(/^rename\s+(.+?)\s+to\s+(.+)$/i);
    const renameFrom = m?.[1]?.trim();
    const renameTo = m?.[2]?.trim();
    if (renameFrom && renameTo) {
      const key = renameFrom.toLowerCase();
      try {
        const master = data.masterRecords.find((x) => x.name.toLowerCase().includes(key));
        if (master) {
          await updMaster.mutateAsync({ id: master.id, name: renameTo, meta: master.meta, detail: master.detail });
          return `Done — renamed ${master.name} to “${renameTo}” through the Edit method.`;
        }
        for (const x of data.masterRecords) {
          const linked = x.linked.find((l) => l.label.toLowerCase().includes(key));
          if (linked) {
            await updLinked.mutateAsync({ id: linked.id, label: renameTo, detail: linked.detail });
            return `Done — renamed linked record ${linked.label} to “${renameTo}” (under ${x.name}) through the Edit method.`;
          }
        }
        const txn = data.transactions.find((t) => t.label.toLowerCase().includes(key));
        if (txn) {
          await updTxn.mutateAsync({ id: txn.id, label: renameTo, dateLabel: txn.dateLabel, amount: txn.amount, status: txn.status, detail: txn.detail });
          return `Done — renamed transaction “${txn.label}” to “${renameTo}” through the Edit method.`;
        }
        const act = data.activity.find((a) => a.text.toLowerCase().includes(key));
        if (act) {
          await updAct.mutateAsync({ id: act.id, text: renameTo, timeLabel: act.timeLabel, detail: act.detail });
          return `Done — renamed the activity entry to “${renameTo}” through the Edit method.`;
        }
      } catch (e) {
        return `Couldn't rename it: ${e instanceof Error ? e.message : "unknown error"}`;
      }
      return `I couldn't find a record matching “${renameFrom}” to rename.`;
    }
    m = q.match(/^set\s+status\s+of\s+(.+?)\s+to\s+(.+)$/i);
    const statusTarget = m?.[1]?.trim();
    const statusValue = m?.[2]?.trim();
    if (statusTarget && statusValue) {
      const txn = data.transactions.find((t) => t.label.toLowerCase().includes(statusTarget.toLowerCase()));
      if (!txn) return `I couldn't find a transaction matching “${statusTarget}”.`;
      try {
        await updTxn.mutateAsync({ id: txn.id, label: txn.label, dateLabel: txn.dateLabel, amount: txn.amount, status: statusValue, detail: txn.detail });
        return `Done — set the status of “${txn.label}” to “${statusValue}” through the Edit method.`;
      } catch (e) {
        return `Couldn't update it: ${e instanceof Error ? e.message : "unknown error"}`;
      }
    }
    m = q.match(/^set\s+amount\s+of\s+(.+?)\s+to\s+(.+)$/i);
    const amountTarget = m?.[1]?.trim();
    const amountValue = m?.[2]?.trim();
    if (amountTarget && amountValue) {
      const txn = data.transactions.find((t) => t.label.toLowerCase().includes(amountTarget.toLowerCase()));
      if (!txn) return `I couldn't find a transaction matching “${amountTarget}”.`;
      try {
        await updTxn.mutateAsync({ id: txn.id, label: txn.label, dateLabel: txn.dateLabel, amount: amountValue, status: txn.status, detail: txn.detail });
        return `Done — set the amount of “${txn.label}” to ${amountValue} through the Edit method.`;
      } catch (e) {
        return `Couldn't update it: ${e instanceof Error ? e.message : "unknown error"}`;
      }
    }
    if (/^export\s+(all\s+)?data$/i.test(q)) {
      const rows: (string | number)[][] = [["Entity", "Key", "Name / Label", "Detail"]];
      for (const x of data.masterRecords) {
        rows.push(["Master", x.id, x.name, x.meta]);
        for (const l of x.linked) rows.push(["Linked", l.id, l.label, `under ${x.name}`]);
      }
      for (const t of data.transactions) rows.push(["Transaction", t.id, t.label, [t.dateLabel, t.amount, t.status].filter(Boolean).join(" · ")]);
      for (const a of data.activity) rows.push(["Activity", a.id, a.text, a.timeLabel]);
      downloadBlob("dashboard-data.xlsx", xlsxBlob(rows, "Dashboard data"));
      return "Done — exported all master, linked, transaction, and activity data to Excel as dashboard-data.xlsx.";
    }
    // ---- Agentic interface commands: the Ask panel acting through the
    // same MVC controller methods the UI uses (AGENT_METHODS). The agent
    // never fills a text box — each screen declares its form metadata
    // (SCREEN_FORMS: fields + the controller action and parameters they
    // submit to), and the agent calls that action with the parameters
    // filled in; the view re-renders with the result applied.
    if (/^(methods|agentic interface|what methods)/.test(lower)) {
      return (
        "The agentic interface — the MVC controller methods exposed for agent use:\n" +
        AGENT_METHODS.map((x) => `• ${x.method} — ${x.route} — ${x.description}`).join("\n") +
        "\n\nDeclared form metadata (what each screen submits to):\n" +
        SCREEN_FORMS.map((f) => `• ${f.screen} → ${f.action} (${f.route}) — fields: ${f.fields.map((x) => `${x.label} [${x.parameter}]`).join(", ")}`).join("\n")
      );
    }
    // Guardrail: the agent works only through the declared contract —
    // the listed entities, their declared forms, and the listed
    // actions. Anything outside it gets this answer, not an attempt.
    const guardrail = (word: string) =>
      `“${word}” isn't in the declared contract. The agentic interface works only through the listed entities (master, linked, transaction, activity), their declared forms, and the listed controller actions — say “methods” to see the contract.`;
    const findRecord = (nameRaw: string): { kind: RecordKind; id: number; title: string } | null => {
      const name = nameRaw.trim().toLowerCase();
      const master = data.masterRecords.find((x) => x.name.toLowerCase().includes(name));
      if (master) return { kind: "master", id: master.id, title: master.name };
      for (const x of data.masterRecords) {
        const linked = x.linked.find((l) => l.label.toLowerCase().includes(name));
        if (linked) return { kind: "linked", id: linked.id, title: linked.label };
      }
      const txn = data.transactions.find((t) => t.label.toLowerCase().includes(name));
      if (txn) return { kind: "transaction", id: txn.id, title: txn.label };
      const act = data.activity.find((a) => a.text.toLowerCase().includes(name));
      if (act) return { kind: "activity", id: act.id, title: act.text };
      return null;
    };
    if (/^clear (?:the )?(?:layout )?filter$/i.test(q)) {
      props.agent.setLayoutFilter("");
      return "Done — cleared the layout filter through Dashboard.SaveLayout. The panels and the data tree show everything again.";
    }
    m =
      q.match(/^filter (?:the layout )?(?:to|for) (.+)$/i) ??
      q.match(/^filter (.+)$/i) ??
      q.match(/^show only (.+)$/i);
    if (m?.[1]) {
      const text = m[1].trim();
      props.agent.setLayoutFilter(text);
      return `Done — applied the filter “${text}” to the content in the existing layout (panels and data tree) through Dashboard.SaveLayout. Say “clear filter” to remove it.`;
    }
    // The worked example: "open the master list of <term> and search on
    // the <field>". Resolved against the Query screen's declared form
    // metadata: the Lookup action is called with entity, query, and
    // field parameters filled in — no text box is filled.
    m =
      q.match(/^open (?:the )?(\w+)(?: records?| list| entries)? of (.+?) and search on (?:the )?(.+)$/i) ??
      q.match(/^search (?:the )?(\w+)(?: records?| list)? for (.+?) on (?:the )?(.+)$/i);
    if (m?.[1] && m[2] && m[3]) {
      const kind = resolveEntityWord(m[1]);
      if (kind) {
        const term = m[2].trim();
        const field = normalizeField(m[3].trim(), kind);
        const controller = SERVICE_MODEL.find((s) => s.kind === kind)?.controller ?? "Entity";
        props.agent.openListWithSearch({ kind, term, field });
        const tidied = m[1].toLowerCase().replace(/s$/, "") !== kind ? ` (I read “${m[1]}” as the ${kind} table — no need to spell it exactly.)` : "";
        return `Done — per the Query screen's declared form metadata, I called ${controller}.Lookup with field=${field} and query=“${term}”: the ${kind} list is open in a workspace window and the search screen beside it shows the matches on the ${field} field. The layout filter is set to “${term}” too — say “clear filter” to remove it.${tidied}`;
      }
      return guardrail(m[1]);
    }
    // Reporting through the Query window: name a table, get its export,
    // or open the query/reporting screen set to that table. The Query
    // window holds every entity it can query (master, linked,
    // transaction, activity) and is backed by the API controller's JSON
    // Lookup; exports are generated from the same results.
    m = q.match(/^export (?:the )?(\w+)(?:\s+(?:records?|table|entries|data))?[.!]?$/i);
    if (m?.[1]) {
      const kind = resolveEntityWord(m[1]);
      if (!kind) return guardrail(m[1]);
      const hits = entityController.lookup(data, kind, "");
      const rows: (string | number)[][] = [["Entity", "Key", "Title", "Detail", "Badge"]];
      for (const h of hits) rows.push([kind, h.id, h.title, h.subtitle, h.badge]);
      downloadBlob(`${kind}-export.xlsx`, xlsxBlob(rows, kind));
      return `Done — exported the ${kind} table (${hits.length} rows) to Excel (${kind}-export.xlsx), generated from the Query window's Lookup results (the API controller's JSON). Say “query ${kind}” to open the reporting screen on that table, or “show ${kind} as a table” to draw the results in the layout.`;
    }
    m = q.match(/^(?:query|report(?: on)?)\s+(?:the\s+)?(\w+)[.!]?$/i);
    if (m?.[1]) {
      const kind = resolveEntityWord(m[1]);
      if (!kind) return guardrail(m[1]);
      props.agent.openQueryForEntity(kind);
      return `Done — opened the Query window on the ${kind} table in the layout. It lists every entity it can query (master, linked, transaction, activity); run a search there, or say “export ${kind}” and I'll generate the Excel export for you.`;
    }
    m =
      q.match(/^(?:show|draw|list)\s+(?:the\s+)?(\w+)(?:\s+(?:records?|entries))?\s+as\s+a\s+table[.!]?$/i) ??
      q.match(/^table\s+of\s+(?:the\s+)?(\w+)[.!]?$/i);
    if (m?.[1]) {
      const kind = resolveEntityWord(m[1]);
      if (!kind) return guardrail(m[1]);
      props.agent.openQueryForEntity(kind);
      return `Done — the ${kind} results are drawn as a table in the Query window in the layout (with its charts alongside). From there you can search within the table or export it to Excel.`;
    }
    // Created-date query — the worked example: "give me the list of
    // new small businesses created five days ago". The entity resolves
    // from the contract (small businesses = the master table) and the
    // condition from the declared createdAt field; the agent calls the
    // API controller's Lookup with createdDaysAgo filled in and
    // delivers the result as a panel in the layout.
    const createdMatch = q.match(/created\s+(today|yesterday|(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fourteen|thirty)\s+days?\s+ago)/i);
    if (createdMatch) {
      const whenWord = createdMatch[1]!.toLowerCase();
      const daysAgo = whenWord === "today" ? 0 : whenWord === "yesterday" ? 1 : parseDayCount(createdMatch[2] ?? "");
      const entityWord = q
        .split(/\s+/)
        .map((w) => w.replace(/[^a-z]/gi, ""))
        .find((w) => w && resolveEntityWord(w));
      const kind = entityWord ? resolveEntityWord(entityWord) : null;
      if (!kind)
        return "Tell me which declared table to query — master (small businesses), linked, transaction, or activity — and I'll run the created-date query through the API controller's Lookup.";
      if (daysAgo == null) return guardrail(createdMatch[2] ?? whenWord);
      const hits = entityController.lookupCreated(data, kind, daysAgo);
      const when = daysAgo === 0 ? "today" : daysAgo === 1 ? "yesterday" : `${daysAgo} days ago`;
      const label = SERVICE_MODEL.find((s) => s.kind === kind)?.label ?? kind;
      const ok = props.agent.addQueryPanel({ kind, text: "", field: "", createdDaysAgo: daysAgo, title: `${label} created ${when}`.slice(0, 80) });
      const list = hits.slice(0, 8).map((h) => `• ${h.title}`).join("\n");
      return `Done — resolved against the contract: the ${kind} table, condition createdAt = ${when}, run through the API controller's Lookup (createdDaysAgo=${daysAgo}). ${hits.length} record${hits.length === 1 ? "" : "s"} matched${ok ? " — delivered as a panel in the layout: its grouped chart and list toggle both ways there, and the Excel export is on the panel" : " (the layout already holds twelve panels, so I couldn't add the result panel — the list is here)"}:${list ? `\n${list}` : " none"}`;
    }
    // Deliver a table's results as a panel in the layout (the list /
    // grouped chart pair, with the export on the panel).
    m =
      q.match(/^(?:show|add|open|put)\s+(?:the\s+)?(\w+)(?:\s+(?:records?|entries|table))?\s+(?:as\s+a\s+panel|in\s+a\s+panel)$/i) ??
      q.match(/^panel\s+(?:for\s+)?(?:the\s+)?(\w+)$/i);
    if (m?.[1]) {
      const kind = resolveEntityWord(m[1]);
      if (!kind) return guardrail(m[1]);
      const label = SERVICE_MODEL.find((s) => s.kind === kind)?.label ?? kind;
      const ok = props.agent.addQueryPanel({ kind, text: "", field: "", createdDaysAgo: null, title: `${label} — query results`.slice(0, 80) });
      return ok
        ? `Done — the ${kind} results are in the layout as a panel (“${label} — query results”): a filtered list with a grouped-statistics chart that toggles both ways, records that open their form, and the Excel export on the panel itself.`
        : "The layout already holds twelve panels and none of them is a query panel I can replace — close one and ask again.";
    }
    // Spawn a whole layout in one command: the record's window plus
    // its related data windows, no clicking each one open.
    m =
      q.match(/^open (?:the )?layout (?:related to|for) (.+)$/i) ??
      q.match(/^open (.+?) and (?:its )?related data$/i) ??
      q.match(/^spawn (?:the )?layout (?:related to |for )?(.+)$/i);
    if (m?.[1]) {
      const rec = findRecord(m[1]);
      if (!rec) return `I couldn't find a record matching “${m[1].trim()}” in the declared entities. Say “methods” to see what the agentic interface covers.`;
      const n = props.agent.spawnRelatedLayout(rec.kind, rec.id);
      return `Done — spawned the layout for ${rec.title} in one command: a new window with ${n} related views (the record itself, its linked records, and the related transactions view) — no clicking through windows one by one. Switch between them with the window's tabs.`;
    }
    if (/^open query in (?:a )?window$/i.test(q)) {
      props.agent.openQueryInWorkspace();
      return "Done — opened the Query view in a workspace window (Dashboard.OpenScreen). Run a query there; records open as views in the same window.";
    }
    m = q.match(/^open (?:the )?(add|create|modify|edit) (master|transaction)(?: record)? form$/i);
    if (m?.[1] && m[2]) {
      const action = /^(add|create)$/i.test(m[1]) ? ("create" as const) : ("edit" as const);
      const entity = m[2].toLowerCase() as RecordKind;
      props.agent.openDemoForm(action, entity);
      return `Done — opened the ${action === "create" ? "Add" : "Modify"} ${entity} form as a screen in the layout (Dashboard.OpenScreen). It submits through the controller's ${action === "create" ? "Create" : "Edit"} action${action === "edit" ? ", and Delete is on the same form" : ""}.`;
    }
    m = q.match(/^open (.+?) in (?:a )?window$/i);
    if (m?.[1]) {
      const rec = findRecord(m[1]);
      if (!rec) return `I couldn't find a record matching “${m[1].trim()}” to open in a window.`;
      props.agent.openInWorkspace(rec.kind, rec.id);
      return `Done — opened ${rec.title} as a view in a workspace window (Dashboard.OpenScreen).`;
    }
    if (/^(open|close) (?:the )?(?:data )?tree$/i.test(q)) {
      const open = /^open/i.test(q);
      props.agent.setTreeOpen(open);
      return open
        ? "Done — opened the data tree (Dashboard.SaveLayout). Its expanded state was restored as saved."
        : "Done — closed the data tree (Dashboard.SaveLayout). The dashboard works without it; its main node reopens it.";
    }
    m = q.match(/^set entity click to (form|layout)/i) ?? q.match(/^entity click (form|layout)/i);
    if (m?.[1]) {
      const t = m[1].toLowerCase() as EntityClickTarget;
      props.agent.setEntityClickTarget(t);
      return t === "form"
        ? "Done — clicking an entity now jumps straight to its edit form (Dashboard.SaveLayout). Change it any time in Settings → Clicking an entity opens."
        : "Done — clicking an entity now opens the layout for the form (Dashboard.SaveLayout). Change it any time in Settings → Clicking an entity opens.";
    }
    if (/^(groups|list groups|show groups)$/i.test(q)) {
      const role = currentRoleOf(data);
      const vis = visibleGroupsOf(data);
      if (data.entityGroups.groups.length === 0)
        return "There are no entity groups yet. Say “create group <name>”, or create one in Settings → Entity groups & roles.";
      return (
        `Entity groups (${data.entityGroups.groups.length}); your role is ${role}, so the layout shows ${vis.length}:\n` +
        data.entityGroups.groups
          .map((g) => {
            const n = Object.values(data.entityGroups.assignments).filter((gid) => gid === g.id).length;
            const shown = vis.some((v) => v.id === g.id);
            return `• ${g.name} — ${n} record${n === 1 ? "" : "s"}${shown ? "" : " (not shown for your role)"}`;
          })
          .join("\n")
      );
    }
    m = q.match(/^create group (.+)$/i);
    if (m?.[1]) {
      props.agent.createGroup(m[1].trim());
      return `Done — created the group “${m[1].trim()}” (Dashboard.SaveLayout). Assign records with “assign <record> to group ${m[1].trim()}”, or in Settings → Entity groups & roles.`;
    }
    m = q.match(/^assign (.+?) to group (.+)$/i);
    if (m?.[1] && m[2]) {
      const rec = findRecord(m[1]);
      if (!rec) return `I couldn't find a record matching “${m[1].trim()}”.`;
      const ok = props.agent.assignToGroup(rec.kind, rec.id, m[2].trim());
      return ok
        ? `Done — assigned ${rec.title} to the group matching “${m[2].trim()}” (Dashboard.SaveLayout).`
        : `I couldn't find a group matching “${m[2].trim()}”. Groups: ${data.entityGroups.groups.map((g) => g.name).join(", ") || "none yet"}.`;
    }
    m = q.match(/^open\s+(.+)$/i);
    if (m?.[1]) {
      const name = m[1].trim().toLowerCase();
      const master = data.masterRecords.find((x) => x.name.toLowerCase().includes(name));
      if (master) {
        props.onOpenRecord("master", master.id);
        return `Opening ${master.name} — its page shows the record with its ${master.linked.length} linked records underneath.`;
      }
      for (const x of data.masterRecords) {
        const linked = x.linked.find((l) => l.label.toLowerCase().includes(name));
        if (linked) {
          props.onOpenRecord("linked", linked.id);
          return `Opening linked record ${linked.label} (under ${x.name}).`;
        }
      }
      const txn = data.transactions.find((t) => t.label.toLowerCase().includes(name));
      if (txn) {
        props.onOpenRecord("transaction", txn.id);
        return `Opening transaction “${txn.label}”.`;
      }
      const act = data.activity.find((a) => a.text.toLowerCase().includes(name));
      if (act) {
        props.onOpenRecord("activity", act.id);
        return `Opening activity entry “${act.text}”.`;
      }
      return `I couldn't find a record matching “${m[1].trim()}” to open.`;
    }
    m = q.match(/^delete\s+(master|linked|transaction|activity)\s+(.+)$/i);
    if (m?.[1] && m[2]) {
      const kind = m[1].toLowerCase() as RecordKind;
      const name = m[2].trim().toLowerCase();
      const target =
        kind === "master"
          ? data.masterRecords.find((x) => x.name.toLowerCase().includes(name))
          : kind === "linked"
            ? data.masterRecords.flatMap((x) => x.linked).find((l) => l.label.toLowerCase().includes(name))
            : kind === "transaction"
              ? data.transactions.find((x) => x.label.toLowerCase().includes(name))
              : data.activity.find((x) => x.text.toLowerCase().includes(name));
      if (!target) return `I couldn't find a ${kind} matching “${m[2].trim()}” to delete.`;
      try {
        await removeRecord.mutateAsync({ kind, id: target.id });
        return `Done — deleted that ${kind} record through the controller layer.`;
      } catch (e) {
        return `Couldn't delete it: ${e instanceof Error ? e.message : "unknown error"}`;
      }
    }
    if (/^(close|hide)\s+panel\s+/.test(lower)) {
      const panel = findPanel(lower);
      if (!panel) return "I couldn't match that to a panel title. Ask me “panels” to see the list.";
      props.onTogglePanel(panel.id, false);
      return `Done — closed the “${panel.title}” panel. It stays in your layout; say “reopen panel ${panel.title}” or use Settings to bring it back.`;
    }
    if (/^(reopen|show|open)\s+panel\s+/.test(lower)) {
      const panel = findPanel(lower);
      if (!panel) return "I couldn't match that to a panel title. Ask me “panels” to see the list.";
      props.onTogglePanel(panel.id, true);
      return `Done — reopened the “${panel.title}” panel.`;
    }
    if (/^maximi[sz]e\s+panel\s+/.test(lower)) {
      const panel = findPanel(lower);
      if (!panel) return "I couldn't match that to a panel title. Ask me “panels” to see the list.";
      if (!panel.visible) props.onTogglePanel(panel.id, true);
      props.onMaximizePanel(panel.id);
      return `Done — maximized the “${panel.title}” panel.`;
    }
    if (lower === "help" || lower === "what can you do" || lower === "what can you do?") return ASK_INTRO;
    return answerQuestion(raw, data);
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if (!text) return;
    if (listening) recognitionRef.current?.stop();
    setInput("");
    setMessages((prev) => [...prev, { role: "user", text }]);
    const reply = await runCommand(text);
    setMessages((prev) => [...prev, { role: "assistant", text: reply }]);
    if (autoSpeakRef.current) speakAnswer(reply);
  };

  const copyAnswer = async (idx: number, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIdx(idx);
      setTimeout(() => setCopiedIdx((cur) => (cur === idx ? null : cur)), 1500);
    } catch {
      setCopiedIdx(null);
    }
  };
  const startDrag = (e: React.PointerEvent) => {
    if (maximized) return;
    const rect = panelRef.current?.getBoundingClientRect();
    if (!rect) return;
    const startX = e.clientX;
    const startY = e.clientY;
    const orig = { x: rect.left, y: rect.top };
    const move = (ev: PointerEvent) =>
      setPos({ x: Math.min(Math.max(0, orig.x + ev.clientX - startX), window.innerWidth - 120), y: Math.max(0, orig.y + ev.clientY - startY) });
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  const startResize = (e: React.PointerEvent) => {
    if (maximized) return;
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const orig = { ...size };
    const move = (ev: PointerEvent) =>
      setSize({ w: Math.min(Math.max(320, orig.w + ev.clientX - startX), window.innerWidth - 16), h: Math.min(Math.max(380, orig.h + ev.clientY - startY), window.innerHeight - 16) });
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const style: React.CSSProperties = maximized
    ? { inset: "0.75rem" }
    : pos
      ? { left: pos.x, top: pos.y, width: size.w, height: size.h }
      : { right: "1rem", bottom: "max(1rem, env(safe-area-inset-bottom))", width: `min(${size.w}px, calc(100vw - 2rem))`, height: `min(${size.h}px, calc(100dvh - 6rem))` };

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="Ask panel"
      className="bs-card fixed z-[90] flex flex-col overflow-hidden shadow-2xl"
      style={style}
    >
      <div
        className="flex cursor-grab items-center gap-2 border-b border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2.5 select-none"
        onPointerDown={startDrag}
      >
        <MessageCircle size={16} aria-hidden className="shrink-0 text-[var(--accent)]" />
        <span className="min-w-0 flex-1">
          <span className="block font-display text-sm leading-tight font-semibold">Ask</span>
          <span className="block truncate font-mono text-[10px] text-[var(--dim)]">answers from the API data · drag to move</span>
        </span>
        <button
          type="button"
          aria-label={autoSpeak ? "Turn off spoken replies" : "Speak replies aloud"}
          aria-pressed={autoSpeak}
          title={autoSpeak ? "Spoken replies on — tap to turn off" : "Voice out: read each reply aloud as it arrives"}
          onClick={toggleAutoSpeak}
          onPointerDown={(e) => e.stopPropagation()}
          className={`shrink-0 rounded-lg border p-2 ${autoSpeak ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]" : "border-[var(--border)] bg-[var(--surface)]"}`}
        >
          {autoSpeak ? <Volume2 size={15} aria-hidden /> : <VolumeX size={15} aria-hidden />}
        </button>
        <button
          type="button"
          aria-label={maximized ? "Restore Ask panel size" : "Maximize Ask panel"}
          title={maximized ? "Restore size" : "Maximize"}
          onClick={() => setMaximized((v) => !v)}
          onPointerDown={(e) => e.stopPropagation()}
          className="shrink-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2"
        >
          {maximized ? <Minimize size={15} aria-hidden /> : <Expand size={15} aria-hidden />}
        </button>
        <button
          type="button"
          aria-label="Close Ask panel"
          title="Close"
          onClick={props.onClose}
          onPointerDown={(e) => e.stopPropagation()}
          className="shrink-0 rounded-lg bg-red-600 p-2 text-white shadow hover:bg-red-500"
        >
          <X size={15} aria-hidden />
        </button>
      </div>

      {openForm && (
        <div role="status" className="border-b border-[var(--border)] bg-[var(--surface-alt)] px-3 py-1.5 text-xs">
          Form open: <span className="font-medium">{openForm.title}</span> — Ask works alongside it: dictate or type “set … to …” here, then “save the form” and Ask saves its controls.
        </div>
      )}

      <div ref={scrollRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3">
        {messages.map((msg, i) =>
          msg.role === "user" ? (
            <div key={i} className="flex justify-end">
              <p className="max-w-[85%] rounded-2xl rounded-br-md bg-[var(--accent)] px-3 py-2 text-sm whitespace-pre-wrap text-[var(--on-accent)]">{msg.text}</p>
            </div>
          ) : (
            <div key={i} className="max-w-[92%]">
              <p className="rounded-2xl rounded-bl-md bg-[var(--surface-alt)] px-3 py-2 text-sm leading-relaxed whitespace-pre-wrap">{msg.text}</p>
              <div className="mt-1 flex gap-1" role="group" aria-label="Answer tools">
                <button type="button" aria-label="Copy answer" onClick={() => copyAnswer(i, msg.text)} className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] px-2 py-1 text-[11px]">
                  <Copy size={12} aria-hidden /> {copiedIdx === i ? "Copied" : "Copy"}
                </button>
                <button
                  type="button"
                  aria-label="Export answer"
                  onClick={() => downloadFile("ask-answer.txt", msg.text, "text/plain")}
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] px-2 py-1 text-[11px]"
                >
                  <Download size={12} aria-hidden /> Export
                </button>
                <button type="button" aria-label="Speak answer" onClick={() => speakAnswer(msg.text)} className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] px-2 py-1 text-[11px]">
                  <Volume2 size={12} aria-hidden /> Speak
                </button>
              </div>
            </div>
          ),
        )}
      </div>

      {draft && draftForm && (
        <div className="border-t border-[var(--border)] bg-[var(--surface)] px-3 py-2.5" aria-label={`New ${draft.kind} form in progress`}>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <p className="font-display text-sm font-semibold">New {draft.kind} — {draftForm.screen}</p>
            <span className="font-mono text-[11px] text-[var(--dim)]">posts to {draftForm.action} on save · nothing sent yet</span>
            <div className="ml-auto flex gap-1.5">
              <button
                type="button"
                aria-label="Save form"
                onClick={async () => {
                  const reply = await saveDraft();
                  setMessages((ms) => [...ms, { role: "user", text: "save" }, { role: "assistant", text: reply }]);
                }}
                className="rounded-lg bg-[var(--accent)] px-2.5 py-1.5 text-xs font-medium text-[var(--on-accent)]"
              >
                Save
              </button>
              <button
                type="button"
                aria-label="Discard form"
                onClick={() => {
                  setDraftBoth(null);
                  setMessages((ms) => [...ms, { role: "assistant", text: "Discarded the form draft — nothing was submitted." }]);
                }}
                className="rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-xs font-medium"
              >
                Discard
              </button>
            </div>
          </div>
          <div className="space-y-2">
            {draftForm.fields.map((f, i) => (
              <label key={f.name} className="block">
                <span className="mb-0.5 block font-mono text-[11px] tracking-wider text-[var(--dim)] uppercase">
                  {f.label}
                  {i === draft.cursor ? " · current field" : ""}
                </span>
                <input
                  ref={(el) => {
                    draftInputRefs.current[i] = el;
                  }}
                  aria-label={f.label}
                  value={draft.values[f.name] ?? ""}
                  onChange={(e) => setDraftBoth({ ...draft, values: { ...draft.values, [f.name]: e.target.value } })}
                  onFocus={() => {
                    if (draft.cursor !== i) setDraftBoth({ ...draft, cursor: i });
                  }}
                  className={`w-full rounded-lg bg-[var(--surface)] px-2.5 py-1.5 text-sm ${i === draft.cursor ? "border border-[var(--accent)] ring-1 ring-[var(--accent)]" : "border border-[var(--border)]"}`}
                />
              </label>
            ))}
          </div>
        </div>
      )}

      {(listening || voiceNote) && (
        <p role="status" className="px-3 pt-2 text-xs text-[var(--dim)]">
          {listening ? "Listening — speak now; your words land in the prompt below, then tap Send." : voiceNote}
        </p>
      )}

      <form onSubmit={submit} className="flex items-center gap-2 border-t border-[var(--border)] p-3 pb-safe">
        <input
          aria-label="Ask a question or give a command"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask, dictate, or say “add master record …”"
          className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm"
        />
        <button
          type="button"
          aria-label={listening ? "Stop dictation" : "Dictate with the microphone"}
          aria-pressed={listening}
          title={listening ? "Listening — tap to stop" : "Voice in: dictate your question or command"}
          onClick={toggleDictation}
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium ${listening ? "bg-red-600 text-white" : "border border-[var(--border)] bg-[var(--surface)]"}`}
        >
          {listening ? <MicOff size={14} aria-hidden /> : <Mic size={14} aria-hidden />} {listening ? "Stop" : "Mic"}
        </button>
        <button type="submit" aria-label="Send" className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-2 text-sm font-medium text-[var(--on-accent)]">
          <Send size={14} aria-hidden /> Send
        </button>
      </form>

      {!maximized && (
        <div
          aria-hidden
          onPointerDown={startResize}
          className="absolute right-0 bottom-0 h-5 w-5 cursor-nwse-resize"
          style={{ background: "linear-gradient(135deg, transparent 50%, var(--border) 50%)" }}
        />
      )}
    </div>
  );
}

// --------------------------------------------------------------- menu bar

interface MenuBarProps {
  data: Data;
  customizing: boolean;
  onToggleCustomize: () => void;
  onAddPanel: () => void;
  onReset: () => void;
  onDashboardHome: () => void;
  onApplyBuiltin: (key: string) => void;
  onApplyCustom: (id: number) => void;
  onUnload: () => void;
  onDensity: (d: "comfortable" | "compact") => void;
  onLayoutMode: (mode: LayoutMode) => void;
  onOpenSettings: () => void;
  onOpenQuery: () => void;
  onLookupOpen: (kind: RecordKind, id: number) => void;
}

function MenuBar(props: MenuBarProps) {
  const { data } = props;
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [lookupQuery, setLookupQuery] = useState("");
  const [lookupEntity, setLookupEntity] = useState<RecordKind>("master");
  const [lookupGroup, setLookupGroup] = useState<string>("all");
  const close = () => setOpenMenu(null);
  const toggle = (key: string) => setOpenMenu((cur) => (cur === key ? null : key));

  // Generic lookup, through the controller layer — the same operation for
  // every entity the service exposes. The group filter only narrows the
  // layout's presentation (groups visible to the signed-in user's role);
  // it never locks a record or a function.
  const visibleGroups = visibleGroupsOf(data);
  const lookupHits = entityController
    .lookup(data, lookupEntity, lookupQuery)
    .filter((h) => lookupGroup === "all" || data.entityGroups.assignments[`${h.kind}-${h.id}`] === lookupGroup)
    .slice(0, 8);
  const ENTITY_LABEL: Record<RecordKind, string> = {
    master: "Master records",
    linked: "Linked records",
    transaction: "Transactions",
    activity: "Activity entries",
  };

  const menuBtn = (key: string, label: string) => (
    <button
      type="button"
      aria-haspopup="menu"
      aria-expanded={openMenu === key}
      onClick={() => toggle(key)}
      className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-sm sm:px-3 ${openMenu === key ? "bg-[var(--surface-alt)] font-medium" : "hover:bg-[var(--surface-alt)]"}`}
    >
      {label} <ChevronDown size={13} aria-hidden className="text-[var(--dim)]" />
    </button>
  );

  const item = (label: string, action: () => void, opts?: { checked?: boolean; hint?: string }) => (
    <button
      key={label + (opts?.hint ?? "")}
      type="button"
      role="menuitem"
      onClick={() => {
        action();
        close();
      }}
      className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm hover:bg-[var(--surface-alt)]"
    >
      <span className="w-4 shrink-0">{opts?.checked ? <Check size={14} aria-hidden className="text-[var(--accent)]" /> : null}</span>
      <span className="flex-1">{label}</span>
      {opts?.hint && <span className="font-mono text-[11px] text-[var(--dim)]">{opts.hint}</span>}
    </button>
  );

  const dropdown = (key: string, children: React.ReactNode, wide = false) =>
    openMenu === key ? (
      <div role="menu" aria-label={key} className={`bs-card absolute top-full left-0 z-40 mt-1 max-w-[calc(100vw-1.5rem)] p-1 shadow-lg ${wide ? "w-96" : "w-64"}`}>
        {children}
      </div>
    ) : null;

  const sep = <div className="my-1 border-t border-[var(--border)]" />;

  return (
    <div className="relative border-b border-[var(--border)] bg-[var(--surface)]">
      {openMenu && (
        <button type="button" aria-label="Close menu" className="fixed inset-0 z-30 cursor-default" onClick={close} tabIndex={-1} />
      )}
      <div className="relative z-40 mx-auto flex max-w-[1560px] flex-wrap items-center gap-0.5 px-3 py-1 sm:px-4">
        <span className="mr-2 hidden items-center gap-1.5 font-mono text-[11px] tracking-widest text-[var(--dim)] uppercase md:inline-flex">
          <LayoutGrid size={13} aria-hidden /> Menu
        </span>

        <button
          type="button"
          aria-label="Dashboard — back to the dashboard homepage"
          title="Back to the dashboard homepage"
          onClick={() => {
            close();
            props.onDashboardHome();
          }}
          className="inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-sm font-medium hover:bg-[var(--surface-alt)] sm:px-3"
        >
          Dashboard
        </button>

        <div className="relative">
          {menuBtn("templates", "Templates")}
          {dropdown("templates", (
            <>
              {data.builtinTemplates.map((t) => item(t.name, () => props.onApplyBuiltin(t.key), { checked: data.activeTemplateKey === t.key, hint: `${t.panels.length} panels` }))}
              {data.customTemplates.length > 0 && sep}
              {data.customTemplates.map((t) => item(t.name, () => props.onApplyCustom(t.id), { checked: data.activeTemplateKey === `custom-${t.id}`, hint: "saved" }))}
              {data.activeTemplateKey !== "none" && (
                <>
                  {sep}
                  {item("Unload active template", props.onUnload, { hint: "back to default" })}
                </>
              )}
              {sep}
              {item("Save current layout as template…", props.onOpenSettings)}
            </>
          ))}
        </div>

        <div className="relative">
          {menuBtn("lookup", "Lookup")}
          {dropdown(
            "lookup",
            <div>
              <div className="flex flex-wrap gap-1 p-1.5 pb-0" role="group" aria-label="Entity to look up">
                {(Object.keys(ENTITY_LABEL) as RecordKind[]).map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    aria-pressed={lookupEntity === kind}
                    onClick={() => setLookupEntity(kind)}
                    className={`rounded-full px-2.5 py-1 text-xs ${lookupEntity === kind ? "bg-[var(--accent)] font-medium text-[var(--on-accent)]" : "border border-[var(--border)]"}`}
                  >
                    {ENTITY_LABEL[kind]}
                  </button>
                ))}
              </div>
              {visibleGroups.length > 0 && (
                <div className="flex flex-wrap items-center gap-1 p-1.5 pb-0" role="group" aria-label="Group to look up in">
                  <span className="font-mono text-[10px] tracking-wider text-[var(--dim)] uppercase">Group</span>
                  <button
                    type="button"
                    aria-pressed={lookupGroup === "all"}
                    onClick={() => setLookupGroup("all")}
                    className={`rounded-full px-2.5 py-1 text-xs ${lookupGroup === "all" ? "bg-[var(--accent)] font-medium text-[var(--on-accent)]" : "border border-[var(--border)]"}`}
                  >
                    All groups
                  </button>
                  {visibleGroups.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      aria-pressed={lookupGroup === g.id}
                      onClick={() => setLookupGroup(g.id)}
                      className={`rounded-full px-2.5 py-1 text-xs ${lookupGroup === g.id ? "bg-[var(--accent)] font-medium text-[var(--on-accent)]" : "border border-[var(--border)]"}`}
                    >
                      {g.name}
                    </button>
                  ))}
                </div>
              )}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const first = lookupHits[0];
                  if (first) {
                    props.onLookupOpen(first.kind, first.id);
                    close();
                  }
                }}
                className="p-1.5"
              >
                <label htmlFor="menu-lookup" className="mb-1 block font-mono text-[11px] tracking-wider text-[var(--dim)] uppercase">
                  Look up {ENTITY_LABEL[lookupEntity].toLowerCase()} by name or key
                </label>
                <input
                  id="menu-lookup"
                  aria-label={`Look up ${ENTITY_LABEL[lookupEntity]} by name or key`}
                  value={lookupQuery}
                  onChange={(e) => setLookupQuery(e.target.value)}
                  placeholder="Type a name or record #…"
                  className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm"
                />
              </form>
              <div className="max-h-64 overflow-y-auto">
                {lookupHits.map((hit) => (
                  <button
                    key={`${hit.kind}-${hit.id}`}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      props.onLookupOpen(hit.kind, hit.id);
                      close();
                    }}
                    className="flex w-full items-baseline gap-2 rounded-md px-3 py-2 text-left text-sm hover:bg-[var(--surface-alt)]"
                  >
                    <span className="font-mono text-[11px] text-[var(--dim)]">#{hit.id}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{hit.title}</span>
                      {hit.subtitle && <span className="block truncate font-mono text-[11px] text-[var(--dim)]">{hit.subtitle}</span>}
                    </span>
                    {hit.badge && <span className="font-mono text-[11px] text-[var(--accent)]">{hit.badge}</span>}
                  </button>
                ))}
                {lookupHits.length === 0 && (
                  <p className="px-3 py-2 text-sm text-[var(--dim)]">No {ENTITY_LABEL[lookupEntity].toLowerCase()} match “{lookupQuery}”.</p>
                )}
              </div>
            </div>,
            true,
          )}
        </div>

        <button
          type="button"
          aria-label="Open Query window"
          title="Query the data: pick an entity, run a query, open records from the results"
          onClick={() => {
            close();
            props.onOpenQuery();
          }}
          className="inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-sm font-medium hover:bg-[var(--surface-alt)]"
        >
          Query
        </button>

        <div className="relative">
          {menuBtn("view", "View")}
          {dropdown("view", (
            <>
              <p className="px-3 pt-1.5 pb-1 font-mono text-[11px] tracking-wider text-[var(--dim)] uppercase">Density</p>
              {item("Comfortable", () => props.onDensity("comfortable"), { checked: data.density === "comfortable" })}
              {item("Compact", () => props.onDensity("compact"), { checked: data.density === "compact" })}
              {sep}
              <p className="px-3 pt-1.5 pb-1 font-mono text-[11px] tracking-wider text-[var(--dim)] uppercase">Panel layout</p>
              {item("Docked", () => props.onLayoutMode("docked"), { checked: layoutModeOf(data.layoutMode) === "docked", hint: "grid" })}
              {item("Stacked", () => props.onLayoutMode("stacked"), { checked: layoutModeOf(data.layoutMode) === "stacked", hint: "one column" })}
              {item("Overlap", () => props.onLayoutMode("overlap"), { checked: layoutModeOf(data.layoutMode) === "overlap", hint: "drag · stack · maximize" })}
            </>
          ))}
        </div>

        <div className="relative">
          {menuBtn("settings", "Settings")}
          {dropdown("settings", (
            <>
              {item("Open Settings…", props.onOpenSettings)}
              {item("Save current layout as template…", props.onOpenSettings)}
            </>
          ))}
        </div>

        <span className="ml-auto hidden font-mono text-[11px] text-[var(--dim)] lg:block">
          {data.panels.filter((pn) => pn.visible).length} panels open · scroll to see them all
        </span>
      </div>
    </div>
  );
}

// ------------------------------------------------- generic entity list

function EntityRecordList({
  entity,
  data,
  lastKey,
  onOpenRecord,
}: {
  entity: EntityKind;
  data: Data;
  lastKey: string;
  onOpenRecord: (kind: RecordKind, id: number) => void;
}) {
  const rowCls = (key: string) =>
    `flex w-full items-baseline gap-2 rounded-lg px-2 py-2 text-left hover:bg-[var(--surface-alt)] ${lastKey === key ? "bg-[var(--surface-alt)] ring-1 ring-[var(--accent)]" : ""}`;
  const lf = data.layoutFilter;
  const noMatch = <p className="text-sm text-[var(--dim)]">No records match the layout filter “{data.layoutFilter}”.</p>;
  if (entity === "master") {
    if (data.masterRecords.length === 0) return <p className="text-sm text-[var(--dim)]">No master records yet.</p>;
    const list = lf.trim() ? data.masterRecords.filter((m) => matchesText(lf, m.name, m.meta)) : data.masterRecords;
    if (list.length === 0) return noMatch;
    return (
      <ul className="divide-y divide-[var(--border)]">
        {list.map((m) => (
          <li key={m.id} id={`row-master-${m.id}`}>
            <button type="button" className={rowCls(`master-${m.id}`)} onClick={() => onOpenRecord("master", m.id)} aria-label={`Open master record ${m.name}`}>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{m.name}</span>
                {m.meta && <span className="block truncate font-mono text-[11px] text-[var(--dim)]">{m.meta}</span>}
              </span>
              <span className="font-mono text-[11px] text-[var(--accent)]">open →</span>
            </button>
          </li>
        ))}
      </ul>
    );
  }
  if (entity === "linked") {
    const allRaw = data.masterRecords.flatMap((m) => m.linked.map((l) => ({ master: m, linked: l })));
    if (allRaw.length === 0) return <p className="text-sm text-[var(--dim)]">No linked records yet.</p>;
    const all = lf.trim() ? allRaw.filter((x) => matchesText(lf, x.linked.label, x.master.name)) : allRaw;
    if (all.length === 0) return noMatch;
    return (
      <ul className="divide-y divide-[var(--border)]">
        {all.map(({ master, linked }) => (
          <li key={linked.id} id={`row-linked-${linked.id}`}>
            <button type="button" className={rowCls(`linked-${linked.id}`)} onClick={() => onOpenRecord("linked", linked.id)} aria-label={`Open linked record ${linked.label}`}>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm">{linked.label}</span>
                <span className="block truncate font-mono text-[11px] text-[var(--dim)]">under {master.name}</span>
              </span>
              <span className="font-mono text-[11px] text-[var(--accent)]">open →</span>
            </button>
          </li>
        ))}
      </ul>
    );
  }
  if (entity === "transactions") {
    if (data.transactions.length === 0) return <p className="text-sm text-[var(--dim)]">No transactions yet.</p>;
    const list = lf.trim() ? data.transactions.filter((t) => matchesText(lf, t.label, t.status, t.dateLabel, t.amount)) : data.transactions;
    if (list.length === 0) return noMatch;
    return (
      <ul className="divide-y divide-[var(--border)]">
        {list.map((t) => (
          <li key={t.id} id={`row-transaction-${t.id}`}>
            <button type="button" className={rowCls(`transaction-${t.id}`)} onClick={() => onOpenRecord("transaction", t.id)} aria-label={`Open transaction ${t.label}`}>
              <span className="font-mono text-[11px] text-[var(--dim)]">{t.dateLabel}</span>
              <span className="min-w-0 flex-1 truncate text-sm">{t.label}</span>
              <span className="font-mono text-sm">{t.amount}</span>
            </button>
          </li>
        ))}
      </ul>
    );
  }
  if (data.activity.length === 0) return <p className="text-sm text-[var(--dim)]">No activity yet.</p>;
  const actList = lf.trim() ? data.activity.filter((a) => matchesText(lf, a.text, a.timeLabel)) : data.activity;
  if (actList.length === 0) return noMatch;
  return (
    <ul className="divide-y divide-[var(--border)]">
      {actList.map((a) => (
        <li key={a.id} id={`row-activity-${a.id}`}>
          <button type="button" className={rowCls(`activity-${a.id}`)} onClick={() => onOpenRecord("activity", a.id)} aria-label={`Open activity entry ${a.text}`}>
            <span className="font-mono text-[11px] text-[var(--dim)]">{a.timeLabel}</span>
            <span className="min-w-0 flex-1 truncate text-sm">{a.text}</span>
            <span className="font-mono text-[11px] text-[var(--accent)]">open →</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

// --------------------------------------------------------------- sign-in

function SignInScreen({ onSignedIn, background }: { onSignedIn: () => void; background: BackgroundMode }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const signIn = useMutation({
    mutationFn: async () => await dashboardController.signIn({ username: username.trim(), password }),
    onError: (e) => setError(e.message),
    onSuccess: onSignedIn,
  });
  const inputCls = "w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm";
  const labelCls = "block font-mono text-[11px] tracking-wider text-[var(--dim)] uppercase mb-1";
  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--bg)] px-4 text-[var(--text)]" data-background={background === "system" ? undefined : background}>
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <form
        className="bs-card w-full max-w-sm p-6"
        onSubmit={(e) => {
          e.preventDefault();
          if (!username.trim() || !password) {
            setError("Enter your username and password.");
            return;
          }
          setError("");
          signIn.mutate();
        }}
      >
        <h1 className="font-display text-xl font-semibold">Sign in</h1>
        <p className="mt-1 text-sm text-[var(--dim)]">This is the login copy of the dashboard — it connects through the API to all tables. Your sign-in is checked by the app's controller layer.</p>
        <div className="mt-4">
          <label htmlFor="signin-user" className={labelCls}>Username</label>
          <input id="signin-user" {...FIELDS.signIn.username} value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" className={inputCls} />
        </div>
        <div className="mt-3">
          <label htmlFor="signin-pass" className={labelCls}>Password</label>
          <input id="signin-pass" type="password" {...FIELDS.signIn.password} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" className={inputCls} />
        </div>
        {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
        <button type="submit" disabled={signIn.isPending} className="mt-4 w-full rounded-lg bg-[var(--accent)] px-4 py-2.5 text-sm font-medium text-[var(--on-accent)]">
          {signIn.isPending ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </div>
  );
}

// -------------------------------------------------------------- deployment

function DeploymentForm({ data }: { data: Data }) {
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<"demo" | "login">(data.deploymentMode === "login" ? "login" : "demo");
  const [user, setUser] = useState(data.loginUser);
  const [pass, setPass] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const setDeployment = useMutation({
    mutationFn: async () =>
      await dashboardController.setDeployment({ mode, loginUser: user.trim(), ...(pass ? { loginPass: pass } : {}) }),
    onError: (e) => setError(e.message),
    onSuccess: () => {
      setSaved(true);
      setPass("");
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
  });
  const inputCls = "w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm";
  const labelCls = "block font-mono text-[11px] tracking-wider text-[var(--dim)] uppercase mb-1";
  return (
    <form
      className="mt-3 space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        setSaved(false);
        if (mode === "login" && !user.trim()) {
          setError("The login copy needs a sign-in username.");
          return;
        }
        if (mode === "login" && !data.loginConfigured && !pass) {
          setError("Set a password for the login copy's sign-in first.");
          return;
        }
        setError("");
        setDeployment.mutate();
      }}
    >
      <div className="flex flex-wrap gap-2" role="group" aria-label="Deployment copy">
        <button
          type="button"
          aria-pressed={mode === "demo"}
          onClick={() => setMode("demo")}
          className={`rounded-lg px-3.5 py-2 text-sm ${mode === "demo" ? "bg-[var(--accent)] font-medium text-[var(--on-accent)]" : "border border-[var(--border)] bg-[var(--surface)]"}`}
        >
          Demo copy — no login
        </button>
        <button
          type="button"
          aria-pressed={mode === "login"}
          onClick={() => setMode("login")}
          className={`rounded-lg px-3.5 py-2 text-sm ${mode === "login" ? "bg-[var(--accent)] font-medium text-[var(--on-accent)]" : "border border-[var(--border)] bg-[var(--surface)]"}`}
        >
          Login copy — sign-in required
        </button>
      </div>
      <p className="text-sm text-[var(--dim)]">
        {mode === "demo"
          ? "No password or login: the dashboard opens straight in, and the API access for this copy is restricted to the demo tables only."
          : "A sign-in gates the dashboard, and the controllers call the live API for all tables."}
      </p>
      {mode === "login" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="deploy-user" className={labelCls}>Sign-in username</label>
            <input id="deploy-user" {...FIELDS.setDeployment.loginUser} value={user} onChange={(e) => setUser(e.target.value)} autoComplete="off" className={inputCls} />
          </div>
          <div>
            <label htmlFor="deploy-pass" className={labelCls}>{data.loginConfigured ? "New password (blank keeps the current one)" : "Sign-in password"}</label>
            <input id="deploy-pass" type="password" {...FIELDS.setDeployment.loginPass} value={pass} onChange={(e) => setPass(e.target.value)} autoComplete="new-password" className={inputCls} />
          </div>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <div className="flex items-center gap-3">
        <button type="submit" disabled={setDeployment.isPending} className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--on-accent)]">
          Save deployment
        </button>
        {saved && <span role="status" className="text-sm text-[var(--dim)]">Deployment saved.</span>}
        <span className="font-mono text-[11px] text-[var(--dim)]">currently: {data.deploymentMode === "login" ? "login copy" : "demo copy"}{data.deploymentMode === "login" && (data.loginConfigured ? ` · sign-in for “${data.loginUser}”` : " · no sign-in configured yet")}</span>
      </div>
    </form>
  );
}

// ------------------------------------------------------------ service base

function ServiceBaseForm({ initial, onSave }: { initial: string; onSave: (base: string) => void }) {
  const [value, setValue] = useState(initial);
  const [saved, setSaved] = useState(false);
  return (
    <form
      className="mt-3"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(value.trim());
        setSaved(true);
      }}
    >
      <label htmlFor="service-base" className="mb-1 block font-mono text-[11px] tracking-wider text-[var(--dim)] uppercase">
        Service base URL
      </label>
      <div className="flex gap-2">
        <input
          id="service-base"
          {...FIELDS.saveLayout.serviceBase}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setSaved(false);
          }}
          placeholder="https://your-service.azurewebsites.net"
          className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 font-mono text-sm"
        />
        <button type="submit" className="shrink-0 rounded-lg bg-[var(--accent)] px-3.5 py-2 text-sm font-medium text-[var(--on-accent)]">
          Save base
        </button>
      </div>
      {saved && <p role="status" className="mt-1 text-xs text-[var(--dim)]">Service base saved with the layout.</p>}
    </form>
  );
}
