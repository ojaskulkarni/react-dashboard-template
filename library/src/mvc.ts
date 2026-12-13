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

import type { Accent, CallerContext, DashboardData, LayoutMode, OwnershipConfig, Panel, RecordKind, RelationshipMapping, SavedView } from "./types";
import { mergeAskPromptConfig, type AskPromptConfig } from "./ask";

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
  /**
   * The entity's configurable form URL template (e.g.
   * "/MasterRecords/Edit/{id}"): the URL that opens the entity's
   * form from its MVC action, with {id} / {key} replaced by the
   * selected record's actual key. A per-entity override can be
   * stored in the dashboard settings (Settings → Entity form URLs),
   * together with whether it opens in a panel or a new window and
   * an optional print URL template.
   */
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

export const serviceModelFor = (kind: RecordKind): EntityServiceModel | undefined =>
  SERVICE_MODEL.find((m) => m.kind === kind);

/** Per-entity form URL configuration (Settings): a URL template whose
 * {id} / {key} placeholder is replaced with the selected record's key
 * from the master data lookup, and where the form opens. */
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
   * The CSS classes the MVC view's own <form> carries in the host app.
   * The panel renders the form with exactly these classes, so the
   * host's stylesheet — loaded with the panel — styles the form in the
   * panel the same way it styles it in the full MVC view. Both render
   * from this declaration; nothing is copied or attached between them.
   */
  formClass?: string;
  /**
   * Every record form also renders a Search panel, generated from the
   * same field declaration — one search box per declared field, so a
   * field added to the form is searchable in its panel with no extra
   * configuration. Results can be loaded into the form (modify) or
   * deleted, without leaving the form.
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
  { method: "Dashboard.SaveQueryConfig", route: "POST /Dashboard/SaveLayout (relationships / ownershipConfig / savedViews)", description: "Persist the query configuration: the relationship mappings and per-entity filter configuration managed in Settings → Relationships & filters, and the saved views. Every method takes the caller context (user, role, supervisor flag) the host MVC app passes; a non-supervisor caller's query results default to their own ownership (the created-by field, configurable per entity), and only a supervisor caller may author saved views." },
  { method: "Dashboard.ExportViews", route: "FILE /dashboard-views.json", description: "Export the relationship mappings, filter configuration, and saved views as one JSON file — between environments and between users (one user exports, another imports; imported views keep their original owner's name)." },
  { method: "Dashboard.ApplyTemplate", route: "POST /Dashboard/ApplyTemplate", description: "Load a template as the active layout." },
  { method: "Dashboard.ApplyRoleTemplate", route: "POST /Dashboard/ApplyRoleTemplate", description: "Apply a predefined role template by voice or from Settings: loads the role's layout and creates its sample entities. Prioritizes, never restricts." },
  { method: "Dashboard.ImportProfile", route: "POST /Dashboard/ImportProfile", description: "Import a layout profile JSON file exported by another user: replaces the layout and settings with the profile's, validated against the layout schemas." },
  { method: "Dashboard.OpenSettingsPanel", route: "WORKSPACE /Screens (kind settings)", description: "Open Settings as its own separate panel in a workspace window — the voice route to the same one Settings menu." },
  { method: "Dashboard.UnloadTemplate", route: "POST /Dashboard/UnloadTemplate", description: "Return to the default layout." },
  { method: "Dashboard.OpenScreen", route: "WORKSPACE /Screens", description: "Open an MVC view as a screen in an MDI workspace window." },
  {
    method: "Forms.SearchPanel",
    route: "LOOKUP /{controller} (per-field, from the form's declared fields)",
    description:
      "Every MVC form's built-in Search panel: one search box per declared field of the form, generated from the same declaration — type values, run the entity's Lookup, then load a match into the form to modify it or delete it, without leaving the form.",
  },
  {
    method: "Api.QueryEntityTable",
    route: "POST /api/Dashboard/QueryEntityTable (JSON)",
    description:
      "The generic table endpoint behind Lookup, Query, and Graph for a table-only entity (declared tableOnly in the service model): the client sends only the entity kind, a declared field name, and query text; the server resolves the entity from the contract's master list, validates the field against that entity's declared fields only — no arbitrary table or SQL from the client — and queries the table server-side, or runs the entity's own configured SQL stored in the same master list (its :text and :limit tokens bound as parameters). Returns JSON rows { id, title, sub, values } plus the config's declared views. The request may name one of the config's declared views (validated the same way as the field); the declared views drive the dashboard's view selector automatically wherever the entity's rows appear, and the config's printUrl makes the Print button appear on the entity's records with no extra setup. The request also carries a purpose: “graph” runs the config's own graph query (sqlQuery.graph) when the entity declares one — Graph mode's view selector then offers the graph views — and falls back to the entity's base query when it does not. The entity's form link still resolves through its configured URL template, or a view when one exists.",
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
      "The host's prompt configuration for Ask: templates, included context, and rule settings for the prompts Ask builds (web-search and feed distillation, pasted-image questions), merged over DEFAULT_ASK_PROMPT_CONFIG and applied by buildAskPrompt under ASK_PROMPT_RULES. Declared in the contract document — a host adjusts prompt behavior through configuration, with no code change. In the demo the same configuration is edited in Settings → Ask prompt configuration and persisted server-side (the saveAskPromptConfig action), taking effect on the next prompt Ask builds.",
  },
];


/**
 * Panel modes — how an entity-bound panel presents its entity. The
 * list is the extension point: a new mode is one entry here, one
 * union member on PanelMode, and one renderer in the panel. "view"
 * loads the MVC view from the controller action; "lookup" loads a
 * Lookup built from the entity's declared fields; "graph" shows
 * grouped statistics computed from the entity's fields.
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
     * library's own facade (see ./dockview). Internal config like
     * every behavior rule here — NOT a setting, never in the
     * dashboard settings JSON. The engine name and its EXACT pinned
     * version; the renderer the integration must configure
     * ("always": hidden panels never unmount, so form state is
     * never lost on a switch); and the layout payload version the
     * saved layouts carry. Bumping the version is a deliberate
     * library change gated on the full test suite (INTEGRATION.md).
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
     *   history rule in ./helpers: navigateView / backInPanel).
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
     * toggle. TRUE only in the demo copy, for testing both roles.
     * A deployed host leaves it FALSE: the menu item then renders
     * as a read-only status line showing the supervisor status
     * that arrived with the host's sign-in claims, and no user
     * can flip it. Internal behavior config — not a user setting.
     */
    demoToggle: true,
    /**
     * Roles (from the host's user → role table) whose callers the
     * HOST passes as supervisors (CallerContext.supervisor) when it
     * applies its own rule — the demo host passes supervisor=true
     * for these roles or when `enabled` is set. The library itself
     * never decides: every method that gates on the supervisor
     * role receives the flag in its caller context, supplied by
     * the host MVC app (see CallerContext in ./types).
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
// it. The choice is kept in the browser's local storage, for the
// demo copy only. THIS IS NOT the production mechanism: in a
// real host the supervisor flag arrives with the signed-in
// user's claims (CallerContext.supervisor, passed by the host's
// sign-in) and no menu can switch it — see INTEGRATION.md.

const DEMO_SUPERVISOR_KEY = "rdt-demo-supervisor";
let demoSupervisorCache: boolean | null | undefined;

/** The minimal Web Storage shape the demo toggle persists to.
 * The library compiles under its own lean tsconfig — ES2022 lib
 * only, no DOM lib and no ambient @types — so `globalThis` has
 * no declared `localStorage` there and naming it directly is an
 * implicit-any error (TS7017). This local declaration types the
 * one access point; hosts with the DOM lib see the same shape. */
interface DemoStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** The ambient local storage, if the host provides one. */
function demoStorage(): DemoStorage | undefined {
  return (globalThis as { localStorage?: DemoStorage }).localStorage;
}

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
    const raw = demoStorage()?.getItem(DEMO_SUPERVISOR_KEY);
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
    if (value == null) demoStorage()?.removeItem(DEMO_SUPERVISOR_KEY);
    else demoStorage()?.setItem(DEMO_SUPERVISOR_KEY, value ? "on" : "off");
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



/**
 * Layout profiles — exportable / importable between users as a JSON
 * file. A profile is the whole layout state: panels (with modes and
 * panel geometry), density, color scheme, background, layout mode,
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
  colorScheme?: string;
  background?: string;
  layoutMode?: string;
  entityClickTarget?: string;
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
    colorScheme: data.colorScheme,
    background: data.background,
    layoutMode: data.layoutMode,
    entityClickTarget: data.entityClickTarget,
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

// ------------------------------------------------------- caller context
// The caller context (CallerContext in ./types): WHO is calling,
// passed INTO the library's methods — never determined by the
// library itself. The host MVC app supplies all three values from
// its own sign-in and claims: the logged-in user, their role, and
// the supervisor flag (the additional flag that, with the role,
// marks a supervisor caller). The query methods, the saved-view
// methods, and the export/import helpers all take a CallerContext,
// and the supervisor-gated behavior keys strictly off
// `caller.supervisor` as passed. (The demo app derives its context
// from its sign-in setting and user → role table, passing
// supervisor=true when the library's supervisor flag is set or the
// role is one of DASHBOARD_BEHAVIOR.supervisor.roles — that
// derivation is the host's business, not the library's.)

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
// so; the rows are the same either way.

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
// Saved views (SavedView in ./types): named queries stored in the
// configuration data — NOT panels. A supervisor writes queries
// for the functions they need, pulling a related entity in
// through a relationship mapping where the query needs one, and
// saves them as views. A saved view opens as a view when needed
// (in the Query window); a supervisor may also promote it to a
// permanent panel, which carries the view's query spec plus the
// view's name — the view itself stays in the configuration.

/** The relationship mappings in force: the saved configuration
 * when the dashboard carries it, else the contract defaults. */
export function relationshipsOf(data: DashboardData): RelationshipMapping[] {
  if (Array.isArray(data.relationships)) return data.relationships;
  return RELATIONSHIPS.map((r, i) => ({ id: `rel-${i + 1}`, from: r.from as RecordKind, to: r.to as RecordKind, via: r.via, description: r.description }));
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
export interface StartupPanelSpec {
  type: "chart";
  entity: RecordKind;
  title: string;
  accent: Accent;
}

/** A per-role startup override: either field may be omitted —
 * the base default supplies it. */
export interface StartupRoleOverride {
  layoutMode?: LayoutMode;
  panels?: readonly StartupPanelSpec[];
}

/** The startup configuration shape (DASHBOARD_BEHAVIOR.startup
 * is the shipped default). */
export interface StartupConfig {
  layoutMode: LayoutMode;
  panels: readonly StartupPanelSpec[];
  byRole?: Readonly<Record<string, StartupRoleOverride>>;
}

/** A resolved startup layout: the mode plus the panel specs,
 * every panel visible (docked and simultaneously visible). */
export interface DefaultStartup {
  layoutMode: LayoutMode;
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
 * A predefined role template — the deployment-time structure for
 * roles. Roles are defined per user (the user → role table lives in
 * the host's single settings row, alongside the entity groups). Each
 * role maps to the tables and forms its users most commonly use; the
 * mapping PRIORITIZES — it orders and pre-loads — and never
 * restricts: by default every table, form, and view in the contract
 * is accessible and customizable in the panel and the Settings
 * layout. Applying a role template loads its starting layout and
 * creates the role's sample entities (by name, idempotently).
 *
 * At integration time the integrator fills this structure in for the
 * host's real roles — this is the shape the library understands:
 * add one entry per role, name the role's common entities by their
 * contract `kind`, point `templateKey` at a built-in or saved
 * template, and list the sample entities to create.
 */
export interface RoleTemplate {
  role: string;
  name: string;
  description: string;
  /** Contract entity kinds this role uses most — first, never exclusive. */
  commonEntities: string[];
  templateKey: string;
  sampleMasters: { name: string; meta: string; detail: string; linked: { label: string; detail: string }[] }[];
}

export const ROLE_TEMPLATES: RoleTemplate[] = [
  {
    role: "Admin",
    name: "Admin — full board",
    description: "Everything up front: master data, charts, transactions, and activity.",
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
    description: "The overview layout: master data with linked records, transactions, and the activity log.",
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
    description: "The compact pair: master data and the activity log.",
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

/** The predefined template for a role (case-insensitive), if one is declared. */
export const roleTemplateFor = (role: string, templates: RoleTemplate[] = ROLE_TEMPLATES): RoleTemplate | undefined =>
  templates.find((t) => t.role.toLowerCase() === role.trim().toLowerCase());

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
  /** Deployment-time role templates (see RoleTemplate). Optional: a
   * host that declares none falls back to the built-in ROLE_TEMPLATES. */
  roleTemplates?: RoleTemplate[];
  /** The controller actions available in the host — the Ask agent's
   * whole surface. Ask may do anything a view or a panel provides,
   * and it does it through these declared actions: on integration the
   * library reads the host's actions from here, so an action the host
   * adds to its contract becomes available to Ask with no library
   * change. Optional: falls back to the built-in AGENT_METHODS. */
  agentMethods?: AgentMethod[];
  /** The host's prompt configuration for Ask (templates, included
   * context, rule settings — see AskPromptConfig in ./ask). A host
   * adjusts Ask's prompt behavior by serving this in its contract
   * document: configuration, no code change. Optional and partial:
   * parseContractDocument merges it over DEFAULT_ASK_PROMPT_CONFIG. */
  askPromptConfig?: Partial<AskPromptConfig>;
}

/** Parse a discovered contract document, falling back per-section to
 * the built-in contract when a section is missing or empty. */
export function parseContractDocument(raw: unknown): ContractDocument {
  const doc = (raw ?? {}) as Partial<ContractDocument>;
  return {
    serviceModel: Array.isArray(doc.serviceModel) && doc.serviceModel.length > 0 ? doc.serviceModel : SERVICE_MODEL,
    screenForms: Array.isArray(doc.screenForms) && doc.screenForms.length > 0 ? doc.screenForms : SCREEN_FORMS,
    relationships: Array.isArray(doc.relationships) ? doc.relationships : RELATIONSHIPS,
    roleTemplates: Array.isArray(doc.roleTemplates) && doc.roleTemplates.length > 0 ? doc.roleTemplates : ROLE_TEMPLATES,
    agentMethods: Array.isArray(doc.agentMethods) && doc.agentMethods.length > 0 ? doc.agentMethods : AGENT_METHODS,
    askPromptConfig: mergeAskPromptConfig(doc.askPromptConfig),
  };
}

/** Every entity a contract makes queryable (tree, Lookup, Query window). */
export function queryableKinds(contract: ContractDocument): RecordKind[] {
  return contract.serviceModel.map((m) => m.kind);
}

/** Dashboard-level controller actions (the host's Dashboard controller). */
export const DASHBOARD_ACTIONS = [
  { action: "getDashboard", route: "GET /Dashboard/Index", purpose: "Returns the full DashboardData payload: records, templates, and every saved layout/workspace/group setting." },
  { action: "askWebSearch", route: "SEARCH /web (host search channel)", purpose: "Ask's standard web-search task (Ask.WebSearch): searches the internet for a topic and returns distilled items { title, url, source, publishedLabel } plus a short summary, built under ASK_PROMPT_RULES from the host's AskPromptConfig. Online-gated on the client; the server never invents items — a failed or empty search returns an honest status." },
  { action: "askAboutImage", route: "VISION /Ask (pasted image)", purpose: "Ask's standard pasted-image task (Ask.ReadPastedImage): answers the caller's question about a pasted image (or describes it and extracts its text), with the prompt built under ASK_PROMPT_RULES from the host's AskPromptConfig." },
  { action: "saveAskPromptConfig", route: "POST /AskPromptConfig (host settings store)", purpose: "Persists the host's AskPromptConfig (templates, included context, rule settings) — the prompt feature's configuration surface: the demo edits it in Settings → Ask prompt configuration and the server applies it to every prompt Ask builds; a deployed host may instead supply it through its contract document's askPromptConfig. Configuration, never a code change." },
  { action: "queryEntityTable", route: "POST /Dashboard/QueryEntityTable", purpose: "The generic table endpoint for table-only entities: resolves the entity from the contract's master list, validates the requested field against its declared fields, and queries its table server-side — or runs the entity's configured SQL from the same list. The client sends only entity, field, and query text." },
  { action: "saveLayout", route: "POST /Dashboard/SaveLayout", purpose: "Persists any subset of the layout state: panels (stored as the versioned v2 engine payload), the Dockview engine's serialized arrangement (dockviewLayout — arrangement only; the panels stay authoritative), density, color scheme, layout mode, entity click target, data-tree open/state, maximized panel, MDI workspace state, entity groups & roles, and the query configuration (relationship mappings, per-entity filter configuration, saved views)." },
  { action: "applyTemplate", route: "POST /Dashboard/ApplyTemplate", purpose: "Loads a built-in or saved template as the active layout." },
  { action: "applyRoleTemplate", route: "POST /Dashboard/ApplyRoleTemplate", purpose: "Applies a predefined role template: loads the role's starting layout and creates the role's sample entities. The role mapping prioritizes the role's common tables/forms; it never restricts access." },
  { action: "importProfile", route: "POST /Dashboard/ImportProfile", purpose: "Imports a layout profile (JSON file exported by another user) as the current layout and settings." },
  { action: "unloadTemplate", route: "POST /Dashboard/UnloadTemplate", purpose: "Returns to the default layout without deleting the template." },
  { action: "resetLayout", route: "POST /Dashboard/ResetLayout", purpose: "Resets to a fresh copy of the active template." },
  { action: "saveAsTemplate", route: "POST /Dashboard/SaveAsTemplate", purpose: "Saves the current layout as a named template." },
  { action: "updateTemplate", route: "POST /Dashboard/UpdateTemplate", purpose: "Renames a saved template or overwrites it with the current layout." },
  { action: "deleteTemplate", route: "POST /Dashboard/DeleteTemplate", purpose: "Deletes a saved template." },
  { action: "setLastOpened", route: "POST /Dashboard/SetLastOpened", purpose: "Remembers the last opened record so returning to the dashboard lands back on it." },
  { action: "setDeployment", route: "POST /Dashboard/SetDeployment", purpose: "Switches the copy between demo and login deployments and sets the sign-in." },
  { action: "signIn", route: "POST /Dashboard/SignIn", purpose: "Checks credentials for login copies." },
] as const;
