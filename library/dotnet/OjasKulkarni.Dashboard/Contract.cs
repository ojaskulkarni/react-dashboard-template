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

public sealed record ScreenForm(
    string Screen,
    string Description,
    string Action,
    string Route,
    IReadOnlyList<ScreenFormField> Fields);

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
                new("category", "Category", "category", "select"),
                new("status", "Status", "status", "select"),
                new("priority", "Priority", "priority", "radio"),
                new("email", "Email", "email", "email"),
                new("phone", "Phone", "phone", "tel"),
                new("website", "Website", "website", "url"),
                new("startDate", "Start date", "startDate", "date"),
                new("isActive", "Active record", "isActive", "checkbox"),
                new("detail", "Detail", "detail", "textarea"),
            ]),
        new("MasterForm",
            "The master record edit form — the full profile: basics, classification, contact, and notes sections. Saving calls Edit; the dashboard then refreshes every related view.",
            "Edit", "GET /MasterRecords/Edit/{id} → POST /MasterRecords/Edit/{id}",
            [
                new("name", "Name (business name)", "name", "text"),
                new("meta", "Meta line", "meta", "text"),
                new("category", "Category", "category", "select"),
                new("status", "Status", "status", "select"),
                new("priority", "Priority", "priority", "radio"),
                new("email", "Email", "email", "email"),
                new("phone", "Phone", "phone", "tel"),
                new("website", "Website", "website", "url"),
                new("startDate", "Start date", "startDate", "date"),
                new("isActive", "Active record", "isActive", "checkbox"),
                new("detail", "Detail", "detail", "textarea"),
            ]),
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
