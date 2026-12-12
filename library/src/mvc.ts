// The MVC endpoint map — the integration contract's core.
//
// The dashboard never calls an API or a database directly. Every view
// talks only to MVC controllers; the controllers call the API; the API
// touches the tables. Each entity gets one controller with the standard
// Visual Studio MVC action set:
//
//   Index    GET  /{Controller}/Index          list view
//   Details  GET  /{Controller}/Details/{id}   open a record (its layout)
//   Create   GET + POST /{Controller}/Create   add form + submit
//   Edit     GET + POST /{Controller}/Edit/{id}  edit form + submit
//   Delete   GET + POST /{Controller}/Delete/{id}
//
// A host project implements these controllers (in the .NET service, or
// any backend that answers the same routes) and the library works
// against it unchanged. See INTEGRATION.md for the full contract,
// including the dashboard-level actions (getDashboard, saveLayout, …).

import type { RecordKind } from "./types";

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

export const serviceModelFor = (kind: RecordKind): EntityServiceModel | undefined =>
  SERVICE_MODEL.find((m) => m.kind === kind);

/**
 * The agentic interface: the same MVC controller methods, exposed for
 * agent use. The dashboard's Ask panel queries and acts only through
 * these methods, and a host may expose them to its own agents the same
 * way — the method names and routes are the contract.
 */
export interface AgentMethod {
  method: string;
  route: string;
  description: string;
}

/**
 * Declared form metadata — the integration contract for screens. Each
 * integrated screen declares its fields and the controller action +
 * parameters they submit to. That declaration is the agent's whole
 * knowledge of the form: the agent maps a request ("search business
 * name X") to calling the declared action with the parameter filled in,
 * and the view re-renders with the result applied. The agent never
 * fills a text box — there is no endpoint for that.
 */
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
    description: "The search screen: pick an entity, type a term, optionally name the field to search on, optionally add a created-date condition. Runs the entity's Lookup with the parameters filled in. Unlike the forms (backed by view-based MVC controllers), the Query window is backed by an API controller that returns JSON data for the query window; the dashboard still reaches it only through the controller layer.",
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

export const AGENT_METHODS: AgentMethod[] = [
  ...SERVICE_MODEL.flatMap((m): AgentMethod[] => [
    { method: `${m.controller}.Index`, route: m.routes.view, description: `List ${m.label.toLowerCase()}.` },
    { method: `${m.controller}.Details`, route: m.routes.open, description: `Open one record — its layout page or its form, per the entity-click setting.` },
    { method: `${m.controller}.Create`, route: m.routes.add, description: `Add a record through its Create form.` },
    { method: `${m.controller}.Edit`, route: m.routes.modify, description: `Modify a record through its Edit form.` },
    { method: `${m.controller}.Delete`, route: m.routes.remove, description: `Delete a record.` },
    { method: `${m.controller}.Lookup`, route: `LOOKUP /${m.controller}`, description: `Search records by name, detail, or #key.` },
  ]),
  { method: "Dashboard.GetDashboard", route: "GET /Dashboard/Index", description: "Load the full dashboard payload." },
  { method: "Dashboard.SaveLayout", route: "POST /Dashboard/SaveLayout", description: "Persist layout, workspace, click-target, and group state." },
  { method: "Dashboard.ApplyTemplate", route: "POST /Dashboard/ApplyTemplate", description: "Load a template as the active layout." },
  { method: "Dashboard.UnloadTemplate", route: "POST /Dashboard/UnloadTemplate", description: "Return to the default layout." },
  { method: "Dashboard.OpenScreen", route: "WORKSPACE /Screens", description: "Open an MVC view as a screen in an MDI workspace window." },
  {
    method: "Api.Lookup",
    route: "GET /api/{controller}/Lookup?query=&field=&createdDaysAgo= (JSON)",
    description:
      "The API controller behind the Query window: returns JSON rows for anything declared in the contract — every table in the service model and every form in the screen forms (via its entity) — with a text/field search and a created-date condition (createdDaysAgo=5 answers “created five days ago”). Query results can be delivered as a table, an Excel export, or a query-result panel in the layout.",
  },
];

/** A declared relationship between two tables in the contract. */
export interface ContractRelationship {
  from: string;
  to: string;
  via: string;
  description: string;
}

export const RELATIONSHIPS: ContractRelationship[] = [
  { from: "master", to: "linked", via: "masterId", description: "A master record owns its linked records." },
  { from: "master", to: "transaction", via: "masterId", description: "Transactions may belong to a master record (nullable — unassigned transactions exist)." },
];

/**
 * Contract discovery: the host serves its contract — entities, forms,
 * and relationships — at this known endpoint, and the library reads it
 * at runtime. A table the host adds to its contract lights up in the
 * data tree, Lookup, and the Query window with no library change; the
 * built-in SERVICE_MODEL / SCREEN_FORMS above are the default contract
 * used until (and unless) a discovered one replaces them.
 */
export const CONTRACT_DISCOVERY_ROUTE = "GET /api/dashboard/contract";

export interface ContractDocument {
  serviceModel: EntityServiceModel[];
  screenForms: ScreenForm[];
  relationships: ContractRelationship[];
}

/** Parse a discovered contract document, falling back per-section to
 * the built-in contract when a section is missing or empty. */
export function parseContractDocument(raw: unknown): ContractDocument {
  const doc = (raw ?? {}) as Partial<ContractDocument>;
  return {
    serviceModel: Array.isArray(doc.serviceModel) && doc.serviceModel.length > 0 ? doc.serviceModel : SERVICE_MODEL,
    screenForms: Array.isArray(doc.screenForms) && doc.screenForms.length > 0 ? doc.screenForms : SCREEN_FORMS,
    relationships: Array.isArray(doc.relationships) ? doc.relationships : RELATIONSHIPS,
  };
}

/** Every entity a contract makes queryable (tree, Lookup, Query window). */
export function queryableKinds(contract: ContractDocument): RecordKind[] {
  return contract.serviceModel.map((m) => m.kind);
}

/** Dashboard-level controller actions (the host's Dashboard controller). */
export const DASHBOARD_ACTIONS = [
  { action: "getDashboard", route: "GET /Dashboard/Index", purpose: "Returns the full DashboardData payload: records, templates, and every saved layout/workspace/group setting." },
  { action: "saveLayout", route: "POST /Dashboard/SaveLayout", purpose: "Persists any subset of the layout state: panels, density, color scheme, layout mode, entity click target, data-tree open/state, maximized panel, MDI workspace state, entity groups & roles." },
  { action: "applyTemplate", route: "POST /Dashboard/ApplyTemplate", purpose: "Loads a built-in or saved template as the active layout." },
  { action: "unloadTemplate", route: "POST /Dashboard/UnloadTemplate", purpose: "Returns to the default layout without deleting the template." },
  { action: "resetLayout", route: "POST /Dashboard/ResetLayout", purpose: "Resets to a fresh copy of the active template." },
  { action: "saveAsTemplate", route: "POST /Dashboard/SaveAsTemplate", purpose: "Saves the current layout as a named template." },
  { action: "updateTemplate", route: "POST /Dashboard/UpdateTemplate", purpose: "Renames a saved template or overwrites it with the current layout." },
  { action: "deleteTemplate", route: "POST /Dashboard/DeleteTemplate", purpose: "Deletes a saved template." },
  { action: "setLastOpened", route: "POST /Dashboard/SetLastOpened", purpose: "Remembers the last opened record so returning to the dashboard lands back on it." },
  { action: "setDeployment", route: "POST /Dashboard/SetDeployment", purpose: "Switches the copy between demo and login deployments and sets the sign-in." },
  { action: "signIn", route: "POST /Dashboard/SignIn", purpose: "Checks credentials for login copies." },
] as const;
