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

export type DashboardData = DashboardDataShape;
export type Panel = DashboardData["panels"][number];
export type RecordKind = "master" | "linked" | "transaction" | "activity";

// ------------------------------------------------------- .NET service model

export interface DeclaredField {
  name: string;
  label: string;
  type: "text" | "number" | "date";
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
}

const mvcRoutes = (controller: string): EntityServiceModel["routes"] => ({
  view: `GET /${controller}/Index`,
  open: `GET /${controller}/Details/{id}`,
  add: `GET /${controller}/Create → POST /${controller}/Create`,
  modify: `GET /${controller}/Edit/{id} → POST /${controller}/Edit/{id}`,
  remove: `GET /${controller}/Delete/{id} → POST /${controller}/Delete/{id}`,
});

const createdField: DeclaredField = { name: "createdAt", label: "Created date", type: "date" };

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
      createdField,
    ],
    routes: mvcRoutes("MasterRecords"),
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
    ],
    routes: mvcRoutes("LinkedRecords"),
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
      createdField,
    ],
    routes: mvcRoutes("Transactions"),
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
      createdField,
    ],
    routes: mvcRoutes("Activity"),
  },
];

export const serviceModelFor = (kind: RecordKind) => SERVICE_MODEL.find((m) => m.kind === kind);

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

export const AGENT_METHODS: AgentMethod[] = [
  ...SERVICE_MODEL.flatMap((m): AgentMethod[] => [
    { method: `${m.controller}.Index`, route: m.routes.view, description: `List ${m.label.toLowerCase()} (the view a panel or the tree renders).` },
    { method: `${m.controller}.Details`, route: m.routes.open, description: `Open one ${m.label.toLowerCase().replace(/s$/, "")} — its layout page or its form, per the entity-click setting.` },
    { method: `${m.controller}.Create`, route: m.routes.add, description: `Add a ${m.label.toLowerCase().replace(/s$/, "")} through its Create form.` },
    { method: `${m.controller}.Edit`, route: m.routes.modify, description: `Modify a ${m.label.toLowerCase().replace(/s$/, "")} through its Edit form.` },
    { method: `${m.controller}.Delete`, route: m.routes.remove, description: `Delete a ${m.label.toLowerCase().replace(/s$/, "")}.` },
    { method: `${m.controller}.Lookup`, route: `LOOKUP /${m.controller}`, description: `Search ${m.label.toLowerCase()} by name, detail, or #key.` },
  ]),
  { method: "Dashboard.GetDashboard", route: "GET /Dashboard/Index", description: "Load the full dashboard payload: records, templates, and all saved layout/workspace/group state." },
  { method: "Dashboard.SaveLayout", route: "POST /Dashboard/SaveLayout", description: "Persist layout state: panels, data tree, workspace windows, entity click target, entity groups & roles." },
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

export interface ScreenFormField {
  name: string;
  label: string;
  parameter: string;
  type: "text" | "select" | "number";
}

export interface ScreenForm {
  screen: string;
  description: string;
  action: string;
  route: string;
  fields: ScreenFormField[];
}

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
    description: "The master record edit form. Saving calls Edit; the dashboard then refreshes every related view.",
    action: "Edit",
    route: "GET /MasterRecords/Edit/{id} → POST /MasterRecords/Edit/{id}",
    fields: [
      { name: "name", label: "Name (business name)", parameter: "name", type: "text" },
      { name: "meta", label: "Meta", parameter: "meta", type: "text" },
      { name: "detail", label: "Detail", parameter: "detail", type: "text" },
    ],
  },
  {
    screen: "CreateMasterForm",
    description: "The add-master-record form in the master panel. An agent fills it field by field against this declaration and posts one structured Create submit on “save”.",
    action: "Create",
    route: "GET /MasterRecords/Create → POST /MasterRecords/Create",
    fields: [
      { name: "name", label: "Name (business name)", parameter: "name", type: "text" },
      { name: "meta", label: "Meta", parameter: "meta", type: "text" },
      { name: "detail", label: "Detail", parameter: "detail", type: "text" },
    ],
  },
  {
    screen: "CreateLinkedForm",
    description: "The add-linked-record form. The master field names the master record the new record goes under.",
    action: "Create",
    route: "GET /LinkedRecords/Create → POST /LinkedRecords/Create",
    fields: [
      { name: "master", label: "Master record", parameter: "masterId", type: "text" },
      { name: "label", label: "Label", parameter: "label", type: "text" },
      { name: "detail", label: "Detail", parameter: "detail", type: "text" },
    ],
  },
  {
    screen: "CreateTransactionForm",
    description: "The add-transaction form in the transactions panel.",
    action: "Create",
    route: "GET /Transactions/Create → POST /Transactions/Create",
    fields: [
      { name: "label", label: "Label", parameter: "label", type: "text" },
      { name: "dateLabel", label: "Date", parameter: "dateLabel", type: "text" },
      { name: "amount", label: "Amount", parameter: "amount", type: "text" },
      { name: "status", label: "Status", parameter: "status", type: "select" },
      { name: "detail", label: "Detail", parameter: "detail", type: "text" },
    ],
  },
  {
    screen: "CreateActivityForm",
    description: "The add-activity-entry form in the activity panel.",
    action: "Create",
    route: "GET /Activity/Create → POST /Activity/Create",
    fields: [
      { name: "text", label: "Text", parameter: "text", type: "text" },
      { name: "timeLabel", label: "When", parameter: "timeLabel", type: "text" },
      { name: "detail", label: "Detail", parameter: "detail", type: "text" },
    ],
  },
  {
    screen: "LinkedForm",
    description: "The linked record edit form.",
    action: "Edit",
    route: "GET /LinkedRecords/Edit/{id} → POST /LinkedRecords/Edit/{id}",
    fields: [
      { name: "label", label: "Label", parameter: "label", type: "text" },
      { name: "detail", label: "Detail", parameter: "detail", type: "text" },
    ],
  },
  {
    screen: "TransactionForm",
    description: "The transaction edit form.",
    action: "Edit",
    route: "GET /Transactions/Edit/{id} → POST /Transactions/Edit/{id}",
    fields: [
      { name: "label", label: "Label", parameter: "label", type: "text" },
      { name: "status", label: "Status", parameter: "status", type: "text" },
      { name: "amount", label: "Amount", parameter: "amount", type: "text" },
      { name: "dateLabel", label: "Date", parameter: "dateLabel", type: "text" },
      { name: "detail", label: "Detail", parameter: "detail", type: "text" },
    ],
  },
  {
    screen: "ActivityForm",
    description: "The activity entry edit form.",
    action: "Edit",
    route: "GET /Activity/Edit/{id} → POST /Activity/Edit/{id}",
    fields: [
      { name: "text", label: "Text", parameter: "text", type: "text" },
      { name: "timeLabel", label: "When", parameter: "timeLabel", type: "text" },
      { name: "detail", label: "Detail", parameter: "detail", type: "text" },
    ],
  },
];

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
    layoutMode?: "docked" | "stacked";
    entityClickTarget?: "form" | "layout";
    dataTreeOpen?: boolean;
    dataTreeState?: { maximized: boolean; openSections: string[]; openMasters: number[] | null };
    maximizedPanelId?: string;
    workspaceState?: {
      windows: {
        id: string;
        title: string;
        open: boolean;
        minimized: boolean;
        summary: boolean;
        screens: { key: string; kind: "panel" | "record" | "query" | "tree" | "form"; panelId?: string; recordKind?: "master" | "linked" | "transaction" | "activity"; recordId?: number; title: string; query?: { entity: "master" | "linked" | "transaction" | "activity"; text: string; field: string }; form?: { action: "create" | "edit"; entity: "master" | "linked" | "transaction" | "activity" } }[];
        activeKey: string;
        arrangement: "tabbed" | "docked" | "stacked";
        zoom: number;
      }[];
      maximizedWindowId: string;
    };
    entityGroups?: {
      groups: { id: string; name: string; roles: string[] }[];
      assignments: Record<string, string>;
      users: { username: string; role: string }[];
    };
    layoutFilter?: string;
  }) => api.saveLayout(args),
  applyTemplate: (args: { builtinKey: string | null; customId: number | null }) => api.applyTemplate(args),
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
  lookup(data: DashboardData, kind: RecordKind, query: string): LookupHit[] {
    switch (kind) {
      case "master":
        return data.masterRecords
          .filter((m) => matches(query, m.name, m.meta, m.id))
          .map((m) => ({ kind, id: m.id, title: m.name, subtitle: m.meta, badge: `${m.linked.length} linked` }));
      case "linked":
        return data.masterRecords
          .flatMap((m) => m.linked.map((l) => ({ master: m, linked: l })))
          .filter((x) => matches(query, x.linked.label, x.linked.id, x.master.name))
          .map((x) => ({ kind, id: x.linked.id, title: x.linked.label, subtitle: `under ${x.master.name}`, badge: "" }));
      case "transaction":
        return data.transactions
          .filter((t) => matches(query, t.label, t.status, t.dateLabel, t.id))
          .map((t) => ({
            kind,
            id: t.id,
            title: t.label,
            subtitle: [t.dateLabel, t.status].filter(Boolean).join(" · "),
            badge: t.amount,
          }));
      case "activity":
        return data.activity
          .filter((a) => matches(query, a.text, a.timeLabel, a.id))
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
  lookupField(data: DashboardData, kind: RecordKind, field: string, query: string): LookupHit[] {
    switch (kind) {
      case "master":
        return data.masterRecords
          .filter((m) => matches(query, field === "meta" ? m.meta : field === "detail" ? m.detail : m.name))
          .map((m) => ({ kind, id: m.id, title: m.name, subtitle: m.meta, badge: `${m.linked.length} linked` }));
      case "linked":
        return data.masterRecords
          .flatMap((m) => m.linked.map((l) => ({ master: m, linked: l })))
          .filter((x) => matches(query, field === "detail" ? x.linked.detail : x.linked.label))
          .map((x) => ({ kind, id: x.linked.id, title: x.linked.label, subtitle: `under ${x.master.name}`, badge: "" }));
      case "transaction":
        return data.transactions
          .filter((t) =>
            matches(query, field === "status" ? t.status : field === "amount" ? t.amount : field === "dateLabel" ? t.dateLabel : field === "detail" ? t.detail : t.label),
          )
          .map((t) => ({
            kind,
            id: t.id,
            title: t.label,
            subtitle: [t.dateLabel, t.status].filter(Boolean).join(" · "),
            badge: t.amount,
          }));
      case "activity":
        return data.activity
          .filter((a) => matches(query, field === "timeLabel" ? a.timeLabel : field === "detail" ? a.detail : a.text))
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
  lookupCreated(data: DashboardData, kind: RecordKind, daysAgo: number, now: Date = new Date()): LookupHit[] {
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
