import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { AGENT_METHODS, appendPromptCandidate, applyQueryConditions, askQueryOnlyRefusal, ASK_CONFIRMATION, ASK_DICTATION, ASK_PROMPT_RULES, ASK_STANDARD_TASKS, ASK_WEB_SEARCH_OFFLINE, askTaskUnavailable, cascadeFloatingGroups, cascadeFloatingGroupsInArea, clampFloatingGeometry, clampFloatingGeometryToArea, desktopSpaceGeometry, DEFAULT_ASK_PROMPT_CONFIG, buildLayoutProfile, buildViewsExport, callerContextOf, canAuthorViews, DASHBOARD_BEHAVIOR, dashboardController, demoSupervisorToggleEnabled, effectiveOwnerScopeValue, dockPanelOrder, entityController, entityShowsInMasterView, escapeClosesPanel, fieldLabelFor, filterRowsByOwnership, dockedPanelPosition, findFieldChangeTarget, floatingMaximizeSession, formOpenTargetFor, formUrlTemplateFor, gridEngineAvailable, isWalkthroughSave, isWalkthroughSkip, isWalkthroughStart, isWalkthroughStop, mergeViewsImport, maximizedFloatingGeometry, maximizedRequestGeometry, nextMaximizeCorrection, overlapPanelGeometry, ownerScopeLine, ownershipFieldFor, PANEL_ENGINE, PANEL_MODES, matchAskOnlyQuery, parseAskConfirmationReply, parseAskUpdateIntent, parseDockviewLayout, parseFieldChange, parseFieldNavigation, parseSettingsFile, parseViewsExport, parseWebSearchRequest, pageSpaceGeometry, panelIdsForCloseAll, panelIdsForCloseOthers, parseDetailFieldValues, popPanelSnapshot, pushPanelSnapshot, relationshipsOf, remaximizedRequest, removeSavedView, resolveFieldChangeValue, resolveFormUrl, restoredFloatingGeometry, savedViewFromQuery, scopedCaller, sessionRestoreGeometry, SCREEN_FORMS, serializeDockviewLayout, serializeSettingsFile, SERVICE_MODEL, setDemoSupervisorOverride, standardTaskEnabled, supervisorModeEnabled, dedupeFormPanels, formPanelAction, formPanelForForm, formPanelForRecord, formPanelForSettings, migrateWorkspaceToFormPanels, openFormEntriesFromFormPanels, type AskPromptCandidate, type AskPromptConfig, type CallerContext, type DashboardData, type DesktopArea, type EntityFormUrlConfig, type FloatingMaximizeSession, type FormEntity, type FormPanelDescriptor, type LayoutProfile, type LookupHit, type OwnershipConfig, type PanelBackStacks, type QueryCondition, type RelationshipMapping, type SavedView, type ScreenForm, type ScreenFormField } from "./controller";
import {
AppWindow,
ArrowDown,
ArrowLeft,
ArrowRight,
ArrowUp,
Check,
ChevronDown,
ChevronRight,
ClipboardList,
Clock3,
Copy,
Download,
Upload,
RefreshCw,
Expand,
Eye,
EyeOff,
LayoutGrid,
LayoutPanelLeft,
Link2,
ListTree,
MessageCircle,
Mic,
MicOff,
Minimize,
Pencil,
Plus,
Printer,
RotateCcw,
Save,
Send,
Trash2,
Volume2,
VolumeX,
X,
} from "lucide-react";
import { Cell, Pie, PieChart, Tooltip } from "recharts";
import { DockviewReact, type DockviewApi, type DockviewReadyEvent, type IDockviewHeaderActionsProps, type IDockviewPanelProps, type SerializedDockview } from "dockview-react";
import "dockview-react/dist/styles/dockview.css";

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

type LayoutMode = "docked" | "stacked" | "desktop" | "overlap";
const layoutModeOf = (value: string): LayoutMode => (value === "overlap" ? "overlap" : value === "desktop" ? "desktop" : value === "stacked" ? "stacked" : "docked");

// Form windows are Dockview panels now (0.8.0): the workspace-window
// layer is gone, and every form/record/view that used to open in a
// workspace window opens as a form panel in the same Dockview engine
// as the dashboard panels — one panel, one title bar, panel identity
// from the facade (see formPanelForRecord / formPanelForForm in the
// controller). The callbacks the form content needs are the plain
// functions in the App body (openFormPanel / closeFormPanel /
// focusFormPanel), passed through the Dock bridge below.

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
  // Run a query INSIDE the Query View panel (the one query panel on
  // the desktop): the panel's spec is updated and it is shown — no
  // extra result panel is spawned. A panel appears only when the
  // user deliberately asks for one ("show … as a panel") or promotes
  // a saved view ("Add as panel").
  showQueryInViewPanel: (args: { kind: RecordKind; text: string; field: string; createdDaysAgo: number | null }) => boolean;
  // This session's features, voice-driven like everything else in
  // Ask: Settings as its own panel, the predefined role templates,
  // the layout mode switch, window arrangement, and adding a panel.
  openSettingsPanel: () => void;
  applyRoleTemplate: (role: string) => boolean;
  setLayoutMode: (mode: LayoutMode) => void;
  cascadeWindows: () => void;
  tileWindows: () => void;
  addPanelOfType: (type: PanelType) => void;
  setPanelMode: (titleFragment: string, mode: Panel["mode"]) => boolean;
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
  feed: "Live Feed",
  itinerary: "Itinerary",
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
    mode: "view",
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
    posX: 24,
    posY: 24,
    winWidth: 560,
    winHeight: 360,
    z: 1,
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
        querySpec: { entity: "master", text: "", field: "", createdDaysAgo: null, view: "list", group: "", sqlView: "", related: "", savedView: "", conditions: [] },
      };
    case "itinerary":
      return { ...base, title: "Itinerary", accent: "amber", body: "A day-by-day itinerary, rendered as a grid. Add stops while customizing.", entries: [] };
    case "feed":
      return { ...base, title: "Live Feed", accent: "teal", feedTopic: "ODA food safety", body: "A live feed from the web about the configured topic." };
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
const LIBRARY_VERSION = "0.8.6";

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

## One Settings menu — the only menu the library adds

Integrating the library adds ONE big Settings menu to the host app —
a single menu (and its one settings window) holding ALL of the
library's configuration: customize, panels, layout (Docked / Stacked
/ Overlap, with its preview), windows, groups & roles, templates,
forms & fields, service base, deployment. The library cannot have
different menus: it adds no other menu or settings surface, its main
items are configured inside that one Settings menu, and the host's
existing menus stay exactly as they are.

## Query opens as a panel

The Query window opens as a panel, and how the panel shows follows
the layout setting: Overlap → a window panel on the desktop;
Standard (docked) / Stacked → a screen in a workspace window arranged
by that layout. Never a detached modal.

## Settings can be its own panel

Settings itself can open as its own separate panel — a screen
(kind "settings") in a workspace window: a window on the overlap
desktop in Overlap mode, a workspace window in the other layouts —
staying open alongside the other windows instead of covering the
page as a sheet.

## Roles & relationships are deployment-time, in the declared structure

Roles are defined per user (user → role table in the single settings
row). At deployment the integrator adds, in the library's declared
structure: the view/controller relationships (ContractRelationship
entries in the contract document) and one RoleTemplate per role
{ role, name, description, commonEntities, templateKey,
sampleMasters }. The library reads all views and controller
relationships from that contract. A role's commonEntities mapping
PRIORITIZES the tables/forms that role uses most — it never
restricts: by default every table, form, and view is accessible and
customizable in the panel and the Settings layout. Applying a role
template loads its layout and creates its sample entities.

## MVC endpoint map (entity controllers)

| Entity | Controller | View | Open form | Add | Modify | Delete |
| --- | --- | --- | --- | --- | --- | --- |
${endpointRows}

Dashboard controller actions: getDashboard (GET /Dashboard/Index),
saveLayout, applyTemplate, applyRoleTemplate, unloadTemplate, resetLayout, saveAsTemplate,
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
    main: "./dist/index.js",
    module: "./dist/index.js",
    types: "./dist/index.d.ts",
    exports: { ".": { types: "./dist/index.d.ts", import: "./dist/index.js" } },
    files: ["dist", "README.md", "INTEGRATION.md"],
    publishConfig: { registry: "https://npm.pkg.github.com" },
    peerDependencies: { react: "^18.3.1 || ^19.0.0", "react-dom": "^18.3.1 || ^19.0.0", recharts: "^3.0.0" },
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

// The Dockview panel engine (library 0.7.0) is a declared, pinned
// npm dependency — dockview / dockview-react / dockview-core at
// exactly the engine version — never vendored and never a
// machine-local path, so the downloaded source installs anywhere.
const DOCKVIEW_NPM_VERSION = "7.0.4";
const RUNTIME_DOCKVIEW_NAMES = ["dockview-react", "dockview-core", "dockview"] as const;

// The live artifact's own install records its tarball dependencies
// under Hatch-runtime absolute paths (the runtime's space-deps store).
// Those paths exist only inside the runtime, so before the files are
// zipped they are rewritten to the maintainable forms the project
// itself declares: the vendored relative path for the SDK and the
// published npm versions for lucide-react and the Dockview packages,
// in package.json and in bun.lock alike. When the project files
// already carry the fixed forms (the normal case) these
// replacements change nothing.
function fixRootDependencyRefs(path: string, content: string): string {
  if (path !== "package.json" && path !== "bun.lock") return content;
  let out = content
    .replaceAll(`file:${RUNTIME_SDK_PATH}`, VENDORED_SDK_SPEC)
    .replaceAll(`@hatch/space-sdk@${RUNTIME_SDK_PATH}`, "@hatch/space-sdk@vendor/space-sdk.tgz")
    .replace(RUNTIME_LUCIDE_SPEC, `"lucide-react": "${LUCIDE_NPM_VERSION}"`)
    .replace(RUNTIME_LUCIDE_TARBALL, `lucide-react@${LUCIDE_NPM_VERSION}`);
  for (const name of RUNTIME_DOCKVIEW_NAMES) {
    out = out
      .replace(new RegExp(`"${name}": "file:/home/hatch/workspace/space-deps/[^"]+\\.tgz"`, "g"), `"${name}": "${DOCKVIEW_NPM_VERSION}"`)
      .replace(new RegExp(`${name}@/home/hatch/workspace/space-deps/[^\\s",\\]]+\\.tgz`, "g"), `${name}@${DOCKVIEW_NPM_VERSION}`);
  }
  return out;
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
  root dependency — \`lucide-react\` 0.469.0 and the Dockview panel
  engine (\`dockview\` / \`dockview-react\` / \`dockview-core\`,
  pinned exactly at 7.0.4) included — is a published npm version.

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

// ------------------------------------------------- Dockview panel engine
// The desktop's panels run on Dockview (pinned dockview-react — see
// PANEL_ENGINE in the controller): docking, floating groups, drag /
// resize, z-order, maximize / restore, and the active-panel event are
// the framework's job. The library's facade stays the only surface
// the rest of the app calls: panels are still the saved Panel list
// (content + visibility), and Dockview holds only their arrangement,
// persisted as the versioned dockviewLayout envelope. The renderer is
// "always" — hidden panels never unmount, so form state survives
// every switch.
//
// Dockview renders panel content, tabs, and header actions through
// its own component slots, outside the App component's closures, so
// those components read the current panel lookup and handlers from
// this bridge — refreshed by App on every render (the same pattern
// as the keyboard-shortcut ref).

type DockHeaderAction = "back" | "dockLeft" | "dockRight" | "undock" | "maximize" | "editQuery" | "refresh" | "export" | "close";

interface DockBridge {
  panelById: (id: string) => Panel | undefined;
  renderBody: (panel: Panel) => ReactNode;
  headerAction: (action: DockHeaderAction, panelId: string | null) => void;
  canBack: (panelId: string) => boolean;
  isMaximized: (panelId: string | null) => boolean;
  /** Ask is acting on this panel right now: it renders with a strong
   * highlight and an "Ask" marker until the flash clears. */
  askFlash: (panelId: string) => boolean;
  /** For an entity-bound panel: the hierarchy's upper level (the
   * entity), shown as a clickable breadcrumb above the panel body. */
  entityCrumb: (panel: Panel) => { label: string; kind: RecordKind } | null;
  onCrumbEntity: (kind: RecordKind) => void;
  /** Form panels (0.8.0): the same engine hosts them under the
   * "formPanel" component. The bridge resolves a form panel's
   * descriptor and renders its body — the form content carries NO
   * title bar of its own; the engine's tab is the one title bar. */
  formPanelById: (id: string) => FormPanelDescriptor | undefined;
  renderFormBody: (fp: FormPanelDescriptor) => ReactNode;
  /** The title of ANY panel in the engine (dashboard or form), for
   * the shared header-action row. */
  anyTitle: (id: string) => string | undefined;
  /** For a form panel: its hierarchy breadcrumb (entity › record /
   * form), rendered like the dashboard panels' crumb. */
  formCrumb: (fp: FormPanelDescriptor) => { label: string; kind: RecordKind } | null;
}

const dockBridge: { current: DockBridge | null } = { current: null };

// Floating-maximize change signal (0.8.2): re-anchoring a floating
// group fires no framework event the header actions subscribe to
// (the maximized-group event is grid-only), so the dashboard's own
// floating maximize / restore notifies here and the header's
// Maximize / Restore toggle re-renders from it.
const floatingMaxListeners = new Set<() => void>();
function notifyFloatingMax() {
  floatingMaxListeners.forEach((l) => l());
}

// Supervisor-toggle change signal (0.8.4): the demo supervisor
// override lives outside React state (a module-level choice in
// the controller), and panel contents render through the engine's
// portals — a flip of the View-menu toggle re-renders the app,
// but a portal panel's scope line could keep showing the scope
// from before the flip while the query editor (rendered directly
// by the app) already showed the new one. The toggle notifies
// here; the portal content roots subscribe and re-render, so
// every surface reads the same effective scope at the same time.
const supervisorChangeListeners = new Set<() => void>();
function notifySupervisorChange() {
  supervisorChangeListeners.forEach((l) => l());
}
function useSupervisorChangeTick() {
  const [, setTick] = useState(0);
  useEffect(() => {
    const cb = () => setTick((t) => t + 1);
    supervisorChangeListeners.add(cb);
    return () => {
      supervisorChangeListeners.delete(cb);
    };
  }, []);
}

// Dashboard-data change signal (0.8.5): panel contents render
// through the engine's portals and read their panel + data through
// the bridge at render time — but a portal root does not re-render
// just because the app did. When the dashboard data changes (a
// save, a template load, a refresh), the app notifies here and
// every portal content root re-renders, so a panel's body always
// shows the current data: this is what makes a saved query's new
// filtering appear in the panel in the same interaction, not
// after a reload (the portal kept rendering the pre-save spec
// even though the cache already held the new one).
const panelContentListeners = new Set<() => void>();
function notifyPanelContentChanged() {
  panelContentListeners.forEach((l) => l());
}
function usePanelContentTick() {
  const [, setTick] = useState(0);
  useEffect(() => {
    const cb = () => setTick((t) => t + 1);
    panelContentListeners.add(cb);
    return () => {
      panelContentListeners.delete(cb);
    };
  }, []);
}

function DockPanelContent(props: IDockviewPanelProps) {
  // Re-render on a supervisor-toggle flip (0.8.4): the panel's
  // scope line and provenance read the effective caller, which
  // the flip changes outside this component's props.
  useSupervisorChangeTick();
  // Re-render when the dashboard data changes (0.8.5): the body
  // reads its panel through the bridge, and the portal root does
  // not re-render with the app — without this a saved query's
  // panel kept its old result count until a reload.
  usePanelContentTick();
  const bridge = dockBridge.current;
  const panel = bridge?.panelById(props.api.id);
  if (!bridge || !panel) {
    return (
      <div className="flex h-full items-center justify-center bg-[var(--surface)] p-4 text-sm text-[var(--dim)]">
        Loading panel…
      </div>
    );
  }
  const crumb = bridge.entityCrumb(panel);
  const flash = bridge.askFlash(panel.id);
  return (
    <div className={`relative flex h-full flex-col overflow-hidden bg-[var(--surface)] text-[var(--text)] ${flash ? "ring-4 ring-inset ring-[var(--accent)]" : ""}`}>
      {flash && (
        <span className="absolute top-2 right-2 z-10 rounded-full bg-[var(--accent)] px-2 py-0.5 text-[11px] font-semibold text-[var(--on-accent)]" role="status">
          Ask is working here
        </span>
      )}
      {crumb && (
        <nav aria-label={`Hierarchy for ${panel.title}`} className="flex items-center gap-1.5 border-b border-[var(--border)] px-4 py-1.5 text-xs text-[var(--dim)]">
          <button
            type="button"
            aria-label={`Go up to ${crumb.label}`}
            title={`Go up to ${crumb.label} — open it as its own panel`}
            onClick={() => bridge.onCrumbEntity(crumb.kind)}
            className="shrink-0 font-medium text-[var(--accent)] hover:underline"
          >
            {crumb.label}
          </button>
          <span aria-hidden>›</span>
          <span className="truncate font-medium text-[var(--text)]">{panel.title}</span>
        </nav>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-4 pb-5">{bridge.renderBody(panel)}</div>
    </div>
  );
}

// The group's header-action slot: the library's own controls (Back,
// dock left / right, undock, query, refresh, export) render HERE —
// inside the framework's header, in the standard position — alongside
// the framework's own maximize / restore and close, which are driven
// through the panel API rather than re-implemented.
function DockHeaderActions(props: IDockviewHeaderActionsProps) {
  // The framework does not re-render header actions when a group
  // maximizes or restores, so the toggle's label/icon cannot be
  // derived at render time alone — the component subscribes to the
  // framework's maximized-group event and tracks its own group's
  // state. (Clicks were never affected: they decide from the panel
  // api's live isMaximized() through the bridge.)
  const [groupMaximized, setGroupMaximized] = useState<boolean>(() => props.group.api.isMaximized());
  useEffect(() => {
    const sub = props.containerApi.onDidMaximizedGroupChange((e) => {
      if (e.group.id === props.group.id) setGroupMaximized(e.isMaximized);
    });
    return () => sub.dispose();
  }, [props.containerApi, props.group]);
  // Floating groups never raise the maximized-group event (the
  // engine's maximize covers grid groups only), so the header also
  // re-renders on the dashboard's floating-maximize signal and
  // reads the state through the bridge.
  const [, setFloatingMaxTick] = useState(0);
  useEffect(() => {
    const cb = () => setFloatingMaxTick((t) => t + 1);
    floatingMaxListeners.add(cb);
    return () => {
      floatingMaxListeners.delete(cb);
    };
  }, []);
  const bridge = dockBridge.current;
  const activeId = props.activePanel?.id ?? null;
  // EVERY group carries the action row for its active panel — dock
  // buttons on every panel header, every panel interactive at all
  // times (the owner's standing rule). The row stays inside its
  // header because the secondary actions (dock / undock / query /
  // refresh / export) yield at narrow widths via dv-ha-optional,
  // tabs truncate with an ellipsis, and the grid builder never
  // makes sliver groups — maximize and close always stay.
  if (!bridge) return null;
  const title = (activeId && bridge.anyTitle(activeId)) || "panel";
  const maximized = groupMaximized || (activeId != null && bridge.isMaximized(activeId));
  const btn = "dv-header-action";
  const optionalBtn = "dv-header-action dv-ha-optional";
  return (
    <div className="flex items-center gap-0.5 px-1">
      {activeId && bridge.canBack(activeId) && (
        <button type="button" aria-label={`Back in ${title}`} title="Back — return this panel to the view it showed before" onClick={() => dockBridge.current?.headerAction("back", activeId)} className={`${btn} w-auto px-1.5 text-xs font-medium`}>
          <ArrowLeft size={13} aria-hidden /> Back
        </button>
      )}
      <button type="button" aria-label={`Dock ${title} to the left`} title="Dock left — move this panel to dock against its left neighbor" onClick={() => dockBridge.current?.headerAction("dockLeft", activeId)} className={optionalBtn}>
        <ArrowLeft size={14} aria-hidden />
      </button>
      <button type="button" aria-label={`Dock ${title} to the right`} title="Dock right — move this panel to dock against its right neighbor" onClick={() => dockBridge.current?.headerAction("dockRight", activeId)} className={optionalBtn}>
        <ArrowRight size={14} aria-hidden />
      </button>
      <button type="button" aria-label={`Undock ${title}`} title="Undock — float this panel as its own window on the desktop" onClick={() => dockBridge.current?.headerAction("undock", activeId)} className={optionalBtn}>
        <AppWindow size={14} aria-hidden />
      </button>
      <button type="button" aria-label={`Edit query for ${title}`} title="Edit query — open the query builder for this panel" onClick={() => dockBridge.current?.headerAction("editQuery", activeId)} className={optionalBtn}>
        <Pencil size={14} aria-hidden />
      </button>
      <button type="button" aria-label={`Refresh panel ${title}`} title="Refresh — reload this panel's content" onClick={() => dockBridge.current?.headerAction("refresh", activeId)} className={optionalBtn}>
        <RefreshCw size={14} aria-hidden />
      </button>
      <button type="button" aria-label={`Export ${title}`} title="Export this panel's data" onClick={() => dockBridge.current?.headerAction("export", activeId)} className={optionalBtn}>
        <Download size={14} aria-hidden />
      </button>
      <button
        type="button"
        aria-label={maximized ? `Restore ${title}` : `Maximize ${title}`}
        title={maximized ? "Restore this panel to its place on the desktop" : "Maximize this panel"}
        onClick={() => dockBridge.current?.headerAction("maximize", activeId)}
        className={btn}
      >
        {maximized ? <Minimize size={14} aria-hidden /> : <Expand size={14} aria-hidden />}
      </button>
      <button type="button" aria-label={`Close ${title}`} title="Close this panel — reopen it from the View menu or Settings" onClick={() => dockBridge.current?.headerAction("close", activeId)} className={btn}>
        <X size={14} aria-hidden />
      </button>
    </div>
  );
}

// A form panel's content: the form itself, under the engine's one
// title bar. There is deliberately NO second bar here — the old
// workspace window rendered an outer window bar plus a per-view
// ViewFrame bar for one form; that duplicate chrome is what this
// migration removes. The hierarchy breadcrumb (entity › record) is
// a nav row inside the content, exactly like a dashboard panel's.
function DockFormPanelContent(props: IDockviewPanelProps) {
  useSupervisorChangeTick();
  usePanelContentTick();
  const bridge = dockBridge.current;
  const fp = bridge?.formPanelById(props.api.id);
  if (!bridge || !fp) {
    return (
      <div className="flex h-full items-center justify-center bg-[var(--surface)] p-4 text-sm text-[var(--dim)]">
        Loading form…
      </div>
    );
  }
  const crumb = bridge.formCrumb(fp);
  const flash = bridge.askFlash(fp.id);
  return (
    <div className={`relative flex h-full flex-col overflow-hidden bg-[var(--surface)] text-[var(--text)] ${flash ? "ring-4 ring-inset ring-[var(--accent)]" : ""}`}>
      {flash && (
        <span className="absolute top-2 right-2 z-10 rounded-full bg-[var(--accent)] px-2 py-0.5 text-[11px] font-semibold text-[var(--on-accent)]" role="status">
          Ask is working here
        </span>
      )}
      {crumb && (
        <nav aria-label={`Hierarchy for ${fp.title}`} className="flex items-center gap-1.5 border-b border-[var(--border)] px-4 py-1.5 text-xs text-[var(--dim)]">
          <button
            type="button"
            aria-label={`Go up to ${crumb.label}`}
            title={`Go up to ${crumb.label} — open it as its own panel`}
            onClick={() => bridge.onCrumbEntity(crumb.kind)}
            className="shrink-0 font-medium text-[var(--accent)] hover:underline"
          >
            {crumb.label}
          </button>
          <span aria-hidden>›</span>
          <span className="truncate font-medium text-[var(--text)]">{fp.title}</span>
        </nav>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-4 pb-5">{bridge.renderFormBody(fp)}</div>
    </div>
  );
}

const DOCK_COMPONENTS = { dashboardPanel: DockPanelContent, formPanel: DockFormPanelContent };

// Add one panel to the engine in the arrangement the layout mode
// asks for: Overlap panels float at their saved/cascade geometry;
// Stacked panels pile below one another; Docked / Desktop panels
// form a two-column grid (right of the previous, below the one two
// back). Used for the first build and whenever reconciliation finds
// a visible panel the engine doesn't have yet.
function addDockPanelInto(api: DockviewApi, panel: Panel, index: number, all: Panel[], mode: LayoutMode, area?: DesktopArea | null): void {
  const prev = index > 0 ? all[index - 1] : undefined;
  // Docked / Desktop: the facade's two-column rule (dockedPanelPosition)
  // — panel 1 opens the second column; every later panel stacks
  // below the panel two back, IN ITS OWN COLUMN. (Referencing the
  // previous panel for odd indices past 1 split the previous cell
  // sideways instead, squeezing the last panel into a sliver.)
  const docked = mode !== "overlap" && mode !== "stacked" ? dockedPanelPosition(index) : null;
  const dockedRef = docked ? all[docked.referenceIndex] : undefined;
  const position =
    mode === "overlap" || index === 0 || !prev
      ? undefined
      : mode === "stacked"
        ? { direction: "below" as const, referencePanel: prev.id }
        : docked && dockedRef
          ? { direction: docked.direction, referencePanel: dockedRef.id }
          : undefined;
  const created = api.addPanel({
    id: panel.id,
    component: PANEL_ENGINE.contentComponent,
    title: panel.title,
    ...(position ? { position } : {}),
  });
  if (mode === "overlap") {
    const g = overlapPanelGeometry(panel, index, DASHBOARD_BEHAVIOR.overlap);
    // A floating panel is placed FULLY inside the desktop area
    // (0.8.2): saved geometry from a wider screen is clamped into
    // view at placement, never left hanging off the edge. The
    // clamp runs against the MEASURED desktop area's box (0.8.3)
    // when the caller measured it — in page space, converted back
    // to the engine's area-relative space — never against the
    // engine's reported size.
    const geom = { id: panel.id, x: g.x, y: g.y, width: g.w, height: g.h };
    const c = area ? desktopSpaceGeometry(clampFloatingGeometryToArea(pageSpaceGeometry(geom, area), area), area) : clampFloatingGeometry(geom, { width: api.width, height: api.height });
    api.addFloatingGroup(created, { x: c.x, y: c.y, width: c.width, height: c.height });
  }
}

function buildDockLayoutInto(api: DockviewApi, panels: Panel[], mode: LayoutMode, area?: DesktopArea | null): void {
  const visible = panels.filter((pn) => pn.visible);
  visible.forEach((pn, i) => addDockPanelInto(api, pn, i, visible, mode, area));
}

// Add one FORM panel to the engine: placed by the same rules as a
// dashboard panel (its index is its position in the combined panel
// order the caller passes), floating at cascade geometry in
// Overlap. Form panels and dashboard panels share the one engine
// instance — tabs/groups are how multiple views sit together now.
function addFormPanelInto(api: DockviewApi, fp: FormPanelDescriptor, index: number, combinedIds: string[], mode: LayoutMode, area?: DesktopArea | null): void {
  const docked = mode !== "overlap" && mode !== "stacked" ? dockedPanelPosition(index) : null;
  const refId = docked ? combinedIds[docked.referenceIndex] : index > 0 ? combinedIds[index - 1] : undefined;
  const position =
    mode === "overlap" || index === 0 || !refId
      ? undefined
      : mode === "stacked"
        ? { direction: "below" as const, referencePanel: refId }
        : docked
          ? { direction: docked.direction, referencePanel: refId }
          : undefined;
  const created = api.addPanel({
    id: fp.id,
    component: PANEL_ENGINE.formContentComponent,
    title: fp.title,
    ...(position ? { position } : {}),
  });
  if (mode === "overlap") {
    const step = (Math.max(0, index) % 8) * DASHBOARD_BEHAVIOR.overlap.cascadeStepPx;
    // Same in-view rule as the dashboard panels: the cascade slot
    // is clamped fully inside the desktop area — against the
    // MEASURED area's box (0.8.3) when the caller measured it.
    const geom = {
      id: fp.id,
      x: DASHBOARD_BEHAVIOR.overlap.originPx + step,
      y: DASHBOARD_BEHAVIOR.overlap.originPx + step,
      width: DASHBOARD_BEHAVIOR.overlap.defaultPanelWidthPx,
      height: DASHBOARD_BEHAVIOR.overlap.defaultPanelHeightPx,
    };
    const c = area ? desktopSpaceGeometry(clampFloatingGeometryToArea(pageSpaceGeometry(geom, area), area), area) : clampFloatingGeometry(geom, { width: api.width, height: api.height });
    api.addFloatingGroup(created, { x: c.x, y: c.y, width: c.width, height: c.height });
  }
}

// ------------------------------------------------------------------ app

export function App() {
  const queryClient = useQueryClient();
  const dash = useQuery({ queryKey: ["dashboard"], queryFn: () => dashboardController.load() });
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["dashboard"] });

  const [customizing, setCustomizing] = useState(false);
  // Bumped when the demo supervisor toggle flips, so every surface
  // that reads the caller / supervisor flag re-renders with it.
  const [, setSupervisorTick] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Whether a menu-bar dropdown is open (0.8.3): the header is a
  // sticky stacking context at z-30, which would cap ANY menu
  // z-index below the floating-panel layer — so while a menu is
  // open the header itself rises above that layer (see the header
  // element below), and the menu paints over floating panels.
  const [menuOpen, setMenuOpen] = useState(false);
  const [editPanelId, setEditPanelId] = useState<string | null>(null);
  const [queryEditPanelId, setQueryEditPanelId] = useState<string | null>(null);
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
  // (The Query window is not modal state any more: it opens as a
  // panel whose presentation follows the layout setting — see
  // openQueryPanel.)
  // Whether the currently open record was opened straight to its edit
  // form (Settings → Clicking an entity opens → The form) rather than to
  // the layout for the form.
  const [recordFocusForm, setRecordFocusForm] = useState(false);
  // Whether the Screens workspace section is showing even with no window
  // open in it yet.
  const [, setWorkspaceShown] = useState(false);
  const [notice, setNotice] = useState("");

  const saveLayout = useMutation({
    mutationFn: async (args: { panels: Panel[]; density: "comfortable" | "compact"; panelCount: number; markCustomized: boolean; serviceBase?: string; colorScheme?: SchemeKey; background?: BackgroundMode; layoutMode?: LayoutMode; entityClickTarget?: EntityClickTarget; openViewsInPanels?: boolean; dataTreeOpen?: boolean; dataTreeState?: DataTreeState; maximizedPanelId?: string; activePanelId?: string; workspaceState?: WorkspaceState; entityGroups?: EntityGroups; layoutFilter?: string; entityFormUrls?: Record<string, { url: string; open: "panel" | "window"; printUrl?: string }>; relationships?: RelationshipMapping[]; ownershipConfig?: OwnershipConfig; savedViews?: SavedView[]; dockviewLayout?: string }) =>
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
  const applyRoleTemplate = useMutation({
    mutationFn: async (args: { role: string }) => await dashboardController.applyRoleTemplate(args),
    onError: (e) => setNotice(`Couldn't apply that role template: ${e.message}`),
    onSettled: invalidate,
  });
  const importProfile = useMutation({
    mutationFn: async (args: { profile: LayoutProfile }) => await dashboardController.importProfile(args),
    onError: (e) => setNotice(`Couldn't import that profile: ${e.message}`),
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

  // Portal panel contents re-render on every dashboard-data
  // change (0.8.5): they read through the bridge, which this
  // render has just refreshed, so notifying after the render
  // keeps every panel body on the current data — a saved query
  // re-filters its panel in the same interaction.
  useEffect(() => {
    if (data) notifyPanelContentChanged();
  }, [data]);

  // Coming back from a record page: bring the same record back into view.
  useEffect(() => {
    if (selected || !data?.lastOpenedKey) return;
    const el = document.getElementById(`row-${data.lastOpenedKey}`);
    if (el) el.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [selected, data?.lastOpenedKey]);

  // Keyboard shortcuts — the same actions the View menu and the Ask
  // launcher trigger, nothing new: "?" opens/closes Ask, Alt+1…4
  // switch the layout mode (Docked / Stacked / Desktop / Overlap),
  // Alt+T toggles the Data Tree dock, Alt+Q toggles the Query View
  // panel, and Escape closes Ask. Keystrokes typed INTO a field are
  // never intercepted (Escape still closes Ask), and the focus order
  // is simply the page's tab order — no roving tabindex anywhere.
  // The listener is registered ONCE, before the loading guards below
  // (a hook after an early return would change the hook count when
  // the data arrives and crash the render); it reads the latest
  // state and actions through a ref that the body below refreshes on
  // every full render — until then it simply does nothing.
  const shortcutStateRef = useRef<{
    askOpen: boolean;
    applyMode: (mode: LayoutMode) => void;
    toggleTree: () => void;
    toggleQuery: () => void;
    toggleAsk: () => void;
    closeAsk: () => void;
    /** Escape with Ask closed: close the engine's active panel
     * (the keyboard layer riding Dockview's active-panel state). */
    closeActivePanel: () => void;
    /** Whether an app overlay (a menu-bar dropdown, Settings, a
     * sheet or dialog) is open: overlays take Escape first. */
    overlayOpen: boolean;
  } | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = shortcutStateRef.current;
      if (!s) return;
      const target = e.target as HTMLElement | null;
      const typing = !!target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable);
      if (e.key === "Escape") {
        if (s.askOpen) {
          s.closeAsk();
          return;
        }
        // An open overlay takes Escape first (0.8.4): a menu-bar
        // dropdown, Settings, a sheet / dialog, or the engine's
        // own tab context-menu popover — each has its own Escape
        // handling (the popover's listener closes the menu), and
        // the panel must not close underneath it.
        const popoverOpen = !!document.querySelector(".dv-popover-anchor .dv-context-menu, .dv-popover-anchor [role='menu']");
        if (s.overlayOpen || popoverOpen) return;
        // Escape closes the active panel REGARDLESS of which field
        // inside it has focus (0.8.4) — focus in a form input or
        // textarea no longer swallows it (the facade's
        // escapeClosesPanel rule).
        s.closeActivePanel();
        return;
      }
      if (typing) return;
      if (e.key === "?" && !e.altKey && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        s.toggleAsk();
        return;
      }
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      const modes: Record<string, LayoutMode> = { "1": "docked", "2": "stacked", "3": "desktop", "4": "overlap" };
      const mode = modes[e.key];
      if (mode) {
        e.preventDefault();
        s.applyMode(mode);
      } else if (e.key.toLowerCase() === "t") {
        e.preventDefault();
        s.toggleTree();
      } else if (e.key.toLowerCase() === "q") {
        e.preventDefault();
        s.toggleQuery();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Usability-round session state — declared BEFORE the loading
  // returns below so the hook order never changes between the
  // loading render and the loaded one: panel Back stacks, the Ask
  // target flash, and the query builder's maximized flag.
  const [panelBackStacks, setPanelBackStacks] = useState<PanelBackStacks>({});
  const [askFlashId, setAskFlashId] = useState<string | null>(null);
  const askFlashTimer = useRef<number | null>(null);
  const [queryBuilderFull, setQueryBuilderFull] = useState(false);

  // Dockview engine state — also declared before the loading returns
  // (hook order): the framework API once ready, a guard that marks
  // programmatic layout sync (so the engine's own events don't echo
  // back as user actions), the debounce for persisting the engine's
  // serialized arrangement, and a tick that re-runs reconciliation
  // once the engine is ready.
  const dockApiRef = useRef<DockviewApi | null>(null);
  // The DESKTOP AREA element (0.8.3): the element the panels live
  // in, below the app top bar. Floating geometry — cascade origin
  // and clamping, maximize fill, restore — is computed against
  // THIS element's measured bounding box at the moment of the
  // operation (measureDesktopArea), never against the page /
  // viewport and never from assumed offsets: a hosted copy's
  // chrome offsets the area from the page origin, and geometry
  // computed in page space then places panels under the top bar
  // and ends a "full" panel short of the desktop's bottom.
  const desktopAreaRef = useRef<HTMLDivElement | null>(null);
  const measureDesktopArea = (): DesktopArea | null => {
    const el = desktopAreaRef.current;
    if (!el) return null;
    // Measure the ENGINE's shell element when it can be found
    // (0.8.4): the shell is the element Dockview positions its
    // floating overlays against, so its box IS the coordinate
    // space the geometry rules convert into — on a hosted copy
    // whose chrome wraps the engine in further elements, the
    // wrapper's box and the shell's box differ (the 0.8.3 fill,
    // measured against the wrapper, landed above / short of the
    // real desktop area on the hosted demo). The desktop element
    // itself is the fallback for a copy whose shell has not
    // rendered yet.
    const shell = el.querySelector(".dv-shell");
    const r = (shell ?? el).getBoundingClientRect();
    if (!(r.width > 0) || !(r.height > 0)) return null;
    return { left: r.left, top: r.top, width: r.width, height: r.height };
  };
  // The maximize TARGET is the shell box itself (0.8.6): the
  // layout now stretches the shell to fill its desktop-region
  // container exactly (the flex height chain on the app root /
  // main / row / section / engine wrapper — through 0.8.5 the
  // wrapper carried a fixed pixel height, 640 or the
  // content-derived overlap height, so the shell filled only
  // the wrapper while the region ran on below it, and the
  // maximized panel — measured against the wrapper element —
  // stopped short of the visible card's bottom). With the shell
  // filling the container, the shell box IS the visible desktop
  // box, so the 0.8.5 split between a "visible area" target and
  // an "engine area" conversion collapses back to the one
  // measured box above: a maximized floating panel must equal
  // the shell box on all four edges, bottom included.
  const dockSyncingRef = useRef(false);
  const dockSaveTimer = useRef<number | null>(null);
  const dockSigRef = useRef("");
  // Whether reconciliation has completed its first pass after the
  // engine became ready (0.8.4): the first pass completes the
  // restore and must not steal activation from the saved active
  // panel; later passes add panels because they were OPENED, and
  // an opened panel comes to the front (activatePanelInEngine).
  const dockReconciledRef = useRef(false);
  const [dockReadyTick, setDockReadyTick] = useState(0);
  // The engine's event handlers, refreshed on every full render (the
  // listeners registered once in onDockReady call through this ref,
  // so they always act on the latest panels / layout).
  const dockHandlersRef = useRef<{
    onActivePanel: (panelId: string) => void;
    onRemovePanel: (panelId: string) => void;
    onLayoutChange: () => void;
    onMaximizedChange: (panelId: string | null) => void;
  } | null>(null);

  // Form panels (0.8.0) — also declared before the loading returns:
  // the form windows' descriptors, hosted in the SAME Dockview
  // engine as the dashboard panels. Initialized once from the saved
  // v3 envelope, or migrated from the legacy workspace state the
  // copy still holds (see the init effect below). The ref mirrors
  // the state for the engine callbacks, which run outside renders.
  const [formPanels, setFormPanels] = useState<FormPanelDescriptor[]>([]);
  const formPanelsRef = useRef<FormPanelDescriptor[]>([]);
  const formInitRef = useRef(false);
  // The form-panel visit stack: opening a form panel records the
  // panel that was active before it, and a form panel's Back
  // focuses the previous panel — Back never leaves the desktop.
  const [formNavStack, setFormNavStack] = useState<string[]>([]);
  // The floating-maximized panel (Overlap, 0.8.2): the engine's
  // maximize covers grid groups only — for a floating group it is
  // a silent no-op — so a floating panel's maximize is the
  // dashboard's own state: the panel's id plus the exact geometry
  // Restore returns it to, held for the duration of the maximized
  // state (the pair never writes the panel's saved geometry). The
  // saved maximizedPanelId mirrors it for persistence, exactly as
  // for a grid maximize. The held geometry is in desktop-area
  // space, captured from the panel's LIVE overlay element against
  // the measured desktop area (0.8.3), together with the area's
  // size at capture: Restore hands it back EXACTLY, and only an
  // area that changed size while maximized re-clamps it.
  const floatingMaxRef = useRef<FloatingMaximizeSession | null>(null);
  // The shell size the maximized fill was last applied at
  // (0.8.6): the container-resize observer re-applies the fill
  // only when the shell's size actually changed since the last
  // application, so a resize storm (or the observer's own
  // initial fire) never churns the panel. Set at maximize time
  // and on every re-application; cleared on restore.
  const maxAppliedSizeRef = useRef<{ width: number; height: number } | null>(null);
  // The resize re-application, refreshed on every render like
  // the engine's event handlers (the observer registered once
  // calls through this ref, so it always acts on the latest
  // closures).
  const reapplyFloatingMaxRef = useRef<() => void>(() => {});
  // Bulk-close suppression (0.8.2): while a close-all / close-others
  // runs its synchronous close loop, the engine fires active-panel
  // changes as panels leave; those must not write layout saves (a
  // save issued mid-loop carries the pre-close panel list and can
  // land after the bulk save, resurrecting closed panels). The bulk
  // operations set this for their duration; genuine panel clicks
  // are never inside it.
  const bulkCloseRef = useRef(false);

  // One-time initialization + migration: the v3 envelope's
  // formPanels win; with none saved, any legacy workspace state
  // migrates into form panels (migrateWorkspaceToFormPanels) and
  // the migration is persisted — the form panels land in the v3
  // envelope and the legacy workspace state is cleared, so it runs
  // exactly once and old copies never wedge.
  useEffect(() => {
    const d = dash.data;
    if (!d || formInitRef.current) return;
    formInitRef.current = true;
    const parsed = parseDockviewLayout(d.dockviewLayout);
    let initial = parsed.envelope.formPanels;
    let fromWorkspace: FormPanelDescriptor[] = [];
    if (initial.length === 0) {
      fromWorkspace = migrateWorkspaceToFormPanels(d.workspaceState as unknown as Parameters<typeof migrateWorkspaceToFormPanels>[0]);
      initial = fromWorkspace;
    }
    initial = dedupeFormPanels(initial);
    formPanelsRef.current = initial;
    if (initial.length > 0) setFormPanels(initial);
    if (fromWorkspace.length > 0) {
      saveLayout.mutate({
        panels: d.panels,
        density: d.density,
        panelCount: d.panelCount,
        markCustomized: false,
        dockviewLayout: JSON.stringify(serializeDockviewLayout(null, "", initial)),
        workspaceState: { windows: [], maximizedWindowId: "" },
      });
    }
    // saveLayout is a stable mutation object; the guard makes this
    // run once per load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dash.data]);

  // Reconciliation: the saved lists are the source of truth for
  // WHICH panels exist — the dashboard panel list (content +
  // visibility) and the form-panel list (0.8.0) — and the engine
  // owns their arrangement. When the visible set, the form set, or
  // the layout mode changes, the engine is brought back in line —
  // missing panels are added, closed panels are removed, and a mode
  // switch rebuilds the arrangement for the new mode. Runs under
  // the syncing guard so the engine's own events don't echo back
  // as user actions.
  useEffect(() => {
    const api = dockApiRef.current;
    const d = dash.data;
    if (!api || !d) return;
    const mode = layoutModeOf(d.layoutMode);
    const visible = d.panels.filter((pn) => pn.visible);
    const forms = formPanels;
    const combinedIds = [...visible.map((pn) => pn.id), ...forms.map((f) => f.id)];
    const sig = `${mode}|${combinedIds.join(",")}`;
    if (dockSigRef.current === sig) return;
    const prevMode = dockSigRef.current.split("|")[0];
    dockSigRef.current = sig;
    dockSyncingRef.current = true;
    try {
      if (prevMode !== "" && prevMode !== mode) {
        // A mode switch rebuilds the arrangement from scratch: any
        // floating-maximized state belongs to the old arrangement.
        if (floatingMaxRef.current) {
          floatingMaxRef.current = null;
          notifyFloatingMax();
        }
        api.clear();
        buildDockLayoutInto(api, d.panels, mode, measureDesktopArea());
        forms.forEach((fp, i) => addFormPanelInto(api, fp, visible.length + i, combinedIds, mode, measureDesktopArea()));
      } else {
        for (const p of [...api.panels]) {
          if (!combinedIds.includes(p.id)) {
            try {
              api.removePanel(p);
            } catch {
              // already gone — reconciliation is best-effort per panel
            }
          }
        }
        const addedIds: string[] = [];
        visible.forEach((pn, i) => {
          if (!api.getPanel(pn.id)) {
            addDockPanelInto(api, pn, i, visible, mode, measureDesktopArea());
            addedIds.push(pn.id);
          }
        });
        forms.forEach((fp, i) => {
          if (!api.getPanel(fp.id)) {
            addFormPanelInto(api, fp, visible.length + i, combinedIds, mode, measureDesktopArea());
            addedIds.push(fp.id);
          }
        });
        // A panel added after the first (restore) pass was just
        // OPENED: it comes to the front and becomes the active
        // panel (0.8.4) — never behind a panel already open. The
        // activation runs under the sync guard, so it writes no
        // layout save of its own; the open path's save carries it.
        if (dockReconciledRef.current && addedIds.length > 0) {
          activatePanelInEngine(addedIds[addedIds.length - 1]!);
        }
        if (mode === "overlap") {
          const area = measureDesktopArea();
          visible.forEach((pn, i) => {
            const p = api.getPanel(pn.id);
            if (p && p.api.location.type !== "floating") {
              const g = overlapPanelGeometry(pn, i, DASHBOARD_BEHAVIOR.overlap);
              const geom = { id: pn.id, x: g.x, y: g.y, width: g.w, height: g.h };
              const c = area ? desktopSpaceGeometry(clampFloatingGeometryToArea(pageSpaceGeometry(geom, area), area), area) : clampFloatingGeometry(geom, { width: api.width, height: api.height });
              api.addFloatingGroup(p, { x: c.x, y: c.y, width: c.width, height: c.height });
            }
          });
        }
      }
    } finally {
      dockSyncingRef.current = false;
      dockReconciledRef.current = true;
    }
  }, [dash.data, dockReadyTick, formPanels]);

  // Container resize → re-apply the maximized fill (0.8.6):
  // while a floating panel is maximized, a resize of the
  // desktop-area element (the data tree opening / closing
  // beside it, a window resize) re-applies the maximized
  // geometry to the new shell box, through
  // reapplyFloatingMaxRef (refreshed on every render, so this
  // once-registered observer always runs the latest closure).
  // Registered here, before the loading returns, like every
  // hook in this component. The callback is rAF-throttled and
  // the re-application itself no-ops unless the shell's size
  // actually changed since the fill was last applied. The
  // effect re-runs when the dashboard data lands (the desktop
  // element only exists from that render on) and observes the
  // element from then on. The callback waits for the size to
  // SIT STILL for a full frame before re-applying: a resize in
  // flight passes through intermediate sizes, and a size that
  // keeps moving between two values (a layout oscillation) is
  // never chased — the re-application fires only on the stable
  // size, so it can never feed its own next resize event.
  useEffect(() => {
    const el = desktopAreaRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let raf = 0;
    let pendingKey = "";
    const settle = () => {
      const r = desktopAreaRef.current?.getBoundingClientRect();
      if (!r) return;
      const key = `${r.width.toFixed(1)}x${r.height.toFixed(1)}`;
      if (key !== pendingKey) {
        pendingKey = key;
        raf = requestAnimationFrame(settle);
        return;
      }
      reapplyFloatingMaxRef.current();
    };
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(settle);
    });
    ro.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [dash.data, dockReadyTick]);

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
          <button type="button" className="mt-4 ui-btn-primary" onClick={() => dash.refetch()}>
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
  const clickTarget = entityClickTargetOf(data.entityClickTarget);
  // Every panel's state is part of the saved layout: position, span,
  // height, and visibility live in the saved panels list, and the
  // maximized panel is saved alongside it — so on open, a closed panel
  // stays closed and a maximized panel comes back maximized, exactly
  // as everything was left.
  const maximizedId = data.maximizedPanelId !== "" ? data.maximizedPanelId : null;
  const setMaximizedId = (id: string | null) => {
    if (id) {
      const pn = panels.find((p) => p.id === id);
      if (pn) pushActivity(`Maximized panel “${pn.title}”`);
    } else if (maximizedId) {
      const pn = panels.find((p) => p.id === maximizedId);
      if (pn) pushActivity(`Restored panel “${pn.title}”`);
    }
    saveLayout.mutate({ panels, density: data.density, panelCount: data.panelCount, markCustomized: false, maximizedPanelId: id ?? "" });
  };
  const editingPanel = editPanelId ? panels.find((pn) => pn.id === editPanelId) ?? null : null;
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
    const before = panels;
    persist(next);
    if (moved)
      pushActivity(`Moved panel “${moved.title}” ${dir < 0 ? "earlier" : "later"}`, { label: `moving panel “${moved.title}”`, run: () => persist(before) });
  };
  const dockPanel = (draggedId: string, targetId: string, side: "left" | "right" = "left") => {
    if (draggedId === targetId) return;
    const order = dockPanelOrder(
      panels.map((pn) => pn.id),
      draggedId,
      targetId,
      side,
    );
    const byId = new Map(panels.map((pn) => [pn.id, pn]));
    const next = order.map((id) => byId.get(id)).filter((pn): pn is Panel => !!pn);
    if (next.length !== panels.length) return;
    const dragged = byId.get(draggedId);
    const target = byId.get(targetId);
    const before = panels;
    persist(next);
    pushActivity(`Docked panel “${dragged?.title ?? "Panel"}” on the ${side} of “${target?.title ?? "the target panel"}”`, {
      label: `docking panel “${dragged?.title ?? "Panel"}”`,
      run: () => persist(before),
    });
    setNotice(`Panel docked — “${dragged?.title ?? "Panel"}” now sits on the ${side} of “${target?.title ?? "the target panel"}”. The new position is saved.`);
  };
  const openRecordPage = (kind: RecordKind, id: number) => {
    setLastOpened.mutate(`${kind}-${id}`);
    // The Settings choice decides the landing: straight to the form, or
    // to the layout for the form.
    setRecordFocusForm(clickTarget === "form");
    setSelected({ kind, id });
  };
  const persistTreeOpen = (open: boolean) => {
    if (open !== data.dataTreeOpen)
      pushActivity(open ? "Data Tree dock shown" : "Data Tree dock hidden", {
        label: open ? "showing the Data Tree dock" : "hiding the Data Tree dock",
        run: () => {
          saveLayout.mutate({ panels, density: data.density, panelCount: data.panelCount, markCustomized: false, dataTreeOpen: !open });
        },
      });
    saveLayout.mutate({ panels, density: data.density, panelCount: data.panelCount, markCustomized: false, dataTreeOpen: open });
  };
  const persistTreeState = (state: DataTreeState) =>
    saveLayout.mutate({ panels, density: data.density, panelCount: data.panelCount, markCustomized: false, dataTreeState: state });

  // ------------------------------------------------------- form panels
  // Forms are Dockview panels (0.8.0): the MDI workspace-window
  // layer is retired. A record, a declared form, Settings-as-a-
  // panel, or a Query view opens as ONE form panel in the same
  // Dockview engine as the dashboard panels — one title bar (the
  // engine's tab), the framework's header controls, maximize /
  // restore and close from the engine, and persistence in the v3
  // layout envelope (the formPanels list, saved with the engine's
  // arrangement by saveDockArrangement). Panel identity is the
  // facade's deterministic id, so every open path — tree, list,
  // breadcrumb, Ask, the open-forms list — focuses the existing
  // panel instead of duplicating it.
  const recordTitle = (kind: RecordKind, id: number): string => {
    if (kind === "master") return data.masterRecords.find((m) => m.id === id)?.name ?? "Master record";
    if (kind === "linked") return data.masterRecords.flatMap((m) => m.linked).find((l) => l.id === id)?.label ?? "Linked record";
    if (kind === "transaction") return data.transactions.find((t) => t.id === id)?.label ?? "Transaction";
    return data.activity.find((a) => a.id === id)?.text ?? "Activity entry";
  };
  const persistFormPanels = (next: FormPanelDescriptor[]) => {
    const clean = dedupeFormPanels(next);
    formPanelsRef.current = clean;
    setFormPanels(clean);
    // The descriptors persist in the v3 envelope, alongside the
    // engine arrangement (saveDockArrangement includes them).
    saveDockArrangement();
  };
  // Bring a panel to the FRONT and make it active (0.8.4 — the
  // facade's bringPanelToFront rule): a panel that is opened or
  // focused never stays behind a panel that was already open. For
  // a floating panel the engine raises its overlay when the
  // group's active panel CHANGES — so when the panel is already
  // the active one (a restored layout, a re-focus), activation
  // alone changes nothing and the overlay stays where it was;
  // cycling activation through another panel first makes the
  // change — and with it the raise — actually happen. Docked
  // panels need no cycle: setActive selects their tab.
  const activatePanelInEngine = (panelId: string) => {
    const api = dockApiRef.current;
    const p = api?.getPanel(panelId);
    if (!api || !p) return;
    if (p.api.location.type === "floating" && api.activePanel?.id === panelId) {
      const other = api.panels.find((x) => x.id !== panelId);
      if (other) {
        try {
          other.api.setActive();
        } catch {
          // best-effort — the direct activation below still runs
        }
      }
    }
    try {
      p.api.setActive();
    } catch {
      // best-effort: activation is a focus nicety, never a blocker
    }
  };
  const focusFormPanel = (panelId: string) => {
    const api = dockApiRef.current;
    const p = api?.getPanel(panelId);
    if (p) activatePanelInEngine(panelId);
    else if (formPanelsRef.current.some((f) => f.id === panelId)) {
      // Not in the engine yet (just added): reconciliation adds it;
      // activate it once it lands.
      requestAnimationFrame(() => activatePanelInEngine(panelId));
    }
  };
  const openFormPanel = (desc: FormPanelDescriptor): "added" | "focused" => {
    const decision = formPanelAction(
      [...panels.filter((pn) => pn.visible).map((pn) => pn.id), ...formPanelsRef.current.map((f) => f.id)],
      desc,
    );
    if (decision.action === "focus") {
      // Already open: focus + refresh the existing panel — never a
      // duplicate, from any path.
      focusFormPanel(desc.id);
      invalidate();
      return "focused";
    }
    const activeNow = dockApiRef.current?.activePanel?.id ?? data.activePanelId;
    if (activeNow && activeNow !== desc.id) setFormNavStack((s) => [...s.filter((x) => x !== activeNow), activeNow].slice(-25));
    persistFormPanels([...formPanelsRef.current, desc]);
    requestAnimationFrame(() => focusFormPanel(desc.id));
    return "added";
  };
  const closeFormPanel = (panelId: string) => {
    const fp = formPanelsRef.current.find((f) => f.id === panelId);
    if (fp) pushActivity(`Closed panel “${fp.title}”`);
    // Closing a master record's panel cascades: panels opened from
    // its linked records close with it.
    let closing = [panelId];
    if (fp?.kind === "record" && fp.recordKind === "master" && fp.recordId != null) {
      const linkedIds = new Set((data.masterRecords.find((m) => m.id === fp.recordId)?.linked ?? []).map((l) => l.id));
      closing = [
        ...closing,
        ...formPanelsRef.current
          .filter((f) => f.kind === "record" && f.recordKind === "linked" && f.recordId != null && linkedIds.has(f.recordId))
          .map((f) => f.id),
      ];
    }
    const api = dockApiRef.current;
    for (const id of closing) {
      const p = api?.getPanel(id);
      if (p) {
        try {
          p.api.close();
        } catch {
          // already closing — the state update below is authoritative
        }
      }
    }
    persistFormPanels(formPanelsRef.current.filter((f) => !closing.includes(f.id)));
    setFormNavStack((s) => s.filter((x) => !closing.includes(x)));
  };
  const closeAllFormPanels = () => {
    for (const f of [...formPanelsRef.current]) {
      try {
        dockApiRef.current?.getPanel(f.id)?.api.close();
      } catch {
        // best-effort per panel; the state update is authoritative
      }
    }
    persistFormPanels([]);
    setFormNavStack([]);
  };
  // Back for a form panel: focus the most recent panel visited
  // before it that is still open — Back never leaves the desktop.
  const goBackFormPanel = (panelId: string) => {
    const openIds = new Set([...panels.filter((pn) => pn.visible).map((pn) => pn.id), ...formPanelsRef.current.map((f) => f.id)]);
    const stack = [...formNavStack];
    while (stack.length > 0) {
      const prev = stack.pop()!;
      if (prev === panelId || !openIds.has(prev)) continue;
      setFormNavStack(stack);
      focusFormPanel(prev);
      const t = panels.find((pn) => pn.id === prev)?.title ?? formPanelsRef.current.find((f) => f.id === prev)?.title;
      if (t) pushActivity(`Went back to panel “${t}”`);
      return;
    }
  };
  // Cascade the form panels' floating groups (Overlap): the same
  // facade routine the dashboard panels use — staggered positions,
  // restored sizes untouched.
  const cascadeFormPanels = () => {
    cascadePanels();
  };

  // The one Settings menu, rendered two ways from the same props: as
  // the Settings sheet, or embedded — Settings as its own separate
  // panel (a screen in a workspace window). `closeSettings` closes
  // whichever host is showing it.
  const renderSettings = (embedded: boolean, closeSettings: () => void) => (
    <SettingsSheet
      data={data}
      formWindows={formPanels.map((f) => ({ id: f.id, title: f.title, detail: f.kind === "record" && f.recordKind ? `${f.recordKind} record${f.recordId != null ? ` #${f.recordId}` : ""}` : f.kind }))}
      embedded={embedded}
      onOpenAsPanel={embedded ? undefined : () => openSettingsPanel()}
      onClose={closeSettings}
      onApplyBuiltin={(key) => applyTemplate.mutate({ builtinKey: key, customId: null })}
      onApplyCustom={(id) => applyTemplate.mutate({ builtinKey: null, customId: id })}
      onUnload={() => unloadTemplate.mutate()}
      onDensity={(density) => saveLayout.mutate({ panels, density, panelCount: data.panelCount, markCustomized: false })}
      onColorScheme={(colorScheme) => saveLayout.mutate({ panels, density: data.density, panelCount: data.panelCount, markCustomized: false, colorScheme })}
      onBackground={(background) => saveLayout.mutate({ panels, density: data.density, panelCount: data.panelCount, markCustomized: false, background })}
      onEntityClickTarget={(target) => saveLayout.mutate({ panels, density: data.density, panelCount: data.panelCount, markCustomized: false, entityClickTarget: target })}
      onOpenViewsInPanels={(on) => saveLayout.mutate({ panels, density: data.density, panelCount: data.panelCount, markCustomized: false, openViewsInPanels: on })}
      onPanelEntity={(id, entity) => replacePanel(id, (pn) => ({ ...pn, entity }))}
      onToggleVisible={(id, visible) => replacePanel(id, (pn) => ({ ...pn, visible }))}
      onServiceBase={(base) => saveLayout.mutate({ panels, density: data.density, panelCount: data.panelCount, markCustomized: false, serviceBase: base })}
      onReset={() => resetLayout.mutate()}
      onWindowToggle={(id, open) => {
        // Form panels from Settings: "Switch to" focuses the panel
        // in the engine (Settings closes, the desktop scrolls to
        // it); Close removes the panel — it never just flips a
        // flag behind the sheet.
        if (open) {
          focusFormPanel(id);
          closeSettings();
          requestAnimationFrame(() => document.getElementById("desktop")?.scrollIntoView({ behavior: "smooth", block: "start" }));
        } else {
          closeFormPanel(id);
        }
      }}
      onCloseAllWindows={() => closeAllFormPanels()}
      onEntityGroups={(groups) => saveLayout.mutate({ panels, density: data.density, panelCount: data.panelCount, markCustomized: false, entityGroups: groups })}
      onEntityFormUrls={(urls) => saveLayout.mutate({ panels, density: data.density, panelCount: data.panelCount, markCustomized: false, entityFormUrls: urls })}
      onRelationships={(relationships) => saveLayout.mutate({ panels, density: data.density, panelCount: data.panelCount, markCustomized: false, relationships })}
      onOwnershipConfig={(ownershipConfig) => saveLayout.mutate({ panels, density: data.density, panelCount: data.panelCount, markCustomized: false, ownershipConfig })}
      onSavedViews={(savedViews) => saveLayout.mutate({ panels, density: data.density, panelCount: data.panelCount, markCustomized: false, savedViews })}
      onOpenExampleForm={() => {
        closeSettings();
        openExampleForm();
      }}
      onLayoutMode={(layoutMode) => {
        saveLayout.mutate({ panels, density: data.density, panelCount: data.panelCount, markCustomized: false, layoutMode });
        setWorkspaceShown(true);
      }}
      customizing={customizing}
      onToggleCustomize={() => setCustomizing((v) => !v)}
      onAddPanel={() => {
        closeSettings();
        setCustomizing(true);
        setAddOpen(true);
      }}
      onAddPanelOfType={(type) => persist([...panels, makePanel(type)])}
      onNewWindow={() => {
        // No empty windows: the Settings "new window" entry opens
        // the Example form as a form panel — a window always holds
        // a view from the moment it exists.
        closeSettings();
        openExampleForm();
      }}
      onCascadeWindows={() => cascadeFormPanels()}
      onTileWindows={() => cascadeFormPanels()}
      onApplyRoleTemplate={(role) => applyRoleTemplate.mutate({ role })}
      onImportProfile={(profile) => importProfile.mutate({ profile })}
    />
  );

  // Saved views (configuration data): persist the views list, and
  // promote one view to a permanent panel on the dashboard — the
  // Query view's callbacks, now plain App functions (they were
  // workspace-window actions while forms lived in windows).
  const saveSavedViewsList = (views: SavedView[]) =>
    saveLayout.mutate({ panels, density: data.density, panelCount: data.panelCount, markCustomized: false, savedViews: views });
  const promoteSavedViewToPanel = (view: SavedView) => {
    const existing = panels.find((pn) => pn.type === "query" && pn.querySpec?.savedView === view.name);
    if (existing) {
      const topZ = Math.max(1, ...panels.map((x) => x.z));
      persist(panels.map((x) => (x.id === existing.id ? { ...x, visible: true, z: topZ + 1 } : x)), false);
      return;
    }
    let base = panels;
    if (base.length >= 12) {
      const oldestQuery = base.find((x) => x.type === "query" && !x.querySpec?.savedView);
      if (!oldestQuery) return;
      base = base.filter((x) => x.id !== oldestQuery.id);
    }
    const panel: Panel = {
      ...makePanel("query"),
      title: view.name.slice(0, 80),
      querySpec: { entity: view.entity, text: view.text, field: view.field, createdDaysAgo: view.createdDaysAgo, view: "list", group: "", sqlView: view.sqlView, related: view.related, savedView: view.name, conditions: (view.conditions ?? []).map((c) => ({ ...c })) },
    };
    persist([...base, panel], false);
  };

  const queryPanelOpen = panels.some((pn) => pn.type === "query" && pn.visible);

  // ---- Overlap layout: every panel — dashboard panels and form
  // panels alike — floats in the Dockview engine at cascade
  // geometry, beside the Data Tree dock (which never moves). The
  // behavior rules (cascade origin/step, restore returns to the
  // saved geometry) come from the library's internal config —
  // DASHBOARD_BEHAVIOR — not from Settings.
  const activeLayoutMode = layoutModeOf(data.layoutMode);
  const isOverlap = activeLayoutMode === "overlap";
  const overlapGeomOf = (panel: Panel, index: number): { x: number; y: number; w: number; h: number } =>
    overlapPanelGeometry(panel, index, DASHBOARD_BEHAVIOR.overlap);
  const overlapHeight =
    Math.max(
      640,
      ...shownPanels.map((pn, i) => { const g = overlapGeomOf(pn, i); return g.y + g.h; }),
      // Form panels float in the same engine: allow room for their
      // cascade below the dashboard panels' slots.
      formPanels.length > 0 ? 640 + formPanels.length * DASHBOARD_BEHAVIOR.overlap.cascadeStepPx : 0,
    ) + 32;

  // Opening a record — the one path every click takes (data tree,
  // panels, Lookup, Query, Ask, the hierarchy breadcrumb). The
  // record opens as ONE form panel in the Dockview engine — just
  // that record's form, one title bar, no sub-tabs and no nested
  // window. If that record's panel is already open it is focused +
  // refreshed, never duplicated. The Data Tree dock on the left
  // stays open while the form loads. "Open views in panels" off:
  // the view opens full-page instead, and its Close button returns
  // to the dashboard.
  const openRecord = (kind: RecordKind, id: number) => {
    pushActivity(`Opened ${recordTitle(kind, id)}`);
    if (!data.openViewsInPanels) {
      openRecordPage(kind, id);
      return;
    }
    setLastOpened.mutate(`${kind}-${id}`);
    openFormPanel(formPanelForRecord(kind, id, recordTitle(kind, id)));
    requestAnimationFrame(() => document.getElementById("desktop")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };

  // The Query View is a panel of its own on the desktop — not a tab
  // inside another window. Showing it makes the default Query panel
  // visible on the desktop (creating it if the layout lost it); the
  // View menu's Query View item toggles it the same way.
  const showQueryPanel = () => {
    const qp = panels.find((pn) => pn.type === "query");
    if (qp) {
      if (!qp.visible) replacePanel(qp.id, (pn) => ({ ...pn, visible: true }));
    } else {
      persist([...panels, { ...makePanel("query"), title: "Query View" }], false);
    }
    requestAnimationFrame(() => document.getElementById("desktop")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };
  const toggleQueryPanel = () => {
    const qp = panels.find((pn) => pn.type === "query");
    pushActivity(qp ? (qp.visible ? "Query View panel hidden" : "Query View panel shown") : "Query View panel added to the desktop");
    if (qp) replacePanel(qp.id, (pn) => ({ ...pn, visible: !pn.visible }));
    else persist([...panels, { ...makePanel("query"), title: "Query View" }], false);
  };

  // Refresh the keyboard-shortcut ref with this render's state and
  // actions (the listener itself is registered once, above the
  // loading guards — see shortcutStateRef).
  shortcutStateRef.current = {
    askOpen,
    applyMode: (mode) => saveLayout.mutate({ panels, density: data.density, panelCount: data.panelCount, markCustomized: false, layoutMode: mode }),
    toggleTree: () => persistTreeOpen(!data.dataTreeOpen),
    toggleQuery: () => toggleQueryPanel(),
    toggleAsk: () => setAskOpen((open) => !open),
    closeAsk: () => setAskOpen(false),
    overlayOpen: menuOpen || settingsOpen || addOpen || editPanelId != null || queryEditPanelId != null,
    closeActivePanel: () => {
      // Escape closes the engine's ACTIVE panel (facade rule:
      // escapeClosesPanel — the caller has already established
      // that Ask is closed and no menu / dialog / popover is open;
      // the field that has focus does not matter).
      const api = dockApiRef.current;
      const activeId = api?.activePanel?.id ?? data.activePanelId;
      if (!escapeClosesPanel({ overlayOpen: false, askOpen: false, activePanelId: activeId || null })) return;
      const target = panels.find((pn) => pn.id === activeId);
      const formTarget = formPanelsRef.current.find((f) => f.id === activeId);
      if (target) pushActivity(`Closed panel “${target.title}”`);
      if (api?.activePanel) api.activePanel.api.close();
      else if (target) replacePanel(target.id, (pn) => ({ ...pn, visible: false }));
      else if (formTarget) closeFormPanel(formTarget.id);
    },
  };

  // ------------------------------------------------ Dockview wiring
  // The engine's handlers + the render bridge, refreshed with this
  // render's state (the listeners and framework-rendered components
  // call through the refs, so they always act on the latest layout).
  const saveDockArrangement = () => {
    const api = dockApiRef.current;
    if (!api) return;
    if (dockSaveTimer.current) window.clearTimeout(dockSaveTimer.current);
    dockSaveTimer.current = window.setTimeout(() => {
      // Serialize behind any in-flight layout save. This save
      // carries a panels snapshot like every saveLayout call, and
      // firing while a panel-changing save (a close, an open) is
      // still in flight would write the older snapshot over it —
      // the next reconcile then resurrects the just-closed panel
      // from the stale list. Wait for the in-flight save to settle,
      // then snapshot the freshest server-confirmed state from the
      // query cache instead of this render's closure.
      if (saveLayout.isPending) {
        saveDockArrangement();
        return;
      }
      const live = dockApiRef.current;
      if (!live) return;
      try {
        const fresh = queryClient.getQueryData<DashboardData>(["dashboard"]);
        const envelope = serializeDockviewLayout(live.toJSON(), live.activePanel?.id ?? "", formPanelsRef.current);
        saveLayout.mutate({
          panels: fresh?.panels ?? panels,
          density: fresh?.density ?? data.density,
          panelCount: fresh?.panelCount ?? data.panelCount,
          markCustomized: false,
          dockviewLayout: JSON.stringify(envelope),
        });
      } catch {
        // A mid-teardown serialization is skipped — the next layout
        // change saves again.
      }
    }, 500);
  };
  dockHandlersRef.current = {
    onActivePanel: (panelId) => {
      // Programmatic layout sync (a restore, a rebuild, a bulk
      // close) activates panels as a side effect; those activations
      // must not write a layout save — the sync's own save already
      // carries the panel list, and a snapshot written from here
      // would be the pre-sync list, resurrecting closed panels
      // over it when the saves land out of order.
      if (dockSyncingRef.current || bulkCloseRef.current) return;
      // The framework's active-panel event drives the active panel:
      // it is what highlights the panel and what Ask acts on.
      setActivePanel(panelId);
    },
    onRemovePanel: (panelId) => {
      // A removed panel cannot stay floating-maximized.
      if (floatingMaxRef.current?.panelId === panelId) {
        floatingMaxRef.current = null;
        notifyFloatingMax();
      }
      if (dockSyncingRef.current) return;
      const formTarget = formPanelsRef.current.find((f) => f.id === panelId);
      if (formTarget) {
        // A form panel closed in the engine: its descriptor leaves
        // the saved list (the v3 envelope is rewritten without it).
        pushActivity(`Closed panel “${formTarget.title}”`);
        const next = formPanelsRef.current.filter((f) => f.id !== panelId);
        formPanelsRef.current = next;
        setFormPanels(next);
        saveDockArrangement();
        return;
      }
      const target = panels.find((pn) => pn.id === panelId);
      if (!target || !target.visible) return;
      pushActivity(`Closed panel “${target.title}”`, {
        label: `closing panel “${target.title}”`,
        run: () => replacePanel(panelId, (pn) => ({ ...pn, visible: true })),
      });
      replacePanel(panelId, (pn) => ({ ...pn, visible: false }));
    },
    onLayoutChange: () => {
      if (dockSyncingRef.current) return;
      saveDockArrangement();
    },
    onMaximizedChange: (panelId) => {
      if (dockSyncingRef.current) return;
      if ((panelId ?? "") !== (maximizedId ?? "")) setMaximizedId(panelId);
    },
  };
  dockBridge.current = {
    panelById: (id) => panels.find((pn) => pn.id === id),
    canBack: (panelId) => (panelBackStacks[panelId]?.length ?? 0) > 0 || (formPanelsRef.current.some((f) => f.id === panelId) && formNavStack.length > 0),
    isMaximized: (panelId) => {
      if (!panelId) return false;
      // Live engine state first (see the maximize case in
      // headerAction): the saved id can lag the framework by a
      // render; the panel api cannot. A floating panel's maximized
      // state is the dashboard's own (the engine's is grid-only),
      // held in floatingMaxRef.
      const live = dockApiRef.current?.getPanel(panelId);
      return live ? live.api.isMaximized() || floatingMaxRef.current?.panelId === panelId : maximizedId === panelId;
    },
    askFlash: (panelId) => askFlashId === panelId,
    entityCrumb: (panel) => {
      if (panel.entity === "none") return null;
      const kind = (panel.entity === "transactions" ? "transaction" : panel.entity) as RecordKind;
      const model = SERVICE_MODEL.find((m) => m.kind === kind);
      return model ? { label: model.label, kind } : null;
    },
    onCrumbEntity: (kind) => openEntityAsPanel(kind),
    formPanelById: (id) => formPanelsRef.current.find((f) => f.id === id),
    anyTitle: (id) => panels.find((pn) => pn.id === id)?.title ?? formPanelsRef.current.find((f) => f.id === id)?.title,
    formCrumb: (fp) => {
      const kind = fp.kind === "record" ? (fp.recordKind as RecordKind | undefined) : fp.kind === "form" && fp.form && fp.form.entity !== "example" ? (fp.form.entity as RecordKind) : undefined;
      if (!kind) return null;
      const model = SERVICE_MODEL.find((m) => m.kind === kind);
      return model ? { label: model.label, kind } : null;
    },
    renderFormBody: (fp) => {
      if (fp.kind === "record" && fp.recordKind && fp.recordId != null) {
        return (
          <RecordPage
            key={fp.id}
            embedded
            data={data}
            selected={{ kind: fp.recordKind as RecordKind, id: fp.recordId }}
            focusForm={fp.subView ? fp.subView === "form" : clickTarget === "form"}
            onSubViewChange={(open) => {
              // Persist the sub-view with the panel's descriptor
              // in the layout envelope (0.8.4): a reload restores
              // the panel to the sub-view it was left in — the
              // form stays open, the layout stays closed.
              const next = open ? "form" : "layout";
              if (formPanelsRef.current.find((f) => f.id === fp.id)?.subView === next) return;
              persistFormPanels(formPanelsRef.current.map((f) => (f.id === fp.id ? { ...f, subView: next } : f)));
            }}
            onBack={() => goBackFormPanel(fp.id)}
            onClose={() => closeFormPanel(fp.id)}
            onOpen={openRecord}
          />
        );
      }
      if (fp.kind === "form" && fp.form) {
        return <DemoFormScreen key={fp.id} data={data} form={{ action: fp.form.action, entity: fp.form.entity as FormEntity }} />;
      }
      if (fp.kind === "settings") {
        return renderSettings(true, () => closeFormPanel(fp.id));
      }
      if (fp.kind === "query") {
        return (
          <QueryWindow
            key={fp.id}
            embedded
            data={data}
            initialEntity={fp.query?.entity as RecordKind | undefined}
            initialQuery={fp.query?.text}
            initialField={fp.query?.field}
            onClose={() => closeFormPanel(fp.id)}
            onOpen={openRecord}
            onSavedViewsChange={saveSavedViewsList}
            onPromoteView={promoteSavedViewToPanel}
          />
        );
      }
      if (fp.kind === "tree") {
        return <DashboardTree data={data} stacked onOpen={openRecord} onClose={() => closeFormPanel(fp.id)} onStateChange={persistTreeState} />;
      }
      if (fp.kind === "panel" && fp.panelId) {
        const panel = panels.find((pn) => pn.id === fp.panelId);
        if (!panel) return <p className="text-sm text-[var(--dim)]">That panel is no longer in this layout. Close this panel, or reopen the panel in Settings.</p>;
        return (
          <PanelBody
            panel={panel}
            data={data}
            customizing={customizing}
            onOpenRecord={openRecord}
            onToggleTask={(itemIdx) => replacePanel(panel.id, (pn) => ({ ...pn, items: pn.items.map((it, i) => (i === itemIdx ? { ...it, done: !it.done } : it)) }), false)}
            onPanelChange={(pn) => replacePanel(pn.id, () => pn, false)}
            onOpenRelatedPanel={(kind) => openRelatedPanel(kind)}
            onOpenAsPanel={(kind) => openEntityAsPanel(kind)}
          />
        );
      }
      return <p className="text-sm text-[var(--dim)]">This panel's view is no longer available.</p>;
    },
    renderBody: (panel) => (
      <>
        <SupervisorMetaStrip panel={panel} />
        <PanelBody
          panel={panel}
          data={data}
          customizing={customizing}
          onOpenRecord={openRecord}
          onToggleTask={(itemIdx) =>
            replacePanel(panel.id, (pn) => ({ ...pn, items: pn.items.map((it, i) => (i === itemIdx ? { ...it, done: !it.done } : it)) }), false)
          }
          onPanelChange={(pn) => {
            if (pn.mode !== panel.mode || pn.querySpec !== panel.querySpec) pushPanelHistory(panel);
            if (pn.mode !== panel.mode) pushActivity(`Panel “${panel.title}” switched to ${panelModeLabel(pn)} mode`);
            replacePanel(pn.id, () => pn, false);
          }}
          onOpenRelatedPanel={(kind) => openRelatedPanel(kind)}
          onOpenAsPanel={(kind) => openEntityAsPanel(kind)}
        />
        {customizing && (
          <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-[var(--border)] px-1 pt-2.5">
            <ToolBtn label={`Move ${panel.title} earlier`} onClick={() => movePanel(panel.id, -1)}>
              <ArrowUp size={15} aria-hidden />
            </ToolBtn>
            <ToolBtn label={`Move ${panel.title} later`} onClick={() => movePanel(panel.id, 1)}>
              <ArrowDown size={15} aria-hidden />
            </ToolBtn>
            <ToolBtn label={`Edit ${panel.title}`} onClick={() => setEditPanelId(panel.id)}>
              <Pencil size={15} aria-hidden />
            </ToolBtn>
            <ToolBtn label={`Duplicate ${panel.title}`} onClick={() => {
              const idx = panels.findIndex((pn) => pn.id === panel.id);
              const copy: Panel = { ...panel, id: uid(), title: `${panel.title} copy` };
              const next = [...panels];
              next.splice(idx + 1, 0, copy);
              persist(next);
            }}>
              <Copy size={15} aria-hidden />
            </ToolBtn>
            <ToolBtn label={`Delete ${panel.title}`} onClick={() => {
              const before = panels;
              pushActivity(`Deleted panel “${panel.title}”`, { label: `deleting panel “${panel.title}”`, run: () => persist(before) });
              persist(panels.filter((pn) => pn.id !== panel.id));
            }}>
              <Trash2 size={15} aria-hidden />
            </ToolBtn>
          </div>
        )}
      </>
    ),
    headerAction: (action, panelId) => {
      const api = dockApiRef.current;
      const panel = panelId ? panels.find((pn) => pn.id === panelId) : undefined;
      const dockPanelObj = panelId ? api?.getPanel(panelId) : undefined;
      switch (action) {
        case "back":
          if (panelId) {
            if (formPanelsRef.current.some((f) => f.id === panelId)) goBackFormPanel(panelId);
            else panelGoBack(panelId);
          }
          break;
        case "dockLeft":
        case "dockRight": {
          if (!panel) break;
          const idx = shownPanels.findIndex((pn) => pn.id === panel.id);
          const neighbor = shownPanels[action === "dockLeft" ? idx - 1 : idx + 1];
          if (!neighbor) break;
          dockPanel(panel.id, neighbor.id, action === "dockLeft" ? "left" : "right");
          const neighborObj = api?.getPanel(neighbor.id);
          if (dockPanelObj && neighborObj) {
            try {
              dockPanelObj.api.moveTo({ group: neighborObj.group, position: action === "dockLeft" ? "left" : "right" });
            } catch {
              // The facade order still changed; the engine position
              // follows on the next rebuild.
            }
          }
          break;
        }
        case "undock": {
          // Undock floats the panel as its own window on the desktop
          // (a Dockview floating group) at a cascaded offset — it
          // stays a top-level panel, never a panel-in-panel.
          if (!dockPanelObj) break;
          const idx = shownPanels.findIndex((pn) => pn.id === panelId);
          const g = overlapPanelGeometry(panel ?? shownPanels[Math.max(0, idx)]!, Math.max(0, idx), DASHBOARD_BEHAVIOR.overlap);
          api?.addFloatingGroup(dockPanelObj, { x: g.x + 24, y: g.y + 24, width: g.w, height: g.h });
          if (panel) pushActivity(`Undocked panel “${panel.title}” into its own window`);
          break;
        }
        case "maximize": {
          if (!dockPanelObj || !panelId) break;
          if (dockPanelObj.api.location.type === "floating") {
            // Floating (Overlap) panels: the engine's maximize is
            // grid-only — a silent no-op here — so the dashboard
            // runs its own maximize / restore over the facade's
            // geometry rules (fill the whole dashboard area;
            // restore returns the exact previous cascade position
            // and size). The saved maximized id is written exactly
            // as for a grid maximize, so the state persists.
            if (floatingMaxRef.current?.panelId === panelId) {
              restoreFloatingMaximize();
              setMaximizedId(null);
            } else {
              applyFloatingMaximize(panelId);
              setMaximizedId(panelId);
            }
            break;
          }
          // Decide from the ENGINE's live state, not the saved
          // maximized id: the saved id is React state that can lag
          // a beat behind the framework (its save is async), and a
          // toggle decided from it calls maximize() on an already
          // maximized panel — a silent no-op that reads as a dead
          // button. The panel api knows its own state.
          if (dockPanelObj.api.isMaximized()) dockPanelObj.api.exitMaximized();
          else dockPanelObj.api.maximize();
          break;
        }
        case "editQuery":
          if (panel && (panel.type === "query" || panel.entity !== "none")) setQueryEditPanelId(panel.id);
          break;
        case "refresh":
          invalidate();
          break;
        case "export":
          if (panel) exportPanel(panel, data);
          break;
        case "close":
          if (panelId && formPanelsRef.current.some((f) => f.id === panelId)) closeFormPanel(panelId);
          else if (dockPanelObj) dockPanelObj.api.close();
          else if (panel) replacePanel(panel.id, (pn) => ({ ...pn, visible: false }));
          break;
      }
    },
  };

  // ------------------------------------------------ floating maximize
  // Overlap panels live in floating groups, and the engine's
  // maximize covers grid groups only (for a floating group it
  // returns without doing anything), so a floating panel's
  // maximize / restore is the dashboard's own pair, built on the
  // facade's geometry rules — against the MEASURED shell box
  // (0.8.3, retargeted 0.8.6): maximize re-anchors the group to
  // fill the shell box exactly — header and close control at the
  // shell's top, below the app top bar, and the fill ends exactly
  // at the shell's bottom — and restore re-anchors it to the
  // exact geometry captured at the moment of maximizing (the
  // session rule, sessionRestoreGeometry). While maximized, a
  // container resize re-applies the fill to the new shell box
  // (0.8.6, remaximizedRequest). The pre-maximize geometry is
  // measured from the panel's live overlay element against the
  // area and held in floatingMaxRef; neither direction writes
  // the panel's saved geometry, so restore is exact by
  // construction. The serialized-arrangement read below survives
  // only as a fallback for a panel whose overlay element cannot
  // be measured.
  const floatingGeometryOf = (api: DockviewApi, panelId: string): { x: number; y: number; width: number; height: number } | null => {
    try {
      const fg = (api.toJSON().floatingGroups ?? []).find((f) => f.data?.views?.includes(panelId));
      if (!fg) return null;
      const pos = fg.position as { left?: number; top?: number; right?: number; bottom?: number; width: number; height: number };
      return {
        x: typeof pos.left === "number" ? pos.left : Math.max(0, api.width - (pos.right ?? 0) - pos.width),
        y: typeof pos.top === "number" ? pos.top : Math.max(0, api.height - (pos.bottom ?? 0) - pos.height),
        width: pos.width,
        height: pos.height,
      };
    } catch {
      // An unreadable arrangement falls back to the panel's
      // cascade geometry (the caller substitutes it).
      return null;
    }
  };
  // The panel's LIVE floating geometry in page coordinates
  // (0.8.3): the bounding box of the floating overlay element the
  // engine actually rendered — measured, never reconstructed from
  // the serialized arrangement (whose anchor semantics made
  // Restore land ~185px below the pre-maximize cascade slot on the
  // hosted demo). Null when the panel has no floating overlay.
  const liveFloatingGeometry = (panelId: string): { x: number; y: number; width: number; height: number } | null => {
    try {
      const p = dockApiRef.current?.getPanel(panelId);
      const groupEl = (p?.group as unknown as { element?: HTMLElement } | undefined)?.element;
      const overlayEl = groupEl?.closest(".dv-resize-container");
      if (!overlayEl) return null;
      const r = overlayEl.getBoundingClientRect();
      if (!(r.width > 0) || !(r.height > 0)) return null;
      return { x: r.left, y: r.top, width: r.width, height: r.height };
    } catch {
      return null;
    }
  };
  const fallbackFloatingGeometry = (panelId: string): { x: number; y: number; width: number; height: number } => {
    const pn = panels.find((x) => x.id === panelId);
    if (pn) {
      const g = overlapPanelGeometry(pn, Math.max(0, panels.filter((x) => x.visible).findIndex((x) => x.id === panelId)), DASHBOARD_BEHAVIOR.overlap);
      return { x: g.x, y: g.y, width: g.w, height: g.h };
    }
    const step = (Math.max(0, formPanelsRef.current.findIndex((f) => f.id === panelId)) % 8) * DASHBOARD_BEHAVIOR.overlap.cascadeStepPx;
    return {
      x: DASHBOARD_BEHAVIOR.overlap.originPx + step,
      y: DASHBOARD_BEHAVIOR.overlap.originPx + step,
      width: DASHBOARD_BEHAVIOR.overlap.defaultPanelWidthPx,
      height: DASHBOARD_BEHAVIOR.overlap.defaultPanelHeightPx,
    };
  };
  const restoreFloatingMaximize = () => {
    const cur = floatingMaxRef.current;
    if (!cur) return;
    floatingMaxRef.current = null;
    maxAppliedSizeRef.current = null;
    const api = dockApiRef.current;
    const p = api?.getPanel(cur.panelId);
    if (api && p && p.api.location.type === "floating") {
      // Restore is EXACT (0.8.3): the geometry captured at the
      // moment of maximizing goes back unchanged — the session
      // rule (0.8.6, sessionRestoreGeometry) re-clamps it only
      // when the desktop area has a different SIZE at restore
      // time than at capture (however many resizes were
      // re-applied to the fill in between), so the panel still
      // lands fully inside the desktop it returns to.
      let back: { x: number; y: number; width: number; height: number } = cur.restore;
      const area = measureDesktopArea();
      if (area) {
        back = sessionRestoreGeometry(cur, area);
      } else if (api.width !== cur.areaWidth || api.height !== cur.areaHeight) {
        back = restoredFloatingGeometry({ id: cur.panelId, ...cur.restore }, { width: api.width, height: api.height });
      }
      try {
        api.addFloatingGroup(p.group, { x: back.x, y: back.y, width: back.width, height: back.height });
      } catch {
        // best-effort: the panel keeps its current geometry
      }
    }
    notifyFloatingMax();
  };
  const applyFloatingMaximize = (panelId: string) => {
    const api = dockApiRef.current;
    const p = api?.getPanel(panelId);
    if (!api || !p || p.api.location.type !== "floating") return;
    if (api.width <= 0 || api.height <= 0) return;
    // Only one panel fills the desktop at a time: a different
    // floating-maximized panel restores first.
    if (floatingMaxRef.current && floatingMaxRef.current.panelId !== panelId) restoreFloatingMaximize();
    if (floatingMaxRef.current?.panelId === panelId) return;
    // Capture the EXACT pre-maximize geometry (0.8.3): measured
    // from the panel's live overlay element against the measured
    // desktop area, held in desktop-area space (scroll-invariant)
    // with the area's size at capture. The serialized arrangement
    // / cascade geometry are fallbacks for an unmeasurable panel.
    const area = measureDesktopArea();
    const live = area ? liveFloatingGeometry(panelId) : null;
    const captured = live && area ? desktopSpaceGeometry(live, area) : (floatingGeometryOf(api, panelId) ?? fallbackFloatingGeometry(panelId));
    floatingMaxRef.current = floatingMaximizeSession(panelId, captured, area ?? { width: api.width, height: api.height });
    // The fill is the SHELL box exactly (0.8.6): the shell now
    // fills its desktop-region container (the flex height
    // chain), so the shell box is the visible desktop box, and
    // the request — the shell box converted through the shell's
    // own origin (maximizedRequestGeometry) — is the plain
    // {0, 0, width, height} fill of the shell, bottom edge
    // included. Unmeasured, the engine's reported size is the
    // fallback.
    const full = area ? maximizedRequestGeometry(area, area) : maximizedFloatingGeometry({ width: api.width, height: api.height });
    try {
      api.addFloatingGroup(p.group, { x: full.x, y: full.y, width: full.width, height: full.height });
    } catch {
      floatingMaxRef.current = null;
      return;
    }
    maxAppliedSizeRef.current = area ? { width: area.width, height: area.height } : { width: api.width, height: api.height };
    notifyFloatingMax();
    // Self-correction LOOP (0.8.5, retargeted at the shell box
    // in 0.8.6): measure the LIVE overlay against the shell box
    // on the next frame and, while any edge — the top included,
    // checked exactly like the other three — is off by more
    // than a pixel, re-anchor with the next corrected request
    // (nextMaximizeCorrection, from the LAST request) and
    // measure again, bounded at four steps.
    if (area) runMaximizeCorrection(panelId, full);
  };
  // The maximize self-correction loop (0.8.6): shared by the
  // initial maximize and by every resize re-application, so a
  // re-applied fill converges on the new shell box exactly the
  // way the first fill converged on the old one.
  const runMaximizeCorrection = (panelId: string, initialRequest: { x: number; y: number; width: number; height: number }) => {
    let requested = initialRequest;
    let steps = 0;
    const step = () => {
      if (floatingMaxRef.current?.panelId !== panelId) return;
      const targetNow = measureDesktopArea();
      const liveNow = liveFloatingGeometry(panelId);
      const pNow = dockApiRef.current?.getPanel(panelId);
      if (!targetNow || !liveNow || !pNow || pNow.api.location.type !== "floating") return;
      const next = nextMaximizeCorrection(requested, liveNow, targetNow);
      if (!next) return;
      requested = next;
      try {
        dockApiRef.current?.addFloatingGroup(pNow.group, { x: next.x, y: next.y, width: next.width, height: next.height });
      } catch {
        // best-effort: the current geometry stands
        return;
      }
      steps += 1;
      if (steps < 4) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
  // Re-apply the maximized fill to the CURRENT shell box
  // (0.8.6): while a floating panel is maximized, a container
  // resize — the data tree opening / closing beside the desktop,
  // a window resize — re-derives the fill from the fresh shell
  // box (the session rule remaximizedRequest) instead of
  // leaving the panel at the size it was maximized at. The
  // session's captured restore geometry is NOT touched, so
  // Restore still returns the pre-maximize geometry exactly.
  // Driven by the ResizeObserver effect below through
  // reapplyFloatingMaxRef.
  const reapplyFloatingMaximize = () => {
    const session = floatingMaxRef.current;
    if (!session) return;
    const api = dockApiRef.current;
    const p = api?.getPanel(session.panelId);
    if (!api || !p || p.api.location.type !== "floating") return;
    const area = measureDesktopArea();
    if (!area) return;
    const applied = maxAppliedSizeRef.current;
    // Within a pixel of the last application the fill already
    // matches (the geometry rules' own tolerance): a sub-pixel
    // layout wobble — a scrollbar toggling at the page-height
    // boundary, a fractional flex height — must not re-anchor
    // the panel, or the re-application's own layout effect can
    // feed the next resize event and the two chase each other
    // forever.
    if (applied && Math.abs(applied.width - area.width) <= 1 && Math.abs(applied.height - area.height) <= 1) return;
    maxAppliedSizeRef.current = { width: area.width, height: area.height };
    const request = remaximizedRequest(session, area, area);
    try {
      api.addFloatingGroup(p.group, { x: request.x, y: request.y, width: request.width, height: request.height });
    } catch {
      // best-effort: the current geometry stands
      return;
    }
    runMaximizeCorrection(session.panelId, request);
  };
  reapplyFloatingMaxRef.current = reapplyFloatingMaximize;
  // (The ResizeObserver that drives the re-application is
  // registered with the other effects, before the loading
  // returns — it calls through reapplyFloatingMaxRef.)

  // ------------------------------------------------ close all / others
  // The bulk closes (0.8.2): the View menu's "Close all panels",
  // the Data Tree's "Open forms" Close all, and a tab's right-click
  // "Close others" / "Close all". Target sets come from the
  // facade's pure rules (panelIdsForCloseAll /
  // panelIdsForCloseOthers), and every close goes through the same
  // path as that panel's own close control: a form panel through
  // closeFormPanel; a dashboard panel through an accumulated
  // layout save (visible: false — close hides, never deletes) with
  // the engine removal under the sync guard, writing the same
  // per-panel activity entries (with the same reopen undo) the
  // engine's remove handler writes for a single close.
  const closeDashboardPanels = (ids: string[]) => {
    const targets = panels.filter((pn) => pn.visible && ids.includes(pn.id));
    if (targets.length === 0) return;
    const clearingMax = maximizedId != null && targets.some((pn) => pn.id === maximizedId);
    if (clearingMax) {
      const mp = panels.find((pn) => pn.id === maximizedId);
      if (mp) pushActivity(`Restored panel “${mp.title}”`);
    }
    const closedState = panels.map((pn) => (targets.some((t) => t.id === pn.id) ? { ...pn, visible: false } : pn));
    for (const pn of targets) {
      pushActivity(`Closed panel “${pn.title}”`, {
        label: `closing panel “${pn.title}”`,
        run: () => persist(closedState.map((x) => (x.id === pn.id ? { ...x, visible: true } : x)), false),
      });
    }
    // ONE save carries the closed panels and the cleared maximized
    // id together, and it is issued BEFORE the engine removal: the
    // removal's own events (active-panel changes as the engine
    // hands activation to the next panel) are sync-guarded, so no
    // stale snapshot can land after this save and resurrect a
    // panel the bulk close just closed.
    saveLayout.mutate({
      panels: closedState,
      density: data.density,
      panelCount: data.panelCount,
      markCustomized: false,
      ...(clearingMax ? { maximizedPanelId: "" } : {}),
    });
    const api = dockApiRef.current;
    if (api) {
      dockSyncingRef.current = true;
      try {
        for (const pn of targets) {
          const p = api.getPanel(pn.id);
          if (p) {
            try {
              api.removePanel(p);
            } catch {
              // already gone — the saved state above is authoritative
            }
          }
        }
      } finally {
        dockSyncingRef.current = false;
      }
    }
    saveDockArrangement();
  };
  const closeAllForms = () => {
    for (const id of panelIdsForCloseAll(formPanelsRef.current.map((f) => f.id))) closeFormPanel(id);
  };
  const closeAllPanels = () => {
    bulkCloseRef.current = true;
    try {
      closeAllForms();
      closeDashboardPanels(panelIdsForCloseAll(panels.filter((pn) => pn.visible).map((pn) => pn.id)));
    } finally {
      bulkCloseRef.current = false;
    }
  };
  const closeOtherPanels = (keepPanelId: string) => {
    bulkCloseRef.current = true;
    try {
      for (const id of panelIdsForCloseOthers(formPanelsRef.current.map((f) => f.id), keepPanelId)) closeFormPanel(id);
      closeDashboardPanels(panelIdsForCloseOthers(panels.filter((pn) => pn.visible).map((pn) => pn.id), keepPanelId));
    } finally {
      bulkCloseRef.current = false;
    }
  };

  // Cascade the panels' floating groups (the View menu's Cascade
  // panels item): the facade routine staggers positions at restored
  // sizes, the result persists into each panel's saved geometry, and
  // the engine arrangement is rebuilt so floating groups land exactly
  // there. Sizes are never touched by cascading. The cascade runs
  // against the MEASURED desktop area (0.8.3): slots start at the
  // area element's own top-left corner and clamp fully inside its
  // box, computed in page space (cascadeFloatingGroupsInArea) and
  // converted back to the engine's area-relative space for the
  // saved geometry — so the first panel lands at the top of the
  // desktop area, never above it under the app top bar, however the
  // host's chrome offsets the area. Unmeasured, the 0.8.2
  // engine-size clamp is the fallback. The rebuild reads the
  // cascaded panel list itself, not the pre-cascade render's list,
  // so the clamped positions are what the engine actually gets.
  const cascadePanels = () => {
    const visible = panels.filter((pn) => pn.visible);
    const api = dockApiRef.current;
    const area = measureDesktopArea();
    const geoms = visible.map((pn, i) => {
      const g = overlapPanelGeometry(pn, i, DASHBOARD_BEHAVIOR.overlap);
      return { id: pn.id, x: g.x, y: g.y, width: g.w, height: g.h };
    });
    const cascaded = area
      ? cascadeFloatingGroupsInArea(geoms.map((g) => pageSpaceGeometry(g, area)), area, { originPx: DASHBOARD_BEHAVIOR.overlap.originPx, stepPx: DASHBOARD_BEHAVIOR.overlap.cascadeStepPx, wrapAfter: 6 }).map((g) => desktopSpaceGeometry(g, area))
      : cascadeFloatingGroups(geoms, {
          originPx: DASHBOARD_BEHAVIOR.overlap.originPx,
          stepPx: DASHBOARD_BEHAVIOR.overlap.cascadeStepPx,
          wrapAfter: 6,
          ...(api && api.width > 0 && api.height > 0 ? { viewportWidth: api.width, viewportHeight: api.height } : {}),
        });
    const byId = new Map(cascaded.map((g) => [g.id, g]));
    const nextPanels = panels.map((pn) => {
      const g = byId.get(pn.id);
      return g ? { ...pn, posX: g.x, posY: g.y, winWidth: g.width, winHeight: g.height } : pn;
    });
    persist(nextPanels, false);
    if (api && activeLayoutMode === "overlap") {
      dockSyncingRef.current = true;
      try {
        api.clear();
        buildDockLayoutInto(api, nextPanels, "overlap", area);
        const combinedIds = [...visible.map((pn) => pn.id), ...formPanelsRef.current.map((f) => f.id)];
        formPanelsRef.current.forEach((fp, i) => addFormPanelInto(api, fp, visible.length + i, combinedIds, "overlap", area));
        dockSigRef.current = `${activeLayoutMode}|${combinedIds.join(",")}`;
      } finally {
        dockSyncingRef.current = false;
      }
    }
    pushActivity("Cascaded the panels on the desktop");
  };

  // The engine's ready event: restore the saved arrangement when one
  // exists (a v2 envelope whose panels all still exist), otherwise
  // build the arrangement from the panels and the layout mode — the
  // migration path for pre-Dockview layouts, which arrive with no
  // saved arrangement at all. Then wire the framework's events: the
  // active-panel event drives the active panel (and Ask's target),
  // panel removal is a close (hide, never delete), layout changes
  // persist the arrangement, and maximize changes persist the
  // maximized panel — all through the handlers ref, under the
  // syncing guard while the restore itself runs.
  const onDockReady = (event: DockviewReadyEvent) => {
    const api = event.api;
    dockApiRef.current = api;
    dockSyncingRef.current = true;
    try {
      const saved = parseDockviewLayout(data.dockviewLayout);
      let restored = false;
      if (!saved.migrated && !saved.reset && saved.envelope.dockview) {
        try {
          api.fromJSON(saved.envelope.dockview as SerializedDockview);
          // The restored arrangement is only trusted when every
          // panel it names still exists in the layout.
          restored = api.panels.every((p) => panels.some((pn) => pn.id === p.id) || formPanelsRef.current.some((f) => f.id === p.id));
          if (!restored) api.clear();
        } catch {
          restored = false;
          try {
            api.clear();
          } catch {
            // an empty engine is already the reset state
          }
        }
      }
      if (!restored) buildDockLayoutInto(api, panels, activeLayoutMode, measureDesktopArea());
      // Reconcile: add any visible panel the arrangement lacks —
      // dashboard panels and form panels alike (the form panels may
      // have just migrated in from the legacy workspace state).
      const visibleNow = panels.filter((pn) => pn.visible);
      visibleNow.forEach((pn, i) => {
        if (!api.getPanel(pn.id)) addDockPanelInto(api, pn, i, visibleNow, activeLayoutMode, measureDesktopArea());
      });
      const combinedNow = [...visibleNow.map((pn) => pn.id), ...formPanelsRef.current.map((f) => f.id)];
      formPanelsRef.current.forEach((fp, i) => {
        if (!api.getPanel(fp.id)) addFormPanelInto(api, fp, visibleNow.length + i, combinedNow, activeLayoutMode, measureDesktopArea());
      });
      if (maximizedId) {
        const p = api.getPanel(maximizedId);
        if (p) {
          try {
            // A floating panel restores through the dashboard's own
            // floating maximize (the engine's is grid-only); its
            // restore geometry is the arrangement's own, read by
            // applyFloatingMaximize before it re-anchors the group.
            if (p.api.location.type === "floating") applyFloatingMaximize(maximizedId);
            else api.maximizeGroup(p);
          } catch {
            // maximize is best-effort on restore
          }
        }
      }
      // The saved active panel comes back ACTIVE and IN FRONT
      // (0.8.4): activatePanelInEngine cycles activation when the
      // restored arrangement already has it active, so its floating
      // overlay is raised above the panels restored around it.
      if (data.activePanelId) activatePanelInEngine(data.activePanelId);
    } finally {
      dockSyncingRef.current = false;
    }
    dockSigRef.current = `${activeLayoutMode}|${[...panels.filter((pn) => pn.visible).map((pn) => pn.id), ...formPanelsRef.current.map((f) => f.id)].join(",")}`;
    api.onDidActivePanelChange((e) => {
      if (e.panel) dockHandlersRef.current?.onActivePanel(e.panel.id);
    });
    api.onDidRemovePanel((e) => dockHandlersRef.current?.onRemovePanel(e.id));
    api.onDidLayoutChange(() => dockHandlersRef.current?.onLayoutChange());
    api.onDidMaximizedGroupChange((e) => {
      dockHandlersRef.current?.onMaximizedChange(e.isMaximized ? (e.group.activePanel?.id ?? null) : null);
    });
    setDockReadyTick((t) => t + 1);
  };

  // Settings as its own separate panel: Settings opens as a form
  // panel in the Dockview engine, where it stays open alongside the
  // other panels instead of covering the page as a sheet. Opening
  // it again focuses its panel (the reuse rule).
  const openSettingsPanel = () => {
    openFormPanel(formPanelForSettings("Settings"));
    setSettingsOpen(false);
    requestAnimationFrame(() => document.getElementById("desktop")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };

  // The one active panel: recorded in the settings whenever a
  // panel is clicked, and restored as the active panel on load.
  const setActivePanel = (id: string) => {
    if (data.activePanelId === id) return;
    saveLayout.mutate({ panels, density: data.density, panelCount: data.panelCount, markCustomized: false, activePanelId: id });
  };

  // Panel Back stacks (session state, not layout): before a panel's
  // view changes — a mode switch or a query edit — the panel as it
  // was is pushed onto its stack, and the Back link in its header
  // pops the snapshot back. Back never leaves the panel.
  const pushPanelHistory = (panel: Panel) => setPanelBackStacks((s) => pushPanelSnapshot(s, panel));
  const panelGoBack = (id: string) => {
    const { panel: prev, stacks } = popPanelSnapshot(panelBackStacks, id);
    if (!prev) return;
    setPanelBackStacks(stacks);
    replacePanel(id, () => prev, false);
    pushActivity(`Went back in panel “${prev.title}”`);
  };

  // Ask highlight: while Ask acts on a panel, that panel is flashed —
  // a strong accent ring plus an "Ask" marker in its header — and
  // scrolled into view, so the user sees exactly what Ask is
  // touching. The flash clears itself after a few seconds.
  const flashPanel = (id: string) => {
    setAskFlashId(id);
    // Ask highlights the panel it acts on: the engine makes it the
    // active panel (its active-panel event fires, the tab highlights)
    // and the flash marker renders in its content until it clears.
    dockApiRef.current?.getPanel(id)?.api.setActive();
    if (askFlashTimer.current) window.clearTimeout(askFlashTimer.current);
    askFlashTimer.current = window.setTimeout(() => setAskFlashId(null), 3200);
    requestAnimationFrame(() => document.getElementById("desktop")?.scrollIntoView({ behavior: "smooth", block: "center" }));
  };

  // Query builder maximize (item: the builder takes the workspace):
  // while the per-panel query builder is maximized, every other
  // panel is HIDDEN (not rendered) — the desktop shows only a note —
  // and restoring the builder renders them again exactly as they
  // were, because maximizing never writes layout state.
  const queryBuilderSolo = queryEditPanelId != null && queryBuilderFull;

  // The example form: a standalone form (declared as ExampleForm
  // in SCREEN_FORMS) opened as a form panel in the engine so the
  // form interface can be tried out — every field type, sections,
  // and the form builder. One Example form, one panel: reopening
  // focuses it.
  const openExampleForm = () => {
    openFormPanel(formPanelForForm("example", "create", "Example form — try the interface"));
    requestAnimationFrame(() => document.getElementById("desktop")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };

  // The Ask panel's agentic-interface actions: each one is one of the
  // AGENT_METHODS (controller.ts) carried out through the same state
  // and mutations the UI itself uses.
  const askAgentActions: AskAgentActions = {
    openInWorkspace: (kind, id) => {
      // One record, one panel: the record's form panel is focused
      // if it is already open — a second copy is never opened.
      openFormPanel(formPanelForRecord(kind, id, recordTitle(kind, id)));
    },
    openQueryInWorkspace: () => {
      // The Query View is a panel of its own on the desktop — Ask
      // shows that panel; it never opens a query tab in a window.
      showQueryPanel();
    },
    openQueryForEntity: (entity) => {
      const qp = panels.find((pn) => pn.type === "query");
      if (qp) {
        replacePanel(qp.id, (pn) => ({
          ...pn,
          visible: true,
          querySpec: { entity, text: "", field: "", createdDaysAgo: null, view: "list" as const, group: "", sqlView: "", related: "", savedView: "", conditions: [] },
        }));
      } else {
        persist([...panels, { ...makePanel("query"), title: "Query View", querySpec: { entity, text: "", field: "", createdDaysAgo: null, view: "list" as const, group: "", sqlView: "", related: "", savedView: "", conditions: [] } }], false);
      }
      requestAnimationFrame(() => document.getElementById("desktop")?.scrollIntoView({ behavior: "smooth", block: "start" }));
    },
    showQueryInViewPanel: ({ kind, text, field, createdDaysAgo }) => {
      const qp = panels.find((pn) => pn.type === "query");
      if (qp) {
        replacePanel(qp.id, (pn) => ({
          ...pn,
          visible: true,
          querySpec: { entity: kind, text, field, createdDaysAgo, view: pn.querySpec?.view ?? "list", group: "", sqlView: "", related: "", savedView: "", conditions: [] },
        }));
      } else {
        persist([...panels, { ...makePanel("query"), title: "Query View", querySpec: { entity: kind, text, field, createdDaysAgo, view: "list" as const, group: "", sqlView: "", related: "", savedView: "", conditions: [] } }], false);
      }
      requestAnimationFrame(() => document.getElementById("desktop")?.scrollIntoView({ behavior: "smooth", block: "start" }));
      return true;
    },
    // Deliver a query result as a panel in the layout: a query-type
    // panel carrying the declared query spec (entity, search text /
    // field, created-date condition). It persists with the layout like
    // every panel; its list/chart toggle, group filter, and Excel
    // export live on the panel itself.
    addQueryPanel: ({ kind, text, field, createdDaysAgo, title }) => {
      // Same panel again = same panel, never a duplicate: a query
      // panel with the same spec (entity + text + field + created
      // window) is already that panel — reopening its link retains
      // its layout and settings, makes it visible, and brings it to
      // the front of the overlap stack.
      const existing = panels.find(
        (p) =>
          p.type === "query" &&
          p.querySpec != null &&
          p.querySpec.entity === kind &&
          p.querySpec.text === text &&
          p.querySpec.field === field &&
          p.querySpec.createdDaysAgo === createdDaysAgo,
      );
      if (existing) {
        const topZ = Math.max(1, ...panels.map((p) => p.z));
        persist(panels.map((p) => (p.id === existing.id ? { ...p, visible: true, z: topZ + 1 } : p)), false);
        flashPanel(existing.id);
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
        querySpec: { entity: kind, text, field, createdDaysAgo, view: "list", group: "", sqlView: "", related: "", savedView: "", conditions: [] },
      };
      persist([...base, panel], false);
      flashPanel(panel.id);
      return true;
    },
    openSettingsPanel: () => openSettingsPanel(),
    applyRoleTemplate: (role) => {
      const rt = data.roleTemplates.find((r) => r.role.toLowerCase() === role.trim().toLowerCase());
      if (!rt) return false;
      applyRoleTemplate.mutate({ role: rt.role });
      return true;
    },
    setLayoutMode: (mode) => {
      saveLayout.mutate({ panels, density: data.density, panelCount: data.panelCount, markCustomized: false, layoutMode: mode });
      setWorkspaceShown(true);
    },
    cascadeWindows: () => cascadeFormPanels(),
    tileWindows: () => cascadeFormPanels(),
    addPanelOfType: (type) => persist([...panels, makePanel(type)]),
    setPanelMode: (titleFragment, mode) => {
      const target = panels.find((pn) => pn.title.toLowerCase().includes(titleFragment.trim().toLowerCase()));
      if (!target) return false;
      pushPanelHistory(target);
      flashPanel(target.id);
      persist(panels.map((pn) => (pn.id === target.id ? { ...pn, mode } : pn)), false);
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
      // The search opens as a Query form panel in the engine with
      // the search already run; the entity's dashboard panel (when
      // the layout has one) is flashed so the list is in view too.
      openFormPanel({
        id: `form-query-${kind}-${field}-${term}`.slice(0, 80),
        kind: "query",
        title: `Search: ${term}`,
        query: { entity: kind, text: term, field },
      });
      const panel =
        panels.find((x) =>
          kind === "master"
            ? x.type === "master" || x.entity === "master"
            : kind === "transaction"
              ? x.type === "transactions" || x.entity === "transactions"
              : kind === "activity"
                ? x.type === "activity" || x.entity === "activity"
                : x.entity === "linked",
        ) ?? (kind === "linked" ? panels.find((x) => x.type === "master") : undefined);
      if (panel && panel.visible) flashPanel(panel.id);
    },
    // Spawn a whole layout in one command: the record's own form
    // panel plus its related records' form panels — each its own
    // Dockview panel (tabs/groups in the one engine), no clicking
    // through windows one by one.
    spawnRelatedLayout: (kind, id) => {
      const descs: FormPanelDescriptor[] = [formPanelForRecord(kind, id, recordTitle(kind, id))];
      if (kind === "master") {
        const master = data.masterRecords.find((x) => x.id === id);
        for (const l of master?.linked.slice(0, 4) ?? []) descs.push(formPanelForRecord("linked", l.id, recordTitle("linked", l.id)));
      }
      if (kind === "linked") {
        const owner = data.masterRecords.find((x) => x.linked.some((l) => l.id === id));
        if (owner) descs.push(formPanelForRecord("master", owner.id, recordTitle("master", owner.id)));
      }
      for (const d of descs) openFormPanel(d);
      return descs.length;
    },
    // The demo MVC form pages live in the layout like everything
    // else: the agent opens them as form panels in the engine.
    openDemoForm: (action, entity) => {
      openFormPanel(formPanelForForm(entity, action, action === "create" ? `Add ${entity} — form` : `Modify ${entity} — form`));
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

  // Opening a related entity from an entity-based panel mode
  // (Lookup / Graph): the related entity opens in the Query View
  // panel — results stay inside the Query view; no extra result
  // panel is spawned on the desktop.
  const openRelatedPanel = (kind: RecordKind) => {
    askAgentActions.openQueryForEntity(kind);
  };

  // Load an entity as an extra panel on the dashboard — the
  // click-through target for entities with no MVC link (they
  // cannot open a form in a window): a new panel in this same
  // window, alongside the current view, never replacing it.
  const openEntityAsPanel = (kind: RecordKind) => {
    const label = SERVICE_MODEL.find((sv) => sv.kind === kind)?.label ?? kind;
    askAgentActions.addQueryPanel({ kind, text: "", field: "", createdDaysAgo: null, title: `${label} — panel`.slice(0, 80) });
  };

  return (
    <div
      className="flex min-h-screen flex-col bg-[var(--bg)] text-[var(--text)]"
      data-background={backgroundOf(data.background) === "system" ? undefined : backgroundOf(data.background)}
      style={{ "--accent": scheme.accent, "--on-accent": scheme.onAccent } as React.CSSProperties}
    >
      <SafeAreaTopScrim backgroundColor="var(--bg)" />

      {/* Toolbar: active template + customize + settings */}
      <header className={`sticky top-0 border-b border-[var(--border)] bg-[var(--bg)]/95 pt-safe backdrop-blur ${menuOpen ? "z-[2000]" : "z-30"}`}>
        <MenuBar
          data={data}
          onMenuOpenChange={setMenuOpen}
          customizing={customizing}
          onToggleCustomize={() => setCustomizing((v) => !v)}
          onAddPanel={() => {
            setCustomizing(true);
            setAddOpen(true);
          }}
          onReset={() => {
            pushActivity("Layout reset to the template default");
            resetLayout.mutate();
          }}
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
            pushActivity(`Loaded template “${data.builtinTemplates.find((x) => x.key === key)?.name ?? key}”`);
            applyTemplate.mutate({ builtinKey: key, customId: null });
          }}
          onApplyCustom={(id) => {
            setSelected(null);
            pushActivity(`Loaded template “${data.customTemplates.find((x) => x.id === id)?.name ?? "custom"}”`);
            applyTemplate.mutate({ builtinKey: null, customId: id });
          }}
          onUnload={() => {
            setSelected(null);
            setMaximizedId(null);
            pushActivity("Returned to the start layout");
            unloadTemplate.mutate();
          }}
          onDensity={(density) => {
            pushActivity(`Density set to ${density}`);
            saveLayout.mutate({ panels, density, panelCount: data.panelCount, markCustomized: false });
          }}
          onLayoutMode={(layoutMode) => {
            const prevMode = layoutModeOf(data.layoutMode);
            pushActivity(`Layout switched to ${layoutMode}`, {
              label: `switching the layout to ${layoutMode}`,
              run: () => saveLayout.mutate({ panels, density: data.density, panelCount: data.panelCount, markCustomized: false, layoutMode: prevMode }),
            });
            // Changing the view redraws ALL windows in the main panel
            // in the new arrangement: the dashboard panels, the form /
            // record windows, the Query panel, and the data window
            // (left in Docked and on the desktop in Overlap; above in
            // Stacked). Showing the workspace makes the redraw visible.
            saveLayout.mutate({ panels, density: data.density, panelCount: data.panelCount, markCustomized: false, layoutMode });
            setWorkspaceShown(true);
          }}
          onOpenSettings={() => setSettingsOpen(true)}
          onOpenSettingsPanel={() => openSettingsPanel()}
          treeOpen={data.dataTreeOpen}
          onToggleTree={() => persistTreeOpen(!data.dataTreeOpen)}
          supervisorOn={callerContextOf(data).supervisor}
          supervisorToggleEnabled={demoSupervisorToggleEnabled() && data.deploymentMode === "demo"}
          onToggleSupervisor={() => {
            const next = !callerContextOf(data).supervisor;
            setDemoSupervisorOverride(next);
            pushActivity(`Supervisor mode ${next ? "on" : "off"} (demo testing toggle)`);
            setSupervisorTick((t) => t + 1);
            notifySupervisorChange();
          }}
          queryOpen={queryPanelOpen}
          onToggleQuery={() => toggleQueryPanel()}
          onTogglePanelVisible={(id, visible) => {
            const pn = panels.find((x) => x.id === id);
            if (pn && !visible)
              pushActivity(`Closed panel “${pn.title}”`, { label: `closing panel “${pn.title}”`, run: () => replacePanel(id, (x) => ({ ...x, visible: true })) });
            replacePanel(id, (x) => ({ ...x, visible }));
          }}
          onCloseAllPanels={() => closeAllPanels()}
          onLookupOpen={(kind, id) => openRecord(kind, id)}
          windows={formPanels.map((f) => ({ id: f.id, title: f.title }))}
          onCascadeWindows={() => cascadeFormPanels()}
          onCascadePanels={() => cascadePanels()}
          onTileWindows={() => cascadeFormPanels()}
          onFocusWindow={(id) => {
            focusFormPanel(id);
            requestAnimationFrame(() => document.getElementById("desktop")?.scrollIntoView({ behavior: "smooth", block: "center" }));
          }}
          onOpenExampleForm={openExampleForm}
          onShowWorkspace={() => {
            setWorkspaceShown(true);
            requestAnimationFrame(() => document.getElementById("desktop")?.scrollIntoView({ behavior: "smooth", block: "start" }));
          }}
        />
        {/* One slim line under the menu bar: the active template's
            name (and Sign out on login copies). No buttons live here
            — Customize is in the View menu and Settings is in the
            Settings menu; the top stays clean. */}
        <div className="mx-auto flex max-w-[1560px] items-center gap-2 px-4 py-1.5 sm:px-6">
          <p className="min-w-0 flex-1 truncate text-sm">
            <span className="font-display font-semibold">{data.activeTemplateName}</span>
          </p>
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
              className="ui-btn-secondary ui-btn-sm shrink-0 gap-1.5"
            >
              Sign out
            </button>
          )}
        </div>
      </header>

      <main className="canvas-grid mx-auto flex min-h-0 w-full max-w-[1560px] flex-1 flex-col px-3 py-4 pb-safe sm:px-6 sm:py-5">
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
            <div className="mb-4 ui-toolbar" role="status">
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
                className="ml-auto ui-btn-secondary ui-btn-sm gap-1.5"
              >
                <X size={13} aria-hidden /> Clear filter
              </button>
            </div>
          )}
          <div className="flex min-h-0 flex-1 flex-col gap-4 lg:flex-row lg:items-stretch">
            {data.dataTreeOpen && (
              <DashboardTree
                data={data}
                onOpen={openRecord}
                onClose={() => persistTreeOpen(false)}
                onStateChange={persistTreeState}
                onAskSubmit={(text) => {
                  queueAskText(text);
                  setAskOpen(true);
                }}
                openForms={openFormEntriesFromFormPanels(formPanels, data.activePanelId ?? "")}
                onFocusForm={(entry) => {
                  focusFormPanel(entry.panelId);
                  requestAnimationFrame(() => document.getElementById("desktop")?.scrollIntoView({ behavior: "smooth", block: "center" }));
                }}
                onCloseAllForms={() => closeAllForms()}
              />
              // When the Data Tree is hidden it is hidden ENTIRELY —
              // no rail or leftover strip. The View menu's Data Tree
              // item toggles it back.
            )}
            <section id="desktop" data-testid="desktop" aria-label="Desktop" className="flex min-h-0 min-w-0 flex-1 flex-col rounded-2xl border border-[var(--border)] bg-[var(--surface-alt)]/40 p-3 sm:p-4" style={{ minHeight: 380 }}>
              {/* No header strip on the Desktop: no title, no panel /
                  window counts, no hidden-panel chips, no jump-to
                  row — the Desktop just shows the panels and windows
                  themselves. A panel is open or closed; closed
                  panels reopen from the View menu / Settings. */}
              {queryBuilderSolo ? (
                <div className="ui-section-card px-5 py-10 text-center" role="status">
                  <p className="font-display text-lg font-semibold">Query builder — maximized</p>
                  <p className="mx-auto mt-1 max-w-md text-sm text-[var(--dim)]">
                    Every other panel is hidden while the query builder is maximized — hidden, not closed. Restore the builder (its green window dot) and every panel comes back exactly as it was: same positions, sizes, and open state.
                  </p>
                </div>
              ) : (              <>
              {/* The panels run on the Dockview engine: docking,
                  floating groups (Overlap), drag / resize, z-order,
                  and maximize are the framework's; the saved panel
                  list stays the content source of truth and the
                  engine's arrangement persists as the versioned
                  dockviewLayout envelope. The renderer is "always" —
                  hidden panels never unmount.
                  The wrapper FILLS the desktop region (0.8.6): the
                  height chain — root flex column, main flex-1, the
                  row stretched, this section a flex column, the
                  wrapper flex-1 — gives the engine shell the
                  region's full box; the old fixed pixel height
                  (640 / the content-derived overlap height) is now
                  only a MINIMUM, kept for short viewports where
                  the page grows and scrolls instead. */}
              <div
                ref={desktopAreaRef}
                className="dockview-desktop min-h-0 flex-1 overflow-hidden rounded-xl border border-[var(--border)]"
                style={{ minHeight: isOverlap ? overlapHeight : 640 }}
                data-engine="dockview"
                data-desktop-area="true"
              >
                <DockviewReact
                  components={DOCK_COMPONENTS}
                  rightHeaderActionsComponent={DockHeaderActions}
                  onReady={onDockReady}
                  defaultRenderer="always"
                  className="dockview-theme-dashboard"
                  getTabContextMenuItems={(params) => [
                    // The engine's tab context menu (0.8.2), with
                    // the dashboard's own bulk closes: "Close all"
                    // here means every panel on the desktop (the
                    // engine's built-in items are group-scoped,
                    // which in Overlap is a single panel), and each
                    // close runs through the same close path as the
                    // panel's own close control.
                    { label: "Close others", action: () => closeOtherPanels(params.panel.id) },
                    { label: "Close all", action: () => closeAllPanels() },
                  ]}
                />
              </div>
              {shownPanels.length === 0 && formPanels.length === 0 && (
                <div className="ui-section-card px-5 py-10 text-center">
                  <p className="font-display text-lg font-semibold">The desktop is empty</p>
                  <p className="mx-auto mt-1 max-w-md text-sm text-[var(--dim)]">
                    Pick a record in the Data Tree dock on the left and its form opens here as a panel. The Query View panel can be shown again from the View menu.
                  </p>
                </div>
              )}
              {customizing && (
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <button type="button" onClick={() => setAddOpen(true)} className="ui-btn-primary gap-2">
                    <Plus size={16} aria-hidden /> Add panel
                  </button>
                </div>
              )}
              </>
              )}
            </section>
          </div>

        </>
        )}
      </main>

      {settingsOpen && renderSettings(false, () => setSettingsOpen(false))}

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
                className="ui-section-card px-3 py-3 text-left"
              >
                <span className="font-display text-sm font-semibold">{TYPE_LABEL[t]}</span>
                <span className="mt-0.5 block font-mono text-[11px] text-[var(--dim)]">{t}</span>
              </button>
            ))}
          </div>
        </Sheet>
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

      {queryEditPanelId &&
        (() => {
          const qp = panels.find((pn) => pn.id === queryEditPanelId);
          if (!qp) return null;
          return (
            <PanelQueryDialog
              panel={qp}
              data={data}
              onClose={() => {
                setQueryEditPanelId(null);
                setQueryBuilderFull(false);
              }}
              onFullChange={setQueryBuilderFull}
              onSave={(spec, view) => {
                pushPanelHistory(qp);
                const prevSpec = qp.querySpec;
                const prevEntity = qp.entity;
                // ONE save carries the panel's new spec AND the
                // named view (0.8.5) — replacing any view of the
                // same name this panel was re-saving — and the
                // dashboard cache updates optimistically in the
                // same interaction, so the panel's filtering and
                // count change immediately, not after a refresh.
                // (Two back-to-back saves raced in 0.8.4: the
                // saved-views save carried the old panel list.)
                const nextPanels = panels.map((pn) =>
                  pn.id === qp.id ? { ...pn, querySpec: spec, entity: spec.entity === "transaction" ? ("transactions" as const) : spec.entity } : pn,
                );
                const nextViews = [...data.savedViews.filter((v) => v.name !== view.name), view].map((v) => ({ ...v, conditions: v.conditions ?? [] }));
                queryClient.setQueryData<Data>(["dashboard"], (old) => (old ? { ...old, panels: nextPanels, savedViews: nextViews } : old));
                saveLayout.mutate({ panels: nextPanels, density: data.density, panelCount: data.panelCount, markCustomized: true, savedViews: nextViews });
                pushActivity(`Saved the query as the view “${view.name}”`);
                pushActivity(`Panel “${qp.title}” query updated from its query builder`, {
                  label: `the query update for panel “${qp.title}”`,
                  run: () => replacePanel(qp.id, (pn) => ({ ...pn, querySpec: prevSpec, entity: prevEntity })),
                });
                setQueryEditPanelId(null);
                setQueryBuilderFull(false);
              }}
            />
          );
        })()}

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
          onTogglePanel={(id, visible) => {
            if (visible) flashPanel(id);
            replacePanel(id, (pn) => ({ ...pn, visible }));
          }}
          onMaximizePanel={(id) => {
            flashPanel(id);
            setMaximizedId(id);
          }}
        />
      ) : (
        <button
          type="button"
          aria-label="Open Ask panel"
          onClick={() => setAskOpen(true)}
          className="fixed right-4 bottom-safe-offset-4 z-[600] ui-btn-primary gap-2 rounded-full shadow-lg"
        >
          <MessageCircle size={17} aria-hidden /> Ask
        </button>
      )}
    </div>
  );
}

// -------------------------------------------------------------- panel card

// Supervisor provenance: in supervisor mode (the library flag),
// a panel shows the metadata behind its view — the underlying
// table and its declared fields, and where the rows come from —
// so a supervisor can see exactly what a panel is presenting.
// Normal mode renders nothing here.
function SupervisorMetaStrip({ panel }: { panel: Panel }) {
  if (!supervisorModeEnabled()) return null;
  const kind = panel.entity !== "none" ? panel.entity : panel.querySpec?.entity;
  if (!kind) return null;
  const model = SERVICE_MODEL.find((s) => s.kind === kind);
  if (!model) return null;
  return (
    <p className="mb-2 rounded-lg border border-dashed border-[var(--border)] px-2.5 py-1.5 font-mono text-[11px] leading-relaxed text-[var(--dim)]">
      Supervisor · {model.label} · Table: {model.table} · Fields: {model.fields.map((f) => f.label).join(", ")} · Source:{" "}
      {model.tableOnly ? "configured SQL — generic table endpoint" : `${model.controller} controller (Lookup)`}
      {model.showInMasterView === false ? " · Not shown in the master data view" : ""}
    </p>
  );
}

function ToolBtn({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="ui-btn-icon">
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

function queryHitsFor(data: Data, spec: QuerySpec, caller: CallerContext = callerContextOf(data)): LookupHit[] {
  let hits =
    spec.createdDaysAgo != null
      ? entityController.lookupCreated(data, spec.entity, spec.createdDaysAgo, caller)
      : spec.field
        ? entityController.lookupField(data, spec.entity, spec.field, spec.text, caller)
        : entityController.lookup(data, spec.entity, spec.text, caller);
  if (spec.createdDaysAgo != null && spec.text.trim()) {
    const t = spec.text.trim().toLowerCase();
    hits = hits.filter((h) => `${h.title} ${h.subtitle}`.toLowerCase().includes(t));
  }
  // Query-builder conditions: every condition must match the
  // record's declared field values (AND semantics).
  const conditions = (spec.conditions ?? []).filter((c) => c.field);
  if (conditions.length > 0) {
    const rowsById = new Map(panelModeRows(spec.entity, data).map((r) => [r.id, r]));
    hits = hits.filter((h) => {
      const row = rowsById.get(h.id);
      return row != null && applyQueryConditions([row], conditions).length === 1;
    });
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

// The Live Feed panel: real items from the web about the topic
// configured for the panel (Settings / the panel editor / Customize).
// Items come from the getFeed action — a live web search distilled
// server-side and cached per topic for an hour; the panel shows the
// fetch time and never fills gaps with invented items.
function FeedPanel({
  panel,
  customizing,
  onPanelChange,
}: {
  panel: Panel;
  customizing: boolean;
  onPanelChange?: (panel: Panel) => void;
}) {
  const queryClient = useQueryClient();
  const topic = panel.feedTopic.trim();
  const feed = useQuery({
    queryKey: ["feed", topic],
    queryFn: async () => await dashboardController.getFeed({ topic, force: false }),
    enabled: topic.length > 0,
  });
  const refresh = useMutation({
    mutationFn: async () => await dashboardController.getFeed({ topic, force: true }),
    onSuccess: (res) => queryClient.setQueryData(["feed", topic], res),
  });
  const [topicDraft, setTopicDraft] = useState<string | null>(null);

  if (!topic) {
    return (
      <div>
        <p className="text-sm text-[var(--dim)]">
          No topic configured for this feed yet. Set one in Settings → Panels (edit this panel), or turn on Customize and set it here —
          for example “ODA food safety”. The panel then shows a live feed from the web about that topic.
        </p>
        {customizing && onPanelChange && (
          <FeedTopicEditor
            value={topicDraft ?? panel.feedTopic}
            onChange={setTopicDraft}
            onSave={(t) => {
              onPanelChange({ ...panel, feedTopic: t });
              setTopicDraft(null);
            }}
          />
        )}
      </div>
    );
  }
  const res = refresh.data ?? feed.data;
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-1 text-sm text-[var(--dim)]">
          Live feed · <span className="font-medium text-[var(--text)]">{topic}</span>
          {res?.asOf ? <span className="font-mono text-[11px]"> · fetched {new Date(res.asOf).toLocaleString()}</span> : null}
        </p>
        <button
          type="button"
          onClick={() => refresh.mutate()}
          disabled={refresh.isPending}
          className="ui-btn-secondary ui-btn-sm shrink-0 gap-1.5 disabled:opacity-50"
        >
          <RefreshCw size={12} aria-hidden className={refresh.isPending ? "animate-spin" : undefined} />
          {refresh.isPending ? "Refreshing…" : "Refresh"}
        </button>
      </div>
      {customizing && onPanelChange && (
        <FeedTopicEditor
          value={topicDraft ?? panel.feedTopic}
          onChange={setTopicDraft}
          onSave={(t) => {
            onPanelChange({ ...panel, feedTopic: t });
            setTopicDraft(null);
          }}
        />
      )}
      {feed.isLoading && !res && <p className="text-sm text-[var(--dim)]">Fetching the latest items…</p>}
      {res?.message && <p className="mb-2 text-sm text-[var(--dim)]">{res.message}</p>}
      {res && res.items.length > 0 ? (
        <ul className="divide-y divide-[var(--border)]">
          {res.items.map((item, i) => (
            <li key={`${item.url}-${i}`} className="py-2">
              {item.url ? (
                <a href={item.url} target="_blank" rel="noreferrer" className="text-sm font-medium text-[var(--accent)] underline-offset-2 hover:underline">
                  {item.title}
                </a>
              ) : (
                <span className="text-sm font-medium">{item.title}</span>
              )}
              <span className="mt-0.5 block font-mono text-[11px] text-[var(--dim)]">
                {[item.source, item.publishedLabel].filter(Boolean).join(" · ")}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        !feed.isLoading && <p className="text-sm text-[var(--dim)]">No items yet for this topic — press Refresh to fetch the latest from the web.</p>
      )}
    </div>
  );
}

function FeedTopicEditor({
  value,
  onChange,
  onSave,
}: {
  value: string;
  onChange: (v: string) => void;
  onSave: (topic: string) => void;
}) {
  return (
    <form
      className="mb-3 flex flex-wrap gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(value.trim());
      }}
    >
      <label className="sr-only" htmlFor="feed-topic-input">Feed topic</label>
      <input
        id="feed-topic-input"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Feed topic — e.g. ODA food safety"
        {...FIELDS.saveLayout.panels.feedTopic}
        className="min-w-0 flex-1 ui-input"
      />
      <button type="submit" className="ui-btn-primary">
        Set topic
      </button>
    </form>
  );
}

/** The Itinerary panel: a day-by-day itinerary rendered as a grid —
 * its stops are the panel's own entries (when + stop), kept in
 * itinerary order and saved with the layout. The grid is the
 * panel's control: the panel's grid-engine setting chooses the
 * regular grid or the third-party Telerik Kendo grid, with the
 * regular grid as the fallback whenever Kendo is not used or not
 * available in the copy (GridEngineControl carries the setting and
 * the fallback note). Stops are added and removed while
 * customizing, like the other panels' own content. */
function ItineraryPanel({
  panel,
  customizing,
  onPanelChange,
}: {
  panel: Panel;
  customizing: boolean;
  onPanelChange?: (panel: Panel) => void;
}) {
  const [when, setWhen] = useState("");
  const [stop, setStop] = useState("");
  const entries = panel.entries;
  return (
    <div>
      {panel.body && <p className="mb-2 text-sm text-[var(--dim)]">{panel.body}</p>}
      <GridEngineControl panel={panel} onPanelChange={onPanelChange} />
      {entries.length === 0 ? (
        <p className="text-sm text-[var(--dim)]">No stops in this itinerary yet.{customizing ? " Add the first stop below." : " Turn on Customize to add stops."}</p>
      ) : (
        <div className="overflow-hidden rounded-xl border border-[var(--border)]">
          <div className="grid grid-cols-[minmax(6rem,10rem)_1fr_auto] gap-2 border-b border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2 ui-label" aria-hidden>
            <span>When</span>
            <span>Stop</span>
            <span />
          </div>
          {entries.map((e, i) => (
            <div key={`${e.time}-${i}`} className="grid grid-cols-[minmax(6rem,10rem)_1fr_auto] items-baseline gap-2 border-b border-[var(--border)] px-3 py-2 last:border-b-0">
              <span className="font-mono text-xs text-[var(--dim)]">{e.time}</span>
              <span className="min-w-0 text-sm">{e.text}</span>
              {customizing && onPanelChange ? (
                <button
                  type="button"
                  aria-label={`Remove itinerary stop ${e.text}`}
                  onClick={() => onPanelChange({ ...panel, entries: entries.filter((_, xi) => xi !== i) })}
                  className="ui-btn-secondary ui-btn-sm"
                >
                  Remove
                </button>
              ) : (
                <span />
              )}
            </div>
          ))}
        </div>
      )}
      {customizing && onPanelChange && (
        <form
          className="mt-3 flex flex-wrap gap-2"
          onSubmit={(ev) => {
            ev.preventDefault();
            if (!stop.trim()) return;
            onPanelChange({ ...panel, entries: [...entries, { time: when.trim() || "—", text: stop.trim() }] });
            setWhen("");
            setStop("");
          }}
        >
          <label className="sr-only" htmlFor={`itin-when-${panel.id}`}>When (day and time)</label>
          <input
            id={`itin-when-${panel.id}`}
            {...FIELDS.saveLayout.panels.entries.time}
            value={when}
            onChange={(e) => setWhen(e.target.value)}
            placeholder="Day 1 · 09:00"
            className="w-36 ui-input"
          />
          <label className="sr-only" htmlFor={`itin-stop-${panel.id}`}>Stop</label>
          <input
            id={`itin-stop-${panel.id}`}
            {...FIELDS.saveLayout.panels.entries.text}
            value={stop}
            onChange={(e) => setStop(e.target.value)}
            placeholder="Stop — place, activity, or leg"
            className="min-w-0 flex-1 ui-input"
          />
          <button type="submit" className="ui-btn-primary">
            Add stop
          </button>
        </form>
      )}
    </div>
  );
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
  const spec: QuerySpec = panel.querySpec ?? { entity: "master", text: "", field: "", createdDaysAgo: null, view: "list", group: "", sqlView: "", related: "", savedView: "", conditions: [] };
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
  const model0 = SERVICE_MODEL.find((s) => s.kind === spec.entity);
  const tableQ = useQuery({
    queryKey: ["entity-table-query", spec.entity, spec.field, spec.text, spec.createdDaysAgo, spec.sqlView ?? ""],
    queryFn: async () => (await dashboardController.queryEntityTable({ entity: spec.entity, field: spec.field, text: spec.text, createdDaysAgo: spec.createdDaysAgo ?? -1, limit: 200, view: spec.sqlView ?? "" })).rows,
    enabled: model0?.tableOnly === true,
  });
  const scopeCaller = scopedCaller(callerContextOf(data), panel.ownerScope ?? "");
  const allHits: LookupHit[] =
    model0?.tableOnly && tableQ.data
      ? filterRowsByOwnership(tableQ.data, spec.entity, scopeCaller, data.ownershipConfig).map((r) => ({ kind: spec.entity, id: r.id, title: r.title, subtitle: r.sub, badge: "" }))
      : queryHitsFor(data, spec, scopeCaller);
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
  const toggleBtn = (_active: boolean) => "ui-chip";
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
          {model?.tableOnly ? (
            <span className="block font-mono text-[11px]">served by the generic table endpoint (JSON) · {model?.table ?? ""} · no per-entity controller</span>
          ) : (
            <span className="block font-mono text-[11px]">served by the API controller's Lookup (JSON) · {model?.controller ?? ""}</span>
          )}
          {spec.savedView && (
            <span className="block text-xs">
              Promoted from the saved view “{spec.savedView}” — the view itself lives in the configuration data, not in this panel (open it any time from the Query window; manage views in Settings → Relationships &amp; filters).
            </span>
          )}
          {spec.related &&
            (() => {
              const rel = relationshipsOf(data).find((r) => (r.from === spec.entity && r.to === spec.related) || (r.to === spec.entity && r.from === spec.related));
              return (
                <span className="block text-xs">
                  Related: {SERVICE_MODEL.find((s) => s.kind === spec.related)?.label ?? spec.related} pulled in through the relationship mapping{rel ? ` (via ${rel.via})` : ""} — the related charts and panels follow it.
                </span>
              );
            })()}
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
          className="ui-btn-secondary ui-btn-sm shrink-0 gap-1.5"
        >
          <Download size={13} aria-hidden /> Export (Excel)
        </button>
      </div>
      {view === "list" && <GridEngineControl panel={panel} onPanelChange={onPanelChange} />}
      <OwnerScopeSelect panel={panel} data={data} onPanelChange={onPanelChange} />
      {model0?.tableOnly && (
        <SqlViewSelect kind={spec.entity} value={spec.sqlView ?? ""} onChange={(key) => apply({ sqlView: key })} id={`sql-view-query-${panel.id}`} />
      )}
      {model0?.tableOnly && tableQ.isPending && (
        <p className="mb-2 text-sm text-[var(--dim)]" role="status">
          Loading rows from the table endpoint…
        </p>
      )}
      {model0?.tableOnly && tableQ.isError && (
        <p className="mb-2 text-sm" role="alert">
          The table endpoint didn&apos;t answer — showing the rows already on this device.{" "}
          <button type="button" onClick={() => void tableQ.refetch()} className="font-medium text-[var(--accent)] underline-offset-2 hover:underline">
            Retry
          </button>
        </p>
      )}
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
                    onClick={() => {
                      // Click-through, record-first: when the group
                      // is a single record, open that record (its
                      // form) directly; otherwise fall back to the
                      // group's records in this panel's list (the
                      // search screen for the group).
                      const groupHits = hits.filter((h) => queryGroupOf(data, spec, h) === s.label);
                      if (groupHits.length === 1) onOpenRecord(groupHits[0]!.kind, groupHits[0]!.id);
                      else apply({ view: "list", group: s.label });
                    }}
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

// ------------------------------------------------------- panel modes
// Every entity-bound panel has modes (PANEL_MODES in the contract):
// "view" loads the MVC view from the controller's action (the panel's
// normal content below); "lookup" loads a Lookup built from the
// entity's declared fields; "graph" shows grouped statistics over
// the entity's fields. Adding a mode = one PANEL_MODES entry, one
// schema enum value, and one renderer here.

interface PanelModeRow {
  id: number;
  title: string;
  sub: string;
  values: Record<string, string>;
}

function panelModeRows(kind: RecordKind, data: Data): PanelModeRow[] {
  // The values a row carries are keyed by the DECLARED FIELD NAMES
  // — the same names the query builder's conditions use and the
  // same keys the server's table rows carry (0.8.4). Core columns
  // sit under their declared names (a transaction's date is
  // "dateLabel", an activity entry's when is "timeLabel", a linked
  // record's master is "masterId" — never display aliases like
  // "date" / "time" / "master", which made conditions on those
  // fields silently match nothing), and the extended-profile
  // values are parsed out of the detail by parseDetailFieldValues
  // under BOTH the contract's labels and the form's labels for
  // each field — so a condition evaluates against exactly the
  // value the record's form displays, whichever surface wrote it.
  const model = SERVICE_MODEL.find((s) => s.kind === kind);
  const formFields = SCREEN_FORMS.find((f) => f.screen === { master: "MasterForm", linked: "LinkedForm", transaction: "TransactionForm", activity: "ActivityForm" }[kind])?.fields ?? [];
  const identities = (model?.fields ?? []).map((f) => {
    const formLabel = formFields.find((x) => x.name === f.name)?.label;
    return { name: f.name, labels: formLabel && formLabel !== f.label ? [f.label, formLabel] : [f.label] };
  });
  const extrasOf = (detail: string): Record<string, string> => parseDetailFieldValues(identities, detail);
  if (kind === "master")
    return data.masterRecords.map((m) => ({
      id: m.id,
      title: m.name,
      sub: m.meta,
      values: { name: m.name, meta: m.meta, detail: m.detail, ...extrasOf(m.detail) },
    }));
  if (kind === "linked")
    return data.masterRecords.flatMap((m) =>
      m.linked.map((l) => ({
        id: l.id,
        title: l.label,
        sub: `under ${m.name}`,
        values: { label: l.label, detail: l.detail, masterId: String(m.id), ...extrasOf(l.detail) },
      })),
    );
  if (kind === "transaction")
    return data.transactions.map((t) => ({
      id: t.id,
      title: t.label,
      sub: t.dateLabel,
      values: { label: t.label, amount: t.amount, status: t.status, dateLabel: t.dateLabel, detail: t.detail, ...extrasOf(t.detail) },
    }));
  return data.activity.map((a) => ({
    id: a.id,
    title: a.text,
    sub: a.timeLabel,
    values: { text: a.text, timeLabel: a.timeLabel, detail: a.detail, ...extrasOf(a.detail) },
  }));
}

// Rows for the panel modes. For a table-only entity (declared
// `tableOnly` in the contract — no per-entity controller serves its
// queries), the rows come from the generic table endpoint: the
// server resolves the entity from the contract, validates the
// requested field against the declared fields, and queries the
// table (or the entity's configured SQL) server-side. Until the
// endpoint answers — and for controller entities — the local rows
// stand in, so a panel never blanks.
interface EntityTableState {
  rows: PanelModeRow[];
  /** True while the generic table endpoint is being asked (table-only entities only). */
  pending: boolean;
  /** True when the endpoint failed; rows then fall back to the local data and a Retry is offered. */
  error: boolean;
  retry: () => void;
}

function useEntityTableRows(kind: RecordKind, field: string, text: string, view: string, data: Data, purpose: "lookup" | "graph" = "lookup", callerOverride?: CallerContext): EntityTableState {
  const tableOnly = SERVICE_MODEL.find((s) => s.kind === kind)?.tableOnly === true;
  const q = useQuery({
    queryKey: ["entity-table", kind, field, text, view, purpose],
    queryFn: async () => (await dashboardController.queryEntityTable({ entity: kind, field, text, limit: 200, view, purpose })).rows,
    enabled: tableOnly,
  });
  // The ownership scope applies to panel rows exactly as it does
  // to Lookup hits: by default a non-supervisor caller (the
  // context the host passes) sees only their own records — plus
  // unassigned ones — in Lookup / Search / Graph modes, and
  // supervisors see all rows; the panel's user-scope dropdown
  // (callerOverride, via scopedCaller) can move any panel to
  // another user or to all users.
  const raw = tableOnly && q.data ? q.data : panelModeRows(kind, data);
  return {
    rows: filterRowsByOwnership(raw, kind, callerOverride ?? callerContextOf(data), data.ownershipConfig),
    pending: tableOnly && q.isPending,
    error: tableOnly && q.isError,
    retry: () => {
      void q.refetch();
    },
  };
}

/** The loading / error lines a panel mode shows while its rows come
 * from the generic table endpoint: a quiet loading note, and — when
 * the endpoint fails — an honest error with a working Retry (the
 * local rows stay on screen meanwhile, so the panel never blanks). */
function EntityTableStatus({ state }: { state: EntityTableState }) {
  if (state.pending) {
    return (
      <p className="mb-2 text-sm text-[var(--dim)]" role="status">
        Loading rows from the table endpoint…
      </p>
    );
  }
  if (state.error) {
    return (
      <p className="mb-2 text-sm" role="alert">
        The table endpoint didn&apos;t answer — showing the rows already on this device.{" "}
        <button type="button" onClick={state.retry} className="font-medium text-[var(--accent)] underline-offset-2 hover:underline">
          Retry
        </button>
      </p>
    );
  }
  return null;
}

// The view selector for a SQL-configured entity. The named views
// come from the entity's SQL config (sqlQuery.views in the master
// list) — the selector appears automatically wherever the entity's
// rows are shown, and the endpoint runs the chosen view's
// predefined SQL. Only the view KEY is kept with the panel/spec;
// the SQL itself lives only in the separate entity/SQL config,
// never in the dashboard settings.
function SqlViewSelect({ kind, value, onChange, id, purpose = "lookup" }: { kind: RecordKind; value: string; onChange: (key: string) => void; id: string; purpose?: "lookup" | "graph" }) {
  const svc = SERVICE_MODEL.find((s) => s.kind === kind);
  // Graph mode picks from the config's graph views when the entity
  // declares a graph query of its own; otherwise the base views.
  const views = (purpose === "graph" ? (svc?.sqlQuery?.graph?.views ?? svc?.sqlQuery?.views) : svc?.sqlQuery?.views) ?? [];
  if (views.length < 2) return null;
  const current = views.some((v) => v.key === value) ? value : (views[0]?.key ?? "");
  return (
    <div className="mb-2 flex flex-wrap items-center gap-2">
      <label className="text-xs font-medium" htmlFor={id}>View</label>
      <select id={id} value={current} onChange={(e) => onChange(e.target.value)} className="ui-input">
        {views.map((v) => (
          <option key={v.key} value={v.key}>{v.label}</option>
        ))}
      </select>
      <span className="text-xs text-[var(--dim)]">Named views from the entity's SQL config — the endpoint runs the chosen view's predefined SQL.</span>
    </div>
  );
}

const panelModeLabel = (panel: Panel): string => PANEL_MODES.find((m) => m.mode === panel.mode)?.label ?? panel.mode;

function PanelModeBar({
  panel,
  onPanelChange,
  compact = false,
}: {
  panel: Panel;
  onPanelChange?: (panel: Panel) => void;
  compact?: boolean;
}) {
  const active = PANEL_MODES.find((m) => m.mode === panel.mode);
  return (
    <div className={compact ? "" : "mb-3"} role="group" aria-label={`Mode for panel ${panel.title}`}>
      <div className="flex flex-wrap items-center gap-1">
        <span className="mr-1 text-xs font-semibold tracking-wide text-[var(--text)] uppercase">Mode</span>
        {PANEL_MODES.map((m) => (
          <button
            key={m.mode}
            type="button"
            aria-pressed={panel.mode === m.mode}
            title={m.description}
            onClick={() => onPanelChange?.({ ...panel, mode: m.mode })}
            className="ui-chip"
          >
            {m.label}
          </button>
        ))}
      </div>
      {!compact && active && (
        <p className="mt-1.5 text-xs text-[var(--dim)]">
          This panel is showing <span className="font-semibold text-[var(--text)]">{active.label}</span>
          {panel.mode === "view" ? " — the MVC form / view itself, loaded from the controller action." : ` — ${active.description}`}
        </p>
      )}
    </div>
  );
}

/** The grid-engine control every row-rendering panel carries:
 * Regular list, or the third-party Telerik Kendo grid. Kendo is a
 * host-registered renderer (the library's grid seam): when it is
 * requested but no renderer is registered in this copy — package
 * not installed, or not licensed — the panel falls back to the
 * regular list and says so, with the same rows. */
function GridEngineControl({ panel, onPanelChange }: { panel: Panel; onPanelChange?: (panel: Panel) => void }) {
  const engine = panel.gridEngine ?? "list";
  const fallback = engine === "kendo" && !gridEngineAvailable("kendo");
  return (
    <div className="mb-2">
      {onPanelChange && (
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label={`Grid engine for panel ${panel.title}`}>
          <span className="mr-1 ui-label">Grid</span>
          {(
            [
              { e: "list", label: "Regular list" },
              { e: "kendo", label: "Kendo grid" },
            ] as const
          ).map((o) => (
            <button
              key={o.e}
              type="button"
              aria-pressed={engine === o.e}
              onClick={() => onPanelChange({ ...panel, gridEngine: o.e })}
              className="ui-chip"
            >
              {o.label}
            </button>
          ))}
        </div>
      )}
      {fallback && (
        <p className="mt-1.5 text-xs text-[var(--dim)]">
          The Telerik Kendo grid isn&apos;t available in this copy — no Kendo renderer is registered (a host with Kendo installed and licensed registers its own with the library) — so
          this panel is showing the regular list. The rows are the same either way.
        </p>
      )}
    </div>
  );
}

/** The panel's user dropdown: whose ownership scope this panel's
 * results run under. It defaults to the signed-in user — a
 * non-supervisor's panel starts on their own records, a
 * supervisor's on All users — and ANY signed-in user can toggle
 * it to any other user, or to All users: the panel then runs
 * exactly that scope (scopedCaller). The selection is the
 * panel's own ownerScope, saved with the layout. */
function OwnerScopeSelect({
  panel,
  data,
  onPanelChange,
}: {
  panel: Panel;
  data: Data;
  onPanelChange?: (panel: Panel) => void;
}) {
  // The Scope line derives from the SAME effective caller the
  // panel header, tree note, and result counts read (0.8.5),
  // and this component subscribes to the supervisor-toggle
  // signal itself — not only through the Dockview portal root —
  // so the line flips live wherever the panel is hosted.
  useSupervisorChangeTick();
  const caller = callerContextOf(data);
  const users = [...new Set([caller.user, ...data.entityGroups.users.map((u) => u.username)])];
  const value = effectiveOwnerScopeValue(caller, panel.ownerScope ?? "");
  return (
    <div className="mb-2 flex flex-wrap items-center gap-2">
      <label htmlFor={`owner-scope-${panel.id}`} className="ui-label">
        User scope
      </label>
      <select
        id={`owner-scope-${panel.id}`}
        aria-label={`User scope for panel ${panel.title}`}
        value={value}
        disabled={!onPanelChange}
        onChange={(e) => onPanelChange?.({ ...panel, ownerScope: e.target.value })}
        className="ui-input disabled:opacity-70"
      >
        <option value="all">All users</option>
        {users.map((u) => (
          <option key={u} value={u}>
            {u}
            {u === caller.user ? " (you)" : ""}
          </option>
        ))}
        {panel.ownerScope && panel.ownerScope !== "all" && !users.includes(panel.ownerScope) && <option value={panel.ownerScope}>{panel.ownerScope}</option>}
      </select>
      <span className="text-xs text-[var(--dim)]">{ownerScopeLine(caller, panel.ownerScope ?? "")}</span>
    </div>
  );
}

function PanelLookupMode({
  kind,
  data,
  onOpenRecord,
  panel,
  onPanelChange,
  searchAllFields = false,
}: {
  kind: RecordKind;
  data: Data;
  onOpenRecord: (kind: RecordKind, id: number) => void;
  panel?: Panel;
  onPanelChange?: (panel: Panel) => void;
  // Search mode: the term is matched against EVERY declared field of
  // the entity (name, meta, category, email, city, … — the extended
  // fields folded into detail included), not just the picked field.
  searchAllFields?: boolean;
}) {
  const fields = SERVICE_MODEL.find((s) => s.kind === kind)?.fields ?? [];
  // The search setting (field + text) is restored from the panel —
  // panel-level filters save and load with the panel data. (In the
  // host app, a dynamic lookup's own search-screen filters are the
  // browser's cookies' business; the panel-level ones live here.)
  const [field, setField] = useState(panel?.lookupField ?? "");
  const [term, setTerm] = useState(panel?.lookupText ?? "");
  const tableState = useEntityTableRows(kind, panel?.lookupField ?? "", panel?.lookupText ?? "", panel?.sqlView ?? "", data, "lookup", panel ? scopedCaller(callerContextOf(data), panel.ownerScope ?? "") : undefined);
  const rows = tableState.rows;
  const activeField = fields.find((f) => f.name === field) ?? fields[0];
  const hits = term.trim()
    ? searchAllFields
      ? rows.filter((r) => r.title.toLowerCase().includes(term.trim().toLowerCase()) || Object.values(r.values).some((v) => v.toLowerCase().includes(term.trim().toLowerCase())))
      : rows.filter((r) => (r.values[activeField?.name ?? ""] ?? "").toLowerCase().includes(term.trim().toLowerCase()))
    : rows;
  return (
    <div>
      <p className="mb-2 text-sm text-[var(--dim)]">
        {searchAllFields
          ? `Search — every declared field of the ${SERVICE_MODEL.find((sv) => sv.kind === kind)?.label ?? kind} entity is searched (name, category, email, city, status, …), not just the name. Type a value and open a match — it opens as its own panel.`
          : `Master data Lookup, loaded from the ${SERVICE_MODEL.find((sv) => sv.kind === kind)?.label ?? kind} entity's declared fields. Toggle the entity above, pick a field, type a value, and open a match — it opens as its own panel.`}
      </p>
      {SERVICE_MODEL.find((sv) => sv.kind === kind)?.tableOnly && (
        <p className="mb-2 text-xs text-[var(--dim)]">
          Table-only entity — no per-entity controller serves it: these rows come from the generic table endpoint, which resolves the declared table server-side and validates the field against the contract.
        </p>
      )}
      <EntityTableStatus state={tableState} />
      {panel && <GridEngineControl panel={panel} onPanelChange={onPanelChange} />}
      {panel && <OwnerScopeSelect panel={panel} data={data} onPanelChange={onPanelChange} />}
      {panel && onPanelChange && (
        <SqlViewSelect kind={kind} value={panel.sqlView ?? ""} onChange={(key) => onPanelChange({ ...panel, sqlView: key })} id={`sql-view-lookup-${kind}`} />
      )}
      <div className="flex flex-wrap gap-2">
        <label className="sr-only" htmlFor={`lookup-field-${kind}`}>Lookup field</label>
        <select
          id={`lookup-field-${kind}`}
          value={activeField?.name ?? ""}
          onChange={(e) => {
            setField(e.target.value);
            if (panel && onPanelChange) onPanelChange({ ...panel, lookupField: e.target.value });
          }}
          className="ui-input"
        >
          {fields.map((f) => (
            <option key={f.name} value={f.name}>{f.label}</option>
          ))}
        </select>
        <label className="sr-only" htmlFor={`lookup-term-${kind}`}>Lookup value</label>
        <input
          id={`lookup-term-${kind}`}
          {...FIELDS.saveLayout.panels.lookupText}
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          onBlur={() => {
            if (panel && onPanelChange && term !== panel.lookupText) onPanelChange({ ...panel, lookupText: term });
          }}
          placeholder={`Value in ${activeField?.label ?? "field"}…`}
          className="min-w-0 flex-1 ui-input"
        />
      </div>
      <p className="mt-2 font-mono text-[11px] text-[var(--dim)]">{hits.length} of {rows.length} records</p>
      <ul className="mt-1 divide-y divide-[var(--border)]">
        {hits.slice(0, 12).map((r) => (
          <li key={r.id}>
            <button type="button" className="flex w-full items-baseline gap-3 px-1 py-2 text-left hover:bg-[var(--surface-alt)]" onClick={() => onOpenRecord(kind, r.id)} aria-label={`Open ${r.title}`}>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{r.title}</span>
                {r.sub && <span className="block truncate text-xs text-[var(--dim)]">{r.sub}</span>}
                <span className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5">
                  {fields
                    .filter((f) => (r.values[f.name] ?? "") !== "")
                    .sort((a, b) => {
                      if (!searchAllFields || !term.trim()) return 0;
                      const t = term.trim().toLowerCase();
                      const am = (r.values[a.name] ?? "").toLowerCase().includes(t) ? 0 : 1;
                      const bm = (r.values[b.name] ?? "").toLowerCase().includes(t) ? 0 : 1;
                      return am - bm;
                    })
                    .slice(0, 6)
                    .map((f) => (
                      <span key={f.name} className="font-mono text-[10px] text-[var(--dim)]">
                        {f.label}: <span className="text-[var(--text)]">{r.values[f.name]}</span>
                      </span>
                    ))}
                </span>
              </span>
              <span className="max-w-40 shrink-0 truncate font-mono text-[11px] text-[var(--dim)]">{r.values[activeField?.name ?? ""] ?? ""}</span>
            </button>
          </li>
        ))}
      </ul>
      {hits.length === 0 && <p className="mt-2 text-sm text-[var(--dim)]">No records match that value in {activeField?.label}.</p>}
    </div>
  );
}

function PanelGraphMode({ kind, data, panel, onPanelChange }: { kind: RecordKind; data: Data; panel?: Panel; onPanelChange?: (panel: Panel) => void }) {
  const fields = SERVICE_MODEL.find((s) => s.kind === kind)?.fields ?? [];
  // The chart setting (group-by field + pie/bars) is restored from
  // the panel — saved with the layout, so the chart comes back as left.
  const [field, setField] = useState(panel?.graphField ?? "");
  const [chart, setChart] = useState<"pie" | "bars">(panel?.graphStyle ?? "pie");
  const tableState = useEntityTableRows(kind, "", "", panel?.sqlView ?? "", data, "graph", panel ? scopedCaller(callerContextOf(data), panel.ownerScope ?? "") : undefined);
  const rows = tableState.rows;
  const activeField = fields.find((f) => f.name === field) ?? fields.find((f) => f.name === "status") ?? fields[1] ?? fields[0];
  const counts = new Map<string, number>();
  for (const r of rows) {
    const v = (r.values[activeField?.name ?? ""] ?? "").trim() || "(blank)";
    counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  const groups = [...counts.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value).slice(0, 10);
  const max = Math.max(1, ...groups.map((g) => g.value));
  const total = groups.reduce((n, g) => n + g.value, 0);
  return (
    <div>
      <p className="mb-2 text-sm text-[var(--dim)]">
        Graph mode — statistics from the {SERVICE_MODEL.find((sv) => sv.kind === kind)?.label ?? kind} entity's fields: records grouped by the chosen field, as a pie chart or bars.
      </p>
      {SERVICE_MODEL.find((sv) => sv.kind === kind)?.tableOnly && (
        <p className="mb-2 text-xs text-[var(--dim)]">
          Table-only entity — the rows are served by the generic table endpoint from the declared table.
          {SERVICE_MODEL.find((sv) => sv.kind === kind)?.sqlQuery?.graph
            ? " This entity's config gives Graph mode its own query, and that is the one running here."
            : " No graph-specific query is configured for this entity, so Graph uses the entity's base query."}
        </p>
      )}
      <EntityTableStatus state={tableState} />
      {panel && <OwnerScopeSelect panel={panel} data={data} onPanelChange={onPanelChange} />}
      {panel && onPanelChange && (
        <SqlViewSelect kind={kind} value={panel.sqlView ?? ""} onChange={(key) => onPanelChange({ ...panel, sqlView: key })} id={`sql-view-graph-${kind}`} purpose="graph" />
      )}
      <div className="flex flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor={`graph-field-${kind}`}>Group by field</label>
        <select
          id={`graph-field-${kind}`}
          value={activeField?.name ?? ""}
          onChange={(e) => {
            setField(e.target.value);
            if (panel && onPanelChange) onPanelChange({ ...panel, graphField: e.target.value });
          }}
          className="ui-input"
        >
          {fields.map((f) => (
            <option key={f.name} value={f.name}>{f.label}</option>
          ))}
        </select>
        <div className="flex gap-1" role="group" aria-label="Chart type">
          {(["pie", "bars"] as const).map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={chart === c}
              onClick={() => {
                setChart(c);
                if (panel && onPanelChange) onPanelChange({ ...panel, graphStyle: c });
              }}
              className="ui-chip"
            >
              {c === "pie" ? "Pie" : "Bars"}
            </button>
          ))}
        </div>
      </div>
      {groups.length === 0 ? (
        <p className="mt-3 text-sm text-[var(--dim)]">No records to graph yet.</p>
      ) : chart === "pie" ? (
        <div className="mt-2">
          <div className="flex justify-center">
            <PieChart width={264} height={176}>
              <Pie data={groups} dataKey="value" nameKey="label" innerRadius={42} outerRadius={68} paddingAngle={2} strokeWidth={0} isAnimationActive={false}>
                {groups.map((g, i) => (
                  <Cell key={g.label} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                ))}
              </Pie>
              <Tooltip formatter={(value, name) => [`${value} records (${total ? Math.round((Number(value) / total) * 100) : 0}%)`, name]} />
            </PieChart>
          </div>
          <ul className="mt-1 space-y-1">
            {groups.map((g, i) => (
              <li key={g.label} className="flex items-center gap-2 px-1 py-0.5 text-sm">
                <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: PIE_COLORS[i % PIE_COLORS.length] }} />
                <span className="flex-1 truncate">{g.label}</span>
                <span className="font-mono text-xs text-[var(--dim)]">{g.value} · {total ? Math.round((g.value / total) * 100) : 0}%</span>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="mt-3 space-y-2">
          {groups.map((g) => (
            <div key={g.label} className="flex items-center gap-2">
              <span className="w-32 shrink-0 truncate text-xs" title={g.label}>{g.label}</span>
              <span className="h-4 min-w-0 flex-1 rounded bg-[var(--surface-alt)]">
                <span className="block h-4 rounded bg-[var(--accent)]" style={{ width: `${Math.round((g.value / max) * 100)}%` }} />
              </span>
              <span className="w-10 shrink-0 text-right font-mono text-xs">{g.value}</span>
            </div>
          ))}
        </div>
      )}
      <p className="mt-2 font-mono text-[11px] text-[var(--dim)]">{rows.length} records grouped by {activeField?.label}</p>
    </div>
  );
}

// Related entity panels: shown ONLY in the entity-based modes
// (Lookup / Graph). If the panel's entity has declared relationships,
// the related entities' panels open directly from here. View mode
// never offers this — a view loaded from a controller action shows
// only what the view itself provides.
function RelatedPanels({
  kind,
  relationships,
  onOpenRelatedPanel,
}: {
  kind: RecordKind;
  /** The relationship mappings in force — the saved configuration
   * from Settings → Relationships & filters, or the contract
   * defaults (relationshipsOf). */
  relationships: RelationshipMapping[];
  onOpenRelatedPanel?: (kind: RecordKind) => void;
}) {
  const rels = relationships.filter((r) => r.from === kind || r.to === kind);
  if (rels.length === 0) return null;
  return (
    <div className="mt-4 border-t border-[var(--border)] pt-3">
      <p className="text-xs font-semibold tracking-wide text-[var(--dim)] uppercase">Related entities</p>
      <p className="mt-0.5 text-xs text-[var(--dim)]">
        Pick a related entity and this panel's lookup switches to it — the lookup stays in this same panel. (View mode does not offer this — it shows only what the view provides.)
      </p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {rels.map((r) => {
          const other = (r.from === kind ? r.to : r.from) as RecordKind;
          return (
            <button
              key={`${r.from}-${r.to}`}
              type="button"
              onClick={() => onOpenRelatedPanel?.(other)}
              className="ui-btn-secondary ui-btn-sm gap-1.5 rounded-full hover:bg-[var(--surface-alt)]"
              aria-label={`Look up related ${SERVICE_MODEL.find((sv) => sv.kind === other)?.label ?? other} in this panel`}
            >
              <Link2 size={11} aria-hidden className="text-[var(--dim)]" />
              {SERVICE_MODEL.find((sv) => sv.kind === other)?.label ?? other} panel
              <span className="font-mono text-[10px] text-[var(--dim)]">via {r.via}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// The panel body: the mode decides what loads. View mode is the MVC
// view itself (PanelViewContent — what the controller action
// provides, nothing more); Lookup and Graph are the entity-based
// modes, loaded from the entity's declared fields, and only they
// offer the related-entity panels.
function PanelBody({
  panel,
  data,
  customizing,
  onOpenRecord,
  onToggleTask,
  onPanelChange,
  onOpenRelatedPanel,
  onOpenAsPanel,
}: {
  panel: Panel;
  data: Data;
  customizing: boolean;
  onOpenRecord: (kind: RecordKind, id: number) => void;
  onToggleTask: (idx: number) => void;
  onPanelChange?: (panel: Panel) => void;
  onOpenRelatedPanel?: (kind: RecordKind) => void;
  /** Load an entity as an extra panel on the dashboard — the
   * click-through fallback for entities with no MVC link. */
  onOpenAsPanel?: (kind: RecordKind) => void;
}) {
  const NATURAL: Partial<Record<PanelType, RecordKind>> = { master: "master", transactions: "transaction", activity: "activity" };
  const fromEntity = (e: EntityKind): RecordKind | undefined => (e === "none" ? undefined : e === "transactions" ? "transaction" : e);
  const modeEntity: RecordKind | undefined =
    panel.type === "query" ? undefined : panel.entity !== "none" ? fromEntity(panel.entity) : NATURAL[panel.type];
  if (!modeEntity) {
    return (
      <PanelViewContent panel={panel} data={data} customizing={customizing} onOpenRecord={onOpenRecord} onToggleTask={onToggleTask} onPanelChange={onPanelChange} onOpenSearch={onOpenRelatedPanel} onOpenAsPanel={onOpenAsPanel} />
    );
  }
  if (panel.mode === "lookup" || panel.mode === "graph" || panel.mode === "search") {
    return (
      <div>
        <PanelModeBar panel={panel} onPanelChange={onPanelChange} />
        {onPanelChange && (
          <div className="mb-3 flex flex-wrap items-center gap-1" role="group" aria-label={`Entity for panel ${panel.title}`}>
            <span className="mr-1 ui-label">Entity</span>
            {SERVICE_MODEL.map((sv) => {
              const ent: EntityKind = sv.kind === "transaction" ? "transactions" : (sv.kind as EntityKind);
              const activeEnt: EntityKind = panel.entity !== "none" ? panel.entity : modeEntity === "transaction" ? "transactions" : modeEntity;
              return (
                <button
                  key={sv.kind}
                  type="button"
                  aria-pressed={activeEnt === ent}
                  aria-label={`Toggle panel entity to ${sv.label}`}
                  onClick={() => onPanelChange({ ...panel, entity: ent, lookupField: "", lookupText: "", sqlView: "" })}
                  className="ui-chip"
                >
                  {sv.label}
                </button>
              );
            })}
          </div>
        )}
        {panel.mode === "graph" ? (
          <PanelGraphMode kind={modeEntity} data={data} panel={panel} onPanelChange={onPanelChange} />
        ) : (
          <PanelLookupMode kind={modeEntity} data={data} onOpenRecord={onOpenRecord} panel={panel} onPanelChange={onPanelChange} searchAllFields={panel.mode === "search"} />
        )}
        <RelatedPanels
          kind={modeEntity}
          relationships={relationshipsOf(data)}
          onOpenRelatedPanel={(other) => {
            // The entity-relationship Lookup, from the declared MVC
            // form tables: selecting the related entity switches THIS
            // panel's lookup to that entity — it stays in the panel.
            if (onPanelChange) {
              const ent: EntityKind = other === "transaction" ? "transactions" : other;
              onPanelChange({ ...panel, entity: ent, lookupField: "", lookupText: "", sqlView: "" });
            } else {
              onOpenRelatedPanel?.(other);
            }
          }}
        />
      </div>
    );
  }
  return (
    <div>
      <PanelModeBar panel={panel} onPanelChange={onPanelChange} />
      <PanelViewContent panel={panel} data={data} customizing={customizing} onOpenRecord={onOpenRecord} onToggleTask={onToggleTask} onPanelChange={onPanelChange} onOpenSearch={onOpenRelatedPanel} onOpenAsPanel={onOpenAsPanel} />
    </div>
  );
}

function PanelViewContent({
  panel,
  data,
  customizing,
  onOpenRecord,
  onToggleTask,
  onPanelChange,
  onOpenSearch,
  onOpenAsPanel,
}: {
  panel: Panel;
  data: Data;
  customizing: boolean;
  onOpenRecord: (kind: RecordKind, id: number) => void;
  onToggleTask: (idx: number) => void;
  onPanelChange?: (panel: Panel) => void;
  /** Chart click-through fallback: when a chart item does not map
   * to a single record, show the search screen (Query View) for
   * that entity instead. */
  onOpenSearch?: (kind: RecordKind) => void;
  /** Chart click-through for an entity with NO MVC link (a
   * table-only / SQL entity): it cannot open a form in a window,
   * so the target loads in the same window as an extra panel on
   * the dashboard — never a replacement of the current view. */
  onOpenAsPanel?: (kind: RecordKind) => void;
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

  // A row panel (list / master / transactions / activity / stat) that
  // carries a query built in its query builder shows that query's
  // results — the builder is reachable from every such panel's
  // header, and what it saves is what the panel shows. The panel's
  // Back link returns it to the list it showed before.
  if (panel.querySpec != null && (panel.type === "master" || panel.type === "transactions" || panel.type === "activity" || panel.type === "list" || panel.type === "stat")) {
    return <QueryResultPanel panel={panel} data={data} onOpenRecord={onOpenRecord} onPanelChange={onPanelChange} />;
  }

  if (panel.type === "feed") {
    return <FeedPanel panel={panel} customizing={customizing} onPanelChange={onPanelChange} />;
  }

  if (panel.type === "itinerary") {
    return <ItineraryPanel panel={panel} customizing={customizing} onPanelChange={onPanelChange} />;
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
                      <span className="mt-0.5 inline-block rounded-full bg-[var(--surface-alt)] px-2 py-0.5 ui-label tracking-wide">{t.status}</span>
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
      // A query-bound pie charts its query's results (grouped); an
      // entity-bound pie charts the entity's live breakdown.
      const spec = panel.querySpec;
      const ent: EntityKind = spec ? (spec.entity === "transaction" ? "transactions" : spec.entity) : panel.entity === "none" ? "master" : panel.entity;
      const specHits = spec ? queryHitsFor(data, spec) : null;
      const segments = spec && specHits ? queryChartSegments(data, spec, specHits) : apiPieSegments(data, ent);
      const total = segments.reduce((s, x) => s + x.value, 0) || 1;
      // Click-through, record-first: a segment that maps to one
      // record opens that record (its form); anything else falls
      // back to the search screen (Query View) for the entity.
      // Exception: an entity with NO MVC link (table-only / SQL)
      // cannot open a form in a window — its target loads in the
      // same window as an extra panel on the dashboard instead.
      const openSegment = (label: string) => {
        const kindOf = (e: EntityKind): RecordKind => (e === "transactions" ? "transaction" : e === "none" ? "master" : e);
        if (SERVICE_MODEL.find((m) => m.kind === kindOf(ent))?.tableOnly) return onOpenAsPanel?.(kindOf(ent));
        if (spec && specHits) {
          const groupHits = specHits.filter((h) => queryGroupOf(data, spec, h) === label);
          if (groupHits.length === 1) return onOpenRecord(groupHits[0]!.kind, groupHits[0]!.id);
          return onOpenSearch?.(spec.entity);
        }
        if (ent === "master" || ent === "linked") {
          const m = data.masterRecords.find((x) => x.name.replace(/^Master:\s*/, "") === label);
          if (m) return onOpenRecord("master", m.id);
        }
        if (ent === "transactions") {
          const t = data.transactions.find((x) => (x.status || "No status") === label);
          if (t) return onOpenRecord("transaction", t.id);
        }
        if (ent === "activity") {
          const a = data.activity.find((x) => (x.timeLabel || "Untimed") === label);
          if (a) return onOpenRecord("activity", a.id);
        }
        onOpenSearch?.(kindOf(ent));
      };
      return (
        <div>
          {panel.body && <p className="mb-2 text-sm text-[var(--dim)]">{panel.body}</p>}
          {segments.length === 0 ? (
            <p className="text-sm text-[var(--dim)]">No linked records or transactions yet — the breakdown appears as soon as the API has data under a master record.</p>
          ) : (
            <>
              <div className="flex justify-center">
                <PieChart width={264} height={176}>
                  <Pie
                    data={segments}
                    dataKey="value"
                    nameKey="label"
                    innerRadius={42}
                    outerRadius={68}
                    paddingAngle={2}
                    strokeWidth={0}
                    isAnimationActive={false}
                    onClick={(d: { name?: string }) => {
                      if (d?.name) openSegment(d.name);
                    }}
                  >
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
                      onClick={() => openSegment(s.label)}
                      aria-label={`Open ${s.label}`}
                      className="flex w-full items-center gap-2 rounded px-1 py-0.5 text-left text-sm hover:bg-[var(--surface-alt)]"
                    >
                      <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: PIE_COLORS[i % PIE_COLORS.length] }} />
                      <span className="flex-1">{s.label}</span>
                      <span className="font-mono text-xs text-[var(--dim)]">{s.value} · {Math.round((s.value / total) * 100)}%</span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      );
    }

    case "chart": {
      const spec = panel.querySpec;
      const ent: EntityKind = spec ? (spec.entity === "transaction" ? "transactions" : spec.entity) : panel.entity;
      const specHits = spec ? queryHitsFor(data, spec) : null;
      // Points carry their click-through target: the record the bar
      // maps to (record-first), or null → the search screen for the
      // entity (the fallback when a bar is a group, or the panel's
      // own static values).
      const points: { label: string; value: number; hit: LookupHit | null }[] = spec
        ? queryChartSegments(data, spec, specHits ?? []).map((s) => {
            const groupHits = (specHits ?? []).filter((h) => queryGroupOf(data, spec, h) === s.label);
            return { label: s.label, value: s.value, hit: groupHits.length === 1 ? groupHits[0]! : null };
          })
        : (entityBarValues(data, ent) ?? panel.values).map((v, i) => {
            let hit: LookupHit | null = null;
            if (ent === "master" || ent === "linked") {
              const m = data.masterRecords[i];
              if (m) hit = { kind: "master", id: m.id, title: m.name, subtitle: m.meta, badge: "" };
            } else if (ent === "transactions") {
              const t = data.transactions[i];
              if (t) hit = { kind: "transaction", id: t.id, title: t.label, subtitle: t.dateLabel, badge: t.amount };
            }
            return { label: hit?.title ?? `Item ${i + 1}`, value: v, hit };
          });
      const values = points.map((pt) => pt.value);
      const max = Math.max(...values, 1);
      const openPoint = (pt: { label: string; hit: LookupHit | null }) => {
        const kindOf = ent === "transactions" ? "transaction" : ent === "none" ? "master" : ent;
        // No MVC link (table-only / SQL entity): the target loads
        // as an extra panel on the dashboard, in this same window.
        if (SERVICE_MODEL.find((m) => m.kind === kindOf)?.tableOnly) return onOpenAsPanel?.(kindOf);
        if (pt.hit) return onOpenRecord(pt.hit.kind, pt.hit.id);
        onOpenSearch?.(kindOf);
      };
      return (
        <div>
          {panel.body && <p className="mb-3 text-sm text-[var(--dim)]">{panel.body}</p>}
          {points.length === 0 ? (
            <p className="text-sm text-[var(--dim)]">No data for this panel's entity yet.</p>
          ) : (
            <>
              <div className="flex h-36 items-end gap-1.5" role="group" aria-label={`Bar chart: ${points.map((pt) => `${pt.label} ${pt.value}`).join(", ")}`}>
                {points.map((pt, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => openPoint(pt)}
                    aria-label={`Open ${pt.label}`}
                    title={`${pt.label}: ${pt.value}`}
                    className="flex-1 cursor-pointer rounded-t-md"
                    style={{ height: `${Math.max(4, (pt.value / max) * 100)}%`, background: ACCENT_HEX[panel.accent] }}
                  />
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
          {count != null && <p className="mt-1 ui-label">{entityLabel(panel.entity)} in the API</p>}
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
    className: "min-w-0 flex-1 ui-input",
  };
  const extraCls = "w-full ui-input";
  const extraLabelCls = "block ui-label mb-1";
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
          className="shrink-0 ui-btn-secondary"
        >
          {expanded ? "Fewer fields" : "More fields"}
        </button>
        <button type="submit" className="ui-btn-primary shrink-0 gap-1">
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
  onSubViewChange,
  onBack,
  onClose,
  onOpen,
  embedded = false,
}: {
  data: Data;
  selected: NonNullable<Selected>;
  // True when the click that opened this record was set (in Settings) to
  // jump straight to the form; false lands on the layout for the form —
  // the record's details and related records — with the form closed.
  focusForm: boolean;
  /** Reports sub-view switches (layout ↔ form) so a host panel can
   * persist which sub-view this record is showing (0.8.4). Absent
   * on the full-page record view, which has nothing to persist to. */
  onSubViewChange?: (open: boolean) => void;
  onBack: () => void;
  // Close always leaves the form and returns to the dashboard — an
  // open form never traps the user. Full-page, Close is the same as
  // Back; inside a window, Close closes the window itself.
  onClose?: () => void;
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
  // Every sub-view switch goes through here, so the host panel's
  // persisted sub-view (the descriptor's subView) follows it.
  const changeFormOpen = (open: boolean) => {
    setFormOpen(open);
    onSubViewChange?.(open);
  };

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
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-2">
          <BackButton onBack={onBack} label={embedded ? "Back" : undefined} />
          <button type="button" aria-label="Close — back to the dashboard" title="Close this form and return to the dashboard" onClick={() => (onClose ?? onBack)()} className="ui-btn-secondary gap-1.5">
            <X size={15} aria-hidden /> Close
          </button>
        </div>
          <button type="button" aria-label="Close — back to the dashboard" title="Close this form and return to the dashboard" onClick={() => (onClose ?? onBack)()} className="ui-btn-secondary gap-1.5">
            <X size={15} aria-hidden /> Close
          </button>
        </div>
        <p className="mt-6 text-sm text-[var(--dim)]">That record no longer exists.</p>
      </div>
    );
  }

  const formUrl = resolveFormUrl(data.serviceBase, formUrlTemplateFor(selected.kind, data.entityFormUrls), selected.id);
  const formTarget = formOpenTargetFor(selected.kind, data.entityFormUrls);
  const printTemplate =
    data.entityFormUrls[selected.kind]?.printUrl?.trim() ||
    SERVICE_MODEL.find((s) => s.kind === selected.kind)?.sqlQuery?.printUrl?.trim();
  const printUrl = printTemplate ? resolveFormUrl(data.serviceBase, printTemplate, selected.id) : null;
  const linkedTxns = master ? data.transactions.filter((t) => t.masterId === master.id) : [];
  const txnMaster = txn?.masterId ? data.masterRecords.find((m) => m.id === txn.masterId) : undefined;

  return (
    <div className="mx-auto max-w-3xl" id="record-layout">
      <BackButton onBack={onBack} label={embedded ? "Back" : undefined} />
      <p className="mt-5 ui-label">
        {kindLabel} · {focusForm ? "opened to the form" : "layout for the form"}
      </p>
      <h2 className="mt-1 font-display text-2xl font-bold">{title}</h2>
      {meta && <p className="mt-1 font-mono text-sm text-[var(--dim)]">{meta}</p>}
      <p className="mt-2 flex flex-wrap items-center gap-2 text-sm">
        <span className="ui-label">Form URL · MVC action</span>
        {formTarget === "window" ? (
          <a href={formUrl} target="_blank" rel="noreferrer" aria-label={`Open the form for ${title} in a new window`} className="font-mono text-xs break-all text-[var(--accent)] underline">
            {formUrl}
          </a>
        ) : (
          <button
            type="button"
            aria-label={`Open the form for ${title} in this panel`}
            onClick={() => {
              changeFormOpen(true);
              requestAnimationFrame(() => document.getElementById("record-form-anchor")?.scrollIntoView({ behavior: "smooth", block: "start" }));
            }}
            className="font-mono text-xs break-all text-left text-[var(--accent)] underline"
          >
            {formUrl} · open in this panel
          </button>
        )}
        {printUrl && (
          <a
            href={printUrl}
            target="_blank"
            rel="noreferrer"
            aria-label={`Print ${title} — open the print URL in a new window`}
            className="ui-btn-secondary ui-btn-sm gap-1.5"
          >
            <Printer size={13} aria-hidden /> Print
          </a>
        )}
      </p>
      {detail && <p className="mt-4 leading-relaxed whitespace-pre-wrap">{detail}</p>}

      {master && master.linked.length > 0 && (
        <section className="mt-6">
          <h3 className="font-display text-base font-semibold">Linked records</h3>
          <ul className="mt-2 divide-y divide-[var(--border)] ui-section-card px-4">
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
          <ul className="mt-2 divide-y divide-[var(--border)] ui-section-card px-4">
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
        <div id="record-form-anchor">
          <RecordEditForm
            data={data}
            selected={selected}
            onSaved={() => setNotice("Saved.")}
            onError={(msg) => setNotice(msg)}
          />
        </div>
      ) : (
        <div className="mt-8 ui-section-card p-4">
          <h3 className="font-display text-base font-semibold">Edit this record</h3>
          <p className="mt-1 text-sm text-[var(--dim)]">
            You landed on the layout for this record's form — its details and related records above. The form itself is closed; open it when you're ready to change something.
          </p>
          <button
            type="button"
            onClick={() => changeFormOpen(true)}
            aria-label={`Open the edit form for ${title}`}
            className="mt-3 ui-btn-primary gap-2"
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
            <button type="button" className="ui-btn-danger" onClick={() => del.mutate()} disabled={del.isPending}>
              Yes, delete
            </button>
            <button type="button" className="ui-btn-secondary" onClick={() => setConfirmingDelete(false)}>
              Keep it
            </button>
          </div>
        ) : (
          <button type="button" className="ui-btn-danger-ghost gap-2" onClick={() => setConfirmingDelete(true)}>
            <Trash2 size={14} aria-hidden /> Delete this record
          </button>
        )}
      </div>
    </div>
  );
}

function BackButton({ onBack, label = "Back to dashboard" }: { onBack: () => void; label?: string }) {
  return (
    <button type="button" onClick={onBack} className="ui-btn-secondary gap-2">
      <ArrowLeft size={16} aria-hidden /> {label}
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

  const inputCls = "w-full ui-input";
  const labelCls = "block ui-label mb-1";

  return (
    <form id="record-edit-form" onSubmit={submit} className="mt-8 ui-section-card p-4">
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
      <button type="submit" className="mt-3 ui-btn-primary gap-2">
        <Save size={15} aria-hidden /> Save changes
      </button>
    </form>
  );
}

// ------------------------------------------------------------------ sheet

/**
 * The standard window dots — the same three controls, in the same
 * order and size, on every window: red closes, yellow collapses to
 * the title bar, green maximizes / restores. One component so a
 * sheet, the Query window, the query builder, and the Ask panel can
 * never drift apart (the UI standard for similar surfaces).
 */
function WindowDots({
  title,
  onClose,
  collapsed,
  onToggleCollapse,
  full,
  onToggleFull,
}: {
  title: string;
  onClose: () => void;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  full?: boolean;
  onToggleFull?: () => void;
}) {
  return (
    <span className="flex shrink-0 items-center gap-1.5">
      <button type="button" aria-label={`Close ${title} (red window dot)`} title="Close" onClick={onClose} className="ui-dot bg-[#e0655a]" />
      {onToggleCollapse && (
        <button
          type="button"
          aria-label={collapsed ? `Restore ${title} (yellow window dot)` : `Collapse ${title} to its title bar (yellow window dot)`}
          title={collapsed ? "Restore" : "Collapse to title bar"}
          onClick={onToggleCollapse}
          className="ui-dot bg-[#e8b64c]"
        />
      )}
      {onToggleFull && (
        <button
          type="button"
          aria-label={full ? `Restore ${title} to window size (green window dot)` : `Maximize ${title} to fill the screen (green window dot)`}
          title={full ? "Restore size" : "Maximize"}
          onClick={onToggleFull}
          className="ui-dot bg-[#5cb85c]"
        />
      )}
    </span>
  );
}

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
  // The three window dots are real window controls: red closes,
  // yellow collapses the window to its title bar (and restores it),
  // green maximizes it to fill the screen (and restores it).
  const [collapsed, setCollapsed] = useState(false);
  const [full, setFull] = useState(false);
  return (
    <div className={`window-backdrop fixed inset-0 z-[1500] flex items-end justify-center sm:items-center ${full ? "sm:p-0" : "sm:p-4"}`} role="dialog" aria-modal="true" aria-label={title}>
      <div className={`window-panel flex w-full flex-col overflow-hidden rounded-b-none sm:rounded-b-[0.875rem] ${full ? "h-full max-h-none max-w-none sm:rounded-none" : `max-h-[92dvh] ${wide ? "max-w-2xl" : "max-w-lg"}`}`}>
        <div className="window-titlebar ui-titlebar">
          <WindowDots title={title} onClose={onClose} collapsed={collapsed} onToggleCollapse={() => setCollapsed((v) => !v)} full={full} onToggleFull={() => setFull((v) => !v)} />
          <span className="min-w-0 flex-1">
            <h2 className="ui-title truncate">{title}</h2>
            {subtitle && <span className="ui-subtitle">{subtitle}</span>}
          </span>
          <button type="button" aria-label={`Close ${title}`} onClick={onClose} className="ui-btn-icon">
            <X size={16} aria-hidden />
          </button>
        </div>
        {!collapsed && <div className="overflow-y-auto p-5 pb-safe">{children}</div>}
      </div>
    </div>
  );
}

// --------------------------------------------------------------- settings

// Settings → Ask prompt configuration: the prompt feature's
// configuration surface in the app itself. Ask's model prompts
// (web-search distillation, pasted-image questions, feed
// distillation) are built by buildAskPrompt under ASK_PROMPT_RULES;
// the templates, the included context, and the rule settings below
// are the configuration that builder reads. Saving persists the
// configuration server-side (the saveAskPromptConfig action, on the
// dashboard state) and it applies to the next prompt Ask builds —
// no code change. A deployed host can supply the same configuration
// through its contract document's askPromptConfig instead.
function AskPromptConfigSection({ data }: { data: Data }) {
  const saved = data.askPromptConfig;
  const [draft, setDraft] = useState<AskPromptConfig>(saved);
  const [dirty, setDirty] = useState(false);
  const dirtyRef = useRef(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  // Keep the form on the saved configuration when it changes
  // elsewhere — never over unsaved edits, and never over a form
  // that was just saved (the refetch lands a moment later with the
  // same values; syncing on the dirty flag's change would flash
  // the old values back first).
  const savedJson = JSON.stringify(saved);
  useEffect(() => {
    if (!dirtyRef.current) setDraft(JSON.parse(savedJson) as AskPromptConfig);
  }, [savedJson]);
  const save = useMutation({
    mutationFn: async (config: AskPromptConfig) => await dashboardController.saveAskPromptConfig({ config }),
    onError: (e) => {
      setNote("");
      setError(e.message);
    },
    onSuccess: () => {
      setError("");
      dirtyRef.current = false;
      setDirty(false);
      setNote("Saved — the next prompt Ask builds (web search, pasted image, feed) uses this configuration.");
    },
  });
  const set = (next: AskPromptConfig) => {
    setDraft(next);
    dirtyRef.current = true;
    setDirty(true);
    setNote("");
    setError("");
  };
  const toggle = (label: string, value: boolean, apply: (v: boolean) => AskPromptConfig) => (
    <button type="button" aria-pressed={value} aria-label={label} onClick={() => set(apply(!value))} className="ui-chip">
      {label}: {value ? "on" : "off"}
    </button>
  );
  return (
    <section>
      <h3 className="ui-label">Ask — standard tasks &amp; prompt configuration</h3>
      <p className="mt-1 text-sm text-[var(--dim)]">
        Ask ships a standard task set, like a standard library — each task is declared in the contract (its <span className="font-mono text-xs">Ask.*</span> method), and a host
        offers exactly the tasks it declares:
      </p>
      <ul className="mt-2 space-y-1.5">
        {ASK_STANDARD_TASKS.map((t) => (
          <li key={t.id} className="flex flex-wrap items-baseline gap-x-2 text-sm">
            <span className="font-medium">{t.label}</span>
            <span className="font-mono text-[11px] text-[var(--dim)]">{t.method}</span>
            <span className="text-xs text-[var(--dim)]">
              {standardTaskEnabled(AGENT_METHODS, t.id) ? "available in this copy" : "not declared in this copy"}
              {t.gate === "online" ? " · needs a connection" : t.gate === "supervisor-for-updates" ? " · updates carry the supervisor gate" : ""}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-sm text-[var(--dim)]">
        Every prompt Ask sends to a model is built under the prompt-engineering rules — and the templates and rule settings under them are configuration, edited here:
      </p>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-[var(--dim)]">
        {ASK_PROMPT_RULES.map((r) => (
          <li key={r.id}>{r.rule}</li>
        ))}
      </ul>
      <form
        className="mt-3 space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!draft.templates.webSearch.trim() || !draft.templates.feedDistill.trim() || !draft.templates.imageQuestion.trim()) {
            setError("Each template needs its instruction sentence — a template can't be blank.");
            return;
          }
          save.mutate(draft);
        }}
      >
        <div>
          <label htmlFor="apc-web" className="mb-1 block ui-label">Web search template — {"{topic}"} is the search topic</label>
          <textarea id="apc-web" {...FIELDS.saveAskPromptConfig.config.templates.webSearch} rows={2} value={draft.templates.webSearch} onChange={(e) => set({ ...draft, templates: { ...draft.templates, webSearch: e.target.value } })} className="w-full ui-input" />
        </div>
        <div>
          <label htmlFor="apc-feed" className="mb-1 block ui-label">Feed template — {"{topic}"} is the feed topic</label>
          <textarea id="apc-feed" {...FIELDS.saveAskPromptConfig.config.templates.feedDistill} rows={2} value={draft.templates.feedDistill} onChange={(e) => set({ ...draft, templates: { ...draft.templates, feedDistill: e.target.value } })} className="w-full ui-input" />
        </div>
        <div>
          <label htmlFor="apc-image" className="mb-1 block ui-label">Pasted-image template — the caller&apos;s question rides along as its own section</label>
          <textarea id="apc-image" {...FIELDS.saveAskPromptConfig.config.templates.imageQuestion} rows={2} value={draft.templates.imageQuestion} onChange={(e) => set({ ...draft, templates: { ...draft.templates, imageQuestion: e.target.value } })} className="w-full ui-input" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {toggle("Include source text", draft.include.sourceText, (v) => ({ ...draft, include: { ...draft.include, sourceText: v } }))}
          {toggle("Include the caller's question", draft.include.userQuestion, (v) => ({ ...draft, include: { ...draft.include, userQuestion: v } }))}
          {toggle("Require verbatim URLs", draft.rules.requireVerbatimUrls, (v) => ({ ...draft, rules: { ...draft.rules, requireVerbatimUrls: v } }))}
          {toggle("Declared context only", draft.rules.declaredContextOnly, (v) => ({ ...draft, rules: { ...draft.rules, declaredContextOnly: v } }))}
          <span className="inline-flex items-center gap-2">
            <label htmlFor="apc-max" className="ui-label">Max items</label>
            <input id="apc-max" {...FIELDS.saveAskPromptConfig.config.rules.maxItems} type="number" value={draft.rules.maxItems} onChange={(e) => set({ ...draft, rules: { ...draft.rules, maxItems: Math.min(20, Math.max(1, Number(e.target.value) || 1)) } })} className="w-20 ui-input" />
          </span>
        </div>
        {error && (
          <p role="alert" className="text-sm text-red-600">{error}</p>
        )}
        {note && (
          <p role="status" className="text-sm text-[var(--dim)]">{note}</p>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={save.isPending || !dirty} className="ui-btn-primary disabled:opacity-50">
            {save.isPending ? "Saving…" : "Save prompt configuration"}
          </button>
          <button
            type="button"
            onClick={() => {
              set(DEFAULT_ASK_PROMPT_CONFIG);
              setNote("Defaults restored in the form — Save to apply them.");
            }}
            className="ui-btn-secondary"
          >
            Reset to defaults
          </button>
        </div>
      </form>
    </section>
  );
}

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
  onOpenViewsInPanels,
  onPanelEntity,
  onToggleVisible,
  onServiceBase,
  onReset,
  formWindows,
  onWindowToggle,
  onCloseAllWindows,
  onEntityGroups,
  onEntityFormUrls,
  onRelationships,
  onOwnershipConfig,
  onSavedViews,
  onOpenExampleForm,
  onLayoutMode,
  customizing,
  onToggleCustomize,
  onAddPanel,
  onAddPanelOfType,
  onNewWindow,
  onCascadeWindows,
  onTileWindows,
  onApplyRoleTemplate,
  onImportProfile,
  embedded = false,
  onOpenAsPanel,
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
  onOpenViewsInPanels: (on: boolean) => void;
  onPanelEntity: (id: string, entity: EntityKind) => void;
  onToggleVisible: (id: string, visible: boolean) => void;
  onServiceBase: (base: string) => void;
  onReset: () => void;
  onWindowToggle: (id: string, open: boolean) => void;
  /** The form panels open in the Dockview engine right now —
   * the Windows section lists them (title + detail per form). */
  formWindows?: { id: string; title: string; detail: string }[];
  onCloseAllWindows: () => void;
  onEntityGroups: (groups: EntityGroups) => void;
  onEntityFormUrls: (urls: Record<string, EntityFormUrlConfig>) => void;
  onRelationships: (relationships: RelationshipMapping[]) => void;
  onOwnershipConfig: (config: OwnershipConfig) => void;
  onSavedViews: (views: SavedView[]) => void;
  onOpenExampleForm: () => void;
  onLayoutMode: (mode: LayoutMode) => void;
  customizing: boolean;
  onToggleCustomize: () => void;
  onAddPanel: () => void;
  onAddPanelOfType: (type: PanelType) => void;
  onNewWindow: () => void;
  onCascadeWindows: () => void;
  onTileWindows: () => void;
  onApplyRoleTemplate: (role: string) => void;
  onImportProfile: (profile: LayoutProfile) => void;
  // Settings can also live as its OWN separate panel — a screen in a
  // workspace window (desktop window in Overlap, a window otherwise) —
  // instead of the sheet. `embedded` renders the same settings content
  // without the sheet chrome; `onOpenAsPanel` switches from the sheet
  // into that panel.
  embedded?: boolean;
  onOpenAsPanel?: () => void;
}) {
  const queryClient = useQueryClient();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["dashboard"] });
  const [tplName, setTplName] = useState("");
  const [tplDesc, setTplDesc] = useState("");
  const [tplError, setTplError] = useState("");
  const [profileNote, setProfileNote] = useState("");
  const [renamingId, setRenamingId] = useState<number | null>(null);
  const [renameName, setRenameName] = useState("");
  const [renameError, setRenameError] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  // Saved-view delete (0.8.6): the two-step confirmation for the
  // saved view whose Delete was clicked, by view id — the same
  // pattern as the template delete above (Delete → Confirm
  // delete / Keep).
  const [confirmDeleteViewId, setConfirmDeleteViewId] = useState<string | null>(null);
  const [newGroupName, setNewGroupName] = useState("");
  const [groupError, setGroupError] = useState("");
  const [renamingGroupId, setRenamingGroupId] = useState<string | null>(null);
  const [groupRenameName, setGroupRenameName] = useState("");
  const [newUserName, setNewUserName] = useState("");
  const [newUserRole, setNewUserRole] = useState("");
  const [userError, setUserError] = useState("");
  // Adding a panel dynamically, right here in Settings: pick a type
  // and it becomes its own separate panel in the layout — stored with
  // the settings, so it is on the dashboard at load time.
  const [newPanelType, setNewPanelType] = useState<PanelType>("master");
  const [addedPanelNote, setAddedPanelNote] = useState("");
  // Relationships & filters (the query configuration): the add-mapping
  // form's fields and the export/import note.
  const [relFrom, setRelFrom] = useState<RecordKind>("master");
  const [relTo, setRelTo] = useState<RecordKind>("linked");
  const [relVia, setRelVia] = useState("masterId");
  const [relDesc, setRelDesc] = useState("");
  const [relNote, setRelNote] = useState("");
  // Settings opens SHORT: the everyday settings an end user changes
  // (panels, layout, background, color, density, windows, templates)
  // are on the surface; everything technical or configuration-only
  // lives behind the one "Advanced & configuration" disclosure at
  // the end — still one Settings surface, one place, but no overload.
  const [showAdvanced, setShowAdvanced] = useState(false);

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

  const sectionTitle = "ui-label";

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

  const content = (
      <div className="space-y-7">
        {!embedded && onOpenAsPanel ? (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2.5">
            <p className="min-w-0 flex-1 text-sm text-[var(--dim)]">
              Settings can also be its own separate panel — a window on the desktop that stays open while you work.
            </p>
            <button
              type="button"
              onClick={onOpenAsPanel}
              className="ui-btn-primary shrink-0 gap-1.5"
            >
              <LayoutPanelLeft size={15} aria-hidden /> Open Settings as its own panel
            </button>
          </div>
        ) : null}
        <section>
          <h3 className={sectionTitle}>Panels on dashboard</h3>
          <p className="mt-1 text-sm text-[var(--dim)]">
            Every open panel shows — there is no limit on how many. Open as many as you like below and scroll the page to see them all together. Closing a panel removes it from the view; reopen it here any time.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              aria-pressed={customizing}
              onClick={onToggleCustomize}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-medium ${customizing ? "bg-[var(--accent)] text-[var(--on-accent)]" : "border border-[var(--border)] bg-[var(--surface)]"}`}
            >
              <LayoutGrid size={14} aria-hidden /> {customizing ? "Done customizing" : "Customize layout"}
            </button>
            <button type="button" onClick={onAddPanel} className="ui-btn-secondary gap-1.5">
              <Plus size={14} aria-hidden /> Add a panel…
            </button>
          </div>
          <div className="mt-3 ui-section-card p-3.5">
            <h4 className="font-display text-sm font-semibold">Add a new panel — dynamically, from here</h4>
            <p className="mt-0.5 text-sm text-[var(--dim)]">
              Pick a panel type and add it without leaving Settings. It becomes <span className="font-medium text-[var(--text)]">its own separate panel</span> in
              the layout — on the desktop, to the right of the Data Tree dock — and
              it is <span className="font-medium text-[var(--text)]">stored with your settings</span>, so it is there at load time when the app opens again. Rename
              it, bind it to an entity, or close it from Panel data sources below, like any other panel.
            </p>
            <div className="mt-2.5 flex flex-wrap items-end gap-2">
              <span className="min-w-44 flex-1">
                <label htmlFor="settings-new-panel-type" className="mb-1 block ui-label">
                  Panel type
                </label>
                <select
                  id="settings-new-panel-type"
                  aria-label="Type of the new panel"
                  value={newPanelType}
                  onChange={(e) => setNewPanelType(e.target.value as PanelType)}
                  className="w-full ui-input"
                >
                  {(Object.keys(TYPE_LABEL) as PanelType[]).map((t) => (
                    <option key={t} value={t}>
                      {TYPE_LABEL[t]} ({t})
                    </option>
                  ))}
                </select>
              </span>
              <button
                type="button"
                aria-label="Add the new panel now"
                onClick={() => {
                  onAddPanelOfType(newPanelType);
                  setAddedPanelNote(`Added a separate ${TYPE_LABEL[newPanelType]} panel — it's in the list below and on the dashboard, saved with your settings.`);
                }}
                className="ui-btn-primary gap-1.5"
              >
                <Plus size={14} aria-hidden /> Add panel
              </button>
            </div>
            {addedPanelNote && (
              <p role="status" className="mt-2 text-xs text-[var(--dim)]">
                {addedPanelNote}
              </p>
            )}
          </div>
        </section>
        <section>
          <h3 className={sectionTitle}>Layout — Docked / Stacked / Desktop / Overlap</h3>
          <p className="mt-1 text-sm text-[var(--dim)]">
            A simple layout with panels. The <span className="font-medium text-[var(--text)]">Data Tree is docked on the left</span> as a thin menu in
            every layout — switching layouts never moves it. Only the panels on the <span className="font-medium text-[var(--text)]">desktop on the right</span> rearrange:{" "}
            <span className="font-medium text-[var(--text)]">Docked</span> is a grid, <span className="font-medium text-[var(--text)]">Stacked</span> is one column, and{" "}
            <span className="font-medium text-[var(--text)]">Desktop</span> is the desktop view of the same panels.{" "}
            <span className="font-medium text-[var(--text)]">Overlap</span> floats the panels and windows on the desktop — drag one by its title to move it,
            drag its corner to resize it; Maximize fills the screen and Restore returns it to exactly the place and size it had. Panels are shown and hidden from the{" "}
            <span className="font-medium text-[var(--text)]">View menu</span> and from here in Settings — the Data Tree and the Query View each have their own
            toggle in the View menu. Every choice saves as you make it and is restored when the app reopens.
          </p>
          <p className="mt-2 text-sm text-[var(--dim)]">
            The panels run on the <span className="font-medium text-[var(--text)]">Dockview panel engine</span> (pinned v{PANEL_ENGINE.version}, behind the library's own panel controls): drag a panel by its tab to dock it somewhere else, drag a tab out to float it, and use the header buttons to dock, undock, maximize, or close it. Hidden panels stay loaded, so a form you were filling in is exactly as you left it when you come back.
          </p>
          <div className="mt-3 flex flex-col gap-3 sm:flex-row">
            <div aria-hidden className="flex h-44 flex-1 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface-alt)]/40">
              <div className="flex w-[34%] flex-col border-r border-[var(--border)] bg-[var(--surface)] p-2">
                <span className="flex items-center gap-1.5 font-display text-[11px] font-semibold"><ListTree size={12} aria-hidden className="text-[var(--accent)]" /> Data Tree</span>
                <span className="mt-1 font-mono text-[10px] text-[var(--dim)]">docked left · always</span>
                {data.masterRecords.slice(0, 4).map((m) => (
                  <span key={m.id} className="mt-1 truncate rounded bg-[var(--surface-alt)] px-1.5 py-0.5 text-[10px]">{m.name}</span>
                ))}
              </div>
              <div className="flex flex-1 flex-wrap content-start gap-1.5 p-2">
                <span className="w-full ui-label">Desktop — panels rearrange here</span>
                {data.panels.filter((pn) => pn.visible).slice(0, 4).map((pn) => (
                  <span key={pn.id} className="rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-1 text-[10px] font-medium">{pn.title}</span>
                ))}
                {data.panels.filter((pn) => pn.visible).length === 0 && <span className="text-[10px] text-[var(--dim)]">Empty for now — panels you open appear here.</span>}
              </div>
            </div>
            <div className="sm:w-44">
              <div className="flex flex-wrap gap-2 sm:flex-col" role="group" aria-label="Layout mode">
                {(["docked", "stacked", "desktop", "overlap"] as const).map((mode) => (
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
              <p className="mt-2 text-xs text-[var(--dim)]">The Data Tree stays docked on the left in all four — only the desktop panels rearrange.</p>
            </div>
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
          <h3 className={sectionTitle}>Windows</h3>
          <p className="mt-1 text-sm text-[var(--dim)]">
            The open forms on the desktop — each one is a panel in the same Dockview engine as the dashboard panels, with one title bar and one set of header controls. “Switch to” brings that form's panel forward (opening a form that is already open never opens a second copy). Closing a master record's form also closes the forms opened from its linked records.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" onClick={onNewWindow} className="ui-btn-primary gap-1.5">
              <Plus size={14} aria-hidden /> Open the example form
            </button>
            {(formWindows?.length ?? 0) > 0 && (
              <button type="button" onClick={onCloseAllWindows} className="ui-btn-secondary gap-1.5" aria-label="Close all open windows">
                Close all windows
              </button>
            )}
            {(layoutModeOf(data.layoutMode) === "desktop" || layoutModeOf(data.layoutMode) === "overlap") && (formWindows?.length ?? 0) > 1 && (
              <>
                <button type="button" onClick={onCascadeWindows} className="ui-btn-secondary gap-1.5" aria-label="Cascade windows from Settings">
                  Cascade windows
                </button>
                <button type="button" onClick={onTileWindows} className="ui-btn-secondary gap-1.5" aria-label="Tile windows from Settings">
                  Tile windows
                </button>
              </>
            )}
          </div>
          <p className="mt-2 text-xs text-[var(--dim)]">Switch between open forms by title: “Switch to” brings that form's panel to the front. Forgotten forms are never closed for you — close them here, from their own tab (Close), or with Close all windows.</p>
          <div className="mt-3 max-h-80 space-y-2 overflow-y-auto pr-1">
            {(formWindows ?? []).map((w) => (
              <div key={w.id} className="ui-toolbar">
                <AppWindow size={15} aria-hidden className="shrink-0 text-[var(--accent)]" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-display text-sm font-semibold">{w.title}</span>
                  <span className="block font-mono text-[11px] text-[var(--dim)]">{w.detail}</span>
                </span>
                <button
                  type="button"
                  aria-label={`Switch to window ${w.title}`}
                  onClick={() => onWindowToggle(w.id, true)}
                  className="ui-btn-secondary gap-1.5"
                >
                  Switch to
                </button>
                <button
                  type="button"
                  aria-label={`Close window ${w.title}`}
                  onClick={() => onWindowToggle(w.id, false)}
                  className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm border border-[var(--border)]"
                >
                  <EyeOff size={14} aria-hidden /> Close
                </button>
              </div>
            ))}
            {(formWindows ?? []).length === 0 && (
              <p className="text-sm text-[var(--dim)]">No forms open yet — click a record and its form opens as a panel on the desktop.</p>
            )}
          </div>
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
              <button type="button" onClick={onUnload} className="shrink-0 ui-btn-secondary">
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
                      <button type="button" className="ui-btn-secondary" onClick={onUnload}>
                        Unload
                      </button>
                    </span>
                  ) : (
                    <button type="button" className="mt-2 ui-btn-primary" onClick={() => onApplyBuiltin(t.key)}>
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
                          <input {...FIELDS.updateTemplate.name} aria-label="New template name" value={renameName} onChange={(e) => setRenameName(e.target.value)} className="min-w-0 flex-1 ui-input" />
                          <button type="submit" className="ui-btn-primary">Save name</button>
                          {renameError && <span role="alert" className="w-full text-xs text-red-600">{renameError}</span>}
                        </form>
                      ) : (
                        <div className="mt-2 flex flex-wrap gap-2">
                          {active ? (
                            <>
                              <span className="inline-flex items-center gap-1 py-1.5 font-mono text-[11px] text-[var(--accent)] uppercase"><Check size={13} aria-hidden /> Active</span>
                              <button type="button" className="ui-btn-secondary" onClick={onUnload}>
                                Unload
                              </button>
                            </>
                          ) : (
                            <button type="button" className="ui-btn-primary" onClick={() => onApplyCustom(t.id)}>
                              Load template
                            </button>
                          )}
                          <button type="button" className="ui-btn-secondary" onClick={() => { setRenamingId(t.id); setRenameName(t.name); }}>
                            Rename
                          </button>
                          <button type="button" className="ui-btn-secondary" onClick={() => overwrite.mutate(t.id)}>
                            Overwrite with current layout
                          </button>
                          {confirmDeleteId === t.id ? (
                            <>
                              <button type="button" className="ui-btn-danger" onClick={() => { del.mutate(t.id); setConfirmDeleteId(null); }}>
                                Confirm delete
                              </button>
                              <button type="button" className="ui-btn-secondary" onClick={() => setConfirmDeleteId(null)}>
                                Keep
                              </button>
                            </>
                          ) : (
                            <button type="button" className="ui-btn-danger-ghost" onClick={() => setConfirmDeleteId(t.id)}>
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
            <input {...FIELDS.saveAsTemplate.name} aria-label="Template name" value={tplName} onChange={(e) => setTplName(e.target.value)} placeholder="Template name" className="w-full ui-input" />
            <input {...FIELDS.saveAsTemplate.description} aria-label="Template description" value={tplDesc} onChange={(e) => setTplDesc(e.target.value)} placeholder="What is this layout for? (optional)" className="w-full ui-input" />
            {tplError && <p role="alert" className="text-sm text-red-600">{tplError}</p>}
            <button type="submit" disabled={saveAs.isPending} className="ui-btn-primary gap-2">
              <Save size={15} aria-hidden /> Save template
            </button>
          </form>
        </section>
        <section className="border-t border-[var(--border)] pt-4">
          <button type="button" onClick={onReset} className="ui-btn-secondary gap-2">
            <RotateCcw size={15} aria-hidden /> Reset to a fresh copy of “{data.activeTemplateName.replace(/ · Customized$/, "")}”
          </button>
          <p className="mt-2 font-mono text-[11px] text-[var(--dim)]">Layout last saved {new Date(data.updatedAt).toLocaleString()}</p>
        </section>
        <div className="border-t border-[var(--border)] pt-4">
          <button
            type="button"
            aria-expanded={showAdvanced}
            aria-label="Advanced and configuration settings"
            onClick={() => setShowAdvanced((v) => !v)}
            className="flex w-full items-center gap-2 text-left"
          >
            {showAdvanced ? <ChevronDown size={16} aria-hidden /> : <ChevronRight size={16} aria-hidden />}
            <span className="font-display text-sm font-semibold">Advanced &amp; configuration</span>
            <span className="text-xs text-[var(--dim)]">relationships &amp; filters, form URLs, groups &amp; roles, Ask prompt configuration, library, deployment — the technical settings, kept out of the everyday list</span>
          </button>
          {showAdvanced && (
            <div className="mt-7 space-y-7">
            <section>
              <h3 className={sectionTitle}>Keyboard shortcuts</h3>
              <ul className="mt-1 space-y-1 text-sm text-[var(--dim)]">
                <li><span className="font-mono text-[13px] text-[var(--text)]">?</span> — open or close the Ask panel</li>
                <li><span className="font-mono text-[13px] text-[var(--text)]">Alt+1 … Alt+4</span> — switch the layout: Docked, Stacked, Desktop, Overlap</li>
                <li><span className="font-mono text-[13px] text-[var(--text)]">Alt+T</span> — show or hide the Data Tree dock</li>
                <li><span className="font-mono text-[13px] text-[var(--text)]">Alt+Q</span> — show or hide the Query View panel</li>
                <li><span className="font-mono text-[13px] text-[var(--text)]">Esc</span> — close the Ask panel, or (with Ask closed) the active panel</li>
              </ul>
              <p className="mt-1.5 text-xs text-[var(--dim)]">Shortcuts never fire while you are typing in a field, and Tab moves through the controls in the order they appear on the page.</p>
            </section>
            <section>
              <h3 className={sectionTitle}>Open views in panels</h3>
              <p className="mt-1 text-sm text-[var(--dim)]">
                On: views open in panels. Off: views open full-page, like a browser window, and the panel layout stays as you left it.
              </p>
              <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Open views in panels on or off">
                <button
                  type="button"
                  aria-pressed={data.openViewsInPanels}
                  onClick={() => onOpenViewsInPanels(true)}
                  className={`rounded-lg px-3.5 py-2 text-sm ${data.openViewsInPanels ? "bg-[var(--accent)] font-medium text-[var(--on-accent)]" : "border border-[var(--border)] bg-[var(--surface)]"}`}
                >
                  In panels
                </button>
                <button
                  type="button"
                  aria-pressed={!data.openViewsInPanels}
                  onClick={() => onOpenViewsInPanels(false)}
                  className={`rounded-lg px-3.5 py-2 text-sm ${!data.openViewsInPanels ? "bg-[var(--accent)] font-medium text-[var(--on-accent)]" : "border border-[var(--border)] bg-[var(--surface)]"}`}
                >
                  Like a browser window (full page)
                </button>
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
                <div className="window-titlebar ui-titlebar-sm">
                  <span className="flex items-center gap-1.5">
                    <span className="ui-dot bg-[#e0655a]" />
                    <span className="ui-dot bg-[#e8b64c]" />
                    <span className="ui-dot bg-[#5cb85c]" />
                  </span>
                  <span className="ui-title-sm">Window preview — {COLOR_SCHEMES.find((s) => s.key === data.colorScheme)?.label ?? "Indigo"} scheme</span>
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
              <h3 className={sectionTitle}>Interface standards</h3>
              <p className="mt-1 text-sm text-[var(--dim)]">
                One standard for every similar surface, so the same kind of element looks and behaves the same everywhere it appears: the one accent action and the one bordered action below are the
                same buttons on every panel, window, sheet, and form; every text field is the same box; every toggle is the same pill (accent when on); every micro-label is the same mono uppercase
                label; and every window carries the same title bar — the three dots (red closes, yellow collapses, green maximizes), the same title size, and the same square icon controls for
                Maximize / Restore and Close, in the same order.
              </p>
              <div className="ui-section-card mt-3 space-y-3 p-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="ui-btn-primary">Primary action</span>
                  <span className="ui-btn-secondary">Secondary action</span>
                  <span className="ui-btn-ghost">Ghost</span>
                  <span className="ui-btn-danger">Delete</span>
                  <span className="ui-btn-icon" aria-hidden>
                    <X size={15} aria-hidden />
                  </span>
                  <span className="ui-btn-primary ui-btn-sm">Small primary</span>
                  <span className="ui-btn-secondary ui-btn-sm">Small secondary</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" aria-pressed="true" className="ui-chip">
                    Toggle on
                  </button>
                  <button type="button" aria-pressed="false" className="ui-chip">
                    Toggle off
                  </button>
                  <input aria-label="Standard text field" placeholder="The standard text field" className="ui-input min-w-0 flex-1" />
                </div>
                <div className="window-panel overflow-hidden" aria-hidden>
                  <div className="window-titlebar ui-titlebar-sm">
                    <span className="flex items-center gap-1.5">
                      <span className="ui-dot bg-[#e0655a]" />
                      <span className="ui-dot bg-[#e8b64c]" />
                      <span className="ui-dot bg-[#5cb85c]" />
                    </span>
                    <span className="ui-title-sm">The standard title bar</span>
                    <span className="ui-subtitle">subtitle in mono</span>
                    <span className="ui-btn-icon ui-btn-icon-sm ml-auto">
                      <Expand size={14} aria-hidden />
                    </span>
                    <span className="ui-btn-icon ui-btn-icon-sm">
                      <X size={14} aria-hidden />
                    </span>
                  </div>
                  <p className="px-3 py-2 text-xs text-[var(--dim)]">Sheets, the Query window, the query builder, workspace windows, views, and the Ask panel all use this bar — only the title changes.</p>
                </div>
                <p className="ui-label">The standard micro-label — field labels and section titles</p>
              </div>
            </section>
            <AskPromptConfigSection data={data} />
            <section>
              <h3 className={sectionTitle}>Entity form URLs</h3>
              <p className="mt-1 text-sm text-[var(--dim)]">
                Each entity declares the URL that opens its form from the MVC action. The template's <span className="font-mono text-xs">{"{id}"}</span> placeholder is
                replaced with the selected record's key — the key from the master data Lookup — and the path is appended to the .NET service base above.
                Choose where the form opens: <span className="font-medium text-[var(--text)]">Panel</span> opens the MVC panel here (and Ask can work through it by voice,
                field by field); <span className="font-medium text-[var(--text)]">New window</span> opens the URL itself in a new browser window.
                An optional <span className="font-medium text-[var(--text)]">Print URL template</span> adds a Print button beside Open on the record's page, opening that print URL.
              </p>
              <div className="mt-3 space-y-2">
                {SERVICE_MODEL.map((sv) => {
                  const current: EntityFormUrlConfig = data.entityFormUrls[sv.kind] ?? { url: sv.formUrl, open: "panel" };
                  return (
                    <form
                      key={`${sv.kind}-${current.url}-${current.open}-${current.printUrl ?? ""}`}
                      className="flex flex-wrap items-end gap-2 ui-section-card px-3 py-2.5"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const fd = new FormData(e.currentTarget);
                        const url = String(fd.get("url") ?? "").trim();
                        const open = String(fd.get("open") ?? "panel") === "window" ? "window" : "panel";
                        const printUrl = String(fd.get("printUrl") ?? "").trim();
                        if (url) onEntityFormUrls({ ...data.entityFormUrls, [sv.kind]: { url, open, ...(printUrl ? { printUrl } : {}) } });
                      }}
                    >
                      <span className="min-w-32 flex-1">
                        <label htmlFor={`form-url-${sv.kind}`} className="mb-1 block ui-label">{sv.label} — form URL template</label>
                        <input id={`form-url-${sv.kind}`} name="url" defaultValue={current.url} placeholder="/Controller/Edit/{id}" className="w-full ui-input font-mono" />
                      </span>
                      <span className="min-w-40 flex-1">
                        <label htmlFor={`print-url-${sv.kind}`} className="mb-1 block ui-label">{sv.label} — print URL template (optional)</label>
                        <input id={`print-url-${sv.kind}`} name="printUrl" defaultValue={current.printUrl ?? ""} placeholder="/Controller/Print/{id}" className="w-full ui-input font-mono" />
                      </span>
                      <span>
                        <label htmlFor={`form-open-${sv.kind}`} className="mb-1 block ui-label">Opens in</label>
                        <select id={`form-open-${sv.kind}`} name="open" defaultValue={current.open} aria-label={`Where the ${sv.label} form opens`} className="ui-input">
                          <option value="panel">Panel</option>
                          <option value="window">New window</option>
                        </select>
                      </span>
                      <button type="submit" aria-label={`Save the ${sv.label} form URL`} className="ui-btn-primary">Save</button>
                    </form>
                  );
                })}
              </div>
            </section>
            <section>
              <h3 className={sectionTitle}>Relationships &amp; filters</h3>
              <p className="mt-1 text-sm text-[var(--dim)]">
                The query configuration the supervisor&apos;s queries and the metadata views are built from — stored with the dashboard&apos;s configuration data, not in any panel.{" "}
                <span className="font-medium text-[var(--text)]">Relationship mappings</span> say how the entities join (the field on the second entity that points back at the first); a supervisor writes
                queries through these mappings and saves them as views in the Query window. <span className="font-medium text-[var(--text)]">Filters</span> are per entity: for a non-supervisor caller,
                query results default to their own ownership — the records whose ownership field names them — and the field (usually Created by) is adjustable per entity, or the filter can be removed
                entirely. Supervisors are never filtered. The host MVC app passes the logged-in user, the role, and the supervisor flag to the library methods; nothing here decides them.
              </p>
              <div className="mt-3 space-y-2">
                {relationshipsOf(data).map((r) => (
                  <div key={r.id} className="ui-toolbar">
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">
                        {SERVICE_MODEL.find((s) => s.kind === r.from)?.label ?? r.from} → {SERVICE_MODEL.find((s) => s.kind === r.to)?.label ?? r.to}
                        <span className="ml-2 font-mono text-[11px] text-[var(--dim)]">via {r.via}</span>
                      </span>
                      {r.description && <span className="block truncate text-xs text-[var(--dim)]">{r.description}</span>}
                    </span>
                    <button
                      type="button"
                      aria-label={`Remove relationship ${r.from} to ${r.to}`}
                      onClick={() => {
                        onRelationships(relationshipsOf(data).filter((x) => x.id !== r.id));
                        setRelNote(`Removed the ${r.from} → ${r.to} mapping. Panels and supervisor queries that used it fall back to the remaining mappings.`);
                      }}
                      className="ui-btn-secondary ui-btn-sm"
                    >
                      Remove
                    </button>
                  </div>
                ))}
                {relationshipsOf(data).length === 0 && <p className="text-sm text-[var(--dim)]">No relationship mappings — add the first one below.</p>}
              </div>
              <form
                className="mt-3 flex flex-wrap items-end gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (relFrom === relTo) {
                    setRelNote("A relationship maps two different entities — pick a different From or To.");
                    return;
                  }
                  if (!relVia.trim()) {
                    setRelNote("Name the via field — the field on the second entity that points back at the first (for example masterId).");
                    return;
                  }
                  const next: RelationshipMapping = {
                    id: `rel-${Date.now().toString(36)}`,
                    from: relFrom,
                    to: relTo,
                    via: relVia.trim(),
                    description: relDesc.trim(),
                  };
                  onRelationships([...relationshipsOf(data), next]);
                  setRelDesc("");
                  setRelNote(`Added the ${relFrom} → ${relTo} mapping (via ${next.via}). Supervisor queries and related-entity panels can use it right away.`);
                }}
              >
                <span>
                  <label htmlFor="rel-from" className="mb-1 block ui-label">From entity</label>
                  <select id="rel-from" value={relFrom} onChange={(e) => setRelFrom(e.target.value as RecordKind)} className="ui-input">
                    {SERVICE_MODEL.map((s) => (
                      <option key={s.kind} value={s.kind}>{s.label}</option>
                    ))}
                  </select>
                </span>
                <span>
                  <label htmlFor="rel-to" className="mb-1 block ui-label">To entity</label>
                  <select
                    id="rel-to"
                    value={relTo}
                    onChange={(e) => {
                      const to = e.target.value as RecordKind;
                      setRelTo(to);
                      const firstField = SERVICE_MODEL.find((s) => s.kind === to)?.fields[0]?.name ?? "";
                      if (firstField) setRelVia(firstField);
                    }}
                    className="ui-input"
                  >
                    {SERVICE_MODEL.map((s) => (
                      <option key={s.kind} value={s.kind}>{s.label}</option>
                    ))}
                  </select>
                </span>
                <span>
                  <label htmlFor="rel-via" className="mb-1 block ui-label">Via field (on the To entity)</label>
                  <select id="rel-via" value={relVia} onChange={(e) => setRelVia(e.target.value)} className="ui-input">
                    {(SERVICE_MODEL.find((s) => s.kind === relTo)?.fields ?? []).map((f) => (
                      <option key={f.name} value={f.name}>{f.label} ({f.name})</option>
                    ))}
                  </select>
                </span>
                <span className="min-w-44 flex-1">
                  <label htmlFor="rel-desc" className="mb-1 block ui-label">Description</label>
                  <input id="rel-desc" value={relDesc} onChange={(e) => setRelDesc(e.target.value)} placeholder="What this relationship means" className="w-full ui-input" />
                </span>
                <button type="submit" className="ui-btn-primary">
                  Add mapping
                </button>
              </form>

              <h4 className={`${sectionTitle} mt-5`}>Filters — ownership (created by), per entity</h4>
              <p className="mt-1 text-sm text-[var(--dim)]">
                For each entity, the field a non-supervisor&apos;s query results are filtered by: only records whose field names the logged-in user come back (records with no creator recorded still
                show). Pick “No ownership filter” to remove an entity&apos;s filter. You are {me} ({myRole}){callerContextOf(data).supervisor ? " — a supervisor caller, so your own results are never filtered" : ""}.
              </p>
              <div className="mt-3 space-y-2">
                {SERVICE_MODEL.map((sv) => {
                  const resolved = ownershipFieldFor(sv.kind, data.ownershipConfig);
                  const savedField = data.ownershipConfig[sv.kind]?.field;
                  return (
                    <div key={sv.kind} className="ui-toolbar">
                      <span className="min-w-0 flex-1">
                        <span className="block font-display text-sm font-semibold">{sv.label}</span>
                        <span className="block font-mono text-[11px] text-[var(--dim)]">
                          {resolved ? `filtering on ${fieldLabelFor(sv.kind, resolved)} (${resolved})${savedField === undefined ? " — the default" : ""}` : "no ownership filter"}
                        </span>
                      </span>
                      <label className="sr-only" htmlFor={`own-field-${sv.kind}`}>Ownership filter field for {sv.label}</label>
                      <select
                        id={`own-field-${sv.kind}`}
                        value={savedField ?? resolved ?? ""}
                        onChange={(e) => {
                          onOwnershipConfig({ ...data.ownershipConfig, [sv.kind]: { field: e.target.value } });
                          setRelNote(e.target.value ? `${sv.label}: the ownership filter now uses the ${e.target.value} field.` : `${sv.label}: the ownership filter is removed — non-supervisor results for this entity are unfiltered.`);
                        }}
                        className="ui-input"
                      >
                        <option value="">No ownership filter</option>
                        {sv.fields.map((f) => (
                          <option key={f.name} value={f.name}>
                            {f.label} ({f.name})
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                })}
              </div>

              <h4 className={`${sectionTitle} mt-5`}>Export / import — mappings, filters, and saved views</h4>
              <p className="mt-1 text-sm text-[var(--dim)]">
                One JSON file carries the relationship mappings, the filter configuration, and the saved views ({data.savedViews.length} saved) — between environments and between users: export here, and
                another user imports the file into their copy. On import, the file&apos;s mappings and filters replace the current ones; its saved views are added, skipping names you already have, and
                each view keeps the name of the user who saved it.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const exp = buildViewsExport({ relationships: relationshipsOf(data), ownershipConfig: data.ownershipConfig, savedViews: data.savedViews, exportedBy: callerContextOf(data).user });
                    const blob = new Blob([JSON.stringify(exp, null, 2)], { type: "application/json" });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = "dashboard-views.json";
                    a.click();
                    URL.revokeObjectURL(url);
                    setRelNote(`Exported ${exp.relationships.length} relationship mapping(s), the filter configuration, and ${exp.savedViews.length} saved view(s) — another user can import the file into their copy.`);
                  }}
                  className="ui-btn-primary gap-1.5"
                >
                  <Download size={15} aria-hidden /> Export mappings, filters &amp; views (JSON)
                </button>
                <label className="ui-btn-secondary cursor-pointer gap-1.5">
                  <Upload size={15} aria-hidden /> Import…
                  <input
                    type="file"
                    accept="application/json,.json"
                    className="sr-only"
                    aria-label="Import mappings, filters, and views JSON file"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (!file) return;
                      const parsed = parseViewsExport(await file.text());
                      if (!parsed.ok) {
                        setRelNote(`Nothing was imported: ${parsed.error}`);
                        return;
                      }
                      const merged = mergeViewsImport({ relationships: relationshipsOf(data), ownershipConfig: data.ownershipConfig, savedViews: data.savedViews }, parsed.value);
                      onRelationships(merged.relationships);
                      onOwnershipConfig(merged.ownershipConfig);
                      onSavedViews(merged.savedViews);
                      setRelNote(
                        `Imported ${parsed.value.exportedBy ? `from ${parsed.value.exportedBy}: ` : ""}${merged.relationships.length} relationship mapping(s) and the filter configuration replaced yours; ${merged.addedViews} saved view(s) added${merged.skippedViews ? `, ${merged.skippedViews} skipped (names you already have)` : ""}.`,
                      );
                    }}
                  />
                </label>
              </div>
              {relNote && (
                <p role="status" className="mt-2 text-sm text-[var(--dim)]">
                  {relNote}
                </p>
              )}
              <h4 className={`${sectionTitle} mt-5`}>Saved views</h4>
              <p className="mt-1 text-sm text-[var(--dim)]">
                The saved views in the configuration ({data.savedViews.length} saved). Deleting one removes it from the saved configuration — through the
                same layout save as every other change here — and from the Query window&apos;s list; a panel promoted from the view keeps its own copy of the query.
              </p>
              {data.savedViews.length === 0 ? (
                <p className="mt-2 text-sm text-[var(--dim)]">No saved views yet — save one from the Query window or the query builder.</p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {data.savedViews.map((v) => (
                    <li key={v.id} className="ui-toolbar">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-display text-sm font-semibold">{v.name}</span>
                        <span className="block font-mono text-[11px] text-[var(--dim)]">
                          {SERVICE_MODEL.find((s) => s.kind === v.entity)?.label ?? v.entity}
                          {v.text.trim() ? ` · “${v.text.trim()}”` : ""}
                          {v.owner ? ` · saved by ${v.owner}` : ""}
                        </span>
                      </span>
                      {confirmDeleteViewId === v.id ? (
                        <>
                          <button
                            type="button"
                            className="ui-btn-danger"
                            aria-label={`Confirm delete saved view ${v.name}`}
                            onClick={() => {
                              onSavedViews(removeSavedView(data.savedViews, v.id));
                              setConfirmDeleteViewId(null);
                              setRelNote(`Deleted the saved view “${v.name}”.`);
                            }}
                          >
                            Confirm delete
                          </button>
                          <button type="button" className="ui-btn-secondary" onClick={() => setConfirmDeleteViewId(null)}>
                            Keep
                          </button>
                        </>
                      ) : (
                        <button type="button" className="ui-btn-danger-ghost" aria-label={`Delete saved view ${v.name}`} onClick={() => setConfirmDeleteViewId(v.id)}>
                          Delete
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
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
                  <div key={pn.id} className="ui-toolbar">
                    <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: ACCENT_HEX[pn.accent] }} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-display text-sm font-semibold">{pn.title}</span>
                      <span className="block font-mono text-[11px] text-[var(--dim)]">{TYPE_LABEL[pn.type]} · {pn.visible ? "open" : "closed"}</span>
                    </span>
                    <select
                      aria-label={`Entity for panel ${pn.title}`}
                      value={pn.entity}
                      onChange={(e) => onPanelEntity(pn.id, e.target.value as EntityKind)}
                      className="ui-input"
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
                  className="min-w-0 flex-1 ui-input"
                />
                <button type="submit" className="ui-btn-primary shrink-0 gap-1.5">
                  <Plus size={14} aria-hidden /> Create group
                </button>
              </form>
              {groupError && <p role="alert" className="mt-1 text-xs text-red-600">{groupError}</p>}

              <div className="mt-3 space-y-2">
                {eg.groups.map((g) => {
                  const members = Object.values(eg.assignments).filter((gid) => gid === g.id).length;
                  return (
                    <div key={g.id} className="ui-section-card px-3 py-2.5">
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
                          <input aria-label="Group name" value={groupRenameName} onChange={(e) => setGroupRenameName(e.target.value)} className="min-w-0 flex-1 ui-input" />
                          <button type="submit" className="ui-btn-primary">Save name</button>
                          <button type="button" className="ui-btn-secondary" onClick={() => setRenamingGroupId(null)}>Cancel</button>
                        </form>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-display text-sm font-semibold">{g.name}</span>
                            <span className="block font-mono text-[11px] text-[var(--dim)]">{members} record{members === 1 ? "" : "s"} · {g.roles.length === 0 ? "all roles" : `roles: ${g.roles.join(", ")}`}</span>
                          </span>
                          <button type="button" className="ui-btn-secondary" onClick={() => { setRenamingGroupId(g.id); setGroupRenameName(g.name); }}>
                            Rename
                          </button>
                          <button
                            type="button"
                            className="ui-btn-danger-ghost"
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
                        <span className="mb-1 block ui-label">Visible to roles (comma-separated, blank = all roles)</span>
                        <input
                          aria-label={`Roles that see group ${g.name}`}
                          defaultValue={g.roles.join(", ")}
                          key={`${g.id}-${g.roles.join(",")}`}
                          onBlur={(e) => {
                            const roles = e.target.value.split(",").map((r) => r.trim()).filter(Boolean).slice(0, 12);
                            if (roles.join(",") !== g.roles.join(",")) saveGroups({ ...eg, groups: eg.groups.map((x) => (x.id === g.id ? { ...x, roles } : x)) });
                          }}
                          placeholder="e.g. Admin, Manager"
                          className="w-full ui-input"
                        />
                      </label>
                    </div>
                  );
                })}
                {eg.groups.length === 0 && <p className="text-sm text-[var(--dim)]">No groups yet — create the first one above.</p>}
              </div>

              {eg.groups.length > 0 && (
                <>
                  <h4 className="mt-4 ui-label">Assign records to groups</h4>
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
                          className="shrink-0 ui-input"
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

              <h4 className="mt-5 ui-label">Users & roles</h4>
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
                      className="w-32 ui-input"
                    />
                    <button
                      type="button"
                      aria-label={`Remove user ${u.username}`}
                      disabled={effectiveUsers.length <= 1}
                      onClick={() => saveGroups({ ...eg, users: effectiveUsers.filter((_, xi) => xi !== i) })}
                      className="ui-btn-danger-ghost ui-btn-sm disabled:opacity-40"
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
                <input aria-label="New user username" value={newUserName} onChange={(e) => setNewUserName(e.target.value)} placeholder="Username" className="min-w-0 flex-1 ui-input" />
                <input aria-label="New user role" value={newUserRole} onChange={(e) => setNewUserRole(e.target.value)} placeholder="Role (e.g. Manager)" className="w-36 ui-input" />
                <button type="submit" className="ui-btn-primary gap-1.5">
                  <Plus size={14} aria-hidden /> Add user
                </button>
              </form>
              {userError && <p role="alert" className="mt-1 text-xs text-red-600">{userError}</p>}
            </section>
            <section>
              <h3 className={sectionTitle}>Role templates — predefined by role</h3>
              <p className="mt-1 text-sm text-[var(--dim)]">
                Roles are defined per user (see Groups & roles below for the user → role table). Each role maps to the tables and forms its users
                most commonly use — the mapping <span className="font-medium text-[var(--text)]">prioritizes, it never restricts</span>: by default every
                table, form, and view is accessible and customizable in the panel and in this Settings layout. Applying a role template loads its
                starting layout and creates the role's sample entities, so the role's common tables and forms can be tried right away. When the
                library is deployed into a project, the integrator adds these role mappings and the view/controller relationships in the library's
                declared structure (see Settings → Library) — the dashboard reads them from there.
              </p>
              <div className="mt-3 space-y-2">
                {data.roleTemplates.map((rt) => {
                  const active = data.activeTemplateKey === `role-${rt.role.toLowerCase()}`;
                  return (
                    <div key={rt.role} className="bs-card p-3.5">
                      <div className="flex items-baseline justify-between gap-2">
                        <p className="font-display text-sm font-semibold">{rt.name}</p>
                        <span className="font-mono text-[11px] text-[var(--dim)]">role · {rt.role}</span>
                      </div>
                      <p className="mt-1 text-sm text-[var(--dim)]">{rt.description}</p>
                      <p className="mt-1 font-mono text-[11px] text-[var(--dim)]">
                        Common first: {rt.commonEntities.join(", ")} · creates: {rt.sampleNames.join(", ")}
                      </p>
                      <button
                        type="button"
                        disabled={active}
                        onClick={() => onApplyRoleTemplate(rt.role)}
                        className="mt-2 ui-btn-primary disabled:opacity-50"
                      >
                        {active ? "Active" : `Apply ${rt.role} template`}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
            <section>
              <h3 className={sectionTitle}>Layout profiles — export / import (JSON)</h3>
              <p className="mt-1 text-sm text-[var(--dim)]">
                The settings file is this whole layout as one JSON file — panels with their modes and overlap positions, density, color scheme,
                background, layout mode, click target, the panels on/off choice, data-tree and workspace state, and entity groups. On a desktop
                host there is no database for these settings: the library loads this JSON file from the client computer at startup (creating it
                once, the first time), and writes it back whenever a setting changes. The same file is shared with other users — they load it and
                their dashboard takes the same settings. Export yours, send the file, and the other user imports it here; importing replaces
                their current layout (it is validated server-side first).
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const profile = buildLayoutProfile(data, data.activeTemplateName.replace(/ · Customized$/, ""));
                    const blob = new Blob([serializeSettingsFile(profile)], { type: "application/json" });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = "dashboard-settings.json";
                    a.click();
                    URL.revokeObjectURL(url);
                    setProfileNote(`Exported the settings file for “${profile.name}” — ${profile.panels.length} panels, layout mode ${profile.layoutMode ?? "docked"}.`);
                  }}
                  className="ui-btn-primary gap-1.5"
                >
                  <Download size={15} aria-hidden /> Export settings file (JSON)
                </button>
                <label className="ui-btn-secondary cursor-pointer gap-1.5">
                  <Upload size={15} aria-hidden /> Import settings file…
                  <input
                    type="file"
                    accept="application/json,.json"
                    className="sr-only"
                    aria-label="Import settings JSON file"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (!file) return;
                      try {
                        const profile = parseSettingsFile(JSON.parse(await file.text()));
                        if (!profile) {
                          setProfileNote("That file is not a settings file or layout profile — it needs a version and a panels list. Nothing was imported.");
                          return;
                        }
                        onImportProfile(profile);
                        setProfileNote(`Imported “${profile.name}” — the layout now matches the profile.`);
                      } catch {
                        setProfileNote("That file could not be read as JSON. Nothing was imported.");
                      }
                    }}
                  />
                </label>
              </div>
              {profileNote && <p role="status" className="mt-2 text-sm text-[var(--dim)]">{profileNote}</p>}
            </section>
            <section>
              <h3 className={sectionTitle}>Forms & fields — extensible by declaration</h3>
              <p className="mt-1 text-sm text-[var(--dim)]">
                Every form in the portal is rendered from a declaration — its fields, their types, sections, options, and which controller parameter
                each submits to — not from hand-built markup. Adding a feature or a field is adding a line to that declaration (in the service
                contract, <span className="font-mono text-[13px]">SCREEN_FORMS</span>): the form, the Ask agent, and the Query window all pick it up
                from the same place. Field types: text, textarea, email, phone, website, date, number, dropdown, radio pills, and toggles. Each form
                also declares the CSS classes its MVC view carries (<span className="font-mono text-[13px]">formClass</span>) — the panel renders the form
                with exactly those classes, so the host's stylesheet styles it in the panel as it does in the view. And every record form renders a{" "}
                <span className="font-medium text-[var(--text)]">Search panel generated from its own declared fields</span> — one search box per field, no
                per-form configuration — so search, add, modify, and delete can all be exercised from the one form.
              </p>
              <button
                type="button"
                onClick={onOpenExampleForm}
                className="mt-3 ui-btn-primary gap-2"
              >
                <ClipboardList size={15} aria-hidden /> Open the example form — try the interface
              </button>
              <p className="mt-2 text-xs text-[var(--dim)]">
                The example form shows every field type and feature, grouped in sections — and carries a small form builder, so you can add your own
                fields to it and try them immediately. The record forms below are live: they save through their controllers.
              </p>
              <div className="mt-3 space-y-2">
                {SCREEN_FORMS.filter((f) => f.screen !== "Query").map((f) => (
                  <div key={f.screen} className="ui-section-card px-3 py-2.5">
                    <p className="font-mono text-sm font-semibold">
                      {f.screen} <span className="font-normal text-[var(--dim)]">· {f.action} · {f.fields.length} fields</span>
                    </p>
                    {(f.formClass || f.searchPanel) && (
                      <p className="mt-0.5 font-mono text-[11px] text-[var(--accent)]">
                        {f.formClass ? `CSS classes from the MVC view: ${f.formClass}` : ""}
                        {f.formClass && f.searchPanel ? " · " : ""}
                        {f.searchPanel ? "Search panel generated from these fields" : ""}
                      </p>
                    )}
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
                  <div key={m.kind} className="ui-section-card px-3 py-2.5">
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
                className="mt-3 ui-btn-primary gap-2"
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
                className="mt-4 ui-btn-primary gap-2 disabled:opacity-50"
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
            </div>
          )}
        </div>
      </div>
  );

  if (embedded) return content;
  return (
    <Sheet title="Settings" subtitle="the one Settings menu — every dashboard setting lives here, in one place" onClose={onClose} wide>
      {content}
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
  const [feedTopic, setFeedTopic] = useState(panel.feedTopic);
  const [error, setError] = useState("");

  const inputCls = "w-full ui-input";
  const labelCls = "block ui-label mb-1 mt-4";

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
      feedTopic: feedTopic.trim(),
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
              {([1, 2] as const).map((s) => (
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

        {type === "feed" && (
          <>
            <label htmlFor="ep-feed-topic" className={labelCls}>Feed topic</label>
            <input id="ep-feed-topic" {...FIELDS.saveLayout.panels.feedTopic} value={feedTopic} onChange={(e) => setFeedTopic(e.target.value)} placeholder="e.g. ODA food safety" className={inputCls} />
            <p className="mt-1 text-xs text-[var(--dim)]">The panel shows a live feed from the web about this topic — real items fetched on open and refreshed hourly, with the fetch time shown. Stats and anything else interesting can live here too: point the topic at whatever the team watches (a safety topic, an industry feed, a stats roundup).</p>
          </>
        )}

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
        <button type="submit" className="mt-5 ui-btn-primary w-full gap-2">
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
  onAskSubmit,
  openForms,
  onFocusForm,
  onCloseAllForms,
}: {
  data: Data;
  onOpen: (kind: RecordKind, id: number) => void;
  stacked?: boolean;
  onClose: () => void;
  onStateChange: (state: DataTreeState) => void;
  /** When given, the dock card carries the small Ask prompt + activity
   * feed at its foot (the main dashboard passes it; hosted copies of
   * the tree inside a window do not). */
  onAskSubmit?: (text: string) => void;
  /** The form panels currently open in the Dockview engine
   * (derived from the engine's form-panel list by the caller): the
   * tree lists them in an "Open forms" section so what is going on
   * is visible at a glance, and clicking one brings that form's
   * panel forward — the same panel, never a duplicate. */
  openForms?: { panelId: string; title: string; detail: string; active: boolean }[];
  onFocusForm?: (entry: { panelId: string; title: string; detail: string; active: boolean }) => void;
  /** Close every open form (0.8.2): the "Close all" control on the
   * Open forms header. Each form closes through the same path as
   * its own panel close control, so the list empties by
   * construction. Hosted copies of the tree may omit it. */
  onCloseAllForms?: () => void;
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
  // Master-view visibility (the library's query configuration):
  // a section shows only when its entity is configured to show —
  // supervisor mode shows every entity, with its relations.
  const showMasterSection = entityShowsInMasterView("master");
  const showTxnSection = entityShowsInMasterView("transaction");
  const showActSection = entityShowsInMasterView("activity");
  const supervisorOn = supervisorModeEnabled();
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
        {openForms && openForms.length > 0 && (
          <li className="mb-2">
            <div className="flex items-center gap-1 px-2 py-1">
              <p className="ui-label flex-1">Open forms · {openForms.length}</p>
              {onCloseAllForms && (
                <button
                  type="button"
                  aria-label="Close all open forms"
                  title="Close every open form — each closes like its own panel's Close"
                  onClick={onCloseAllForms}
                  className="ui-btn-ghost ui-btn-sm shrink-0"
                >
                  Close all
                </button>
              )}
            </div>
            <ul className="space-y-0.5">
              {openForms.map((f) => (
                <li key={f.panelId}>
                  <button
                    type="button"
                    aria-label={`Bring form ${f.title} forward`}
                    title="Bring this form forward"
                    onClick={() => onFocusForm?.(f)}
                    className={`flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-sm hover:bg-[var(--surface-alt)] ${f.active ? "bg-[var(--surface-alt)] ring-1 ring-[var(--accent)]" : ""}`}
                  >
                    <AppWindow size={12} aria-hidden className="shrink-0 text-[var(--accent)]" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{f.title}</span>
                      {f.detail && <span className="block truncate font-mono text-[11px] text-[var(--dim)]">{f.detail}</span>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </li>
        )}
        {visibleGroups.length > 0 && (
          <li className="mb-2">
            <p className="px-2 py-1 ui-label">Groups · role {currentRoleOf(data)}</p>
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
                              <span className="ui-label">{r.kind}</span>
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
        {showMasterSection && (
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
        )}

        {showTxnSection && (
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
        )}

        {showActSection && (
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
        )}
      </ul>
    </nav>
  );

  const exportTree = () => {
    const rows: (string | number)[][] = [["Entity", "Key", "Name / Label", "Detail"]];
    for (const m of showMasterSection ? data.masterRecords : []) {
      rows.push(["Master", m.id, m.name, m.meta]);
      for (const l of m.linked) rows.push(["Linked", l.id, l.label, `under ${m.name}`]);
    }
    for (const t of showTxnSection ? data.transactions : []) rows.push(["Transaction", t.id, t.label, [t.dateLabel, t.amount, t.status].filter(Boolean).join(" · ")]);
    for (const a of showActSection ? data.activity : []) rows.push(["Activity", a.id, a.text, a.timeLabel]);
    downloadFile("data-tree.csv", rows.map((r) => r.map(csvCell).join(",")).join("\n"), "text/csv");
  };

  return (
    <aside aria-label="Data Tree dock" className={stacked ? "mb-4 shrink-0" : "mb-4 shrink-0 self-start lg:sticky lg:top-[4.25rem] lg:mb-0 lg:w-64 xl:w-72"}>
      <div className="bs-card overflow-hidden">
        <div className="flex items-center gap-1.5 border-b border-[var(--border)] px-2.5 py-2">
          <ListTree size={16} aria-hidden className="shrink-0 text-[var(--accent)]" />
          <span className="font-display text-sm font-semibold whitespace-nowrap">Data Tree</span>
          <span className="font-mono text-[11px] whitespace-nowrap text-[var(--dim)]">{data.masterRecords.length} masters</span>
          <span className="ml-auto flex shrink-0 gap-1">
            <button type="button" aria-label="Maximize Data Tree" title="Maximize the data tree" onClick={() => applyMaximized(true)} className="ui-btn-icon ui-btn-icon-sm">
              <Expand size={14} aria-hidden />
            </button>
            <button type="button" aria-label="Export Data Tree" title="Export the data tree" onClick={exportTree} className="ui-btn-icon ui-btn-icon-sm">
              <Download size={14} aria-hidden />
            </button>
            <button type="button" aria-label="Close Data Tree" title="Hide the Data Tree dock — reopen it from the View menu" onClick={onClose} className="ui-btn-secondary ui-btn-sm gap-1">
              <X size={14} aria-hidden /> Close
            </button>
          </span>
        </div>
        <p className="border-b border-[var(--border)] px-3 py-1.5 text-xs text-[var(--dim)]">Pick a record and its form opens on the right, beside this tree — it stays open here while you work.</p>
        {supervisorOn && <p className="border-b border-[var(--border)] px-3 py-1.5 font-mono text-[11px] text-[var(--dim)]">Supervisor mode — all entities &amp; relations shown</p>}
        {stacked ? (
          <>
            <div className="max-h-[34rem] overflow-y-auto p-2">{tree}</div>
            {onAskSubmit && <AskDockPrompt data={data} onAskSubmit={onAskSubmit} />}
          </>
        ) : (
          // The whole dock content — tree AND the Ask prompt /
          // activity feed at its foot — scrolls as one region when
          // it exceeds the dock's height: the dock is capped to the
          // viewport (sticky) and this region scrolls inside it.
          <div className="max-h-[calc(100dvh-10rem)] overflow-y-auto">
            <div className="p-2">{tree}</div>
            {onAskSubmit && <AskDockPrompt data={data} onAskSubmit={onAskSubmit} />}
          </div>
        )}
      </div>
      {maximized && (
        <div className="fixed inset-0 z-[1500] bg-[var(--bg)]" role="dialog" aria-modal="true" aria-label="Data Tree maximized">
          {/* Floating title + controls over the scrolling tree. */}
          <div className="pointer-events-none absolute inset-x-0 top-0 z-20 pt-safe">
            <div className="mx-auto flex w-full max-w-7xl items-start gap-2 px-4 py-3 sm:px-6">
              <div className="pointer-events-auto flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 shadow-md">
                <ListTree size={18} aria-hidden className="text-[var(--accent)]" />
                <h2 className="font-display text-lg font-semibold">Data Tree</h2>
              </div>
              <div className="ml-auto flex shrink-0 gap-1.5">
                <button type="button" aria-label="Export Data Tree" onClick={exportTree} className="pointer-events-auto ui-btn-icon shadow-md">
                  <Download size={16} aria-hidden />
                </button>
                <button type="button" onClick={() => applyMaximized(false)} className="pointer-events-auto ui-btn-primary gap-2 shadow-md">
                  <Minimize size={15} aria-hidden /> Restore
                </button>
                <button type="button" aria-label="Close Data Tree maximized view" title="Close the maximized view" onClick={() => applyMaximized(false)} className="pointer-events-auto ui-btn-icon shadow-md">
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
  const inputCls = "w-full ui-input";
  const labelRow = (
    <span className="mb-1 flex items-baseline gap-2">
      <label htmlFor={id} className="block ui-label">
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
  // Field help text / annotations (helpText, width notes, …) stay in
  // the declaration as metadata — they drive layout, they are NOT
  // rendered as notes in the form. Fields render cleanly.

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
  // The form's Search panel — generated from the same declared fields
  // (one search box per field; nothing is configured per form). Typing
  // runs the entity controller's Lookup over the records' full values
  // (core columns + extended-profile fields read back out of detail).
  const [searchOpen, setSearchOpen] = useState(true);
  // Set when a record was loaded from this form's search panel: the
  // form then offers "Back to search panel", which returns to that
  // same search panel in this same form (same state — nothing was
  // navigated away from).
  const [cameFromSearch, setCameFromSearch] = useState(false);
  const [searchVals, setSearchVals] = useState<Record<string, string>>({});
  const [searchDeleteId, setSearchDeleteId] = useState<number | null>(null);
  const fullRecords: { id: number; title: string; values: Record<string, string> }[] = records.map((r) => {
    const parsed = parseExtrasFromDetail(r.values.detail ?? "", declaredFields, entity);
    const values: Record<string, string> = { ...r.values, detail: parsed.detail, ...parsed.extras };
    return { id: r.id, title: r.title, values };
  });
  const searchActive = Object.values(searchVals).some((v) => v.trim() !== "");
  const searchResults = !searchActive
    ? fullRecords
    : fullRecords.filter((r) =>
        declaredFields.every((f) => {
          const q = (searchVals[f.name] ?? "").trim().toLowerCase();
          if (!q) return true;
          const v = (r.values[f.name] ?? "").toLowerCase();
          if (f.type === "checkbox") return q === "true" ? v === "true" : v !== "true";
          return f.type === "select" || f.type === "radio" ? v === q : v.includes(q);
        }),
      );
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
  // Delete from the Search panel's results — same controller Delete
  // action, for whichever record the search found.
  const removeAny = useMutation({
    mutationFn: async (id: number) => await entityController.remove(entity as RecordKind, id),
    onError: (e) => setError(e.message),
    onSuccess: () => {
      setError("");
      setSearchDeleteId(null);
      setStatus("Deleted from the search results through the controller's Delete action — every related view refreshed.");
    },
    onSettled: invalidate,
  });
  const inputCls = "w-full ui-input";
  const labelCls = "block ui-label mb-1";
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
      className={meta?.formClass ?? "mvc-form"}
      data-screen={meta?.screen ?? ""}
      data-mvc-route={meta?.route ?? ""}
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
      <div className="mb-3 flex flex-wrap items-baseline gap-x-3">
        <h3 className="font-display text-base font-semibold">
          {isExample ? "Example form — try the interface" : <>{action === "create" ? "Add" : "Modify"} {entity === "master" ? "master record" : entity}</>}
        </h3>
      </div>
      {/* No explanatory notes in the form: the declared metadata
          (screen, route, field help, widths) still drives the
          rendering, it just isn't printed as text — the form shows
          its fields, cleanly. */}

      <div className="mb-4" role="group" aria-label="Form progress">
        <div className="flex items-baseline justify-between gap-2">
          <span className="ui-label">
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

      {!isExample && meta?.searchPanel && (
        <section id={`${idPrefix}-search-panel`} aria-label={`Search panel for ${entity} records`} className="mvc-search-panel mb-4 scroll-mt-24 rounded-xl border border-[var(--border)] bg-[var(--surface-alt)]/60 p-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="font-display text-sm font-semibold">Search {entity === "master" ? "master records" : entity === "linked" ? "linked records" : entity === "transaction" ? "transactions" : "activity entries"}</h4>
            <button
              type="button"
              aria-expanded={searchOpen}
              aria-label={searchOpen ? "Hide the search panel" : "Show the search panel"}
              onClick={() => setSearchOpen((v) => !v)}
              className="ml-auto ui-btn-secondary ui-btn-sm"
            >
              {searchOpen ? "Hide search" : "Show search"}
            </button>
          </div>
          {searchOpen && (
            <>
              <div className="mt-3 grid max-h-60 gap-3 overflow-y-auto pr-1.5 sm:grid-cols-2" role="group" aria-label="Search fields">
                {declaredFields.map((f) => {
                  const sid = `${idPrefix}-search-${f.name}`;
                  const val = searchVals[f.name] ?? "";
                  const setVal = (v: string) => setSearchVals((prev) => ({ ...prev, [f.name]: v }));
                  return (
                    <div key={f.name}>
                      <label htmlFor={sid} className={labelCls}>
                        Search by {f.label.toLowerCase()}
                      </label>
                      {f.type === "select" || f.type === "radio" ? (
                        <select id={sid} aria-label={`Search by ${f.label}`} className={inputCls} value={val} onChange={(e) => setVal(e.target.value)}>
                          <option value="">Any {f.label.toLowerCase()}</option>
                          {(f.options ?? []).map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      ) : f.type === "checkbox" ? (
                        <select id={sid} aria-label={`Search by ${f.label}`} className={inputCls} value={val} onChange={(e) => setVal(e.target.value)}>
                          <option value="">Any</option>
                          <option value="true">Yes</option>
                          <option value="false">No / unset</option>
                        </select>
                      ) : (
                        <input
                          id={sid}
                          aria-label={`Search by ${f.label}`}
                          type={f.type === "textarea" ? "text" : f.type}
                          className={inputCls}
                          placeholder={`Type to search ${f.label.toLowerCase()}…`}
                          value={val}
                          onChange={(e) => setVal(e.target.value)}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span role="status" className="text-sm">
                  {searchActive ? (
                    <>
                      <span className="font-medium">{searchResults.length}</span> of {fullRecords.length} records match
                    </>
                  ) : (
                    <>{fullRecords.length} records — type above to narrow them down</>
                  )}
                </span>
                {searchActive && (
                  <button
                    type="button"
                    aria-label="Clear the search"
                    onClick={() => {
                      setSearchVals({});
                      setSearchDeleteId(null);
                    }}
                    className="ui-btn-secondary ui-btn-sm"
                  >
                    Clear search
                  </button>
                )}
              </div>
              <ul className="mt-2 divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--surface)]" aria-label="Search results">
                {searchResults.slice(0, 8).map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{r.title}</span>
                      <span className="block truncate font-mono text-[11px] text-[var(--dim)]">
                        #{r.id}
                        {declaredFields
                          .filter((f) => (r.values[f.name] ?? "") !== "" && f.name !== "detail")
                          .slice(0, 3)
                          .map((f) => ` · ${f.label}: ${f.type === "checkbox" ? (r.values[f.name] === "true" ? "Yes" : "No") : r.values[f.name]}`)
                          .join("")}
                      </span>
                    </span>
                    <button
                      type="button"
                      aria-label={`Load ${r.title} into the form`}
                      onClick={() => {
                        setCameFromSearch(true);
                        if (action === "edit") {
                          setSelectedId(r.id);
                          setStatus(`Loaded “${r.title}” from the search — edit it below and save.`);
                        } else {
                          setValues({ ...r.values });
                          setSubmitted(null);
                          setStatus(`Loaded “${r.title}” into the form — change what you need, then Add record posts it as a new record.`);
                        }
                      }}
                      className="ui-btn-primary ui-btn-sm"
                    >
                      Load
                    </button>
                    {searchDeleteId === r.id ? (
                      <>
                        <button
                          type="button"
                          aria-label={`Confirm delete ${r.title}`}
                          disabled={removeAny.isPending}
                          onClick={() => removeAny.mutate(r.id)}
                          className="ui-btn-danger ui-btn-sm disabled:opacity-50"
                        >
                          Confirm delete
                        </button>
                        <button type="button" onClick={() => setSearchDeleteId(null)} className="ui-btn-secondary ui-btn-sm">
                          Keep
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        aria-label={`Delete ${r.title} from the search results`}
                        onClick={() => setSearchDeleteId(r.id)}
                        className="rounded-lg border border-red-300 px-3 py-1.5 text-xs font-medium text-red-600"
                      >
                        Delete
                      </button>
                    )}
                  </li>
                ))}
                {searchResults.length === 0 && (
                  <li className="px-3 py-3 text-sm text-[var(--dim)]">No records match that search — loosen a field or clear the search.</li>
                )}
                {searchResults.length > 8 && <li className="px-3 py-2 font-mono text-[11px] text-[var(--dim)]">+ {searchResults.length - 8} more — narrow the search to see them.</li>}
              </ul>
            </>
          )}
        </section>
      )}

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

      {/* The fields scroll inside the panel: a long MVC form (this one
          declares {fields.length} fields) keeps its search panel and its
          submit row reachable while the sections scroll. */}
      <div className="mvc-form-fields max-h-[56vh] overflow-y-auto pr-1.5" aria-label="Form fields — scrollable">
      {formSections(fields).map((group) => (
        <fieldset key={group.section || "fields"} className="mb-5">
          {group.section && (
            <legend className="mb-2 w-full border-b border-[var(--border)] pb-1 ui-label">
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
      </div>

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
            <button type="button" onClick={addCustomField} className="ui-btn-primary gap-1.5">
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
        <div className="mt-4 ui-section-card p-4" role="status" aria-label="Submitted values summary">
          <h4 className="font-display text-sm font-semibold">What the submit carried</h4>
          <dl className="mt-2 grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
            {fields.map((f) => (
              <div key={f.name} className="flex items-baseline gap-2 text-sm">
                <dt className="shrink-0 ui-label">{f.label}</dt>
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
        {!isExample && meta?.searchPanel && cameFromSearch && (
          <button
            type="button"
            aria-label="Back to search panel"
            onClick={() => {
              setSearchOpen(true);
              document.getElementById(`${idPrefix}-search-panel`)?.scrollIntoView({ behavior: "smooth", block: "start" });
            }}
            className="ui-btn-secondary gap-2"
          >
            <ArrowLeft size={15} aria-hidden /> Back to search panel
          </button>
        )}
        <button type="submit" disabled={!isExample && (save.isPending || (action === "edit" && !selected))} className="ui-btn-primary gap-2 disabled:opacity-50">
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
                className="ui-btn-danger gap-2 disabled:opacity-50"
              >
                <Trash2 size={15} aria-hidden /> Confirm delete
              </button>
              <button type="button" onClick={() => setConfirmingDelete(false)} className="ui-btn-secondary">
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
const CONDITION_OPS: { value: QueryCondition["op"]; label: string }[] = [
  { value: "contains", label: "contains" },
  { value: "equals", label: "is exactly" },
  { value: "starts", label: "starts with" },
  { value: "notcontains", label: "does not contain" },
  { value: "empty", label: "is empty" },
  { value: "notempty", label: "is not empty" },
];

/** The query builder's controls, shared by the Query view and the
 * per-panel query dialog: pick the entity (the declared entities,
 * each with its relationships and filters shown — build from what
 * exists, no guessing), add field conditions, then Run / Save. */
function QueryBuilderFields({
  data,
  entity,
  onEntityChange,
  conditions,
  onConditionsChange,
  createdDays,
  onCreatedDaysChange,
  idPrefix,
}: {
  data: Data;
  entity: RecordKind;
  onEntityChange: (kind: RecordKind) => void;
  conditions: QueryCondition[];
  onConditionsChange: (conditions: QueryCondition[]) => void;
  createdDays: string;
  onCreatedDaysChange: (days: string) => void;
  idPrefix: string;
}) {
  // The Filter line reads the effective caller (0.8.5): flip
  // the supervisor toggle and it updates with the Scope line.
  useSupervisorChangeTick();
  const model = SERVICE_MODEL.find((m) => m.kind === entity);
  const fields = model?.fields ?? [];
  const rels = relationshipsOf(data).filter((r) => r.from === entity || r.to === entity);
  const ownField = ownershipFieldFor(entity, data.ownershipConfig);
  const caller = callerContextOf(data);
  const setCond = (i: number, patch: Partial<QueryCondition>) => onConditionsChange(conditions.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  return (
    <div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Entity to query">
        {SERVICE_MODEL.map((m) => (
          <button
            key={m.kind}
            type="button"
            aria-pressed={entity === m.kind}
            onClick={() => onEntityChange(m.kind)}
            className="ui-chip"
          >
            {m.label}
          </button>
        ))}
      </div>
      <p className="mt-2 text-xs leading-relaxed text-[var(--dim)]">
        <span className="font-medium text-[var(--text)]">{model?.label}</span> — fields: {fields.map((f) => f.label).join(", ") || "—"}
        {rels.length > 0 && (
          <>
            {" "}· Relationships:{" "}
            {rels.map((r) => `${SERVICE_MODEL.find((s) => s.kind === (r.from === entity ? r.to : r.from))?.label ?? (r.from === entity ? r.to : r.from)} (via ${r.via})`).join(", ")}
          </>
        )}
        {" "}· Filter:{" "}
        {caller.supervisor ? "none for you (supervisor — you see every record)" : ownField ? `your own records only (${fieldLabelFor(entity, ownField)} is you)` : "none configured for this entity"}
      </p>
      <div className="mt-3 space-y-2">
        {conditions.map((c, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <label className="sr-only" htmlFor={`${idPrefix}-field-${i}`}>
              Condition {i + 1} field
            </label>
            <select
              id={`${idPrefix}-field-${i}`}
              value={c.field}
              onChange={(e) => setCond(i, { field: e.target.value })}
              className="ui-input"
            >
              <option value="">Pick a field…</option>
              {fields.map((f) => (
                <option key={f.name} value={f.name}>
                  {f.label}
                </option>
              ))}
            </select>
            <label className="sr-only" htmlFor={`${idPrefix}-op-${i}`}>
              Condition {i + 1} comparison
            </label>
            <select
              id={`${idPrefix}-op-${i}`}
              value={c.op}
              onChange={(e) => setCond(i, { op: e.target.value as QueryCondition["op"] })}
              className="ui-input"
            >
              {CONDITION_OPS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            {c.op !== "empty" && c.op !== "notempty" && (
              <>
                <label className="sr-only" htmlFor={`${idPrefix}-value-${i}`}>
                  Condition {i + 1} value
                </label>
                <input
                  id={`${idPrefix}-value-${i}`}
                  value={c.value}
                  onChange={(e) => setCond(i, { value: e.target.value })}
                  placeholder="Value"
                  className="min-w-32 flex-1 ui-input"
                />
              </>
            )}
            {conditions.length > 1 && (
              <button
                type="button"
                aria-label={`Remove condition ${i + 1}`}
                onClick={() => onConditionsChange(conditions.filter((_, j) => j !== i))}
                className="ui-btn-secondary ui-btn-sm"
              >
                Remove
              </button>
            )}
          </div>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button
          type="button"
          aria-label="Add condition"
          disabled={conditions.length >= 8}
          onClick={() => onConditionsChange([...conditions, { field: "", op: "contains", value: "" }])}
          className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-medium disabled:opacity-50"
        >
          + Add condition
        </button>
        <label htmlFor={`${idPrefix}-created`} className="ui-label">
          Created
        </label>
        <select
          id={`${idPrefix}-created`}
          value={createdDays}
          onChange={(e) => onCreatedDaysChange(e.target.value)}
          className="ui-input"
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
      </div>
    </div>
  );
}

/** The per-panel query builder: opened from a panel's own controls
 * ("Edit query" — offered on every entity-bound panel: query, chart,
 * list, and the rest), it edits THAT panel's query — entity,
 * conditions, created window, a relationship pull-in, and whether
 * the panel shows the results as a list or a chart. Saving binds the
 * query to the panel (persisted in the user's own layout) and the
 * panel updates from the edited query. A brand-new panel gets its
 * query exactly the same way.
 *
 * The builder is a LARGE editing surface, not a small dialog: the
 * conditions and the relationship pull-in sit on the left and a live
 * preview of the matching records on the right. Maximizing it (the
 * green window dot) hides every other panel — the builder takes the
 * whole workspace — and restoring brings them all back exactly as
 * they were, because maximize/restore never writes layout state. */
function PanelQueryDialog({
  panel,
  data,
  onClose,
  onSave,
  onFullChange,
}: {
  panel: Panel;
  data: Data;
  onClose: () => void;
  /** Save the query AND its named view in ONE save (0.8.5):
   * "Save query" asks for a name and stores the query as a
   * named view in the configuration data — it appears in
   * Settings' saved views, and this panel's spec records the
   * view's name as its provenance. The view travels with the
   * spec in a single callback so the caller persists panels +
   * saved views in one mutation: the 0.8.4 pair of back-to-back
   * saves (saved views carrying the OLD panel list, then the
   * panel save) raced, and the panel kept showing the old
   * count until a refresh. */
  onSave: (spec: QuerySpec, view: SavedView) => void;
  /** Reports the builder's maximized state: while maximized, the
   * caller hides every other panel (the solo rule). */
  onFullChange?: (full: boolean) => void;
}) {
  const spec0 = panel.querySpec;
  const initialEntity: RecordKind = spec0?.entity ?? (panel.entity === "transactions" ? "transaction" : panel.entity !== "none" ? panel.entity : "master");
  const [entity, setEntity] = useState<RecordKind>(initialEntity);
  const [conditions, setConditions] = useState<QueryCondition[]>(
    spec0?.conditions && spec0.conditions.length > 0 ? spec0.conditions.map((c) => ({ ...c })) : [{ field: spec0?.field ?? "", op: "contains", value: spec0?.text ?? "" }],
  );
  const [createdDays, setCreatedDays] = useState(spec0?.createdDaysAgo != null ? String(spec0.createdDaysAgo) : "");
  const [view, setView] = useState<"list" | "chart">(spec0?.view ?? (panel.type === "chart" || panel.type === "pie" ? "chart" : "list"));
  const [related, setRelated] = useState(spec0?.related ?? "");
  // "Save query" asks for a name (0.8.4): the query is saved as a
  // named view, so the name is part of the save — prefilled with
  // the view this panel already carries, when it has one.
  const [viewName, setViewName] = useState(spec0?.savedView ?? "");
  const [saveNote, setSaveNote] = useState("");
  const draft: QuerySpec = {
    entity,
    text: "",
    field: "",
    createdDaysAgo: createdDays === "" ? null : Number(createdDays),
    view,
    group: "",
    sqlView: spec0?.sqlView ?? "",
    related,
    savedView: spec0?.savedView ?? "",
    conditions: conditions.filter((c) => c.field),
  };
  const previewHits = queryHitsFor(data, draft, scopedCaller(callerContextOf(data), panel.ownerScope ?? ""));
  const previewCount = previewHits.length;
  const relOptions = relationshipsOf(data).filter((r) => r.from === entity || r.to === entity);
  const relChoice = relOptions.find((r) => (r.from === entity ? r.to : r.from) === related);
  const [collapsed, setCollapsed] = useState(false);
  const [full, setFull] = useState(false);
  useEffect(() => {
    onFullChange?.(full);
  }, [full, onFullChange]);
  useEffect(() => () => onFullChange?.(false), [onFullChange]);
  return (
    // Layered ABOVE the floating-panel layer (0.8.5): floating
    // overlays sit at z 400 + 2 per panel, so a z-50 dialog
    // rendered BEHIND them on the demo — its value field covered
    // until panels were moved or closed. Modal dialogs/sheets
    // sit at 1500 (Ask at 600), below the app menus (header
    // 2000 / menu backdrop 1990) and the tab context menu.
    <div className={`window-backdrop fixed inset-0 z-[1500] flex items-end justify-center sm:items-center ${full ? "sm:p-0" : "sm:p-4"}`} role="dialog" aria-modal="true" aria-label={`Query builder for panel ${panel.title}`}>
      <div className={`window-panel flex w-full flex-col overflow-hidden rounded-b-none sm:rounded-b-[0.875rem] ${full ? "h-full max-h-none max-w-none sm:rounded-none" : "h-[92dvh] max-w-6xl"}`}>
        <div className="window-titlebar ui-titlebar">
          <WindowDots title={`Query builder — ${panel.title}`} onClose={onClose} collapsed={collapsed} onToggleCollapse={() => setCollapsed((v) => !v)} full={full} onToggleFull={() => setFull((v) => !v)} />
          <span className="min-w-0 flex-1">
            <h2 className="ui-title truncate">Query builder — {panel.title}</h2>
            <span className="ui-subtitle">this panel shows the results of the query built here</span>
          </span>
          <button type="button" aria-label="Close query builder" onClick={onClose} className="ui-btn-icon">
            <X size={16} aria-hidden />
          </button>
        </div>
        {!collapsed && (
        <div className="min-h-0 flex-1 overflow-y-auto p-4 pb-safe sm:p-5">
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
            <div>
              <QueryBuilderFields
                data={data}
                entity={entity}
                onEntityChange={(k) => {
                  setEntity(k);
                  setRelated("");
                }}
                conditions={conditions}
                onConditionsChange={setConditions}
                createdDays={createdDays}
                onCreatedDaysChange={setCreatedDays}
                idPrefix="panel-query"
              />
              <div className="mt-4 border-t border-[var(--border)] pt-3">
                <label htmlFor="panel-query-related" className="mb-1 block ui-label">
                  Pull in through a relationship
                </label>
                <select
                  id="panel-query-related"
                  aria-label="Pull in a related entity through a relationship"
                  value={related}
                  onChange={(e) => setRelated(e.target.value)}
                  className="ui-input w-full"
                >
                  <option value="">No related entity — just this one</option>
                  {relOptions.map((r) => {
                    const other = r.from === entity ? r.to : r.from;
                    return (
                      <option key={`${r.from}-${r.to}-${r.via}`} value={other}>
                        {SERVICE_MODEL.find((s) => s.kind === other)?.label ?? other} (through {r.via})
                      </option>
                    );
                  })}
                </select>
                <p className="mt-1.5 text-xs leading-relaxed text-[var(--dim)]">
                  {relChoice
                    ? `Each matching record also pulls in its ${SERVICE_MODEL.find((s) => s.kind === related)?.label ?? related} — the two are joined through the ${relChoice.via} relationship${relChoice.description ? `: ${relChoice.description}` : ""}. The panel shows them together.`
                    : relOptions.length > 0
                      ? "A relationship joins this entity to another one, so the panel can show each record together with its related records — pick one here; there is nothing to configure anywhere else."
                      : "No relationships are declared for this entity, so there is nothing to pull in. Relationships are declared in the contract (and can be adjusted in Settings → Advanced → Relationships & filters)."}
                </p>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <span className="ui-label">Show results as</span>
                <div className="flex gap-1.5" role="group" aria-label="Panel result view">
                  <button type="button" aria-pressed={view === "list"} onClick={() => setView("list")} className="ui-chip">
                    List
                  </button>
                  <button type="button" aria-pressed={view === "chart"} onClick={() => setView("chart")} className="ui-chip">
                    Chart
                  </button>
                </div>
                <span className="ml-auto flex gap-2">
                  <button type="button" onClick={onClose} className="ui-btn-secondary">
                    Cancel
                  </button>
                  <button
                    type="button"
                    aria-label={`Save query for panel ${panel.title}`}
                    onClick={() => {
                      // Saving asks for a name (0.8.4): the query
                      // is persisted as a NAMED saved view (stored
                      // as the query, per the design) and bound to
                      // this panel under that name — an unnamed
                      // save, or a name another view already has,
                      // is called out here and nothing is saved.
                      const name = viewName.trim();
                      if (!name) {
                        setSaveNote("Give the query a name first — it is saved as a named view, and that name is how you open it again.");
                        return;
                      }
                      if (data.savedViews.some((v) => v.name.trim().toLowerCase() === name.toLowerCase() && v.name !== spec0?.savedView)) {
                        setSaveNote(`A saved view named “${name}” already exists — pick another name.`);
                        return;
                      }
                      const view = savedViewFromQuery({
                        name,
                        owner: callerContextOf(data).user,
                        entity,
                        related,
                        createdDaysAgo: draft.createdDaysAgo,
                        sqlView: draft.sqlView,
                        conditions: draft.conditions,
                      });
                      if (!view) {
                        setSaveNote("Give the query a name first — it is saved as a named view, and that name is how you open it again.");
                        return;
                      }
                      onSave({ ...draft, savedView: view.name }, view);
                    }}
                    className="ui-btn-primary"
                  >
                    Save query
                  </button>
                </span>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <label htmlFor="panel-query-view-name" className="ui-label">
                  View name
                </label>
                <input
                  id="panel-query-view-name"
                  aria-label="Name for the saved view"
                  value={viewName}
                  onChange={(e) => {
                    setViewName(e.target.value);
                    setSaveNote("");
                  }}
                  placeholder="e.g. Food clients"
                  className="min-w-40 flex-1 ui-input"
                />
                <span className="text-xs text-[var(--dim)]">Save query stores this query as a named view — it appears under Settings → saved views, and this panel keeps filtering by it.</span>
              </div>
              {saveNote && (
                <p role="alert" className="mt-2 text-sm text-red-600">
                  {saveNote}
                </p>
              )}
            </div>
            <div className="ui-section-card p-3.5" aria-label="Preview of matching records">
              <p className="font-display text-sm font-semibold" role="status">
                {previewCount} record{previewCount === 1 ? "" : "s"} match
              </p>
              <ul className="mt-2 divide-y divide-[var(--border)]">
                {previewHits.slice(0, 10).map((h) => (
                  <li key={`${h.kind}-${h.id}`} className="flex items-baseline gap-2 py-1.5 text-sm">
                    <span className="font-mono text-[11px] text-[var(--dim)]">#{h.id}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{h.title}</span>
                      {h.subtitle && <span className="block truncate font-mono text-[11px] text-[var(--dim)]">{h.subtitle}</span>}
                    </span>
                    {h.badge && <span className="font-mono text-[11px] text-[var(--accent)]">{h.badge}</span>}
                  </li>
                ))}
                {previewHits.length === 0 && <li className="py-2 text-sm text-[var(--dim)]">No records match yet — loosen a condition to see results here.</li>}
                {previewHits.length > 10 && <li className="py-1.5 text-xs text-[var(--dim)]">…and {previewHits.length - 10} more.</li>}
              </ul>
            </div>
          </div>
        </div>
        )}
      </div>
    </div>
  );
}

function QueryWindow({
  data,
  onClose,
  onOpen,
  onSavedViewsChange,
  onPromoteView,
  embedded = false,
  initialEntity,
  initialQuery,
  initialField,
}: {
  data: Data;
  onClose: () => void;
  onOpen: (kind: RecordKind, id: number) => void;
  /** Save the saved-views configuration (the views live in the
   * configuration data, not in panels). Absent = read-only list. */
  onSavedViewsChange?: (views: SavedView[]) => void;
  /** Promote a saved view to a permanent panel on the dashboard. */
  onPromoteView?: (view: SavedView) => void;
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
      ? entityController.lookupField(data, initialEntity ?? "master", initialField, initialQuery ?? "", callerContextOf(data))
      : entityController.lookup(data, initialEntity ?? "master", initialQuery ?? "", callerContextOf(data)),
  );
  const [summary, setSummary] = useState(
    initialQuery
      ? `${ENTITY_LABEL[initialEntity ?? "master"]} matching “${initialQuery}”${initialField ? ` on the ${initialField} field` : ""}`
      : `All ${ENTITY_LABEL[initialEntity ?? "master"].toLowerCase()}`,
  );

  // The ownership status line below reads the effective caller
  // (0.8.5) and follows the supervisor toggle live, like the
  // panel Scope line.
  useSupervisorChangeTick();
  // The caller context the host passes (logged-in user, role, and
  // the supervisor flag): query results for a non-supervisor caller
  // already come back ownership-filtered from the Lookup methods;
  // this window names the filter in force, and the saved-view
  // authoring below keys strictly off caller.supervisor.
  const caller = callerContextOf(data);
  const supervisor = canAuthorViews(caller);
  const ownField = ownershipFieldFor(entity, data.ownershipConfig);
  const [viewName, setViewName] = useState("");
  const [viewRelated, setViewRelated] = useState("");
  const [activeViewName, setActiveViewName] = useState("");
  const [viewNote, setViewNote] = useState("");
  // Query builder state: field conditions built by choosing (entity
  // → field → comparison → value), plus whether the Save view form
  // (up here by the query controls, not at the bottom) is open.
  const [conditions, setConditions] = useState<QueryCondition[]>([{ field: initialField ?? "", op: "contains", value: initialQuery ?? "" }]);
  const [saveOpen, setSaveOpen] = useState(false);
  const relatedOptions = relationshipsOf(data)
    .filter((r) => r.from === entity || r.to === entity)
    .map((r) => (r.from === entity ? r.to : r.from))
    .filter((v, i, a) => a.indexOf(v) === i);

  const openSavedView = (v: SavedView) => {
    const created = v.createdDaysAgo != null ? String(v.createdDaysAgo) : "";
    setEntity(v.entity);
    setField(v.field);
    setQueryText(v.text);
    setCreatedDays(created);
    setViewRelated(v.related);
    setActiveViewName(v.name);
    setConditions(v.conditions && v.conditions.length > 0 ? v.conditions.map((c) => ({ ...c })) : [{ field: v.field, op: "contains", value: v.text }]);
    run(v.entity, v.text, v.field, created, v.conditions ?? []);
  };

  const saveCurrentAsView = () => {
    const name = viewName.trim();
    if (!name) {
      setViewNote("Give the view a name first — that's the name it is saved and opened by.");
      return;
    }
    if (data.savedViews.some((v) => v.name.trim().toLowerCase() === name.toLowerCase())) {
      setViewNote(`A saved view named “${name}” already exists — pick another name.`);
      return;
    }
    const activeConditions = conditions.filter((c) => c.field);
    const view: SavedView = {
      id: `view-${Date.now().toString(36)}`,
      name,
      owner: caller.user,
      entity,
      related: viewRelated,
      field: field || activeConditions[0]?.field || "",
      text: queryText || activeConditions[0]?.value || "",
      createdDaysAgo: createdDays === "" ? null : Number(createdDays),
      sqlView: "",
      conditions: activeConditions.map((c) => ({ ...c })),
    };
    onSavedViewsChange?.([...data.savedViews, view]);
    setViewName("");
    setActiveViewName(name);
    setViewNote(`Saved “${name}” as a view in the configuration data — it opens as a view here whenever you need it, and you can promote it to a permanent panel from the list above.`);
  };

  const run = (ent: RecordKind, text: string, fld: string = field, created: string = createdDays, conds: QueryCondition[] = conditions) => {
    let hits = created !== "" ? entityController.lookupCreated(data, ent, Number(created), callerContextOf(data)) : fld ? entityController.lookupField(data, ent, fld, text, callerContextOf(data)) : entityController.lookup(data, ent, text, callerContextOf(data));
    if (created !== "" && text.trim()) {
      const t = text.trim().toLowerCase();
      hits = hits.filter((h) => `${h.title} ${h.subtitle}`.toLowerCase().includes(t));
    }
    // Query-builder conditions: every condition must match the
    // record's declared field values (AND semantics).
    const active = conds.filter((c) => c.field && (c.op === "empty" || c.op === "notempty" || c.value.trim() !== ""));
    if (active.length > 0) {
      const rowsById = new Map(panelModeRows(ent, data).map((r) => [r.id, r]));
      hits = hits.filter((h) => {
        const row = rowsById.get(h.id);
        return row != null && applyQueryConditions([row], active).length === 1;
      });
    }
    setResults(hits);
    setSummary(
      [
        active.length > 0
          ? `${ENTITY_LABEL[ent]} matching ${active.map((c) => `${fieldLabelFor(ent, c.field)} ${c.op} “${c.value}”`).join(" and ")}`
          : text.trim()
            ? `${ENTITY_LABEL[ent]} matching “${text.trim()}”${fld ? ` on the ${fld} field` : ""}`
            : `All ${ENTITY_LABEL[ent].toLowerCase()}`,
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
  const chartTitle = "mb-2 ui-label";
  const [qwCollapsed, setQwCollapsed] = useState(false);
  const [qwFull, setQwFull] = useState(false);

  return (
    <div
      className={embedded ? "flex h-full min-h-0 w-full flex-col" : `window-backdrop fixed inset-0 z-[1500] flex items-end justify-center sm:items-center ${qwFull ? "sm:p-0" : "sm:p-4"}`}
      role="dialog"
      aria-modal={embedded ? undefined : true}
      aria-label="Query window"
    >
      <div className={embedded ? "flex min-h-0 w-full flex-1 flex-col" : `window-panel flex w-full flex-col overflow-hidden rounded-b-none sm:rounded-b-[0.875rem] ${qwFull ? "h-full max-h-none max-w-none sm:rounded-none" : "h-[92dvh] max-w-6xl"}`}>
        {!embedded && (
          <div className="window-titlebar ui-titlebar">
            <WindowDots title="Query window" onClose={onClose} collapsed={qwCollapsed} onToggleCollapse={() => setQwCollapsed((v) => !v)} full={qwFull} onToggleFull={() => setQwFull((v) => !v)} />
            <span className="min-w-0 flex-1">
              <h2 className="ui-title truncate">Query</h2>
              <span className="ui-subtitle">search window</span>
            </span>
            <button type="button" aria-label="Close Query window" onClick={onClose} className="ui-btn-icon">
              <X size={16} aria-hidden />
            </button>
          </div>
        )}
        {!qwCollapsed && (
        <div className={embedded ? "flex min-h-0 w-full flex-1 flex-col p-4" : "flex min-h-0 flex-1 flex-col overflow-y-auto p-4 pb-safe sm:p-5"}>
        {embedded && (
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="font-display text-lg font-semibold">Query</h2>
              <p className="font-mono text-[11px] text-[var(--dim)]">runs through the controller layer · results open as records</p>
            </div>
            <button type="button" aria-label="Close Query window" onClick={onClose} className="ui-btn-icon">
              <X size={16} aria-hidden />
            </button>
          </div>
        )}

        <section aria-label="Query builder" className="ui-section-card p-3.5">
          <h3 className="font-display text-sm font-semibold">Query builder</h3>
          <p className="mt-0.5 mb-3 text-xs text-[var(--dim)]">Build the query by choosing — the entity, its fields, and its conditions are all listed here. Nothing to guess.</p>
          <QueryBuilderFields
            data={data}
            entity={entity}
            onEntityChange={(k) => {
              setEntity(k);
              setField("");
              setConditions([{ field: "", op: "contains", value: "" }]);
              run(k, queryText, "", createdDays, []);
            }}
            conditions={conditions}
            onConditionsChange={setConditions}
            createdDays={createdDays}
            onCreatedDaysChange={(v) => {
              setCreatedDays(v);
              run(entity, queryText, field, v);
            }}
            idPrefix="query"
          />
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <span>
              <label htmlFor="query-related" className="mb-1 block ui-label">
                Pull in through a relationship
              </label>
              <select
                id="query-related"
                aria-label="Pull in a related entity through a relationship"
                value={viewRelated}
                onChange={(e) => setViewRelated(e.target.value)}
                className="ui-input"
              >
                <option value="">No related entity — just this one</option>
                {relatedOptions.map((k) => (
                  <option key={k} value={k}>
                    {SERVICE_MODEL.find((sv) => sv.kind === k)?.label ?? k}
                  </option>
                ))}
              </select>
            </span>
            <p className="min-w-52 flex-1 text-xs leading-relaxed text-[var(--dim)]">
              {viewRelated
                ? `Each result also pulls in its ${SERVICE_MODEL.find((sv) => sv.kind === viewRelated)?.label ?? viewRelated} through the declared relationship — a view saved from this query keeps the pull-in, and so does a panel promoted from the view.`
                : "A relationship joins this entity to another one, so results can show each record together with its related records. Pick one here — this is where a relationship is configured for a query; there is nothing else to set up."}
            </p>
          </div>
          <form
            className="mt-3 flex flex-wrap items-center gap-2"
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
              {...FIELDS.saveLayout.panels.querySpec.text}
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              placeholder={`Or search ${ENTITY_LABEL[entity].toLowerCase()} by name, detail, or #key — blank returns all`}
              className="min-w-0 flex-1 ui-input"
            />
            <button type="submit" className="shrink-0 ui-btn-primary">
              Run query
            </button>
            {supervisor && onSavedViewsChange && (
              <button
                type="button"
                aria-expanded={saveOpen}
                aria-label="Save view — save the current query as a view"
                onClick={() => setSaveOpen((v) => !v)}
                className="shrink-0 ui-btn-secondary"
              >
                Save view
              </button>
            )}
          </form>
          {supervisor && onSavedViewsChange && saveOpen && (
            <form
              className="mt-3 flex flex-wrap items-end gap-2 border-t border-[var(--border)] pt-3"
              onSubmit={(e) => {
                e.preventDefault();
                saveCurrentAsView();
              }}
            >
              <span className="min-w-44 flex-1">
                <label htmlFor="saved-view-name" className="mb-1 block ui-label">
                  View name
                </label>
                <input
                  id="saved-view-name"
                  value={viewName}
                  onChange={(e) => setViewName(e.target.value)}
                  placeholder="e.g. Orders awaiting payment, with their items"
                  className="w-full ui-input"
                />
              </span>
              <span>
                <label htmlFor="saved-view-related" className="mb-1 block ui-label">
                  Pull in through a relationship
                </label>
                <select id="saved-view-related" value={viewRelated} onChange={(e) => setViewRelated(e.target.value)} className="ui-input">
                  <option value="">No related entity</option>
                  {relatedOptions.map((k) => (
                    <option key={k} value={k}>
                      {SERVICE_MODEL.find((sv) => sv.kind === k)?.label ?? k}
                    </option>
                  ))}
                </select>
              </span>
              <button type="submit" className="ui-btn-primary">
                Save view
              </button>
              {viewNote && (
                <p className="w-full text-xs" role="status">
                  {viewNote}
                </p>
              )}
            </form>
          )}
          {supervisor && viewNote && !saveOpen && (
            <p className="mt-2 text-xs" role="status">
              {viewNote}
            </p>
          )}
        </section>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <p className="ui-label" role="status">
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
            className="ml-auto ui-btn-secondary ui-btn-sm gap-1.5"
          >
            <Download size={13} aria-hidden /> Export results (CSV)
          </button>
          <span className="text-xs text-[var(--dim)]">Reports open in their own new window (a printable PDF in the real app, opened by a JavaScript call) — never redirected into a panel.</span>
        </div>

        <p className="mt-2 text-xs text-[var(--dim)]" role="status">
          {caller.supervisor ? (
            <>Supervisor view — no ownership filter applies to your queries: you see every {ENTITY_LABEL[entity].toLowerCase()} record, whichever function the query serves.</>
          ) : ownField ? (
            <>
              Ownership filter: these results default to your own data — only {ENTITY_LABEL[entity].toLowerCase()} whose {fieldLabelFor(entity, ownField)} is “{caller.user}” (you), plus records with no
              creator recorded. The field is configurable per entity in Settings → Relationships &amp; filters.
            </>
          ) : (
            <>No ownership filter is configured for {ENTITY_LABEL[entity].toLowerCase()}, so your results are unfiltered. A supervisor can set one per entity in Settings → Relationships &amp; filters.</>
          )}
        </p>

        <div className="mt-3 grid shrink-0 gap-3 md:grid-cols-3">
          <section aria-label="Chart of the query results" className="ui-section-card p-3">
            <h3 className={chartTitle}>Results chart · {ENTITY_LABEL[entity]}</h3>
            <MiniBars points={resultPoints} caption={`Chart of the ${ENTITY_LABEL[entity].toLowerCase()} results`} />
          </section>
          <section aria-label="Related chart: linked data" className="ui-section-card p-3">
            <h3 className={chartTitle}>Related · {relatedPieEntity === "linked" ? "linked records per master" : "master breakdown"}</h3>
            <MiniPie segments={relatedPie} caption="Pie chart of the related data" />
          </section>
          <section aria-label="Related chart: the other related entity" className="ui-section-card p-3">
            <h3 className={chartTitle}>Related · {relatedBarsEntity === "transactions" ? "transactions" : "activity by time"}</h3>
            <MiniBars points={relatedBarPoints(data, relatedBarsEntity)} caption={`Related ${relatedBarsEntity} chart`} />
          </section>
        </div>

        <div className="mt-3 min-h-0 flex-1 overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--surface)]">
          <div className="grid grid-cols-[3.25rem_1fr_auto] gap-2 border-b border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2 ui-label" aria-hidden>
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

        <section aria-label="Saved views" className="mt-4 border-t border-[var(--border)] pt-3">
          <h3 className="ui-label">Saved views — stored in the configuration</h3>
          <p className="mt-1 text-xs text-[var(--dim)]">
            A saved view is a named query kept in the configuration data — not a panel. Open one to run it here as a view; a supervisor can promote one to a permanent panel on the dashboard, and the
            mappings, filters, and views export and import between users in Settings → Relationships &amp; filters.
          </p>
          {activeViewName && (
            <p className="mt-2 text-xs font-medium" role="status">
              Showing the saved view “{activeViewName}”.
            </p>
          )}
          {data.savedViews.length === 0 ? (
            <p className="mt-2 text-sm text-[var(--dim)]">No saved views yet.{supervisor ? " Build a query above, then use Save view next to Run query." : ""}</p>
          ) : (
            <ul className="mt-2 space-y-1.5">
              {data.savedViews.map((v) => (
                <li key={v.id} className="ui-toolbar">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{v.name}</span>
                    <span className="block truncate font-mono text-[11px] text-[var(--dim)]">
                      {ENTITY_LABEL[v.entity]}
                      {v.related ? ` + ${SERVICE_MODEL.find((s) => s.kind === v.related)?.label ?? v.related} through a relationship` : ""}
                      {v.text.trim() ? ` · “${v.text.trim()}”` : ""}
                      {v.owner ? ` · saved by ${v.owner}` : ""}
                    </span>
                  </span>
                  <button type="button" onClick={() => openSavedView(v)} aria-label={`Open saved view ${v.name}`} className="ui-btn-secondary ui-btn-sm">
                    Open view
                  </button>
                  {supervisor && onPromoteView && (
                    <button type="button" onClick={() => onPromoteView(v)} aria-label={`Promote saved view ${v.name} to a permanent panel`} className="ui-btn-secondary ui-btn-sm">
                      Add as panel
                    </button>
                  )}
                  {supervisor && onSavedViewsChange && (
                    <button
                      type="button"
                      onClick={() => onSavedViewsChange(data.savedViews.filter((x) => x.id !== v.id))}
                      aria-label={`Delete saved view ${v.name}`}
                      className="ui-btn-secondary ui-btn-sm"
                    >
                      Delete
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {!supervisor && <p className="mt-2 text-xs text-[var(--dim)]">Saving and promoting views is a supervisor capability — the host app passes the supervisor flag with your role, and it isn&apos;t set for {caller.user} ({caller.role}).</p>}
        </section>
        </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- ask panel

/** The Ask options, as a readable table instead of a wall of text:
 * what you can say or type, and what Ask does with it. Rendered at
 * the top of the Ask panel (collapsible) and scrollable with the
 * conversation. Typing works exactly like the microphone — every
 * row can be typed or dictated. */
const ASK_OPTIONS: { say: string; does: string }[] = [
  { say: "“how many …” / “find …” / name a record", does: "Answers from the API data, through the controllers' Lookup" },
  { say: "“open …” / “open … in a window”", does: "Opens the record — in a panel, or its own window" },
  { say: "“add master record …” / “add transaction …” / “add linked … to …”", does: "Creates the record through the entity's Create action" },
  { say: "“rename … to …” / “set status of … to …” / “set amount of … to …”", does: "Modifies the record through its Edit action" },
  { say: "“delete transaction …”", does: "Deletes through the entity's Delete action" },
  { say: "“start new master form” → “set … to …” → “save”", does: "Fills a staged form by dictation or typing and posts it as one submit" },
  { say: "“walk me through the form”", does: "Names each field of the open form; you dictate each value — no typing" },
  { say: "“set the … panel to view / lookup / graph / search mode”", does: "Switches a panel's mode — View (the MVC view), Lookup (entity toggle), Graph, or Search (all fields)" },
  { say: "“go to next line” / “add this text …” (with a form open)", does: "Moves through the open panel form field by field by voice; adds dictated text to the current field" },
  { say: "“add a chart panel” / “close / reopen / maximize panel …”", does: "Adds and manages panels, by voice or typing" },
  { say: "“switch the layout to desktop / stacked / docked”", does: "Rearranges the panels on the right — the Data Tree stays docked on the left" },
  { say: "“cascade windows” / “tile windows”", does: "Arranges the windows on the desktop" },
  { say: "“open settings as a panel” / “apply the admin role template”", does: "Opens Settings as its own panel; loads a role's layout + samples" },
  { say: "“query transactions” / “export transactions”", does: "Opens the Query window on the table, or generates its export" },
  { say: "“search the web for …” / “look up … on the web”", does: "Standard task: searches the internet and answers with sources — online only; repeats within the hour come from the Ask cache" },
  { say: "Paste text or an image into the prompt", does: "Text lands in the prompt; an image (a screenshot) attaches, and Send reads it — your text is the question about it" },
  { say: "↑ / ↓ in the prompt", does: "Walks your prompt history, cached on this device along with pasted items and recent results" },
  { say: "“methods”", does: "Lists the full agentic method catalog from the contract" },
];

function AskOptionsTable() {
  return (
    <div className="overflow-hidden rounded-xl border border-[var(--border)]">
      <div className="max-h-64 overflow-y-auto">
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 bg-[var(--surface-alt)]">
            <tr>
              <th scope="col" className="px-2.5 py-1.5 font-display font-semibold">Say or type</th>
              <th scope="col" className="px-2.5 py-1.5 font-display font-semibold">Ask does</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {ASK_OPTIONS.map((o) => (
              <tr key={o.say}>
                <td className="px-2.5 py-1.5 font-medium">{o.say}</td>
                <td className="px-2.5 py-1.5 text-[var(--dim)]">{o.does}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Renders an Ask reply as formatted content: pipe tables become
 * HTML tables, "- " lines become bullet lists, and the rest stays
 * readable paragraphs — built as React nodes, never raw HTML. */
function renderRichText(text: string): ReactNode {
  const lines = text.split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let k = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (line.trim().startsWith("|") && line.includes("|", 1)) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i]!.trim().startsWith("|")) {
        const cells = lines[i]!.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
        if (!cells.every((c) => /^-+$/.test(c))) rows.push(cells);
        i++;
      }
      if (rows.length > 0) {
        const [head, ...body] = rows;
        blocks.push(
          <div key={k++} className="my-1 overflow-x-auto rounded-lg border border-[var(--border)]">
            <table className="w-full text-left text-xs">
              {head && (
                <thead className="bg-[var(--surface)]">
                  <tr>{head.map((c, ci) => (<th key={ci} scope="col" className="px-2 py-1 font-display font-semibold">{c}</th>))}</tr>
                </thead>
              )}
              <tbody className="divide-y divide-[var(--border)]">
                {body.map((r, ri) => (
                  <tr key={ri}>{r.map((c, ci) => (<td key={ci} className="px-2 py-1">{c}</td>))}</tr>
                ))}
              </tbody>
            </table>
          </div>,
        );
      }
      continue;
    }
    if (line.trim().startsWith("- ")) {
      const items: string[] = [];
      while (i < lines.length && lines[i]!.trim().startsWith("- ")) {
        items.push(lines[i]!.trim().slice(2));
        i++;
      }
      blocks.push(
        <ul key={k++} className="my-1 list-disc space-y-0.5 pl-5">
          {items.map((it, ii) => (<li key={ii}>{it}</li>))}
        </ul>,
      );
      continue;
    }
    if (line.trim() === "") {
      i++;
      continue;
    }
    blocks.push(<p key={k++} className="my-0.5">{line}</p>);
    i++;
  }
  return blocks.length > 0 ? <>{blocks}</> : text;
}



interface AskMessage {
  role: "user" | "assistant";
  text: string;
}

// --------------------------------------------------- shared Ask session
// ONE conversation + activity state for the whole dashboard, shared
// by the main Ask panel and the small Ask prompt inside the Data Tree
// dock — and the activity half is fed by the whole app, not just
// Ask: menu clicks, panels and windows opening and closing, layout
// switches, records opening. Both Ask surfaces render from this
// store, so they can never drift apart; the store also outlives the
// Ask panel, so closing the panel keeps the conversation, and the
// dock's feed mirrors what is open and active in the main panel
// because both read the same dashboard data and the same log.

interface AskActivityEntry {
  id: number;
  text: string;
}

const askSessionState: { messages: AskMessage[]; activity: AskActivityEntry[]; promptLog: AskPromptCandidate[] } = {
  messages: [],
  activity: [],
  promptLog: [],
};
let askActivitySeq = 0;
const askSessionListeners = new Set<() => void>();
function notifyAskSession() {
  askSessionListeners.forEach((l) => l());
}
function appendAskMessages(...msgs: AskMessage[]) {
  askSessionState.messages = [...askSessionState.messages, ...msgs];
  notifyAskSession();
}
/** Record something that happened anywhere in the app in the shared
 * activity feed (kept to the latest 24 entries). */
const askUndoHandlers = new Map<number, { label: string; run: () => void }>();
function pushActivity(text: string, undo?: { label: string; run: () => void }) {
  askActivitySeq += 1;
  if (undo) askUndoHandlers.set(askActivitySeq, undo);
  askSessionState.activity = [...askSessionState.activity.slice(-23), { id: askActivitySeq, text }];
  notifyAskSession();
}
/** Run the undo registered for an activity entry (the entry itself
 * stays in the feed; a new entry records the undo). */
function undoAskActivity(id: number) {
  const h = askUndoHandlers.get(id);
  if (!h) return;
  askUndoHandlers.delete(id);
  h.run();
  pushActivity(`Undid: ${h.label}`);
}
/** Log a prompt Ask could not answer from the specified queries
 * into the prompt log — the candidates a supervisor folds into
 * the library's query config (a declared query, or an Ask-only
 * query) so Ask answers them from then on. */
function logPromptCandidate(prompt: string, reason: string) {
  askSessionState.promptLog = appendPromptCandidate(askSessionState.promptLog, prompt, reason, new Date().toISOString());
  notifyAskSession();
}

// ------------------------------------------------------------
// The Ask client cache: prompt history, pasted items, and recent
// results, kept in the browser's local storage ON THIS DEVICE —
// they persist between opens, and a cached result is re-shown
// instead of refetched (a repeated web search within the hour is
// served from the cache and says so). Nothing here leaves the
// device, and the panel's cache section can clear it all.

export interface AskPastedItem {
  id: number;
  kind: "text" | "image";
  text?: string;
  /** Downscaled JPEG data URL for image items. */
  dataUrl?: string;
  at: string;
}

export interface AskCacheShape {
  history: string[];
  pasted: AskPastedItem[];
  results: { prompt: string; reply: string; at: string }[];
  web: { query: string; reply: string; at: string }[];
}

const ASK_CACHE_KEY = "rdt-ask-cache-v1";
const ASK_CACHE_LIMITS = { history: 50, pasted: 20, results: 20, web: 10 };
const askCacheListeners = new Set<() => void>();

function emptyAskCache(): AskCacheShape {
  return { history: [], pasted: [], results: [], web: [] };
}

function loadAskCache(): AskCacheShape {
  try {
    const raw = globalThis.localStorage?.getItem(ASK_CACHE_KEY);
    if (!raw) return emptyAskCache();
    const parsed = JSON.parse(raw) as Partial<AskCacheShape>;
    return {
      history: Array.isArray(parsed.history) ? parsed.history.filter((x) => typeof x === "string") : [],
      pasted: Array.isArray(parsed.pasted) ? parsed.pasted.filter((x) => x && (x.kind === "text" || x.kind === "image")) : [],
      results: Array.isArray(parsed.results) ? parsed.results.filter((x) => x && typeof x.prompt === "string" && typeof x.reply === "string") : [],
      web: Array.isArray(parsed.web) ? parsed.web.filter((x) => x && typeof x.query === "string" && typeof x.reply === "string") : [],
    };
  } catch {
    return emptyAskCache();
  }
}

let askCacheState: AskCacheShape = loadAskCache();

function saveAskCache() {
  try {
    globalThis.localStorage?.setItem(ASK_CACHE_KEY, JSON.stringify(askCacheState));
  } catch {
    // storage full or unavailable — the in-memory cache still works
  }
  for (const l of askCacheListeners) l();
}

function useAskCache(): AskCacheShape {
  const [, setTick] = useState(0);
  useEffect(() => {
    const listener = () => setTick((tick) => tick + 1);
    askCacheListeners.add(listener);
    return () => {
      askCacheListeners.delete(listener);
    };
  }, []);
  return askCacheState;
}

function cacheAskPrompt(prompt: string) {
  const text = prompt.trim();
  if (!text) return;
  askCacheState = { ...askCacheState, history: [text, ...askCacheState.history.filter((h) => h !== text)].slice(0, ASK_CACHE_LIMITS.history) };
  saveAskCache();
}

function cacheAskResult(prompt: string, reply: string) {
  askCacheState = {
    ...askCacheState,
    results: [{ prompt, reply, at: new Date().toISOString() }, ...askCacheState.results.filter((r) => r.prompt !== prompt)].slice(0, ASK_CACHE_LIMITS.results),
  };
  saveAskCache();
}

function cacheAskPasted(item: Omit<AskPastedItem, "id" | "at">) {
  const entry: AskPastedItem = { ...item, id: Date.now(), at: new Date().toISOString() };
  askCacheState = { ...askCacheState, pasted: [entry, ...askCacheState.pasted].slice(0, ASK_CACHE_LIMITS.pasted) };
  saveAskCache();
  return entry;
}

function cacheAskWeb(query: string, reply: string) {
  const norm = query.trim().toLowerCase();
  askCacheState = {
    ...askCacheState,
    web: [{ query: norm, reply, at: new Date().toISOString() }, ...askCacheState.web.filter((w) => w.query !== norm)].slice(0, ASK_CACHE_LIMITS.web),
  };
  saveAskCache();
}

/** A cached web-search reply for this topic, when it is under an
 * hour old — the "don't refetch" half of the cache. */
function cachedAskWeb(query: string): { reply: string; at: string } | null {
  const norm = query.trim().toLowerCase();
  const hit = askCacheState.web.find((w) => w.query === norm);
  if (!hit) return null;
  if (Date.now() - new Date(hit.at).getTime() > 60 * 60 * 1000) return null;
  return hit;
}

function clearAskCache() {
  askCacheState = emptyAskCache();
  saveAskCache();
}

/** Read a pasted image file into a downscaled JPEG data URL (max
 * 1024px on the long edge) plus its base64 payload — small enough
 * for the local cache and for the image-reading action. */
function readPastedImage(file: File): Promise<{ dataUrl: string; dataBase64: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const scale = Math.min(1, 1024 / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const cx = canvas.getContext("2d");
        if (!cx) throw new Error("no canvas");
        cx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
        URL.revokeObjectURL(url);
        resolve({ dataUrl, dataBase64: dataUrl.split(",")[1] ?? "", mimeType: "image/jpeg" });
      } catch (e) {
        URL.revokeObjectURL(url);
        reject(e instanceof Error ? e : new Error("image read failed"));
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("image read failed"));
    };
    img.src = url;
  });
}
function useAskSession(): { messages: AskMessage[]; activity: AskActivityEntry[]; promptLog: AskPromptCandidate[] } {
  const [, setTick] = useState(0);
  useEffect(() => {
    const listener = () => setTick((tick) => tick + 1);
    askSessionListeners.add(listener);
    return () => {
      askSessionListeners.delete(listener);
    };
  }, []);
  return askSessionState;
}

// Texts submitted from the dock prompt while the Ask panel is closed
// (or still mounting): the panel drains this queue through the same
// submit path as its own prompt, so a dock ask IS a panel ask, in
// the same conversation.
const pendingAskTexts: string[] = [];
function queueAskText(text: string) {
  pendingAskTexts.push(text);
  notifyAskSession();
}

const ASK_INTRO =
  "Ask me about this dashboard's data, or tell me to do anything you can do with the mouse — I work through the same MVC controller methods the UI uses, and typing works exactly like the microphone. Tap the microphone icon to dictate, and the speaker icon to hear my replies read aloud. The table at the top of this panel lists what you can ask for — say \u201chelp\u201d any time to see it again.";
askSessionState.messages = [{ role: "assistant", text: ASK_INTRO }];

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

// ------------------------------------------------- Ask in the Data Tree dock
// The small Ask prompt inside the Data Tree dock itself: a chat-style
// prompt (type or dictate) with the shared activity feed under it.
// It is the SAME Ask as the main panel — one conversation, one
// activity log, one store (see the shared Ask session above) — so
// asking here opens the panel and continues the same conversation
// there, and everything the panel does shows up in this feed, just
// as everything the rest of the app does (menu clicks, panels and
// windows opening and closing, layout switches) is recorded here by
// the app itself. The "Open now" line is read straight from the
// dashboard data, so the dock always mirrors what is open and
// active in the main panel.

function AskDockPrompt({ data, onAskSubmit }: { data: Data; onAskSubmit: (text: string) => void }) {
  const { activity } = useAskSession();
  const [text, setText] = useState("");
  const [listening, setListening] = useState(false);
  const [voiceNote, setVoiceNote] = useState("");
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  // Patient dictation (ASK_DICTATION): the session restarts itself
  // through pauses shorter than the silence tolerance, so a
  // mid-thought pause never cuts a command off; tapping the mic
  // again is still the stop control.
  const dictationWantedRef = useRef(false);
  const lastSpeechRef = useRef(0);
  const consumedRef = useRef(0);
  useEffect(() => () => recognitionRef.current?.abort(), []);

  const toggleDictation = () => {
    if (listening) {
      dictationWantedRef.current = false;
      recognitionRef.current?.stop();
      return;
    }
    const Ctor = speechRecognitionCtor();
    if (!Ctor) {
      setVoiceNote("Dictation isn't available in this browser — typing works.");
      return;
    }
    try {
      const rec = new Ctor();
      rec.lang = "en-US";
      rec.interimResults = true;
      rec.continuous = ASK_DICTATION.continuous;
      rec.onresult = (e) => {
        lastSpeechRef.current = Date.now();
        let finalText = "";
        for (let i = consumedRef.current; i < e.results.length; i++) {
          const r = e.results[i];
          if (r?.isFinal) {
            finalText += r[0].transcript;
            consumedRef.current = i + 1;
          }
        }
        if (finalText.trim()) setText((cur) => [cur.trim(), finalText.trim()].filter(Boolean).join(" "));
      };
      rec.onend = () => {
        if (dictationWantedRef.current && Date.now() - lastSpeechRef.current < ASK_DICTATION.silenceToleranceMs) {
          consumedRef.current = 0;
          try {
            rec.start();
            return;
          } catch {
            /* fall through to stopping */
          }
        }
        dictationWantedRef.current = false;
        setListening(false);
      };
      rec.onerror = (e) => {
        if (e.error === "no-speech") return; // onend decides, patiently
        dictationWantedRef.current = false;
        setListening(false);
        setVoiceNote("The microphone didn't start — typing works.");
      };
      recognitionRef.current = rec;
      dictationWantedRef.current = true;
      lastSpeechRef.current = Date.now();
      consumedRef.current = 0;
      setVoiceNote("");
      rec.start();
      setListening(true);
    } catch {
      dictationWantedRef.current = false;
      setVoiceNote("The microphone didn't start — typing works.");
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const value = text.trim();
    if (!value) return;
    if (listening) {
      dictationWantedRef.current = false;
      recognitionRef.current?.stop();
    }
    setText("");
    onAskSubmit(value);
  };

  const openPanels = data.panels.filter((pn) => pn.visible);
  const activePanel = data.panels.find((pn) => pn.id === data.activePanelId);
  const recent = activity.slice(-5).reverse();
  return (
    <div className="border-t border-[var(--border)] px-2.5 py-2.5" aria-label="Ask prompt and activity">
      <p className="mb-1.5 flex items-center gap-1.5 font-display text-[13px] font-semibold">
        <MessageCircle size={13} aria-hidden className="text-[var(--accent)]" /> Ask
        <span className="font-mono text-[10px] font-normal text-[var(--dim)]">the same Ask as the main panel</span>
      </p>
      <form onSubmit={submit} className="flex items-center gap-1.5">
        <label className="sr-only" htmlFor="dock-ask-input">Ask a question or give a command</label>
        <input
          id="dock-ask-input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Ask anything…"
          className="min-w-0 flex-1 ui-input"
        />
        <button
          type="button"
          aria-label={listening ? "Stop dictation" : "Dictate with the microphone"}
          aria-pressed={listening}
          title={listening ? "Stop dictation" : "Dictate with the microphone"}
          onClick={toggleDictation}
          className={`shrink-0 rounded-lg border p-2 ${listening ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]" : "border-[var(--border)] bg-[var(--surface)]"}`}
        >
          {listening ? <MicOff size={14} aria-hidden /> : <Mic size={14} aria-hidden />}
        </button>
        <button type="submit" aria-label="Send to Ask" title="Send — opens the Ask panel with the same conversation" className="shrink-0 rounded-lg bg-[var(--accent)] p-2 text-[var(--on-accent)]">
          <Send size={14} aria-hidden />
        </button>
      </form>
      {voiceNote && <p className="mt-1 text-xs text-[var(--dim)]">{voiceNote}</p>}
      <p className="mt-2 font-mono text-[10px] leading-relaxed text-[var(--dim)]">
        Open now: {openPanels.length > 0 ? openPanels.map((pn) => pn.title).join(" · ") : "no panels"} · Layout: {layoutModeOf(data.layoutMode)}
        {activePanel ? ` · Active: ${activePanel.title}` : ""}
      </p>
      {recent.length > 0 && (
        <ul aria-label="Recent activity" className="mt-1.5 space-y-1">
          {recent.map((entry) => (
            <li key={entry.id} className="flex gap-1.5 text-xs leading-snug text-[var(--dim)]">
              <span aria-hidden className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-[var(--accent)]" />
              <span className="min-w-0 flex-1">{entry.text}</span>
              {askUndoHandlers.has(entry.id) && (
                <button
                  type="button"
                  aria-label={`Undo: ${entry.text}`}
                  onClick={() => undoAskActivity(entry.id)}
                  className="shrink-0 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--text)]"
                >
                  Undo
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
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
  const { messages, promptLog } = useAskSession();
  const askCache = useAskCache();
  const [input, setInput] = useState("");
  // Paste support: an image pasted into the prompt (a screenshot
  // from the clipboard) attaches here until Send; pasted text lands
  // in the box natively and is also kept in the client cache.
  const [attachedImage, setAttachedImage] = useState<{ dataUrl: string; dataBase64: string; mimeType: string } | null>(null);
  const [pasteNote, setPasteNote] = useState("");
  const [showCache, setShowCache] = useState(false);
  const [showTasks, setShowTasks] = useState(false);
  const [historyIdx, setHistoryIdx] = useState(-1);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [maximized, setMaximized] = useState(false);
  // Panel properties for Ask itself: the options table can be
  // collapsed away, and the yellow window dot collapses the whole
  // panel to its header bar.
  const [showOptions, setShowOptions] = useState(true);
  const [askCollapsed, setAskCollapsed] = useState(false);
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
  // Patient dictation (ASK_DICTATION): continuous listening that
  // restarts itself through pauses shorter than the silence
  // tolerance, so a dictated command is not cut off when the
  // speaker pauses mid-thought. The mic button stays the stop
  // control — tapping it ends the session for real.
  const dictationWantedRef = useRef(false);
  const lastSpeechRef = useRef(0);
  const sessionFinalsRef = useRef("");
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
      dictationWantedRef.current = false;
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
    sessionFinalsRef.current = "";
    dictationWantedRef.current = true;
    lastSpeechRef.current = Date.now();
    rec.lang = navigator.language || "en-US";
    rec.interimResults = true;
    rec.continuous = ASK_DICTATION.continuous;
    rec.onresult = (e) => {
      lastSpeechRef.current = Date.now();
      let finals = "";
      let interim = "";
      for (let i = 0; i < e.results.length; i++) {
        const r = e.results[i];
        const t = r?.[0]?.transcript ?? "";
        if (r?.isFinal) finals += t;
        else interim += t;
      }
      sessionFinalsRef.current = finals;
      setInput(dictationBaseRef.current + finals + interim);
    };
    rec.onend = () => {
      // The browser ended the session (its own pause limit). If the
      // speaker only paused — silence shorter than the tolerance —
      // fold this session's words into the base and keep listening;
      // the command is cut off only after real silence, or when the
      // mic button stops it.
      if (dictationWantedRef.current && Date.now() - lastSpeechRef.current < ASK_DICTATION.silenceToleranceMs) {
        dictationBaseRef.current += sessionFinalsRef.current;
        sessionFinalsRef.current = "";
        try {
          rec.start();
          return;
        } catch {
          /* fall through to stopping */
        }
      }
      dictationWantedRef.current = false;
      setListening(false);
    };
    rec.onerror = (e) => {
      if (e.error === "no-speech") return; // onend decides, patiently
      dictationWantedRef.current = false;
      setListening(false);
      if (e.error === "not-allowed" || e.error === "service-not-allowed")
        setVoiceNote("The microphone was blocked — allow microphone access for this page, or type your question instead.");
      else if (e.error !== "aborted") setVoiceNote(`Voice input stopped (${e.error}) — typing still works.`);
    };
    try {
      rec.start();
      setListening(true);
    } catch {
      dictationWantedRef.current = false;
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

  // Ask confirmation gate (item 18, ASK_CONFIRMATION): a command
  // that would save or update data never runs on the spot. The
  // interpreter parks it here with a plain summary of what will
  // change and on which record, and it runs only after the user
  // confirms — by the Confirm button on the card, or by replying
  // "yes" / "confirm". Read-only commands never come through here.
  interface PendingAskUpdate {
    summary: string;
    run: () => Promise<string>;
  }
  const [pendingConfirm, setPendingConfirm] = useState<PendingAskUpdate | null>(null);
  const pendingConfirmRef = useRef<PendingAskUpdate | null>(null);
  const setPendingBoth = (p: PendingAskUpdate | null) => {
    pendingConfirmRef.current = p;
    setPendingConfirm(p);
  };

  // Voice walkthrough of an OPEN form: Ask steps through the form's
  // declared fields one by one — naming each field and its current
  // value (spoken aloud when the speaker is on) — and whatever the
  // user says next becomes that field's value, filled into the live
  // form through the open-form bridge. No typing anywhere: dictate
  // each answer, or say "skip", "save", or "stop". The form's own
  // save runs at the end, exactly as its Save button would.
  interface FormWalk {
    formId: string;
    title: string;
    fields: OpenFormFieldInfo[];
    index: number;
  }
  const [walk, setWalk] = useState<FormWalk | null>(null);
  const walkRef = useRef<FormWalk | null>(null);
  const setWalkBoth = (w: FormWalk | null) => {
    walkRef.current = w;
    setWalk(w);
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

    // Ask guardrail — the supervisor role from the library: Ask is
    // query-only unless the library's supervisor flag is set. An
    // update command (create / edit / delete a record, fill or
    // save a form, apply a role template) is refused here, before
    // any interpreter branch can run it; queries, lookups, counts,
    // and navigation are untouched. In supervisor mode the flag
    // makes this gate inert and every command works as before.
    const updateIntent = parseAskUpdateIntent(q);
    if (updateIntent && !supervisorModeEnabled()) {
      // Exception: a field change aimed at the form that is OPEN in
      // the layout only fills that form's own controls — nothing is
      // posted until the form's own Save runs — so it is not the
      // record mutation the guardrail refuses. It falls through to
      // the open-form branch below, which targets the open (clicked /
      // active) panel's form.
      const fc = parseFieldChange(q);
      const targetsOpenForm = !!currentOpenForm() && (!!fc || /^set (?:the )?.+? to .+$/i.test(q));
      if (!targetsOpenForm) return askQueryOnlyRefusal(updateIntent);
    }

    // ---- Confirmation gate (item 18): a parked save/update waits
    // for its answer. "Yes" / "confirm" runs exactly the parked
    // command; "no" / "cancel" drops it. Anything else is a new
    // command and the parked one stays parked.
    {
      const pending = pendingConfirmRef.current;
      if (pending) {
        const verdict = parseAskConfirmationReply(q);
        if (verdict === "confirm") {
          setPendingBoth(null);
          try {
            return await pending.run();
          } catch (e) {
            return `Couldn't do it: ${e instanceof Error ? e.message : "unknown error"}`;
          }
        }
        if (verdict === "cancel") {
          setPendingBoth(null);
          return ASK_CONFIRMATION.cancelled;
        }
      }
    }
    // Park a save/update behind the confirmation gate: the reply
    // states what will change, and the mutation runs only on
    // confirm. Every create / edit / delete / form-save branch
    // below returns through this helper.
    const deferUpdate = (summary: string, run: () => Promise<string>): string => {
      setPendingBoth({ summary, run });
      return ASK_CONFIRMATION.prompt(summary);
    };

    // ---- Spoken field navigation on the open form ----
    {
      const nav = parseFieldNavigation(q);
      const navNext = nav?.kind === "next";
      const addText = nav?.kind === "append" ? nav.text : null;
      if (addText && walkRef.current) {
        const of = currentOpenForm();
        const w = walkRef.current;
        if (of && of.id === w.formId) {
          const field = w.fields[w.index]!;
          const cur = of.getValues()[field.name] ?? "";
          of.setValue(field.name, [cur, addText].filter(Boolean).join(" "));
          return `Added that text to ${field.label} — it now reads “${of.getValues()[field.name] ?? ""}”. Dictate more, or say “go to next line”.`;
        }
      }
      if ((navNext || addText) && !walkRef.current) {
        const of = currentOpenForm();
        if (of) {
          const fields = of.getFields();
          if (fields.length > 0) {
            const first = fields[0]!;
            if (addText) {
              const cur = of.getValues()[first.name] ?? "";
              of.setValue(first.name, [cur, addText].filter(Boolean).join(" "));
              return `Added that text to ${first.label} in ${of.title}. Say “go to next line” to move on, or “walk me through the form” to go field by field.`;
            }
            const w: FormWalk = { formId: of.id, title: of.title, fields, index: 0 };
            setWalkBoth(w);
            of.setValue(first.name, of.getValues()[first.name] ?? "");
            return `On ${of.title}. First field: ${first.label}. Dictate its value, then say “go to next line” to move to the next field — or just keep dictating and I'll advance field by field.`;
          }
        }
      }
    }

    // ---- Voice walkthrough of the open form ----
    {
      const promptFor = (w: FormWalk, values: Record<string, string>): string => {
        const f = w.fields[w.index]!;
        const cur = values[f.name];
        return `Field ${w.index + 1} of ${w.fields.length}: ${f.label}${cur ? ` — currently “${cur}”` : ""}. Say the new value, or “skip”, “save”, or “stop”.`;
      };
      if (isWalkthroughStart(q)) {
        const of = currentOpenForm();
        if (!of) return "No form is open to walk through. Open a record's form (or a form screen) first, then say “walk me through the form” — I'll step through its fields one by one and you just dictate each value.";
        const fields = of.getFields();
        if (fields.length === 0) return `The open form (${of.title}) has no declared fields to walk through.`;
        const w: FormWalk = { formId: of.id, title: of.title, fields, index: 0 };
        setWalkBoth(w);
        return `Walking through ${of.title} by voice — no typing needed. I'll name each field; dictate the value and I'll fill it into the form. ${promptFor(w, of.getValues())}`;
      }
      const w = walkRef.current;
      if (w) {
        const of = currentOpenForm();
        if (!of || of.id !== w.formId) {
          setWalkBoth(null);
          return "The form closed, so the walkthrough ended. Nothing was saved from the walkthrough.";
        }
        if (isWalkthroughStop(q)) {
          setWalkBoth(null);
          return `Stopped the walkthrough of ${w.title}. The values already filled stay in the form — say “save the form” to post them, or close the form to throw them away.`;
        }
        if (isWalkthroughSave(q)) {
          setWalkBoth(null);
          return deferUpdate(`Save the form “${w.title}” with the values filled in during the walkthrough — the form's own save posts them.`, async () => {
            try {
              const msg = await of.save();
              return `Saved — ${msg}`;
            } catch (e) {
              return `Couldn't save the form: ${e instanceof Error ? e.message : "unknown error"} — the values are still in the form; fix them there or walk through again.`;
            }
          });
        }
        const field = w.fields[w.index]!;
        if (!isWalkthroughSkip(q)) {
          of.setValue(field.name, q);
        }
        const nextIndex = w.index + 1;
        if (nextIndex >= w.fields.length) {
          setWalkBoth(null);
          return `${isWalkthroughSkip(q) ? `Skipped ${field.label}.` : `Set ${field.label} = “${q}”.`} That was the last field of ${w.title}. Say “save the form” to post it through the form's own save, or keep editing here — “set <field> to <value>” still works.`;
        }
        const next: FormWalk = { ...w, index: nextIndex };
        setWalkBoth(next);
        return `${isWalkthroughSkip(q) ? `Skipped ${field.label}.` : `Set ${field.label} = “${q}” — filled into the form.`} ${promptFor(next, of.getValues())}`;
      }
    }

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
        if (/^save( the form| it| now| form)?[.!]?$/i.test(q)) {
          const d = draftRef.current;
          if (!d) return await saveDraft();
          const dform = SCREEN_FORMS.find((f) => f.screen === d.screen);
          const filled = (dform?.fields ?? [])
            .filter((f) => d.values[f.name])
            .map((f) => `${f.label}: ${d.values[f.name]}`)
            .join(" · ");
          return deferUpdate(
            `Save the new ${d.kind} form — it creates a new ${d.kind} record${filled ? ` with ${filled}` : ""}.`,
            () => saveDraft(),
          );
        }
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
        const applyToOpenForm = (idx: number, rawValue: string): string => {
          const f = ofields[idx]!;
          // A spoken date ("December 3") lands in the control in the
          // control's own format (ISO for a date input) — resolved
          // against the field and its current value; non-date values
          // pass through unchanged.
          const value = resolveFieldChangeValue(f, of.getValues()[f.name] ?? "", rawValue);
          of.setValue(f.name, value);
          const merged = { ...of.getValues(), [f.name]: value };
          const filled = ofields.filter((x) => (merged[x.name] ?? "") !== "").length;
          return `Set ${f.label} = “${value}” in the open form (${of.title}) — the control itself shows it now. ${filled} of ${ofields.length} fields filled; nothing is saved until you say “save the form”.`;
        };
        if (/^save( the)?( open)? form[.!]?$/i.test(q) || /^save it[.!]?$/i.test(q)) {
          return deferUpdate(`Save the open form “${of.title}” — its current values are posted through the form's own save.`, async () => {
            try {
              const msg = await of.save();
              return `Saved the open form from Ask — ${msg}`;
            } catch (e) {
              return `Couldn't save the open form: ${e instanceof Error ? e.message : "unknown error"} — the form is still open with its values; fix the field and say “save the form” again.`;
            }
          });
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
        // A field change on the open panel — "change the date from
        // December 2 to December 3", "change it to December 3": the
        // target field is resolved against THIS form (the clicked /
        // active panel's form) by name, by the value it currently
        // holds, or as its date field, and the new value is written
        // through the form's own controls in the control's format.
        const fc = parseFieldChange(q);
        if (fc) {
          const idx = findFieldChangeTarget(ofields, of.getValues(), fc);
          if (idx !== -1) {
            const f = ofields[idx]!;
            const before = of.getValues()[f.name] ?? "";
            const value = resolveFieldChangeValue(f, before, fc.toValue);
            of.setValue(f.name, value);
            return `Done — changed ${f.label} from ${before ? `“${before}”` : "(empty)"} to “${value}” on the open panel (${of.title}). The form's control shows the new value now; nothing is saved until you say “save the form” or press Save in the form.`;
          }
          // A genuine change phrasing ("change …", "update …", or a
          // from→to change) that matches nothing on this form is
          // answered here. A plain "set …" naming no field of this
          // form falls through (it may be a record command below,
          // e.g. "set status of … to …").
          if (/^(change|update)\b/i.test(q) || fc.fromValue)
            return `I couldn't match that change to a field on the open form (${of.title}). Its fields are: ${ofields.map((f) => f.label).join(", ")} — name one of them, e.g. “change the ${ofields[0]?.label ?? "first field"} to …”.`;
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
      const newName = m[1].trim();
      return deferUpdate(`Create a new master record named “${newName}”.`, async () => {
        try {
          await addMaster.mutateAsync(newName);
          return `Done — added master record “${newName}” through the controller layer. It now appears in the master panel and the data tree.`;
        } catch (e) {
          return `Couldn't add that master record: ${e instanceof Error ? e.message : "unknown error"}`;
        }
      });
    }
    m = q.match(/^add\s+linked\s+(.+?)\s+to\s+(.+)$/i);
    const linkedLabel = m?.[1]?.trim();
    const linkedMasterName = m?.[2]?.trim();
    if (linkedLabel && linkedMasterName) {
      const master = data.masterRecords.find((x) => x.name.toLowerCase().includes(linkedMasterName.toLowerCase().replace(/^master:\s*/, "")));
      if (!master) return `I couldn't find a master record matching “${linkedMasterName}”. Master records are: ${data.masterRecords.map((x) => x.name).join(", ") || "none yet"}.`;
      return deferUpdate(`Add a linked record “${linkedLabel}” under the master record “${master.name}”.`, async () => {
        try {
          await addLinked.mutateAsync({ masterId: master.id, label: linkedLabel });
          return `Done — added linked record “${linkedLabel}” under ${master.name}.`;
        } catch (e) {
          return `Couldn't add that linked record: ${e instanceof Error ? e.message : "unknown error"}`;
        }
      });
    }
    m = q.match(/^add\s+(?:a\s+)?transaction[:\s]+(.+)$/i);
    if (m?.[1]) {
      const newLabel = m[1].trim();
      return deferUpdate(`Create a new transaction “${newLabel}”.`, async () => {
        try {
          await addTxn.mutateAsync(newLabel);
          return `Done — added transaction “${newLabel}” through the controller layer.`;
        } catch (e) {
          return `Couldn't add that transaction: ${e instanceof Error ? e.message : "unknown error"}`;
        }
      });
    }
    m = q.match(/^add\s+(?:an\s+)?activity(?:\s+entry)?[:\s]+(.+)$/i);
    if (m?.[1]) {
      const newText = m[1].trim();
      return deferUpdate(`Add an activity entry “${newText}”.`, async () => {
        try {
          await addAct.mutateAsync(newText);
          return `Done — added activity entry “${newText}” through the controller layer.`;
        } catch (e) {
          return `Couldn't add that activity entry: ${e instanceof Error ? e.message : "unknown error"}`;
        }
      });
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
    // Standard task — search the internet (Ask.WebSearch),
    // declared in the contract and gated on being online. A
    // repeat search within the hour is served from the client
    // cache instead of refetching, and says so.
    const webTopic = parseWebSearchRequest(q);
    if (webTopic) {
      if (!standardTaskEnabled(AGENT_METHODS, "web-search")) return askTaskUnavailable("web-search");
      if (typeof navigator !== "undefined" && !navigator.onLine) return ASK_WEB_SEARCH_OFFLINE;
      const cached = cachedAskWeb(webTopic);
      if (cached) {
        return `${cached.reply}\n\n(From the Ask cache on this device — searched ${new Date(cached.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}; ask again in an hour for fresh results.)`;
      }
      try {
        const res = await dashboardController.askWebSearch({ query: webTopic });
        if (res.status !== "live" || res.items.length === 0) {
          return res.message || `The web search found nothing for “${webTopic}”.`;
        }
        const lines = res.items.map((i) => `• ${i.title}${i.source ? ` — ${i.source}` : ""}${i.publishedLabel ? ` (${i.publishedLabel})` : ""}\n  ${i.url}`);
        const reply = `From the web, for “${webTopic}” (through the Ask.WebSearch standard task):\n${lines.join("\n")}`;
        cacheAskWeb(webTopic, reply);
        return reply;
      } catch (e) {
        return `The web search couldn't be completed: ${e instanceof Error ? e.message : "unknown error"}`;
      }
    }
    m = q.match(/^(?:find|search|lookup)\s+(.+)$/i);
    if (m?.[1]) {
      const text = m[1].trim();
      const kinds: RecordKind[] = ["master", "linked", "transaction", "activity"];
      const lines: string[] = [];
      for (const kind of kinds) {
        for (const h of entityController.lookup(data, kind, text, callerContextOf(data)).slice(0, 5)) {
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
      // Find the target first (read-only), then park the rename
      // behind the confirmation gate with the record named.
      const master = data.masterRecords.find((x) => x.name.toLowerCase().includes(key));
      if (master) {
        return deferUpdate(`Rename the master record “${master.name}” to “${renameTo}”.`, async () => {
          try {
            await updMaster.mutateAsync({ id: master.id, name: renameTo, meta: master.meta, detail: master.detail });
            return `Done — renamed ${master.name} to “${renameTo}” through the Edit method.`;
          } catch (e) {
            return `Couldn't rename it: ${e instanceof Error ? e.message : "unknown error"}`;
          }
        });
      }
      for (const x of data.masterRecords) {
        const linked = x.linked.find((l) => l.label.toLowerCase().includes(key));
        if (linked) {
          return deferUpdate(`Rename the linked record “${linked.label}” (under ${x.name}) to “${renameTo}”.`, async () => {
            try {
              await updLinked.mutateAsync({ id: linked.id, label: renameTo, detail: linked.detail });
              return `Done — renamed linked record ${linked.label} to “${renameTo}” (under ${x.name}) through the Edit method.`;
            } catch (e) {
              return `Couldn't rename it: ${e instanceof Error ? e.message : "unknown error"}`;
            }
          });
        }
      }
      const txn = data.transactions.find((t) => t.label.toLowerCase().includes(key));
      if (txn) {
        return deferUpdate(`Rename the transaction “${txn.label}” to “${renameTo}”.`, async () => {
          try {
            await updTxn.mutateAsync({ id: txn.id, label: renameTo, dateLabel: txn.dateLabel, amount: txn.amount, status: txn.status, detail: txn.detail });
            return `Done — renamed transaction “${txn.label}” to “${renameTo}” through the Edit method.`;
          } catch (e) {
            return `Couldn't rename it: ${e instanceof Error ? e.message : "unknown error"}`;
          }
        });
      }
      const act = data.activity.find((a) => a.text.toLowerCase().includes(key));
      if (act) {
        return deferUpdate(`Rename the activity entry “${act.text}” to “${renameTo}”.`, async () => {
          try {
            await updAct.mutateAsync({ id: act.id, text: renameTo, timeLabel: act.timeLabel, detail: act.detail });
            return `Done — renamed the activity entry to “${renameTo}” through the Edit method.`;
          } catch (e) {
            return `Couldn't rename it: ${e instanceof Error ? e.message : "unknown error"}`;
          }
        });
      }
      return `I couldn't find a record matching “${renameFrom}” to rename.`;
    }
    m = q.match(/^set\s+status\s+of\s+(.+?)\s+to\s+(.+)$/i);
    const statusTarget = m?.[1]?.trim();
    const statusValue = m?.[2]?.trim();
    if (statusTarget && statusValue) {
      const txn = data.transactions.find((t) => t.label.toLowerCase().includes(statusTarget.toLowerCase()));
      if (!txn) return `I couldn't find a transaction matching “${statusTarget}”.`;
      return deferUpdate(`Set the status of the transaction “${txn.label}” from “${txn.status}” to “${statusValue}”.`, async () => {
        try {
          await updTxn.mutateAsync({ id: txn.id, label: txn.label, dateLabel: txn.dateLabel, amount: txn.amount, status: statusValue, detail: txn.detail });
          return `Done — set the status of “${txn.label}” to “${statusValue}” through the Edit method.`;
        } catch (e) {
          return `Couldn't update it: ${e instanceof Error ? e.message : "unknown error"}`;
        }
      });
    }
    m = q.match(/^set\s+amount\s+of\s+(.+?)\s+to\s+(.+)$/i);
    const amountTarget = m?.[1]?.trim();
    const amountValue = m?.[2]?.trim();
    if (amountTarget && amountValue) {
      const txn = data.transactions.find((t) => t.label.toLowerCase().includes(amountTarget.toLowerCase()));
      if (!txn) return `I couldn't find a transaction matching “${amountTarget}”.`;
      return deferUpdate(`Set the amount of the transaction “${txn.label}” from ${txn.amount} to ${amountValue}.`, async () => {
        try {
          await updTxn.mutateAsync({ id: txn.id, label: txn.label, dateLabel: txn.dateLabel, amount: amountValue, status: txn.status, detail: txn.detail });
          return `Done — set the amount of “${txn.label}” to ${amountValue} through the Edit method.`;
        } catch (e) {
          return `Couldn't update it: ${e instanceof Error ? e.message : "unknown error"}`;
        }
      });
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
      const hits = entityController.lookup(data, kind, "", callerContextOf(data));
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
    // shows the result in the Query View panel (no extra panel).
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
      const hits = entityController.lookupCreated(data, kind, daysAgo, callerContextOf(data));
      const when = daysAgo === 0 ? "today" : daysAgo === 1 ? "yesterday" : `${daysAgo} days ago`;
      const ok = props.agent.showQueryInViewPanel({ kind, text: "", field: "", createdDaysAgo: daysAgo });
      const list = hits.slice(0, 8).map((h) => `• ${h.title}`).join("\n");
      return `Done — resolved against the contract: the ${kind} table, condition createdAt = ${when}, run through the API controller's Lookup (createdDaysAgo=${daysAgo}). ${hits.length} record${hits.length === 1 ? "" : "s"} matched${ok ? " — shown in the Query View panel on the desktop: its grouped chart and list toggle both ways there, and the Excel export is on the panel" : ""}:${list ? `\n${list}` : " none"}`;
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
    // Settings as its own separate panel, by voice like everything else.
    if (/^open settings (?:as (?:a|its own)(?: separate)? panel|panel)$/i.test(q) || /^settings panel$/i.test(q)) {
      props.agent.openSettingsPanel();
      return "Done — Settings is open as its own separate panel (a window on the desktop in Overlap; a workspace window in the other layouts). It stays open while you work; every change there saves with the layout.";
    }
    // Predefined role templates by voice: loads the role's layout and
    // creates its sample entities. The mapping prioritizes the role's
    // common tables/forms — it never restricts anything.
    m = q.match(/^(?:apply|load|use)(?: the)? (\w+) role template$/i) ?? q.match(/^role template (?:for (?:the )?)?(\w+)$/i);
    if (m?.[1]) {
      const roleName = m[1];
      const known = data.roleTemplates.some((r) => r.role.toLowerCase() === roleName.toLowerCase());
      if (!known) return `There is no predefined role template for “${roleName}”. The predefined roles are ${data.roleTemplates.map((r) => r.role).join(", ")} — say “apply the admin role template”.`;
      return deferUpdate(`Apply the ${roleName} role template — it loads the role's starting layout and creates its sample entities.`, async () => {
        const ok = props.agent.applyRoleTemplate(roleName);
        return ok
          ? `Done — applied the ${roleName} role template (Dashboard.ApplyRoleTemplate): its starting layout is loaded and its sample entities are created, so the role's common tables and forms can be tried right away. Every other table, form, and view stays available — the role mapping prioritizes, it never restricts.`
          : `There is no predefined role template for “${roleName}”. The predefined roles are ${data.roleTemplates.map((r) => r.role).join(", ")} — say “apply the admin role template”.`;
      });
    }
    // Layout mode by voice: switching redraws every window — panels,
    // the data tree panel, the Query panel — in the new arrangement.
    m =
      q.match(/^(?:switch|change|set)(?: the)? (?:layout|view)(?: mode)? to (desktop|stacked|docked|standard)$/i) ??
      q.match(/^(desktop|stacked|docked) (?:layout|mode|view)$/i);
    if (m?.[1]) {
      const mode = (m[1].toLowerCase() === "standard" ? "docked" : m[1].toLowerCase()) as LayoutMode;
      props.agent.setLayoutMode(mode);
      return `Done — the layout is now ${mode} (Dashboard.SaveLayout): every window in the main panel redraws in the new arrangement — the panels, the data tree on the left, and the Query window as a panel included — and the choice is stored for the next open.`;
    }
    if (/^cascade( the)? windows?$/i.test(q)) {
      props.agent.cascadeWindows();
      return "Done — arranged the windows on the desktop in a cascade; the arrangement is stored with the layout.";
    }
    if (/^tile( the)? windows?$/i.test(q)) {
      props.agent.tileWindows();
      return "Done — tiled the windows side by side (the arrangement is stored with the layout).";
    }
    // Add a panel by voice — the same dynamic add Settings offers;
    // the panel is stored with the settings and returns at load time.
    m = q.match(/^add (?:a )?(?:new )?(\w+) panel$/i);
    if (m?.[1]) {
      const word = m[1].toLowerCase();
      const type = (Object.keys(TYPE_LABEL) as PanelType[]).find((t) => t === word || TYPE_LABEL[t].toLowerCase().includes(word));
      if (!type) return `I don't know a panel type called “${m[1]}”. Panel types are: ${(Object.keys(TYPE_LABEL) as PanelType[]).join(", ")}.`;
      props.agent.addPanelOfType(type);
      return `Done — added a ${TYPE_LABEL[type]} panel (Dashboard.SaveLayout). It is its own separate panel, stored with the settings, and it will be here at load time when the app opens again.`;
    }
    // Panel modes by voice: "set the master panel to lookup mode".
    m = q.match(/^set (?:the )?(.+?) panel to (view|lookup|graph|search) mode$/i) ?? q.match(/^(.+?) panel (?:to|in) (view|lookup|graph|search) mode$/i);
    if (m?.[1] && m[2]) {
      const mode = m[2].toLowerCase() as Panel["mode"];
      const ok = props.agent.setPanelMode(m[1], mode);
      return ok
        ? `Done — that panel is in ${mode} mode now (Dashboard.SaveLayout). ${mode === "view" ? "View mode loads the MVC view from the controller action — only what the view provides, no relationship views." : mode === "lookup" ? "Lookup mode is the dynamic search screen for the entity, loaded from its declared fields — and related entity panels open directly from it." : "Graph mode shows statistics over the entity's fields — a pie chart or bars, grouped by the field you pick — and related entity panels open directly from it."}`
        : `I couldn't find a panel with “${m[1].trim()}” in its title. Panels are: ${data.panels.map((pn) => pn.title).join(", ")}.`;
    }
    if (/^open query in (?:a )?window$/i.test(q)) {
      props.agent.openQueryInWorkspace();
      return "Done — opened the Query view as a panel (Dashboard.OpenScreen). Run a query there; a record you open from the results gets a separate window of its own, exactly like a click in the data tree — as its own panel on the desktop.";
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
      const targetTitle =
        kind === "master"
          ? (target as { name: string }).name
          : kind === "activity"
            ? (target as { text: string }).text
            : (target as { label: string }).label;
      return deferUpdate(`Delete the ${kind} record “${targetTitle}”. This cannot be undone from Ask.`, async () => {
        try {
          await removeRecord.mutateAsync({ kind, id: target.id });
          return `Done — deleted that ${kind} record through the controller layer.`;
        } catch (e) {
          return `Couldn't delete it: ${e instanceof Error ? e.message : "unknown error"}`;
        }
      });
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
    // Ask-only queries: declared in the library's query config —
    // Ask answers them through the declared Lookup (the createdAt
    // condition), but they are not in the master data list and
    // get no panel, for users who cannot or do not want one.
    const askOnly = matchAskOnlyQuery(q);
    if (askOnly) {
      const hits = entityController.lookupCreated(data, askOnly.kind, askOnly.createdDaysAgo, callerContextOf(data));
      const when = askOnly.createdDaysAgo === 0 ? "today" : askOnly.createdDaysAgo === 1 ? "yesterday" : `in the last ${askOnly.createdDaysAgo} days`;
      const list = hits.slice(0, 8).map((h) => `• ${h.title}`).join("\n");
      return `${askOnly.label} — an Ask-only query from the library's query config (not in the master data list, and no panel — Ask answers it through the declared Lookup, createdAt ${when}): ${hits.length} record${hits.length === 1 ? "" : "s"} matched.${list ? `\n${list}` : ""}`;
    }
    return answerQuestion(raw, data);
  }

  // One submit path for every Ask surface: the panel's own prompt
  // and the Data Tree dock prompt (whose texts arrive through the
  // queue) run through here, into the one shared conversation, with
  // each step mirrored into the shared activity feed.
  const runAndRecord = async (text: string) => {
    pushActivity(`Asked: “${text}”`);
    appendAskMessages({ role: "user", text });
    cacheAskPrompt(text);
    const reply = await runCommand(text);
    appendAskMessages({ role: "assistant", text: reply });
    cacheAskResult(text, reply);
    pushActivity(reply.split("\n")[0]!.slice(0, 140));
    // Prompt log: a question the specified queries could not
    // answer — or one naming something outside the declared
    // contract — is a candidate for the query config.
    if (reply.startsWith("I couldn't find that in the dashboard's data") || reply.includes("isn't in the declared contract")) {
      logPromptCandidate(text, reply.includes("isn't in the declared contract") ? "outside the declared contract" : "no answer in the specified queries");
      pushActivity("Logged a prompt for the query config");
    }
    if (autoSpeakRef.current) speakAnswer(reply);
  };
  // The confirmation card's buttons resolve the parked update
  // through the same bookkeeping a typed reply gets: the outcome
  // lands in the conversation, the result cache, and the activity
  // feed.
  const resolvePendingConfirm = async (go: boolean) => {
    const pending = pendingConfirmRef.current;
    if (!pending) return;
    setPendingBoth(null);
    if (!go) {
      appendAskMessages({ role: "assistant", text: ASK_CONFIRMATION.cancelled });
      return;
    }
    let reply: string;
    try {
      reply = await pending.run();
    } catch (e) {
      reply = `Couldn't do it: ${e instanceof Error ? e.message : "unknown error"}`;
    }
    appendAskMessages({ role: "assistant", text: reply });
    pushActivity(reply.split("\n")[0]!.slice(0, 140));
    if (autoSpeakRef.current) speakAnswer(reply);
  };

  const runRef = useRef(runAndRecord);
  runRef.current = runAndRecord;

  // Drain asks queued from the dock prompt — on mount, and whenever
  // a new one lands while the panel is open.
  const drainingRef = useRef(false);
  useEffect(() => {
    const drain = async () => {
      if (drainingRef.current) return;
      const texts = pendingAskTexts.splice(0, pendingAskTexts.length);
      if (texts.length === 0) return;
      drainingRef.current = true;
      try {
        for (const queued of texts) await runRef.current(queued);
      } finally {
        drainingRef.current = false;
        if (pendingAskTexts.length > 0) void drain();
      }
    };
    void drain();
    const listener = () => void drain();
    askSessionListeners.add(listener);
    return () => {
      askSessionListeners.delete(listener);
    };
  }, []);

  // Send with an image attached: the pasted-image standard task
  // (Ask.ReadPastedImage) — the typed text is the question about
  // the image; with no text, Ask describes it and extracts its
  // text. The exchange is cached like every other result.
  const runImageTurn = async (question: string, image: { dataUrl: string; dataBase64: string; mimeType: string }) => {
    const shown = question || "What does this image show?";
    pushActivity("Asked about a pasted image");
    appendAskMessages({ role: "user", text: `${shown} [image attached]` });
    cacheAskPrompt(shown);
    let reply: string;
    if (!standardTaskEnabled(AGENT_METHODS, "image-paste")) {
      reply = askTaskUnavailable("image-paste");
    } else {
      try {
        const res = await dashboardController.askAboutImage({ dataBase64: image.dataBase64, mimeType: image.mimeType, question });
        reply = res.answer;
      } catch (e) {
        reply = `I couldn't read that image: ${e instanceof Error ? e.message : "unknown error"}`;
      }
    }
    appendAskMessages({ role: "assistant", text: reply });
    cacheAskResult(shown, reply);
    if (autoSpeakRef.current) speakAnswer(reply);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    const image = attachedImage;
    if (!text && !image) return;
    if (listening) {
      dictationWantedRef.current = false;
      recognitionRef.current?.stop();
    }
    setInput("");
    setHistoryIdx(-1);
    if (image) {
      setAttachedImage(null);
      setPasteNote("");
      await runImageTurn(text, image);
    } else {
      await runAndRecord(text);
    }
    // Item 16: once a command has run, the box is empty and ready
    // for the next one — the command lives on in the prompt history
    // and the conversation, not sitting in the input. Dictation can
    // rewrite the box while a command runs, so clear again here.
    setInput("");
    dictationBaseRef.current = "";
    sessionFinalsRef.current = "";
  };

  // Paste into the prompt: text lands in the box (native) and is
  // remembered in the client cache; an image (a screenshot from
  // the clipboard) attaches to the prompt instead.
  const onPromptPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const imageItem = Array.from(e.clipboardData.items).find((i) => i.type.startsWith("image/"));
    const file = imageItem?.getAsFile();
    if (file) {
      e.preventDefault();
      void (async () => {
        try {
          const read = await readPastedImage(file);
          setAttachedImage(read);
          cacheAskPasted({ kind: "image", dataUrl: read.dataUrl });
          setPasteNote("Image pasted — type a question about it (or none) and Send; Ask will read it.");
        } catch {
          setPasteNote("That image couldn't be read — try pasting it again.");
        }
      })();
      return;
    }
    const text = e.clipboardData.getData("text");
    if (text.trim().length >= 2) {
      cacheAskPasted({ kind: "text", text: text.slice(0, 2000) });
      setPasteNote("Text pasted — it's in the prompt, and a copy is kept in the Ask cache on this device.");
    }
  };

  // Up / Down arrows walk the cached prompt history.
  const onPromptKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    const history = askCacheState.history;
    if (history.length === 0) return;
    e.preventDefault();
    const next = e.key === "ArrowUp" ? Math.min(historyIdx + 1, history.length - 1) : Math.max(historyIdx - 1, -1);
    setHistoryIdx(next);
    setInput(next === -1 ? "" : (history[next] ?? ""));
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

  const style: React.CSSProperties = askCollapsed
    ? { right: "1rem", bottom: "max(1rem, env(safe-area-inset-bottom))", width: `min(${size.w}px, calc(100vw - 2rem))`, height: "auto" }
    : maximized
      ? { inset: "0.75rem" }
    : pos
      ? { left: pos.x, top: pos.y, width: size.w, height: size.h }
      : { right: "1rem", bottom: "max(1rem, env(safe-area-inset-bottom))", width: `min(${size.w}px, calc(100vw - 2rem))`, height: `min(${size.h}px, calc(100dvh - 6rem))` };

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="Ask panel"
      className="window-panel fixed z-[600] flex flex-col overflow-hidden"
      style={style}
    >
      <div
        className="window-titlebar ui-titlebar cursor-grab select-none"
        onPointerDown={startDrag}
      >
        <span className="flex shrink-0 items-center" onPointerDown={(e) => e.stopPropagation()}>
          <WindowDots title="Ask panel" onClose={props.onClose} collapsed={askCollapsed} onToggleCollapse={() => setAskCollapsed((v) => !v)} full={maximized} onToggleFull={() => setMaximized((v) => !v)} />
        </span>
        <MessageCircle size={16} aria-hidden className="shrink-0 text-[var(--accent)]" />
        <span className="min-w-0 flex-1">
          <span className="ui-title-sm block">Ask</span>
          <span className="ui-subtitle">answers from the API data · drag to move</span>
        </span>
        <button
          type="button"
          aria-label={autoSpeak ? "Turn off spoken replies" : "Speak replies aloud"}
          aria-pressed={autoSpeak}
          title={autoSpeak ? "Spoken replies on — tap to turn off" : "Voice out: read each reply aloud as it arrives"}
          onClick={toggleAutoSpeak}
          onPointerDown={(e) => e.stopPropagation()}
          className={autoSpeak ? "ui-btn-icon shrink-0 border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]" : "ui-btn-icon shrink-0"}
        >
          {autoSpeak ? <Volume2 size={15} aria-hidden /> : <VolumeX size={15} aria-hidden />}
        </button>
        <button
          type="button"
          aria-label={maximized ? "Restore Ask panel size" : "Maximize Ask panel"}
          title={maximized ? "Restore size" : "Maximize"}
          onClick={() => setMaximized((v) => !v)}
          onPointerDown={(e) => e.stopPropagation()}
          className="shrink-0 ui-btn-icon"
        >
          {maximized ? <Minimize size={15} aria-hidden /> : <Expand size={15} aria-hidden />}
        </button>
        <button
          type="button"
          aria-label="Close Ask panel"
          title="Close"
          onClick={props.onClose}
          onPointerDown={(e) => e.stopPropagation()}
          className="ui-btn-icon shrink-0"
        >
          <X size={15} aria-hidden />
        </button>
      </div>

      {!askCollapsed && (<>
      {openForm && (
        <div role="status" className="border-b border-[var(--border)] bg-[var(--surface-alt)] px-3 py-1.5 text-xs">
          Form open: <span className="font-medium">{openForm.title}</span> — Ask works alongside it: dictate or type “set … to …” here, then “save the form” and Ask saves its controls. Or say “walk me through the form” and dictate each field as I name it — no typing at all.
        </div>
      )}

      {walk && (
        <div role="status" className="border-b border-[var(--accent)] bg-[var(--surface-alt)] px-3 py-1.5 text-xs">
          Walkthrough: <span className="font-medium">{walk.title}</span> — field {Math.min(walk.index + 1, walk.fields.length)} of {walk.fields.length}:{" "}
          <span className="font-medium">{walk.fields[walk.index]?.label}</span>. Dictate the value, or say “skip”, “save”, or “stop”.
        </div>
      )}

      <div ref={scrollRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3">
        <div>
          <button
            type="button"
            aria-expanded={showOptions}
            onClick={() => setShowOptions((v) => !v)}
            className="mb-1.5 ui-btn-secondary ui-btn-sm gap-1.5"
          >
            {showOptions ? <ChevronDown size={13} aria-hidden /> : <ChevronRight size={13} aria-hidden />} What you can ask — options table
          </button>
          {showOptions && <AskOptionsTable />}
        </div>
        <div>
          <button
            type="button"
            aria-expanded={showCache}
            onClick={() => setShowCache((v) => !v)}
            className="ui-btn-secondary ui-btn-sm mb-1.5 gap-1.5"
          >
            {showCache ? <ChevronDown size={13} aria-hidden /> : <ChevronRight size={13} aria-hidden />} On this device — Ask cache (history {askCache.history.length} · pasted {askCache.pasted.length} · results {askCache.results.length})
          </button>
          {showCache && (
            <div className="ui-section-card space-y-3 p-3 text-xs">
              <p className="text-[var(--dim)]">
                Prompt history, pasted items, and recent results are cached in this browser, on this device only — they persist between opens, and a repeated web search within the hour is
                served from the cache instead of refetching. Standard tasks: {ASK_STANDARD_TASKS.map((t) => t.label).join(" · ")}.
              </p>
              {askCache.history.length > 0 && (
                <div>
                  <p className="ui-label mb-1">Prompt history — tap to reuse (or use ↑ / ↓ in the prompt)</p>
                  <div className="flex flex-wrap gap-1.5">
                    {askCache.history.slice(0, 8).map((h) => (
                      <button key={h} type="button" onClick={() => setInput(h)} className="ui-chip" aria-label={`Reuse prompt: ${h}`}>
                        {h.length > 42 ? `${h.slice(0, 42)}…` : h}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {askCache.pasted.length > 0 && (
                <div>
                  <p className="ui-label mb-1">Pasted items — tap an image to attach it again, text to put it in the prompt</p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {askCache.pasted.slice(0, 8).map((p) =>
                      p.kind === "image" && p.dataUrl ? (
                        <button
                          key={p.id}
                          type="button"
                          aria-label="Attach pasted image again"
                          onClick={() => {
                            const b64 = p.dataUrl!.split(",")[1] ?? "";
                            setAttachedImage({ dataUrl: p.dataUrl!, dataBase64: b64, mimeType: "image/jpeg" });
                          }}
                          className="shrink-0"
                        >
                          <img src={p.dataUrl} alt="Pasted item" className="h-10 w-10 rounded-lg border border-[var(--border)] object-cover" />
                        </button>
                      ) : (
                        <button key={p.id} type="button" onClick={() => setInput(p.text ?? "")} className="ui-chip" aria-label={`Reuse pasted text: ${(p.text ?? "").slice(0, 40)}`}>
                          {(p.text ?? "").length > 42 ? `${(p.text ?? "").slice(0, 42)}…` : (p.text ?? "")}
                        </button>
                      ),
                    )}
                  </div>
                </div>
              )}
              {askCache.results.length > 0 && (
                <div>
                  <p className="ui-label mb-1">Recent results — tap to see the answer again, no refetch</p>
                  <ul className="space-y-1">
                    {askCache.results.slice(0, 5).map((r) => (
                      <li key={`${r.prompt}-${r.at}`}>
                        <button
                          type="button"
                          className="w-full truncate text-left font-medium hover:underline"
                          aria-label={`Show cached result for: ${r.prompt}`}
                          onClick={() => appendAskMessages({ role: "user", text: r.prompt }, { role: "assistant", text: `${r.reply}\n\n(From the Ask cache on this device — ${new Date(r.at).toLocaleString()}.)` })}
                        >
                          {r.prompt}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {askCache.history.length === 0 && askCache.pasted.length === 0 && askCache.results.length === 0 && <p className="text-[var(--dim)]">Nothing cached yet — ask something, or paste text or an image into the prompt.</p>}
              <button
                type="button"
                onClick={() => {
                  clearAskCache();
                  setPasteNote("");
                }}
                className="ui-btn-secondary ui-btn-sm"
              >
                Clear the Ask cache
              </button>
            </div>
          )}
        </div>
        <div>
          <button
            type="button"
            aria-expanded={showTasks}
            onClick={() => setShowTasks((v) => !v)}
            className="ui-btn-secondary ui-btn-sm mb-1.5 gap-1.5"
          >
            {showTasks ? <ChevronDown size={13} aria-hidden /> : <ChevronRight size={13} aria-hidden />} Standard tasks &amp; prompt rules
          </button>
          {showTasks && (
            <div className="ui-section-card space-y-3 p-3 text-xs">
              <div>
                <p className="ui-label mb-1">Standard tasks — shipped with the library, declared in the contract</p>
                <ul className="space-y-1.5">
                  {ASK_STANDARD_TASKS.map((t) => (
                    <li key={t.id}>
                      <span className="font-medium">{t.label}</span> <span className="font-mono text-[11px] text-[var(--dim)]">{t.method}</span>{" "}
                      <span className="text-[var(--dim)]">
                        — {standardTaskEnabled(AGENT_METHODS, t.id) ? "available in this copy" : "not declared in this copy"}
                        {t.gate === "online" ? "; online only" : t.gate === "supervisor-for-updates" ? "; updates carry the supervisor gate" : ""}. {t.description}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="ui-label mb-1">Prompt rules — every prompt Ask builds follows these</p>
                <ul className="list-disc space-y-1 pl-4 text-[var(--dim)]">
                  {ASK_PROMPT_RULES.map((r) => (
                    <li key={r.id}>{r.rule}</li>
                  ))}
                </ul>
                <p className="mt-2 text-[var(--dim)]">
                  Configuration in force: at most {data.askPromptConfig.rules.maxItems} items per distilled answer; source text{" "}
                  {data.askPromptConfig.include.sourceText ? "included" : "not included"}; verbatim URLs {data.askPromptConfig.rules.requireVerbatimUrls ? "required" : "not required"}.
                  Change it in Settings → Ask — standard tasks &amp; prompt configuration.
                </p>
              </div>
            </div>
          )}
        </div>
        {messages.map((msg, i) =>
          msg.role === "user" ? (
            <div key={i} className="flex justify-end">
              <p className="max-w-[85%] rounded-2xl rounded-br-md bg-[var(--accent)] px-3 py-2 text-sm whitespace-pre-wrap text-[var(--on-accent)]">{msg.text}</p>
            </div>
          ) : (
            <div key={i} className="max-w-[92%]">
              <div className="rounded-2xl rounded-bl-md bg-[var(--surface-alt)] px-3 py-2 text-sm leading-relaxed">{renderRichText(msg.text)}</div>
              <div className="mt-1 flex gap-1" role="group" aria-label="Answer tools">
                <button type="button" aria-label="Copy answer" onClick={() => copyAnswer(i, msg.text)} className="ui-btn-secondary ui-btn-sm">
                  <Copy size={12} aria-hidden /> {copiedIdx === i ? "Copied" : "Copy"}
                </button>
                <button
                  type="button"
                  aria-label="Export answer"
                  onClick={() => downloadFile("ask-answer.txt", msg.text, "text/plain")}
                  className="ui-btn-secondary ui-btn-sm"
                >
                  <Download size={12} aria-hidden /> Export
                </button>
                <button type="button" aria-label="Speak answer" onClick={() => speakAnswer(msg.text)} className="ui-btn-secondary ui-btn-sm">
                  <Volume2 size={12} aria-hidden /> Speak
                </button>
              </div>
            </div>
          ),
        )}
      </div>

      {promptLog.length > 0 && (
        <details className="border-t border-[var(--border)] px-3 py-2">
          <summary className="cursor-pointer text-xs font-medium text-[var(--dim)]">Prompt log for the query config ({promptLog.length})</summary>
          <p className="mt-1.5 text-xs leading-relaxed text-[var(--dim)]">
            Prompts Ask couldn't answer from the specified queries. A supervisor folds these into the library's query config — as a declared query or an
            Ask-only query — and Ask answers them from then on.
          </p>
          <ul className="mt-1.5 space-y-1">
            {promptLog.map((e, i) => (
              <li key={i} className="text-xs">
                <span className="font-medium">“{e.prompt}”</span> <span className="text-[var(--dim)]">— {e.reason}</span>
              </li>
            ))}
          </ul>
        </details>
      )}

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
                  appendAskMessages({ role: "user", text: "save" }, { role: "assistant", text: reply });
                  pushActivity("Saved the form draft from the Ask panel.");
                }}
                className="ui-btn-primary ui-btn-sm"
              >
                Save
              </button>
              <button
                type="button"
                aria-label="Discard form"
                onClick={() => {
                  setDraftBoth(null);
                  appendAskMessages({ role: "assistant", text: "Discarded the form draft — nothing was submitted." });
                  pushActivity("Discarded the form draft in the Ask panel.");
                }}
                className="ui-btn-secondary ui-btn-sm"
              >
                Discard
              </button>
            </div>
          </div>
          <div className="space-y-2">
            {draftForm.fields.map((f, i) => (
              <label key={f.name} className="block">
                <span className="mb-0.5 block ui-label">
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
                  className={i === draft.cursor ? "ui-input w-full border-[var(--accent)] ring-1 ring-[var(--accent)]" : "ui-input w-full"}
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

      {attachedImage && (
        <div className="flex items-center gap-2 border-t border-[var(--border)] px-3 pt-2.5">
          <img src={attachedImage.dataUrl} alt="Pasted attachment" className="h-12 w-12 shrink-0 rounded-lg border border-[var(--border)] object-cover" />
          <p className="min-w-0 flex-1 text-xs text-[var(--dim)]">Image attached — Send reads it: your typed text is the question, or leave it blank to have it described with its text extracted.</p>
          <button
            type="button"
            aria-label="Remove attached image"
            onClick={() => {
              setAttachedImage(null);
              setPasteNote("");
            }}
            className="ui-btn-icon ui-btn-icon-sm shrink-0"
          >
            <X size={14} aria-hidden />
          </button>
        </div>
      )}
      {pasteNote && !attachedImage && (
        <p role="status" className="border-t border-[var(--border)] px-3 pt-2 text-xs text-[var(--dim)]">
          {pasteNote}
        </p>
      )}

      {pendingConfirm ? (
        <div className="border-t border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2.5" role="group" aria-label="Confirm this change">
          <p className="text-sm font-medium">Before I change anything — is this right?</p>
          <p className="mt-0.5 text-sm text-[var(--dim)]">{pendingConfirm.summary}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className="ui-btn-primary ui-btn-sm" onClick={() => void resolvePendingConfirm(true)}>
              Confirm — go ahead
            </button>
            <button type="button" className="ui-btn-secondary ui-btn-sm" onClick={() => void resolvePendingConfirm(false)}>
              Cancel
            </button>
          </div>
          <p className="mt-1.5 text-xs text-[var(--dim)]">Or just reply “yes” or “no”.</p>
        </div>
      ) : null}
      <form onSubmit={submit} className="flex items-center gap-2 border-t border-[var(--border)] p-3 pb-safe">
        <input
          {...FIELDS.askAboutImage.question}
          aria-label="Ask a question or give a command"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onPaste={onPromptPaste}
          onKeyDown={onPromptKeyDown}
          placeholder="Ask, dictate, paste text or an image, or say “add master record …”"
          className="min-w-0 flex-1 ui-input"
        />
        <button
          type="button"
          aria-label={listening ? "Stop dictation" : "Dictate with the microphone"}
          aria-pressed={listening}
          title={listening ? "Listening — tap to stop" : "Voice in: dictate your question or command"}
          onClick={toggleDictation}
          className={listening ? "ui-btn-icon shrink-0 border-transparent bg-red-600 text-white" : "ui-btn-icon shrink-0"}
        >
          {listening ? <MicOff size={16} aria-hidden /> : <Mic size={16} aria-hidden />}
        </button>
        <button type="submit" aria-label="Send" className="ui-btn-primary shrink-0 gap-1.5">
          <Send size={14} aria-hidden /> Send
        </button>
      </form>
      </>)}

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
  /** Reports whether any dropdown is open (0.8.3), so the app can
   * lift the header's stacking context above the floating-panel
   * layer while a menu is open — the menu's own z-index cannot
   * escape the header's context on its own. */
  onMenuOpenChange?: (open: boolean) => void;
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
  onOpenSettingsPanel: () => void;
  // View-menu toggles: the Data Tree dock and the Query View panel —
  // each has its own toggle in the View menu.
  treeOpen: boolean;
  onToggleTree: () => void;
  /** Demo testing toggle: switch supervisor mode on/off in this
   * demo copy (see the demo-supervisor note in the controller).
   * `supervisorToggleEnabled` comes from the library's internal
   * behavior config: the demo enables it; a deployed host leaves
   * it off and the menu item is then a read-only status line
   * showing the supervisor status from the host's sign-in. */
  supervisorOn: boolean;
  supervisorToggleEnabled: boolean;
  onToggleSupervisor: () => void;
  queryOpen: boolean;
  onToggleQuery: () => void;
  /** Open or close a panel by id — a panel is open or closed;
   * closed panels reopen here (there is no hidden-panels list). */
  onTogglePanelVisible: (id: string, visible: boolean) => void;
  /** Close EVERY open panel — dashboard panels and form panels
   * alike (0.8.2) — each through the same close path as its own
   * close control. */
  onCloseAllPanels: () => void;
  onLookupOpen: (kind: RecordKind, id: number) => void;
  // Form panels (the forms/records open in the Dockview engine)
  // are listed in the menu (and in Settings): focusing one brings
  // its panel forward — the desktop itself stays clear for the forms.
  windows: { id: string; title: string }[];
  onCascadeWindows: () => void;
  onCascadePanels: () => void;
  onTileWindows: () => void;
  onFocusWindow: (id: string) => void;
  onOpenExampleForm: () => void;
  onShowWorkspace: () => void;
}

function MenuBar(props: MenuBarProps) {
  const { data } = props;
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  // Keep the app informed (0.8.3): an open menu lifts the header
  // above the floating-panel layer (see MenuBarProps).
  useEffect(() => {
    props.onMenuOpenChange?.(openMenu !== null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openMenu]);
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
    .lookup(data, lookupEntity, lookupQuery, callerContextOf(data))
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

  const dropdown = (key: string, children: React.ReactNode, wide = false, alignRightOnSmall = false) =>
    openMenu === key ? (
      // A long menu scrolls within a max height (0.8.4): without
      // the cap + overflow, a menu taller than the viewport (the
      // View menu at a short window) put its lower items beyond
      // the fold with no way to wheel to them. overscroll-contain
      // keeps the wheel over the menu from scrolling the page
      // behind it once the menu reaches its own end.
      <div role="menu" aria-label={key} className={`bs-card absolute top-full left-0 z-40 mt-1 max-h-[min(75dvh,36rem)] max-w-[calc(100vw-1.5rem)] overflow-y-auto overscroll-contain p-1 shadow-lg ${wide ? "w-96" : "w-64"} ${alignRightOnSmall ? "max-lg:right-0 max-lg:left-auto" : ""}`}>
        {children}
      </div>
    ) : null;

  const sep = <div className="my-1 border-t border-[var(--border)]" />;

  return (
    <div className="relative border-b border-[var(--border)] bg-[var(--surface)]">
      {openMenu && (
        <button type="button" aria-label="Close menu" className="fixed inset-0 z-[1990] cursor-default" onClick={close} tabIndex={-1} />
      )}
      {/* An OPEN menu renders ABOVE the floating-panel layer
          (0.8.3): the engine's floating overlays carry z-indexes
          from --dv-overlay-z-index (400 in the dashboard theme,
          +2 per overlay), so a menu painted under any floating
          panel that overlapped it could not be clicked. The lift
          itself is on the header (a sticky stacking context —
          see onMenuOpenChange): while a menu is open the header
          rises to z-2000 — above the engine layer even at its
          unpinned 999 base — and this bar rides at z-2000 inside
          it, above the menu's own click-away backdrop; closed,
          everything keeps its usual layer, so sheets and dialogs
          still cover the bar exactly as before. */}
      <div className={`relative mx-auto flex max-w-[1560px] flex-wrap items-center gap-0.5 px-3 py-1 sm:px-4 ${openMenu ? "z-[2000]" : "z-40"}`}>
        <span className="mr-2 hidden items-center gap-1.5 ui-label md:inline-flex">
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
          {menuBtn("lookup", "Search")}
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
                    className="ui-chip"
                  >
                    {ENTITY_LABEL[kind]}
                  </button>
                ))}
              </div>
              {visibleGroups.length > 0 && (
                <div className="flex flex-wrap items-center gap-1 p-1.5 pb-0" role="group" aria-label="Group to look up in">
                  <span className="ui-label">Group</span>
                  <button
                    type="button"
                    aria-pressed={lookupGroup === "all"}
                    onClick={() => setLookupGroup("all")}
                    className="ui-chip"
                  >
                    All groups
                  </button>
                  {visibleGroups.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      aria-pressed={lookupGroup === g.id}
                      onClick={() => setLookupGroup(g.id)}
                      className="ui-chip"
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
                <label htmlFor="menu-lookup" className="mb-1 block ui-label">
                  Look up {ENTITY_LABEL[lookupEntity].toLowerCase()} by name or key
                </label>
                <input
                  id="menu-lookup"
                  aria-label={`Look up ${ENTITY_LABEL[lookupEntity]} by name or key`}
                  value={lookupQuery}
                  onChange={(e) => setLookupQuery(e.target.value)}
                  placeholder="Type a name or record #…"
                  className="w-full ui-input"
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

        <div className="relative">
          {menuBtn("view", "View")}
          {dropdown("view", (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() => setOpenMenu("lookup")}
                className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm hover:bg-[var(--surface-alt)]"
              >
                <span className="w-4 shrink-0" />
                <span className="flex-1">Search</span>
                <span className="font-mono text-[11px] text-[var(--dim)]">find a record</span>
              </button>
              {sep}
              <p className="px-3 pt-1.5 pb-1 ui-label">Panels — open or closed</p>
              {item("Data Tree", props.onToggleTree, { checked: props.treeOpen, hint: props.treeOpen ? "docked left · close" : "open" })}
              {item("Query View", props.onToggleQuery, { checked: props.queryOpen, hint: props.queryOpen ? "on the desktop · close" : "open" })}
              {data.panels
                .filter((pn) => pn.type !== "query")
                .map((pn) =>
                  item(pn.title, () => props.onTogglePanelVisible(pn.id, !pn.visible), {
                    checked: pn.visible,
                    hint: pn.visible ? "open · close" : "closed · reopen",
                  }),
                )}
              {item("Example Form", props.onOpenExampleForm, { hint: "all field types" })}
              {(data.panels.some((pn) => pn.visible) || props.windows.length > 0) &&
                item("Close all panels", props.onCloseAllPanels, { hint: "panels + forms" })}
              {sep}
              <p className="px-3 pt-1.5 pb-1 ui-label">Density</p>
              {item("Comfortable", () => props.onDensity("comfortable"), { checked: data.density === "comfortable" })}
              {item("Compact", () => props.onDensity("compact"), { checked: data.density === "compact" })}
              {sep}
              <p className="px-3 pt-1.5 pb-1 ui-label">Layout — panels on the right rearrange; the Data Tree stays docked</p>
              {item("Docked", () => props.onLayoutMode("docked"), { checked: layoutModeOf(data.layoutMode) === "docked", hint: "grid" })}
              {item("Stacked", () => props.onLayoutMode("stacked"), { checked: layoutModeOf(data.layoutMode) === "stacked", hint: "one column" })}
              {item("Desktop", () => props.onLayoutMode("desktop"), { checked: layoutModeOf(data.layoutMode) === "desktop", hint: "desktop" })}
              {item("Overlap", () => props.onLayoutMode("overlap"), { checked: layoutModeOf(data.layoutMode) === "overlap", hint: "free-floating windows" })}
              {layoutModeOf(data.layoutMode) === "overlap" && item("Cascade panels", props.onCascadePanels, { hint: "arrange floating panels" })}
              {sep}
              {item(props.customizing ? "Done customizing" : "Customize layout", props.onToggleCustomize, { checked: props.customizing, hint: "also in Settings" })}
              {item("Add a panel…", props.onAddPanel, { hint: "also in Settings" })}
              {sep}
              <p className="px-3 pt-1.5 pb-1 ui-label">Testing</p>
              {props.supervisorToggleEnabled ? (
                item(props.supervisorOn ? "Supervisor mode: On" : "Supervisor mode: Off", props.onToggleSupervisor, {
                  checked: props.supervisorOn,
                  hint: "demo toggle — tap to switch role",
                })
              ) : (
                <p className="flex w-full items-center gap-2 px-3 py-2 text-sm text-[var(--dim)]" role="menuitem" aria-disabled="true">
                  <span className="w-4 shrink-0">{props.supervisorOn ? <Check size={14} aria-hidden className="text-[var(--accent)]" /> : null}</span>
                  <span className="flex-1">Supervisor mode: {props.supervisorOn ? "On" : "Off"}</span>
                  <span className="font-mono text-[11px]">from sign-in</span>
                </p>
              )}
            </>
          ), false, true)}
        </div>

        <div className="relative">
          {menuBtn("settings", "Settings")}
          {dropdown("settings", (
            <>
              {item("Open Settings…", props.onOpenSettings)}
              {item("Settings as its own panel", props.onOpenSettingsPanel)}
              {item("Save current layout as template…", props.onOpenSettings)}
              {sep}
              <p className="px-3 pt-1.5 pb-1 ui-label">Open forms — each is a panel in the Dockview engine</p>
              {layoutModeOf(data.layoutMode) === "overlap" && item("Cascade panels", props.onCascadePanels)}
              {(layoutModeOf(data.layoutMode) === "desktop" || layoutModeOf(data.layoutMode) === "overlap") && props.windows.length > 1 && (
                <>
                  {item("Cascade windows", props.onCascadeWindows)}
                  {item("Tile windows", props.onTileWindows)}
                </>
              )}
              {props.windows.map((w) =>
                item(w.title, () => props.onFocusWindow(w.id), {
                  hint: "form panel · bring forward",
                }),
              )}
              {props.windows.length === 0 && (
                <p className="px-3 py-2 text-sm text-[var(--dim)]">No forms open yet — click a record and its form opens as a panel on the desktop.</p>
              )}
            </>
          ), true)}
        </div>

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
  const inputCls = "w-full ui-input";
  const labelCls = "block ui-label mb-1";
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
        <button type="submit" disabled={signIn.isPending} className="mt-4 w-full ui-btn-primary">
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
  const inputCls = "w-full ui-input";
  const labelCls = "block ui-label mb-1";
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
        <button type="submit" disabled={setDeployment.isPending} className="ui-btn-primary">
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
      <label htmlFor="service-base" className="mb-1 block ui-label">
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
          className="min-w-0 flex-1 ui-input font-mono"
        />
        <button type="submit" className="shrink-0 ui-btn-primary">
          Save base
        </button>
      </div>
      {saved && <p role="status" className="mt-1 text-xs text-[var(--dim)]">Service base saved with the layout.</p>}
    </form>
  );
}
