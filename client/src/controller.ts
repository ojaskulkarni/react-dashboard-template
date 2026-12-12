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

import { api, type ApiResponse } from "./api";

export type DashboardData = ApiResponse<typeof api, "getDashboard">;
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
      { name: "linkType", label: "Link type", type: "text" },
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
      { name: "category", label: "Category", type: "text" },
      { name: "paymentMethod", label: "Payment method", type: "text" },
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
      { name: "category", label: "Category", type: "text" },
      { name: "priority", label: "Priority", type: "text" },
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
const MASTER_FIELDS: ScreenFormField[] = [
  { name: "name", label: "Name (business name)", parameter: "name", type: "text", required: true, placeholder: "e.g. Morgan Bakery LLC", section: "Basics", span: "half" },
  { name: "meta", label: "Meta line", parameter: "meta", type: "text", placeholder: "Short line shown under the name", section: "Basics", span: "half" },
  { name: "category", label: "Category", parameter: "category", type: "select", options: ["Client", "Product", "Project", "Vendor", "Partner", "Other"], section: "Classification", span: "half" },
  { name: "status", label: "Status", parameter: "status", type: "select", options: ["Active", "Pending", "On hold", "Completed", "Archived"], section: "Classification", span: "half" },
  { name: "priority", label: "Priority", parameter: "priority", type: "radio", options: ["Low", "Normal", "High", "Urgent"], section: "Classification" },
  { name: "email", label: "Email", parameter: "email", type: "email", placeholder: "name@example.com", section: "Contact", span: "half" },
  { name: "phone", label: "Phone", parameter: "phone", type: "tel", placeholder: "(555) 010-2030", section: "Contact", span: "half" },
  { name: "website", label: "Website", parameter: "website", type: "url", placeholder: "https://example.com", section: "Contact" },
  { name: "startDate", label: "Start date", parameter: "startDate", type: "date", section: "Classification", span: "half" },
  { name: "isActive", label: "Active record", parameter: "isActive", type: "checkbox", section: "Classification" },
  { name: "detail", label: "Detail", parameter: "detail", type: "textarea", rows: 4, placeholder: "Everything else worth keeping with this record…", section: "Notes" },
];

const TRANSACTION_FIELDS: ScreenFormField[] = [
  { name: "label", label: "Label", parameter: "label", type: "text", required: true, placeholder: "e.g. Opening entry", section: "Basics", span: "half" },
  { name: "dateLabel", label: "Date", parameter: "dateLabel", type: "text", placeholder: "e.g. Entry 01 · Jan 5", section: "Basics", span: "half" },
  { name: "amount", label: "Amount", parameter: "amount", type: "text", placeholder: "0.00", section: "Basics", span: "half" },
  { name: "status", label: "Status", parameter: "status", type: "select", options: ["Pending", "Posted", "Cleared", "Sample"], section: "Basics", span: "half" },
  { name: "category", label: "Category", parameter: "category", type: "select", options: ["Income", "Expense", "Adjustment", "Transfer", "Other"], section: "Classification", span: "half" },
  { name: "paymentMethod", label: "Payment method", parameter: "paymentMethod", type: "select", options: ["Card", "Cash", "Bank transfer", "Check", "Other"], section: "Classification", span: "half" },
  { name: "isRecurring", label: "Recurring transaction", parameter: "isRecurring", type: "checkbox", section: "Classification" },
  { name: "detail", label: "Detail", parameter: "detail", type: "textarea", rows: 3, section: "Notes" },
];

const ACTIVITY_FIELDS: ScreenFormField[] = [
  { name: "text", label: "Entry text", parameter: "text", type: "text", required: true, section: "Basics" },
  { name: "timeLabel", label: "When", parameter: "timeLabel", type: "text", placeholder: "e.g. Today · 9:00 AM", section: "Basics", span: "half" },
  { name: "category", label: "Category", parameter: "category", type: "select", options: ["Update", "Milestone", "Alert", "Note"], section: "Basics", span: "half" },
  { name: "priority", label: "Priority", parameter: "priority", type: "radio", options: ["Low", "Normal", "High"], section: "Basics" },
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
    description: "The master record edit form — the full profile: basics, classification, contact, and notes sections. Saving calls Edit; the dashboard then refreshes every related view. Fields beyond the record's own columns (category, contact, dates) are stored with the record's detail, so a form can grow new fields without a table change.",
    action: "Edit",
    route: "GET /MasterRecords/Edit/{id} → POST /MasterRecords/Edit/{id}",
    fields: MASTER_FIELDS,
  },
  {
    screen: "CreateMasterForm",
    description: "The add-master-record form. An agent fills it field by field against this declaration and posts one structured Create submit on “save”.",
    action: "Create",
    route: "GET /MasterRecords/Create → POST /MasterRecords/Create",
    fields: MASTER_FIELDS,
  },
  {
    screen: "CreateLinkedForm",
    description: "The add-linked-record form. The master field names the master record the new record goes under.",
    action: "Create",
    route: "GET /LinkedRecords/Create → POST /LinkedRecords/Create",
    fields: [
      { name: "master", label: "Master record", parameter: "masterId", type: "text", section: "Basics" },
      { name: "label", label: "Label", parameter: "label", type: "text", required: true, section: "Basics", span: "half" },
      { name: "linkType", label: "Link type", parameter: "linkType", type: "select", options: ["Contact", "Address", "Tag", "File", "Member", "Other"], section: "Basics", span: "half" },
      { name: "detail", label: "Detail", parameter: "detail", type: "textarea", rows: 3, section: "Notes" },
    ],
  },
  {
    screen: "CreateTransactionForm",
    description: "The add-transaction form in the transactions panel, with category, payment method, and a recurring toggle alongside the ledger fields.",
    action: "Create",
    route: "GET /Transactions/Create → POST /Transactions/Create",
    fields: TRANSACTION_FIELDS,
  },
  {
    screen: "CreateActivityForm",
    description: "The add-activity-entry form in the activity panel.",
    action: "Create",
    route: "GET /Activity/Create → POST /Activity/Create",
    fields: ACTIVITY_FIELDS,
  },
  {
    screen: "LinkedForm",
    description: "The linked record edit form.",
    action: "Edit",
    route: "GET /LinkedRecords/Edit/{id} → POST /LinkedRecords/Edit/{id}",
    fields: [
      { name: "label", label: "Label", parameter: "label", type: "text", required: true, section: "Basics", span: "half" },
      { name: "linkType", label: "Link type", parameter: "linkType", type: "select", options: ["Contact", "Address", "Tag", "File", "Member", "Other"], section: "Basics", span: "half" },
      { name: "detail", label: "Detail", parameter: "detail", type: "textarea", rows: 3, section: "Notes" },
    ],
  },
  {
    screen: "TransactionForm",
    description: "The transaction edit form.",
    action: "Edit",
    route: "GET /Transactions/Edit/{id} → POST /Transactions/Edit/{id}",
    fields: TRANSACTION_FIELDS,
  },
  {
    screen: "ActivityForm",
    description: "The activity entry edit form.",
    action: "Edit",
    route: "GET /Activity/Edit/{id} → POST /Activity/Edit/{id}",
    fields: ACTIVITY_FIELDS,
  },
  {
    screen: "ExampleForm",
    description:
      "The example form — a showcase of every field type and feature the portal's declared-form system supports, there to try out the interface: grouped sections, two-column rows, required markers, help text, dropdowns, radio pills, toggles, date and number pickers, and a live summary of what was entered. It renders locally and posts nothing; adding a field to any real form is the same declaration this form is built from. It also carries a small form builder: name a field, pick its type, and it joins the form so you can try that too.",
    action: "Preview",
    route: "PREVIEW /MasterRecords/Example (renders locally — no POST)",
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
    layoutMode?: "docked" | "stacked" | "overlap";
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
        screens: { key: string; kind: "panel" | "record" | "query" | "tree" | "form"; panelId?: string; recordKind?: "master" | "linked" | "transaction" | "activity"; recordId?: number; title: string; query?: { entity: "master" | "linked" | "transaction" | "activity"; text: string; field: string }; form?: { action: "create" | "edit"; entity: "master" | "linked" | "transaction" | "activity" | "example" } }[];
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
