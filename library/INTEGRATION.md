# Integrating @ojaskulkarni/dashboard-ui

This document is the integration contract for the dashboard library. It
is written to be handed, together with the package, to a developer — or
to an AI coding agent, **ChatGPT or GitHub Copilot Luna** — integrating
the library into another MVC app. Follow it exactly and the dashboard
will work against your host unchanged.

## Notes for AI agents (read first)

If you are ChatGPT or GitHub Copilot Luna integrating this library,
these invariants govern everything below; the sections after this one
are the normative detail (contract §3–§4, form metadata §6a, layouts
§5–§6, groups & roles §7, agentic interface & guardrails §6a, hosting
§1–§2):

- **Host, don't rebuild.** The target is an existing MVC app hosted
  the standard Visual Studio way (Program.cs + the VS React endpoint
  + the standard SPA fallback, Vite front end). Keep all of it; the
  library becomes the dashboard's main endpoint inside that host. No
  new hosting app.
- **Source, not a DLL.** The library ships readable source (JS in
  `src/`, C# in `dotnet/`). Include the .NET source project in the
  host solution so it builds with the host; read and adapt the code.
- **Controller layer only.** Views → MVC controllers → API → tables.
  Forms are backed by view-based MVC controllers; the Query window
  is backed by an API controller returning JSON. Nothing calls the
  API or a database directly from a view.
- **Agents act through the declared contract only.** The contract is
  `SERVICE_MODEL` (entities + actions), `SCREEN_FORMS` (each screen's
  fields and the action + parameters they submit to), and
  `AGENT_METHODS`. An agent never fills a text box — there is no
  endpoint for that; it calls the declared action with parameters
  filled in. Requests outside the contract are declined, not
  improvised.
- **Layout state is one payload.** Panels, data tree, MDI windows,
  groups, roles, click target, and the layout filter all persist via
  `saveLayout` and restore exactly as left; closed things do not load
  on start.
- **Roles filter layout groups only.** They never lock a function or
  a record. Roles and all settings load from a **single table setting
  in the single (host) app itself** (§7) — no separate store; the
  loader is an integration seam you may adapt in the host without
  forking the library.
- **Anything declared is queryable.** Every table and form in the
  contract can be queried through the Query window and the API
  controller's Lookup, including created-date conditions (§6a). The
  host's contract is also served at `GET /api/dashboard/contract` and
  read at runtime (§6b) — a table added there lights up in the tree,
  Lookup, and Query window with no library change.
- **Plug-in is two calls.** In a standalone MVC host, registration is
  `builder.Services.AddDashboardUi();` + `app.MapDashboardUi();`
  (§6b, sample in `sample-host/`). Auth is the host's own
  (pass-through), and agent posts go through the host's normal
  antiforgery + validation pipeline.

## Packaging — what the library is

The library ships **readable source code** (the repo pattern), not a
compiled DLL: integrators and ChatGPT read and adapt the actual code.

- **React side**: `@ojaskulkarni/dashboard-ui` — the source in this
  folder (`src/`), published as a versioned package (GitHub Packages)
  in the same pattern as `@ojaskulkarni/portal-ui`.
- **.NET side**: the C# source in `dotnet/` (`Contract.cs` = endpoint
  map + declared form metadata, `AskBridge.cs` = the Ask-panel bridge)
  is **included in the host project and builds with it** — the host
  adds the source project to its solution; there is no separate DLL
  to host, reference, or keep in sync.

**The agent's intelligence is not in the library.** The library ships
the contract/metadata and the Ask-panel bridge code the agent works
through; the agent itself lives outside the library and acts only
through the declared contract (§6a).

## 1. Host shape (required)

The library integrates into an **existing** MVC-based app hosted the
standard Visual Studio way. Do **not** create another hosting app.

The host is the ASP.NET Core + React project produced by the Visual
Studio template. Its `Program.cs` already has the React endpoint set up
via the template's init method — controllers, static files, and the SPA
fallback, in the standard shape the other apps already use:

```csharp
var builder = WebApplication.CreateBuilder(args);

// Add services to the container.
builder.Services.AddControllersWithViews();

var app = builder.Build();

// Configure the HTTP request pipeline.
if (!app.Environment.IsDevelopment())
{
    app.UseExceptionHandler("/Home/Error");
    app.UseHsts();
}

app.UseHttpsRedirection();
app.UseStaticFiles();
app.UseRouting();
app.UseAuthorization();

app.MapControllerRoute(
    name: "default",
    pattern: "{controller}/{action=Index}/{id?}");

// The standard fallback config: the React app (and therefore the
// dashboard) is the default content of the host.
app.MapFallbackToFile("index.html");

app.Run();
```

What this means for the integration:

- **Keep the host's existing fallback config.** The dashboard is served
  by `MapFallbackToFile` like every other screen of the app — no new
  fallback, no separate SPA host, no extra Web App.
- **The library is the default hosting for the dashboard in the app:**
  the dashboard mounts at the host's root React endpoint and is the
  app's default screen. Other MVC screens keep their own routes.
- **Development** uses the standard Vite dev-server proxy the VS React
  template sets up (`spa.proxy` / `Vite` ASP.NET Core integration); the
  library adds nothing to it.
- **The front end is the standard JS/Vite setup** the other apps
  already use. The library itself is built with a Vite library build
  (`vite.lib.config.ts`, the same shape as `@ojaskulkarni/portal-ui`);
  consuming projects install the built package from GitHub Packages and
  pin a version.

## 2. Architecture rule (non-negotiable)

The call chain is strict, in both directions of the integration:

```
Views (React)  →  MVC controllers  →  API  →  tables
```

- Views never call the API or a database directly; everything goes
  through the controller layer (`src/controller.ts`).
- The MVC controllers are a proxy between the dashboard and the data.
- Forms are generated and submitted through the controllers' actions —
  opening a record's form, submitting/saving it, and add / modify /
  delete all go through the entity's controller actions, never through
  ad-hoc calls from a view.

## 3. MVC endpoint map

### 3.1 Entity controllers (one per entity)

Each entity has one controller with the standard VS MVC action set.
Form actions are GET (open the form) + POST (submit).

| Entity | Controller | View | Open form (Details) | Add (Create) | Modify (Edit) | Delete |
| --- | --- | --- | --- | --- | --- | --- |
| Master records | `MasterRecords` | `GET /MasterRecords/Index` | `GET /MasterRecords/Details/{id}` | `GET → POST /MasterRecords/Create` | `GET → POST /MasterRecords/Edit/{id}` | `GET → POST /MasterRecords/Delete/{id}` |
| Linked records | `LinkedRecords` | `GET /LinkedRecords/Index` | `GET /LinkedRecords/Details/{id}` | `GET → POST /LinkedRecords/Create` | `GET → POST /LinkedRecords/Edit/{id}` | `GET → POST /LinkedRecords/Delete/{id}` |
| Transactions | `Transactions` | `GET /Transactions/Index` | `GET /Transactions/Details/{id}` | `GET → POST /Transactions/Create` | `GET → POST /Transactions/Edit/{id}` | `GET → POST /Transactions/Delete/{id}` |
| Activity entries | `Activity` | `GET /Activity/Index` | `GET /Activity/Details/{id}` | `GET → POST /Activity/Create` | `GET → POST /Activity/Edit/{id}` | `GET → POST /Activity/Delete/{id}` |

This map is also exported from the package as `SERVICE_MODEL`
(`src/mvc.ts`), so generated code can read it instead of copying it.

**Two kinds of controllers.** The forms are backed by the view-based
MVC controllers above (actions return views; submits post back). The
**Query window is different**: it is backed by an **API controller**
(`GET /api/{controller}/Lookup?query=&field=`) that returns **JSON**
for the query window — and it stays part of the library's React side,
served by the Vite hosting in the MVC host. Either way, the dashboard
reaches the data only through the controller layer; views never call
the API or a database directly.

### 3.2 Dashboard controller actions

| Action | Route | Purpose |
| --- | --- | --- |
| `getDashboard` | `GET /Dashboard/Index` | Returns the full `DashboardData` payload (§4). |
| `saveLayout` | `POST /Dashboard/SaveLayout` | Persists any subset of the layout state (§5). |
| `applyTemplate` | `POST /Dashboard/ApplyTemplate` | Loads a built-in or saved template. |
| `unloadTemplate` | `POST /Dashboard/UnloadTemplate` | Back to the default layout; the template stays saved. |
| `resetLayout` | `POST /Dashboard/ResetLayout` | Fresh copy of the active template. |
| `saveAsTemplate` | `POST /Dashboard/SaveAsTemplate` | Saves the current layout as a named template. |
| `updateTemplate` | `POST /Dashboard/UpdateTemplate` | Renames a template or overwrites it with the current layout. |
| `deleteTemplate` | `POST /Dashboard/DeleteTemplate` | Deletes a saved template. |
| `setLastOpened` | `POST /Dashboard/SetLastOpened` | Remembers the last opened record. |
| `setDeployment` | `POST /Dashboard/SetDeployment` | Demo/login copy switch + sign-in config. |
| `signIn` | `POST /Dashboard/SignIn` | Credential check for login copies. |

Also exported as `DASHBOARD_ACTIONS` (`src/mvc.ts`).

### 3.3 Record actions (called by the entity controller)

`addMasterRecord`, `updateMasterRecord`, `addLinkedRecord`,
`updateLinkedRecord`, `addTransaction`, `updateTransaction`,
`addActivity`, `updateActivity`, `deleteRecord` — these are the POST
halves of Create/Edit/Delete above. Their argument and return shapes
are the `DashboardApi` interface in `src/controller.ts`; implement the
transport as `fetch()` calls to the routes in §3.1–3.2 (or to the .NET
service that hosts them — the dashboard's configurable **service base**,
set in Settings, is that service's address).

## 4. Data contract

`getDashboard` returns one JSON payload, typed as `DashboardData` in
`src/types.ts`:

- `masterRecords[]` — each with `linked[]` underneath
- `transactions[]` — subsidiary/ledger detail lines, `masterId` links
  them to a master record (nullable)
- `activity[]` — activity log entries
- `builtinTemplates[]`, `customTemplates[]`
- the layout state (§5): `panels`, `density`, `panelCount`,
  `colorScheme`, `layoutMode`, `entityClickTarget`, `dataTreeOpen`,
  `dataTreeState`, `maximizedPanelId`, `workspaceState`, `entityGroups`
- `activeTemplateKey/Name`, `lastOpenedKey`, `serviceBase`,
  `deploymentMode`, `loginUser`, `loginConfigured`, `updatedAt`

Field-by-field shapes (lengths, enums) are in `src/types.ts`; treat
that file as normative.

## 5. Layout persistence rules

Everything about how the dashboard was left is part of the saved
layout, written through `saveLayout` (only the fields sent are
written) and returned by `getDashboard`:

- **Panels**: the `panels` array *is* the layout — array order is
  position; `visible` is open/closed; `span`/`height` are size. A
  closed panel does not load on start; an open panel loads back with
  its position, size, and content. `maximizedPanelId` restores a
  maximized panel.
- **Data tree**: `dataTreeOpen` (closed ⇒ not loaded on start; its main
  node stays on the dashboard and reopens it) and `dataTreeState`
  (`maximized`, `openSections`, `openMasters`) restore the tree exactly.
- **Windows (MDI workspace)**: `workspaceState` — every window's title,
  open/minimized/summary flags, screens, active tab, arrangement
  (tabbed/docked/stacked), zoom, plus `maximizedWindowId`. Window array
  order is the windows' position. Closed windows stay saved and reopen
  from Settings → Windows; minimized windows sit on the taskbar strip
  at the bottom of the layout and restore from their chip, which shows
  the layout's title.
- **Entity click target**: `entityClickTarget` — `"layout"` (default):
  clicking an entity opens the layout for the form (the record's
  details + related records, form closed until opened); `"form"`:
  clicking jumps straight to the edit form.
- **Entity groups & roles**: `entityGroups` (§7).

## 6. The MDI workspace

Screens that normally run full-screen run **inside the layout** as
tabs in windows: panel views, a record's Details/Edit view, the Query
view, and the Data Tree view. Rules for the host/integration:

- Views are rendered **in the page as components — never iframes** —
  so they behave exactly as full-screen: typing and filters work,
  add-record forms work, views scroll individually, and a save in any
  view refreshes every related view (they all read the one
  `getDashboard` payload; invalidate/refetch it after any mutation).
- Because the views run **in the same browser context and origin as
  the layout** (the same app — the reason for a browser container
  rather than an iframe), any cookies the view uses are maintained
  from the layout panel exactly as in full-screen mode; the host does
  not need cross-frame messaging, cookie bridging, or a separate
  session for hosted views.
- Each view can be maximized to work on that form alone; each window
  can be tabbed, docked (views side by side), or stacked, and zoomed
  (50%–150%) so more content fits a smaller window.
- Each window has a **Summary** presentation: a read-only summary
  (totals, a breakdown pie, a simple search) of the data its views work
  with. What the summary shows is configurable per deployment later;
  the contract is the `summary` flag on the window.

## 6a. Declared form metadata & the agentic interface

The Ask panel (and any agent) works through the **agentic interface**
(`AGENT_METHODS` in `src/mvc.ts`): the same MVC controller methods the
UI uses. The mechanism matters:

- **The agent never fills a text box. There is no endpoint for that.**
- Each integrated screen **declares its form metadata** in the
  contract (`SCREEN_FORMS` in `src/mvc.ts`): its fields, and the
  controller action + parameters they submit to. This is **not
  limited to MVC forms** — any form hosted in the layout can be known
  to the agent this way, as long as its fields and actions are
  described in the contract; the declaration, not the form's
  technology, is what the agent works from.
- The agent maps a request to that declaration: "open the master list
  of small businesses and search on the business name" becomes a call
  to the Query screen's declared action — `MasterRecords.Lookup` with
  `field=name` and `query="small businesses"` filled in — and the view
  re-renders with the matches applied. The same term can also be set
  as the **layout filter** (`layoutFilter` in the saved layout), which
  narrows the record lists already showing in the panels and the data
  tree.
- When you integrate a new screen, add its `ScreenForm` declaration:
  field names, labels, the action, and the parameter each field maps
  to. That declaration is the agent's whole knowledge of the form.
- The same mechanism fills a **new-record form by dictation**: the
  user dictates field by field ("set … to …", "type … in the next
  text box", "make … selected"); each value is set against the
  declared field metadata and the form **updates in place** — the
  value appears in its field, focus moves to the next field, other
  values are kept, and **nothing posts to the server until "save"**,
  when the staged values go as one structured submit to the form's
  Create action — exactly as if the user had typed them and clicked
  Save.
- The agent can also direct the layout itself: scroll the hosted
  view's page to the top or end, and select (focus) a named field —
  fields identified through the same declared metadata.
- The **Query window is the reporting tool**: it holds the list of
  all available entities it can query and generate results for, and
  in the agentic way the user simply names the table — "query
  transactions", "export transactions" — and gets the export out of
  it. The interface also gives the standard agent assistance in
  writing a query: it fixes grammatical and typing slips and resolves
  the intended table/field from loose phrasing, so the user does not
  have to type each word exactly.
- **Guardrails & common functionality.** The agent works **only**
  through the declared contract — the listed entities, forms, and
  actions; a request outside the contract is declined with the
  contract named, never improvised around. The common functionality
  is available through the same interface: **exporting to Excel**
  (`.xlsx`, generated from the Lookup results), **drawing a result
  as a table** (the Query window in the layout), and **adding a
  filter** (the layout filter). The agent can also **spawn a layout
  in one command** — "open the layout related to X and related data"
  opens that record's window together with its related data windows,
  no clicking each window open.
- The **demo page set** (search screen + Add / Modify form pages for
  a demo table and its related transaction table, with Delete on the
  Modify form itself) follows the same hosting contract: the forms
  call controller actions only (Search / Create / Edit / Delete
  through the controller layer, never the API directly), so they lift
  directly into MVC controller views hosted by the .NET MVC app. The
  demo forms, the groups, the role table, and the rest all live in
  the layout state, linked through the React layout, and are
  controllable through this agentic interface (e.g. "open the add
  master form").

### Declared tables & forms are queryable

The contract declares the client app's **tables** (`SERVICE_MODEL` —
each with its fields, including a `createdAt` creation date where the
table has one) and its **forms** (`SCREEN_FORMS`). **Anything
declared in the contract becomes queryable** through the Query window
and through the API controller's Lookup (JSON) — including
**created-date conditions** on the declared `createdAt` field.

Worked example — "give me the list of new small businesses created
five days ago":

1. The agent resolves the **entity** from the contract: small
   businesses are the master table (`MasterRecords`).
2. It resolves the **condition** from the declared fields:
   `createdAt`, five days ago → the Lookup parameter
   `createdDaysAgo=5`.
3. It calls the API controller — `GET /api/MasterRecords/Lookup?createdDaysAgo=5`
   (`Api.Lookup` in `AGENT_METHODS`; `lookupCreated` in the entity
   controller) — and gets the JSON rows for that day.
4. The result is delivered as the user asked: as a table, as an Excel
   export, or as a **panel in the layout** (below). This exact example
   is covered by the automated tests in `tests/`.

### Query results as panels

An agent query result can be delivered **as a panel in the layout** —
not only as an answer in the Ask panel or a file. The panel (type
`query`, its spec persisted in the saved layout like every panel)
shows the result as a **filtered list**; the **export comes from that
panel** (its Export button / "Export (Excel)").

- Shown as a **chart**, the panel carries **grouped statistics** over
  the same results — for example master records grouped by their type
  (their `meta`), transactions by status, activity by time — as part
  of the panel's own functionality.
- Chart and list are **two views of the one panel that toggle both
  ways**: from the chart you can come to the list, and from the list
  back to the original chart. **Clicking the chart brings up the
  list**; clicking a chart group brings up the list **filtered to
  that group**.
- **Records in the list open the related form** through the usual
  entity-open path (the record's layout or its form, per the
  entity-click setting).

## 6b. Plugging into a standalone MVC app

For an existing standalone MVC app (the standard Visual Studio host
of §1), the library plugs in with **one-call registration** — the
exact `Program.cs` additions are two lines:

```csharp
builder.Services.AddDashboardUi();   // one services call
// …
app.MapDashboardUi();                // one endpoint mapping
```

Both live in the .NET source (`DashboardUi.cs`). A **sample host
project** showing the whole working integration is in the repo at
`sample-host/` — its `Program.cs` is the standard host with just
those two calls added.

- **Contract discovery.** `MapDashboardUi()` serves the host's
  contract — entities, forms, and relationships — as JSON at
  **`GET /api/dashboard/contract`** (`CONTRACT_DISCOVERY_ROUTE` in
  `src/mvc.ts`), and the library reads it at runtime
  (`parseContractDocument`). A table added to the host's contract
  lights up in the data tree, Lookup, and the Query window with **no
  library change**; the built-in `SERVICE_MODEL` / `SCREEN_FORMS` are
  the default contract until a discovered one replaces them.
- **Auth pass-through.** The library has no sign-in of its own inside
  a host: it uses the **host app's existing sign-in**, and the
  signed-in user's role is read from the **host's claims** (see §7 for
  how roles load). Standalone demo/login copies keep their own simple
  sign-in only for standalone use.
- **Antiforgery & validation parity.** Agent posts dispatched through
  the Ask-panel bridge land on the host's **normal controller
  actions**, so they go through the **same antiforgery and validation
  pipeline as browser posts** — the bridge is a dispatcher, not a side
  channel around the pipeline.
- **Version marker & upgrade notes.** Because the library ships as
  source, it carries a version marker — `DASHBOARD_UI_VERSION` (JS)
  and `DashboardUi.Version` (.NET) — and upgrade notes in
  `UPGRADING.md`: copy the new source over the old, check the notes
  for contract changes, rebuild.

## 7. Entity groups & roles

- Entities (~20 today, growing) are related into **groups** configured
  in Settings → Entity groups & roles: create/rename/delete groups and
  assign each record (`assignments`, keyed `"master-3"`, `"linked-7"`,
  `"transaction-2"`, `"activity-5"`).
- The **data tree** and **Lookup** present records by these groups.
- A **user → role table** (`users`; one user, `owner`/`Admin`, exists
  by default) gives each user a role. A group may list `roles` that see
  it; the signed-in user's role filters **which groups appear in the
  layout only**. Roles never lock a function or a record — everything
  else the user normally has stays available.

### How roles & settings are loaded

- **One app, one table.** The roles — and every other dashboard
  setting — come from the **single (host) app itself**, held in a
  **single table setting**: the dashboard state row (§5), whose
  `entityGroups` blob carries the groups, the record assignments, and
  the user → role table together. There is **no separate store** for
  roles or settings, and nothing is loaded from anywhere else.
- **Loading.** On load, `getDashboard` returns that one setting with
  the rest of the payload; the layout derives the signed-in user's
  role from the user → role table (`roleForUser` in `src/helpers.ts`;
  the first/default user is the fallback) and filters the groups it
  shows by it (`groupsVisibleForRole`). In a host with its own
  sign-in, the username/role may instead be read from the host's
  claims (auth pass-through, §6b) and matched against the same single
  table.
- **An integration seam, not a fork.** How the role is loaded can be
  changed at integration time to fit the actual project — an
  integrator (ChatGPT or GitHub Copilot Luna) may adapt the loader in
  the host's code (for example, take the role straight from a claims
  principal, or map the host's own role names onto the table). The
  library code itself stays standalone and is improved on its own;
  project-specific adaptation happens at integration and does **not**
  fork the library.

## 8. Theming

The library styles itself with CSS custom properties on `:root`:
`--bg`, `--surface`, `--surface-alt`, `--text`, `--dim`, `--border`,
`--accent`, `--on-accent`, `--radius`. The dashboard's color scheme
(indigo/teal/amber/rose/slate) overrides `--accent`/`--on-accent` at
runtime. Hosts may restyle by redefining the tokens; do not fork the
components to change colors.

## 9. Integration checklist (for the developer / ChatGPT / GitHub Copilot Luna)

Hand this file and the package to the assistant and ask it to:

1. Confirm the target app is the standard VS ASP.NET Core + React host
   (§1) and **keep its `Program.cs` and fallback config as they are**;
   the dashboard becomes the app's default screen via the existing
   fallback — no new hosting app, no new fallback.
2. Install the pinned package version from GitHub Packages
   (`npm install @ojaskulkarni/dashboard-ui@<version>`) in the host's
   existing Vite React project, and include the .NET source project
   (`dotnet/OjasKulkarni.Dashboard`) in the host's solution so it
   builds with the host app — no separate DLL to host. Then make the
   two registration calls in the host's `Program.cs`
   (`builder.Services.AddDashboardUi();` and `app.MapDashboardUi();` —
   §6b; the working sample is `sample-host/`), which also turns on
   contract discovery at `GET /api/dashboard/contract`.
3. Create the transport: implement `DashboardApi` (`src/controller.ts`)
   as `fetch()` calls to the routes in §3, then build the controllers
   with `createDashboardController` / `createEntityController`.
4. On the server, add the MVC controllers from §3.1–3.2 to the existing
   host (they proxy to the app's API/data as in §2) and persist the
   layout state from §5 wherever the app keeps such state (one row /
   one JSON column per state blob is enough — the reference
   implementation uses a single `dashboard_state` row).
5. Mount the dashboard at the host's root React endpoint so it is the
   default screen; wire its data hook to refetch `getDashboard` after
   every mutation.
6. Set the **service base** (Settings → .NET service) if the MVC
   controllers live in a separate .NET service.
7. Verify: panels restore (position/size/open/maximized), the tree
   closes and reopens with its state, an entity click lands per the
   Settings choice, a record saved in one workspace view refreshes the
   others, groups appear per the signed-in user's role, and a closed
   window reopens from Settings.

## 10. Making it specific later

The package is intentionally generic at 0.1.0. To specialize it for a
team's work — rename entities in `SERVICE_MODEL`, bind panels to
entities, add panel types, predefine groups and roles — change the
library, bump the version, publish, and bump the pin in each consuming
app. The controller contract in §3 does not change.
