namespace OjasKulkarni.Dashboard;

/// <summary>
/// The declared form metadata — the integration contract for screens,
/// mirrored from the JS package's SCREEN_FORMS (src/mvc.ts). Each screen
/// hosted in the layout declares its fields and the controller action +
/// parameters they submit to. That declaration is the agent's whole
/// knowledge of the form.
///
/// The agent never fills a text box — there is no endpoint for that. It
/// maps a request ("search business name X", "set name to Y") to calling
/// the declared action with the parameters filled in; the view
/// re-renders with the result applied, and a dictated form posts as one
/// structured submit on save, exactly as if the user had typed it.
///
/// The declaration is not limited to MVC forms: any form hosted in the
/// layout can be described here, as long as its fields and actions are
/// declared. The agent's intelligence is not in this library — the
/// library ships the contract and the Ask-panel bridge; agents live
/// outside it and act only through this contract.
/// </summary>
public sealed record ScreenFormField(string Name, string Label, string Parameter, string Type);

/// <summary>
/// The caller context: WHO is calling, passed INTO the library's
/// methods — never determined by the library itself. The host MVC
/// app supplies all three values from its own sign-in and claims:
/// the logged-in user, their role, and the supervisor flag (the
/// additional flag that, with the role, marks a supervisor
/// caller). The query methods (Lookup and its variants, the
/// table-row filters), the saved-view methods, and the
/// export/import helpers all take a CallerContext, and the
/// supervisor-gated behavior keys strictly off
/// <see cref="Supervisor"/> as passed. A non-supervisor caller's
/// query results default to their own ownership — the records
/// whose created-by field (declared in every demo table's form
/// metadata, and carried by the mock data) names them; the field
/// is configurable per entity in Settings (Relationships &amp;
/// filters) and can be removed per entity.
/// </summary>
public sealed record CallerContext(string User, string Role, bool Supervisor);

public sealed record ScreenForm(
    string Screen,
    string Description,
    string Action,
    string Route,
    IReadOnlyList<ScreenFormField> Fields,
    // The CSS classes the MVC view's own <form> carries in the host app.
    // The panel renders the form with exactly these classes, so the
    // host's stylesheet styles it in the panel as in the full view.
    string FormClass = "",
    // True when the form renders a Search panel generated from its
    // declared fields (one search box per field — search, load-to-modify,
    // and delete without leaving the form).
    bool SearchPanel = false);

public static class DashboardContract
{
    /// <summary>The MVC endpoint map: one controller per entity, the
    /// standard actions (Index / Details / Create / Edit / Delete /
    /// Lookup).</summary>
    public static IReadOnlyList<(string Kind, string Label, string Controller)> ServiceModel { get; } =
    [
        ("master", "Master records", "MasterRecords"),
        ("linked", "Linked records", "LinkedRecords"),
        ("transaction", "Transactions", "Transactions"),
        ("activity", "Activity entries", "Activity"),
    ];

    /// <summary>The declared relationships between the contract's
    /// tables — part of what contract discovery serves, so the tree,
    /// Lookup, and related-data views can follow them.</summary>
    public static IReadOnlyList<(string From, string To, string Via, string Description)> Relationships { get; } =
    [
        ("master", "linked", "masterId", "A master record owns its linked records."),
        ("master", "transaction", "masterId", "Transactions may belong to a master record (nullable — unassigned transactions exist)."),
    ];

    /// <summary>Declared form metadata for the built-in screens. Hosts
    /// add a ScreenForm for every additional screen they integrate.</summary>
    public static IReadOnlyList<ScreenForm> ScreenForms { get; } =
    [
        new("Query",
            "The search screen: pick an entity, type a term, optionally name the field to search on. Runs the entity controller's Lookup with the parameters filled in.",
            "Lookup", "LOOKUP /{controller}?query=&field=",
            [
                new("entity", "Entity", "entity", "select"),
                new("query", "Search text", "query", "text"),
                new("field", "Search on field", "field", "select"),
            ]),
        new("CreateMasterForm",
            "The add-master-record form. An agent fills it field by field against this declaration and posts one structured Create submit on save.",
            "Create", "GET /MasterRecords/Create → POST /MasterRecords/Create",
            [
                new("name", "Name (business name)", "name", "text"),
                new("meta", "Meta line", "meta", "text"),
                new("referenceCode", "Reference code", "referenceCode", "text"),
                new("shortSummary", "Short summary", "shortSummary", "text"),
                new("category", "Category", "category", "select"),
                new("status", "Status", "status", "select"),
                new("priority", "Priority", "priority", "radio"),
                new("region", "Region", "region", "select"),
                new("source", "Source", "source", "select"),
                new("startDate", "Start date", "startDate", "date"),
                new("reviewDate", "Next review date", "reviewDate", "date"),
                new("annualValue", "Annual value (USD)", "annualValue", "number"),
                new("employeeCount", "Employee count", "employeeCount", "number"),
                new("isActive", "Active record", "isActive", "checkbox"),
                new("contactPerson", "Contact person", "contactPerson", "text"),
                new("contactRole", "Contact role", "contactRole", "text"),
                new("email", "Email", "email", "email"),
                new("phone", "Phone", "phone", "tel"),
                new("mobile", "Mobile", "mobile", "tel"),
                new("website", "Website", "website", "url"),
                new("streetAddress", "Street address", "streetAddress", "text"),
                new("city", "City", "city", "text"),
                new("state", "State / province", "state", "text"),
                new("postalCode", "Postal code", "postalCode", "text"),
                new("country", "Country", "country", "text"),
                new("taxId", "Tax ID", "taxId", "text"),
                new("paymentTerms", "Payment terms", "paymentTerms", "select"),
                new("creditLimit", "Credit limit (USD)", "creditLimit", "number"),
                new("createdBy", "Created by", "createdBy", "text"),
                new("detail", "Detail", "detail", "textarea"),
                new("internalNotes", "Internal notes", "internalNotes", "textarea"),
            ], "mvc-form mvc-form-master form-horizontal", true),
        new("MasterForm",
            "The master record edit form — the full profile: basics, classification, contact, and notes sections. Saving calls Edit; the dashboard then refreshes every related view.",
            "Edit", "GET /MasterRecords/Edit/{id} → POST /MasterRecords/Edit/{id}",
            [
                new("name", "Name (business name)", "name", "text"),
                new("meta", "Meta line", "meta", "text"),
                new("referenceCode", "Reference code", "referenceCode", "text"),
                new("shortSummary", "Short summary", "shortSummary", "text"),
                new("category", "Category", "category", "select"),
                new("status", "Status", "status", "select"),
                new("priority", "Priority", "priority", "radio"),
                new("region", "Region", "region", "select"),
                new("source", "Source", "source", "select"),
                new("startDate", "Start date", "startDate", "date"),
                new("reviewDate", "Next review date", "reviewDate", "date"),
                new("annualValue", "Annual value (USD)", "annualValue", "number"),
                new("employeeCount", "Employee count", "employeeCount", "number"),
                new("isActive", "Active record", "isActive", "checkbox"),
                new("contactPerson", "Contact person", "contactPerson", "text"),
                new("contactRole", "Contact role", "contactRole", "text"),
                new("email", "Email", "email", "email"),
                new("phone", "Phone", "phone", "tel"),
                new("mobile", "Mobile", "mobile", "tel"),
                new("website", "Website", "website", "url"),
                new("streetAddress", "Street address", "streetAddress", "text"),
                new("city", "City", "city", "text"),
                new("state", "State / province", "state", "text"),
                new("postalCode", "Postal code", "postalCode", "text"),
                new("country", "Country", "country", "text"),
                new("taxId", "Tax ID", "taxId", "text"),
                new("paymentTerms", "Payment terms", "paymentTerms", "select"),
                new("creditLimit", "Credit limit (USD)", "creditLimit", "number"),
                new("createdBy", "Created by", "createdBy", "text"),
                new("detail", "Detail", "detail", "textarea"),
                new("internalNotes", "Internal notes", "internalNotes", "textarea"),
            ], "mvc-form mvc-form-master form-horizontal", true),
        new("ExampleForm",
            "The example form — a showcase of every field type and feature the declared-form system supports (sections, two-column rows, required markers, help text, dropdowns, radio pills, toggles, date and number pickers), there to try out the interface. It renders locally and posts nothing; adding a field to any real form is the same declaration this form is built from.",
            "Preview", "PREVIEW /MasterRecords/Example (renders locally — no POST)",
            [
                new("fullName", "Full name", "fullName", "text"),
                new("businessName", "Business / organization", "businessName", "text"),
                new("summary", "Short summary", "summary", "textarea"),
                new("email", "Email", "email", "email"),
                new("phone", "Phone", "phone", "tel"),
                new("website", "Website", "website", "url"),
                new("category", "Category", "category", "select"),
                new("status", "Status", "status", "select"),
                new("priority", "Priority", "priority", "radio"),
                new("startDate", "Start date", "startDate", "date"),
                new("budget", "Budget (USD)", "budget", "number"),
                new("emailUpdates", "Email me updates about this record", "emailUpdates", "checkbox"),
                new("isPublic", "Visible to the whole team", "isPublic", "checkbox"),
                new("notes", "Notes", "notes", "textarea"),
            ]),
    ];
}
