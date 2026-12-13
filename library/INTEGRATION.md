# Integrating @ojaskulkarni/dashboard-ui

This document is the integration contract for the dashboard library. It
is written to be handed, together with the package, to a developer — or
to the AI coding agent that integrates it, **GitHub Copilot Luna 6.0**
— integrating the library into another MVC app. Follow it exactly and
the dashboard will work against your host unchanged.

## Notes for AI agents (read first)

If you are GitHub Copilot Luna 6.0 integrating this library,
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
- **The caller context comes from the host.** The library's query,
  saved-view, and export/import methods take a `CallerContext` —
  the logged-in user, their role, and the supervisor flag —
  supplied BY THE HOST from its own sign-in and claims (§6d). The
  library never determines who is calling; do not invent a
  library-side notion of the current user. A non-supervisor
  caller's results default to their own ownership (the created-by
  field); supervisor-only behavior keys strictly off the flag as
  passed.
- **The library stands alone.** It has no dependency on any demo
  host or backend: the JS package declares no runtime dependencies
  (React / ReactDOM / Recharts — and, since 0.7.0, Dockview at the
  pinned 7.0.4 — are peer dependencies the host
  supplies), its sources import nothing outside the package, and
  the .NET project references only the ASP.NET Core framework.
  Anything the library needs from the host arrives through the
  contract (the transport, the contract document, the caller
  context) — never through a back reference.
- **One Settings menu — the only menu the library adds.**
  Integrating the library adds ONE big Settings menu to the host
  application — a single menu entry (and its one settings window)
  holding ALL of the library's configuration: customize, panels,
  layout (Docked / Stacked / Overlap, with its preview), windows,
  entity groups & roles, templates, forms & fields, the .NET service
  base, and deployment. The library cannot have different menus: it
  adds no other menu, toolbar, or settings surface to the host. The
  library's main items are configured inside that one Settings menu;
  do not scatter library settings across the host's own menus or
  toolbar, and do not build per-window or per-layout settings — the
  host keeps its existing menus exactly as they are, and the
  library's configuration lives in the one menu it adds.
- **Query opens as a panel.** The Query window opens as a panel, and
  how the panel shows follows the layout setting: in Overlap it is a
  window panel on the desktop; in Standard (docked) and Stacked it
  opens as a screen in a workspace window arranged by that layout.
  It is never a detached modal floating outside the layout system.

## Packaging — what the library is

The library ships **readable source code** (the repo pattern), not a
compiled DLL: integrators and GitHub Copilot Luna 6.0 read and adapt
the actual code.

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

### Build performance (0.3.2)

The library is kept cheap to compile, on its own and inside a host:

- **The library's own build** (`build:lib` / `typecheck`, plain
  `tsc` over five source files) uses the shipped `tsconfig.json`,
  which carries three compile-time settings: `lib` is ES2022 only
  (the sources use no DOM APIs, so `lib.dom.d.ts` is never parsed),
  `types` is an empty list (no ambient `@types` package — React,
  Node, the d3 family — is auto-included into the library's check),
  and `incremental` is on (repeat builds re-check only what
  changed, via `dist/.tsbuildinfo`). Measured on the demo repo:
  a full typecheck drops from ~2.8 s to ~1.6 s cold and ~1.2 s
  warm, and the emitted `dist` output is byte-identical.
- **In a host**, consume the built package (its `dist` — the
  declarations total ~67 KB) rather than adding `src/` to the host
  app's own program. If you do compile the sources in-app (the
  source-copy pattern), keep them under the shipped `tsconfig.json`
  as a folder-level config so the three settings above apply to
  them; folding them into the app's program makes the app's full
  `@types` set and DOM lib load for the library's files too. Keep
  the host's `skipLibCheck` on (the VS/Vite templates default it
  on).
- **The .NET project** ships with the SDK analyzers off
  (`RunAnalyzersDuringBuild` / `RunAnalyzersDuringLiveAnalysis` in
  the `.csproj`): it is contract + metadata only, builds inside the
  host's solution on every host build, and the analyzers only ever
  produced diagnostics for it — the emitted code is unchanged.

### Integration architecture (diagram)

How the pieces fit together: the host MVC app, the two registration
calls, contract discovery, fallback serving, and package
consumption. (§1 gives the host shape, §3 the endpoint map, §6b
the standalone plug-in, the runbook the ordered steps.)

```mermaid
flowchart TB
    subgraph PKG["The library — @ojaskulkarni/dashboard-ui (versioned, pinned)"]
        TS["TS sources src/<br/>contract · controller · Ask surface"]
        DIST["Built package dist/<br/>dashboard-ui.js + .d.ts (GitHub Packages)"]
        CS[".NET source project dotnet/<br/>Contract.cs · AskBridge.cs · DashboardUi.cs"]
        TS -->|"tsc build:lib (incremental)"| DIST
    end

    subgraph HOST["Host MVC app — existing Visual Studio template app (.NET 8 / 10)"]
        PROG["Program.cs<br/>builder.Services.AddDashboardUi()<br/>app.MapDashboardUi()"]
        CTRL["Host controllers<br/>entity controllers + Dashboard controller<br/>(endpoint map, §3)"]
        CONTRACT["GET /api/dashboard/contract<br/>contract discovery: tables, fields,<br/>forms, relationships, role templates"]
        AUTH["Host sign-in & claims<br/>user · role · supervisor flag"]
        SETTINGS["dashboard-settings.json<br/>layout + configuration persistence"]
        FALLBACK["SPA fallback<br/>MapFallbackToFile(index.html)"]
        PROG --> CTRL
        CTRL --> CONTRACT
    end

    subgraph BROWSER["Browser"]
        UI["React dashboard (library UI)<br/>tree · panels · Query · Ask"]
    end

    DIST -->|"npm package, pinned version<br/>consumed by the host front-end build"| UI
    CS -->|"project reference — builds WITH the host,<br/>no separate DLL"| HOST
    FALLBACK -->|"serves the React app;<br/>the dashboard is the default screen"| UI
    UI -->|"DashboardApi transport (fetch, JSON)<br/>Lookup · Save · layout · table endpoint"| CTRL
    CONTRACT -->|"a host-added table lights up<br/>tree / Lookup / Query with no library change"| UI
    AUTH -->|"CallerContext passed INTO every<br/>library query call (§6d)"| UI
    CTRL <-->|"getDashboard / saveLayout"| SETTINGS
```

Reading it: the library reaches the host three ways — the built JS
package (consumed by the front-end build), the .NET source project
(included in the solution), and the contract document (discovered
at runtime). Nothing reaches back the other way: the host supplies
the transport, the controllers, persistence, and the caller
context; the library determines none of them.

### UI flow (diagram)

How the dashboard itself flows once it loads: contract first, then
the tree and panels, with the caller context applied to every
query and Ask behind its guardrail. (§4 the data contract, §5
layout persistence, §6c–§6d roles and caller context, §7a panel
modes.)

```mermaid
flowchart TD
    START["Dashboard opens"] --> LOAD["getDashboard via the Dashboard controller<br/>layout · panels · configuration · records"]
    LOAD --> CONTRACT["Contract load<br/>built-in SERVICE_MODEL, replaced/extended by<br/>GET /api/dashboard/contract when the host serves one"]
    CONTRACT --> CALLER["Caller context (from the HOST's sign-in)<br/>user · role · supervisor flag — passed to every query"]
    CALLER --> TREE["Data Tree (left dock)<br/>entity sections — master-view visibility rule (§6c)"]
    CALLER --> PANELS["Desktop panels<br/>each panel: one entity, one mode"]
    CALLER --> QUERY["Query window / Query View panel<br/>declared query: entity · field · text · created-days-ago"]

    TREE -->|"record click"| OPEN["Record opens as ONE panel/window<br/>declared form + generated Search panel"]
    PANELS --> MODES{"Panel mode"}
    MODES -->|"View"| VIEW["The MVC view itself<br/>(controller action only)"]
    MODES -->|"Lookup / Search"| ROWS["Row lists over the declared fields"]
    MODES -->|"Graph"| GRAPH["Grouped statistics (pie / bars)<br/>SQL entities: the graph query + its views"]
    ROWS --> SCOPE["User-scope dropdown (Panel.ownerScope)<br/>DEFAULT: the signed-in user — anyone can toggle<br/>to another user or All users → scopedCaller"]
    GRAPH --> SCOPE
    SCOPE -->|"rows filtered by the scope's<br/>ownership (created-by) rule"| ROWS2["Scoped rows"]
    ROWS2 -->|"record click"| OPEN
    QUERY -->|"results (caller context applied)"| OPEN
    QUERY -->|"supervisor only"| SAVED["Save as a view (configuration data)<br/>open as a view · promote to a permanent panel"]

    OPEN --> SAVE["Form save / delete posts through<br/>the MVC Create / Edit / Delete actions"]
    SAVE --> LOAD

    ASK["Ask — ONE shared session<br/>main panel + Data Tree dock prompt"] --> ASKQ{"Intent"}
    ASKQ -->|"query"| ASKLOOKUP["Declared Lookup with the caller context<br/>(dock prompt opens the panel; answers + activity feed)"]
    ASKQ -->|"update (create / edit / delete /<br/>fill & save a form)"| GUARD{"Supervisor flag<br/>(library config)?"}
    GUARD -->|"off"| REFUSE["Refused — Ask is query-only;<br/>the question joins the prompt log (§6c)"]
    GUARD -->|"on"| BRIDGE["Ask bridge → the same controller<br/>actions the panels use (antiforgery-checked)"]
    ASKLOOKUP --> OPEN
    BRIDGE --> SAVE

    PANELS --> PERSIST["Every layout change → saveLayout<br/>panels · modes · scopes · workspace · configuration<br/>restored exactly as left on the next open"]
```

Two rules the diagram compresses: the ownership scope is a
per-panel VIEW scope (the real caller still gates saved-view
authoring and Ask updates), and Ask never has its own data path —
queries run the declared Lookup and updates run the bridge into
the same controller actions the panels use.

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

### 3.1a Table-only entities — the generic table endpoint

An entity may have **no per-entity controller at all** — just a table.
Declare it in the service model with `tableOnly: true` (the demo's
Activity entries are declared this way). Its **Lookup, Query window /
query panel, and Graph** are then served by ONE generic endpoint
instead of a per-entity API controller:

```
POST /api/Dashboard/QueryEntityTable        (action: queryEntityTable)
{ "entity": "activity", "field": "category", "text": "ops", "createdDaysAgo": -1, "limit": 100, "view": "orders" }
→ { "entity": "activity", "table": "activity_entries", "source": "table", "total": 3,
    "views": [{ "key": "all", "label": "All entries" }, { "key": "orders", "label": "Orders & shipments" }],
    "activeView": "orders",
    "rows": [{ "id": 31, "title": "…", "sub": "…", "values": { "text": "…", … } }] }
```

The rules that keep it safe:

- The client sends **only** the entity kind, a field name, query
  text, an optional created-days-ago condition, and a bounded limit
  (≤ 200). It never sends a table name or SQL.
- The server resolves the entity from the contract's master list
  (`SERVICE_MODEL`): the table, the declared fields, and the optional
  per-entity SQL all come from that server-side list.
- A requested `field` is **validated against the entity's declared
  fields**; anything else is rejected. Values resolve from the
  field's core column, or from the record's detail lines for
  extended-profile fields — the same rule the forms use.
- **Per-entity SQL config (`sqlQuery`)**: an entity's declaration in
  the master list may carry a `sqlQuery` object — the entity's SQL
  configuration, a JSON shape of its own (see "Two JSON
  configurations" below). Its `sql` is a single predefined SELECT the
  endpoint runs server-side for the entity instead of the default
  table query; **joins and inner WHERE conditions are part of the
  statement**. Its `:text` and `:limit` tokens are bound as
  parameters (the query text is never interpolated), and the
  statement is checked to be a single SELECT before it runs. The
  statement's columns are **aliased to the declared field names**
  (plus `id`, `title`, `sub`), so the rows it returns populate the
  dashboard's master fields and Lookup data directly — the fields and
  the lookup data the dashboard shows for the entity are customized
  by, and loaded from, this predefined SQL.
- **Multiple views**: `sqlQuery.views` declares named views over the
  entity — each view is its own predefined SELECT, or reuses the base
  `sql` when it carries none. The request may name a view key
  (`"view": "orders"`); the endpoint validates it against the
  declared views exactly like the field check, and answers with the
  declared view list. The dashboard shows a **view selector
  automatically** wherever the entity's rows appear (Lookup, Graph,
  Query) — no dashboard code changes per view.
- **Print, automatically**: when the config carries `printUrl` (a URL
  template like `formUrl`), the **Print button shows automatically**
  on the entity's records, beside Open — no Settings step needed. A
  Settings → Entity form URLs print template, when set, still wins
  for that copy.
- A table-only entity still **links to its form data**: through the
  configured URL template (`formUrl` / Settings → Entity form URLs,
  with the record's key substituted), or through a view if the host
  has one for the entity. Forms themselves still come from an MVC
  controller when one exists — the generic endpoint is read-only and
  serves queries only.

**Two JSON configurations — kept separate.** The dashboard settings
JSON (layout, panels, colors, user settings — the layout profile of
§5 and the `dashboard_state` row) is one configuration. The
entity/SQL configuration (`sqlQuery` per entity, in the master list)
is a **separate** configuration; the two are never merged. The
dashboard settings never contain SQL — at most, a panel or query
spec remembers the **key** of the view the user picked (`sqlView`),
never the statement. Today the SQL config lives in the master list
and in the generated contract JSON (`contract.json` in the
integration pack). It is read server-side through **one accessor**
(`sqlQueryFor(entity)` in the reference implementation), shaped so a
table can replace the JSON as the config source later — same keys,
same view/print shape — **without restructuring** the endpoint, the
contract, or the dashboard. That table source is a future step; this
build reads the JSON only.

### 3.1b Wiring a SQL entity — the integration step

The table mapping and entity coupling for a SQL entity are **not
hand-coded by the user and not coded into the dashboard**: they are
an integration step performed from this library — by the integrator,
or by ChatGPT working from this contract and these instructions —
when the library is attached to the host app. The steps:

1. **Declare the entity** in the contract's master list
   (`SERVICE_MODEL`): kind, label, table, the declared fields, and
   `formUrl` for its form link — the same declaration every entity
   carries — plus `tableOnly: true`.
2. **Map the table**: point `table` at the host's table and write the
   entity's `sqlQuery.sql` against the host schema — joins to related
   tables and the WHERE conditions the entity needs — aliasing every
   selected column to a declared field name (and `id` / `title` /
   `sub` for the row's key, title, and subtitle). Extended values may
   also come from the record's detail lines, as with every entity.
3. **Couple the entity**: declare its relationships in
   `RELATIONSHIPS` (e.g. a SQL entity's rows carrying a `masterId`
   couple it to its master entity) so Lookup's related-entity panels,
   the data tree, and the master → linked cascade treat it like any
   other entity. The coupling lives in these declarations, never in
   panel code.
4. **Declare its views and print**: add the named views the users
   need (`sqlQuery.views`, each with its own SELECT where it differs)
   and `sqlQuery.printUrl` when the entity prints. The view selector
   and the Print button then appear in the dashboard on their own.
5. **Mirror the config server-side**: the host's server keeps its own
   copy of the master list (the reference implementation's
   `ENTITY_TABLE_CONTRACT`) and reads the config through the single
   accessor — that copy is the one the endpoint executes. Keep the
   two in step when the config changes; the contract document
   endpoint (§3.3) is how the dashboard discovers the result.

Nothing in the dashboard, the panels, or the settings JSON changes
per SQL entity: a new SQL entity is new rows in the contract's
master list, on both sides, and it lights up in the tree, Lookup,
Query, and Graph like any declared entity.

### 3.2 Dashboard controller actions

| Action | Route | Purpose |
| --- | --- | --- |
| `getDashboard` | `GET /Dashboard/Index` | Returns the full `DashboardData` payload (§4). |
| `queryEntityTable` | `POST /Dashboard/QueryEntityTable` | Generic table query for table-only entities (§3.1a). |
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
- **Layout mode**: `layoutMode` — `docked` (grid), `stacked` (one
  column), `desktop`, or `overlap`. The Data Tree stays docked on
  the left in every mode; switching modes rearranges only the
  desktop. In `overlap`, panels float at their saved geometry
  (`posX`/`posY`/`winWidth`/`winHeight`/`z` on each panel) and
  windows at theirs (`x`/`y`/`width`/`height`/`z` in
  `workspaceState`), beside the docked tree. Maximize
  (`maximizedPanelId` / `maximizedWindowId`) is a separate overlay
  state that never writes geometry — Restore returns the panel or
  window to its exact previous overlap position and size.
- **Entity click target**: `entityClickTarget` — `"layout"` (default):
  clicking an entity opens the layout for the form (the record's
  details + related records, form closed until opened); `"form"`:
  clicking jumps straight to the edit form.
- **Entity groups & roles**: `entityGroups` (§7).

## 5a. Keyboard shortcuts, and internal behavior (not Settings)

Keyboard shortcuts trigger the same actions as the menus: `?`
opens/closes Ask, `Alt+1…4` switch the layout mode (Docked /
Stacked / Desktop / Overlap), `Alt+T` toggles the Data Tree dock,
`Alt+Q` toggles the Query View panel, `Esc` closes Ask — and, since
0.7.0, with Ask closed `Esc` closes the panel engine's active panel
(never while typing; the facade's `escapeClosesPanel` rule). They never
fire while the user is typing in a field, and the focus order is
the page's tab order (no roving tabindex).

## 5c. The panel engine: Dockview behind the facade (0.7.0)

Since 0.7.0 the panels run on **Dockview** — docking, floating
groups (Overlap mode), drag / resize, z-order, maximize / restore,
and the active-panel event are the framework's job, including the
deep event handling (pointer / drag, focus, resize) that hand-rolled
window managers keep getting subtly wrong. The rules a host must
keep:

- **Facade rule (non-negotiable)**: hosts and integrators call the
  library's own panel operations only — the `PanelEngineFacade`
  shape in `src/dockview.ts` (open / focus / close / cascade /
  serialize / restore over panel ids and plain JSON). No Dockview
  type appears in the library's public contract, and none may be
  added: the engine is an internal implementation detail, recorded
  in internal config (`DASHBOARD_BEHAVIOR.panelEngine`), so it can
  be serviced or swapped without a host change.
- **Pinned version + upgrade policy**: `dockview` and
  `dockview-react` are pinned EXACTLY at **7.0.4** — in the
  library's peer dependencies and in the consuming app's
  package.json alike, as declared npm dependencies (never vendored,
  never machine-local `file:` paths, so a downloaded copy of the
  library source installs cleanly anywhere). MIT core only: the
  commercial `dockview-enterprise` edition stays out of the
  dependency tree. A Dockview bump is a deliberate library change,
  adopted only after the full library test suite passes against
  the new version.
- **Always-mounted renderer**: configure the framework with
  `defaultRenderer: "always"`. Its default renderer unmounts
  hidden panels, which would lose form state on a switch; the
  always-mounted setting is deliberate and must not drift.
- **Layout payload versioning**: the saved panel list is a v2
  envelope (`{ v: 2, engine: "dockview", panels }`), and the
  engine's own serialized arrangement persists alongside it as
  `dockviewLayout` (a `DockviewLayoutEnvelope` — arrangement only;
  the panel list stays the content source of truth). Pre-Dockview
  v1 payloads (a bare panel array) migrate on read: panels load
  exactly as before and the arrangement is built from them.
  Corrupt or future-version payloads reset the arrangement
  gracefully — the dashboard never wedges on an old payload, and a
  lost arrangement never loses a panel.
- **Standard chrome**: use the framework's tab chrome, close, and
  group maximize / restore. The library's own controls (Back, dock
  left / right, undock, query, refresh, export) render in the
  framework's header-action slots — do not bolt custom chrome onto
  panels. Cascade is NOT a framework feature: it is the facade's
  positioning routine over floating groups
  (`cascadeFloatingGroups` — staggered offsets at restored sizes).
- **Panel identity**: a record's panel id is derived
  (`recordPanelId`), so every open path — tree, list, search, Ask,
  the tree's open-forms list — resolves an already-open record to
  focus + refresh of the existing panel, and a record always opens
  as a top-level panel, never nested inside the panel it was
  clicked from.
- **Hierarchy title**: a form panel's header shows entity › record
  as clickable segments (`formHierarchy`): the entity level
  navigates up to / brings forward that level, the record level
  brings the form forward. Flat framework tab labels don't provide
  this; it is built on the panel header.
- **Desktop-first**: 0.7.0 drops mobile for this release; a
  separate mobile portal is the later route. Do not re-add phone
  layouts to the engine round.

- **Form windows are engine panels too (0.8.0)**: since 0.8.0
  there is no second window manager. A form (record form, declared
  form, Settings, Query view) is a Dockview panel rendered through
  the engine's `formPanel` content component, with exactly one
  title bar — the engine's tab + header-action row; form content
  carries no window bar of its own. Form-panel identity is
  deterministic and shared with dashboard panels (a record's form
  panel id IS `recordPanelId(kind, id)`), and every open path
  resolves through `formPanelAction`, so an already-open form is
  focused + refreshed, never duplicated. The layout envelope is
  v3 and carries the form-panel descriptors in `formPanels`;
  pre-0.8.0 workspace state migrates once through
  `migrateWorkspaceToFormPanels` (content-derived ids, open
  windows only, no empty panels) and is then cleared.

How the dashboard itself behaves — the overlap cascade origin and
step, that Restore returns to the saved geometry, that closing a
master window cascades to its linked panels — is **internal
behavior**, held in the library's own config constant
`DASHBOARD_BEHAVIOR` (`src/mvc.ts`). It is deliberately NOT a
Settings surface and NOT part of the dashboard settings JSON:
users never see it, and changing it is a library code change. Keep
it that way when integrating — do not grow Settings toggles for
behavior rules.

### Default startup layout (0.8.5)

A fresh dashboard — one with **no saved layout state yet** —
opens with the library's default startup layout, declared in
`DASHBOARD_BEHAVIOR.startup` (`src/mvc.ts`): layout mode
`"docked"` and four chart panels (Master records, Transactions,
Linked records, Activity — a chart panel each, all visible at
once). This is integrator configuration in the same internal
config as the other behavior rules — not a Settings surface and
not part of the settings JSON.

To configure it, edit `startup` (or pass your own `StartupConfig`
to the resolvers):

- `layoutMode` / `panels` — the base default.
- `byRole` — per-role overrides keyed by role name; either field
  may be omitted and the base supplies it. Resolution
  (`defaultStartupFor(caller, config?)`) uses the `CallerContext`
  the host passes (§6d — the same role mechanism as the
  supervisor flag): an exact role match (case-insensitive) wins;
  a supervisor caller with no role match uses the `"supervisor"`
  entry when declared; any other role — including one the config
  does not know — falls back to the base default.

Apply it exactly once, when the dashboard state is first
created: `resolveStartupLayout(savedLayout, caller, config?)`
returns a non-null saved layout untouched — **a saved layout
always wins**, and once the user changes anything, the saved
state governs like every other layout rule. Only a null saved
layout receives the resolved default, which the host then
persists as the initial layout (mapping each panel spec to a
full panel through its usual panel factory).

## 5b. The Settings surface: everyday settings vs. Advanced & configuration (0.6.0)

The Settings sheet is deliberately two-tiered, so an end user is
never faced with the full configuration surface at once:

- **On the surface** — only what an end user changes: Panels on
  dashboard, Layout, "Clicking an entity opens", Background,
  Color scheme, Density, Windows, Templates, "Save current layout
  as a template", and Reset.
- **Behind one "Advanced & configuration" disclosure** inside the
  same sheet, indented one level: Keyboard shortcuts, "Open views
  in panels", Window panels & appearance, Interface standards,
  the Ask prompt configuration, Entity form URLs, Relationships &
  filters, Panel data sources, Entity groups & roles, Role
  templates, Layout profiles, Forms & fields, the .NET service
  (MVC) section, Library, and Deployment.

Nothing moved out of the sheet and no persisted key changed — the
advanced sections are one deliberate click deeper, in the same
place every time. Hosts rendering their own Settings should keep
the same split: everyday choices on the surface, technical
configuration behind the disclosure.

The UI behavior rules that accompany the split — panel headers
carry a Back link, internal captions never render, records always
open top-level and are reused when already open, the query
builder shows its relationship pull-in and maximizes by hiding
the other panels, clicking brings any nesting level forward —
live in `DASHBOARD_BEHAVIOR.ui` (`src/mvc.ts`), under the same
rule as §5a: internal configuration, not Settings.

## 6. The MDI workspace

> **0.8.0:** the workspace views below now run as Dockview form
> panels in the one panel engine (§5c) — there is no separate
> workspace-window manager. The rules in this section describe
> what the views themselves guarantee; where they say "window",
> read "form panel": one panel, one title bar, framework
> maximize / close, and the saved workspace state survives only
> as the one-time migration source into the v3 layout envelope.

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

## 6c. Roles, the Ask guardrail, and the query configuration

The role model is deliberately small, and it is carried by ONE flag
in the library's internal config — `DASHBOARD_BEHAVIOR.supervisor`
in `src/mvc.ts` (the flag named `supervisorMode`) — never by a user
setting:

- **A normal user is read-only.** They see the master data view
  with only the entities whose query configuration says to show
  (`showInMasterView` on the entity in `SERVICE_MODEL`; absent
  means show), and they work with the queries they are allowed —
  Lookup, the Query view, Graph/charts — over those entities.
- **Ask is query-only by default.** Ask answers the queries the
  configuration specifies: the declared entity queries behind the
  master data view, plus the **Ask-only queries** declared in
  `ASK_ONLY_QUERIES` (`src/ask.ts`) — query results Ask can answer
  that are NOT in the master data list and get no panel, for users
  who cannot or do not want to add a panel. Ask refuses every
  update command (create / edit / delete a record, rename, status
  or amount changes, form filling and saving by dictation, role
  templates) with a message that names this rule and the flag.
  The gate is a classifier (`parseAskUpdateIntent` in `src/ask.ts`)
  that recognizes exactly the update commands the interpreter
  offers, checked before the interpreter runs.
- **A supervisor can see any view.** With the flag on, the master
  data view shows EVERY entity with its relations, and each panel
  shows a provenance strip — the underlying table and declared
  fields behind its view, and where its rows come from — so a
  supervisor can see what metadata a panel is presenting.
- **Supervisor updates exist only through that role.** The same
  flag enables Ask's update commands: the capability keys strictly
  off the supervisor role passed from the library config, not off
  anything a user can toggle. It is off by default and is a
  deliberate, later step — not the priority.
- **The demo's View-menu supervisor toggle is a testing affordance
  only.** The demo copy carries a "Supervisor mode" item in its
  View menu that flips the flag locally so both roles can be
  tested (supervisor-only surfaces — Save view in the Query view,
  the all-entities tree, panel provenance strips — appear and
  disappear with it). Its interactivity is gated by
  `DASHBOARD_BEHAVIOR.supervisor.demoToggle` in the library's
  internal behavior config: the demo enables it; **a deployed host
  leaves it off**, and the menu item then renders as a read-only
  status line ("Supervisor mode: On/Off · from sign-in") that
  cannot be flipped. In production the flag arrives with the
  caller's sign-in claims (`CallerContext.supervisor`, §6) — do
  not mistake the demo toggle for the production mechanism, and do
  not wire a user-facing switch to the flag in a real host.

**Queries, panels, and click-through.** Every query-bound panel
(query / chart / pie) carries its query in the layout: its own
controls offer **Edit query**, which opens the query builder for
that panel — the declared entities with their relationships and
filters listed, field conditions built by choosing — and saving
rebinds the panel to the edited query (per user, persisted in
their layout; a brand-new panel gets its query the same way). The
Query view runs the same builder; running a query there never
spawns a panel — a panel appears only when a supervisor promotes
a saved view ("Add as panel") or the user adds one deliberately.
Chart click-through is record-first: a chart item that maps to a
record opens that record (its form, in a panel or a new window per
the entity's configured open mode); an item that maps to no single
record falls back to the entity's search screen (the Query view).
New-window opening applies only where an MVC link or a configured
form URL exists for the entity: a table-only / SQL entity has no
MVC link, so its click-through target loads in the same window as
an extra panel on the dashboard instead — never a browser window,
never a replacement of the current view.

**Contract reminder.** The dashboard discovers everything through
the static host contract (`SERVICE_MODEL`): entities, fields,
forms, and controller actions. **Any time you add a new controller
action (or entity, field, or form) to the host, add it to the
contract too** — the UI picks it up automatically at runtime;
anything not in the contract is invisible to the dashboard, the
Query builder, and Ask.

**Keeping the query set current.** The query metadata (declared
entities/fields, the SQL entity config, the Ask-only queries) is
configuration in this library, updatable as users' questions
change. Ask keeps a **prompt log**: a question the specified
queries could not answer — or one naming something outside the
declared contract — is logged (shown in the Ask panel, with the
reason). A supervisor reviews the log and folds a prompt into the
config: declare the field/query, or add an `AskOnlyQuery` entry
(phrases, entity, created-days-ago condition) — and Ask answers
it from then on. For now the log and the config live in the
library's own configuration (the library cannot create a table in
a host); the log's entry shape (`AskPromptCandidate`) is the
contract a future table-backed log keeps, the same migration
path the SQL entity config documents.

## 6e. The standard task set, prompt rules, paste, and the client cache (0.4.0)

**The standard task set.** Ask ships with a standard set of common
tasks, the way a standard library ships common functions —
declared in `ASK_STANDARD_TASKS` (`src/ask.ts`) and in the
contract's agent methods (`AGENT_METHODS`), so a host controls
which are available exactly as it controls every other Ask
method: list the task's method in the contract document's
`agentMethods` to offer it, omit it to withhold it
(`standardTaskEnabled` is the check; Ask names the missing method
when an undeclared task is asked for).

| Task | Method | Gate |
| --- | --- | --- |
| Search the internet | `Ask.WebSearch` | **Online only** — while the client is offline Ask says so and invents nothing; results carry their sources |
| Form handling | `Ask.FormHandling` | Update commands under it carry the supervisor gate, like every Ask update |
| Dictation | `Ask.Dictation` | None — feature-detected; typing and paste always work |
| Export | `Ask.Export` | None |
| Pasted image questions | `Ask.ReadPastedImage` | None |

The demo host serves the two server-side tasks as the
`askWebSearch` and `askAboutImage` dashboard actions
(`DASHBOARD_ACTIONS`); a host implements the same two routes
behind its own search and vision channels, or omits the methods.

**Prompt-engineering rules.** The prompts Ask itself sends to a
model (web-search and feed distillation, pasted-image questions)
are built by `buildAskPrompt` under the declared rules
(`ASK_PROMPT_RULES`): the instruction comes first as one clear
imperative; context comes only from declared sources — the
contract, the caller's question or pasted item, and retrieved
source text passed in explicitly — and sits in labeled sections
after the instruction; the output is constrained (a fixed shape,
an item cap, URLs and identifiers copied verbatim, never
constructed); and when the context does not contain the answer,
the output says so plainly.

**Prompt configuration (host, no code change).** A host adjusts
Ask's prompt behavior through configuration: its contract
document may carry `askPromptConfig` — the templates (with
`{topic}` / `{question}` placeholders), the included context
(source text, the caller's question), and the rule settings
(item cap, verbatim URLs, the declared-context-only restatement).
`parseContractDocument` merges it over
`DEFAULT_ASK_PROMPT_CONFIG`; `Ask.ConfigurePrompts` in the
method catalog declares the seam. Nothing in the prompt logic
changes when the configuration does. Since 0.4.1 the demo also
edits the same configuration in the app: Settings → "Ask —
standard tasks & prompt configuration" shows the task set with
each task's availability in the copy, lists the rules, and edits
the full configuration in a form; saving calls the
`saveAskPromptConfig` action, which persists it with the
dashboard state, and the server's prompt builder reads the stored
configuration for every prompt it builds (web search, pasted
image, feed). The Ask panel's own "Standard tasks & prompt
rules" section shows the configuration currently in force.

**Paste.** The Ask prompt accepts pasted input: pasted text
lands in the prompt box like typed text, and a pasted image (a
screenshot from the clipboard) attaches to the prompt — on Send,
the typed text is the question about it, or, with no text, Ask
describes it and extracts its text. Images are downscaled on the
client (1024px JPEG) before they are sent or cached.

**The client cache.** Ask keeps a local cache in the browser's
local storage, on the device only: the prompt history (↑ / ↓ in
the prompt walks it), the pasted items (tap one in the panel's
cache section to reuse it), and the recent results (tap to
re-show an answer without refetching — a repeated web search
within the hour is served from the cache and says so). The
panel's "On this device — Ask cache" section shows the counts
and clears it all. Nothing in the cache leaves the device, and
no server state is involved.

**UI standards.** Similar surfaces follow one standard, defined
as the `ui-*` component classes in the app's theme (the library's
CSS-namespace rule in §8 covers them): one primary action
(`ui-btn-primary`), one secondary (`ui-btn-secondary`), ghost and
danger variants, one square icon button (`ui-btn-icon`), one
field box for inputs, selects, and textareas alike (`ui-input`),
one toggle pill (`ui-chip`, accent when `aria-pressed` /
`aria-selected` is true), one micro-label (`ui-label`), one
toolbar bar (`ui-toolbar`), one section card (`ui-section-card`),
and one window title bar (`.window-panel` + `ui-titlebar` /
`ui-titlebar-sm`, the standard dots — red closes, yellow
collapses, green maximizes — and icon-only Maximize/Close
controls in that order) shared by sheets, the Query window, the
query builder, workspace windows, views, and the Ask panel. A
new surface uses these classes; it does not invent its own
paddings, radii, or font sizes for a familiar element. The demo's
Settings → Window panels & appearance carries a live "Interface
standards" specimen section.

## 6d. Caller context, ownership, saved views, relationships & filters, export/import, grid engines (0.3.0)

**The caller context is passed from the host MVC app.** The library's
methods — the query methods (`entityController.lookup`,
`lookupField`, `lookupCreated`, and the row filters behind panels,
Query, and Graph), the saved-view helpers, and the views
export/import helpers — take a **caller context** as an input:

```ts
interface CallerContext {
  user: string;        // the logged-in user
  role: string;        // their role
  supervisor: boolean; // the supervisor flag, additional to the role
}
```

The host MVC app supplies all three values from its own sign-in and
claims (the .NET mirror is the `CallerContext` record in
`Contract.cs`). The call passes user, role, and the supervisor flag
**together**; the library receives them and never determines them
itself. Supervisor-gated behavior keys strictly off
`caller.supervisor` as passed.

**Ownership default (created-by).** For a non-supervisor caller,
query results default to the data of their own ownership: a record
passes when its ownership field — usually the **created-by** field —
names the caller (case-insensitive). A record with no creator
recorded passes for everyone (the filter restricts owned records;
it does not hide unassigned ones). Supervisors are never filtered.
The created-by field is declared in the metadata of every demo
table (`createdBy` in `SERVICE_MODEL`, and a "Created by" field in
every record form in `SCREEN_FORMS`), and the demo mock data
carries it, so the filter can be tested against the metadata as
shipped. Field resolution (`ownershipFieldFor`): the saved filter
configuration wins; then the entity's contract declaration
(`ownershipField` on the entity — `null` declares no filter); then
the behavior default (`DASHBOARD_BEHAVIOR.ownership.defaultField`,
`createdBy`, when the entity declares that field).

**Configurable per entity — Settings → Relationships & filters.**
The created-by filter added by default is **not locked**: in
Settings, each entity's ownership filter can be pointed at another
declared field or removed entirely ("No ownership filter"). The
same Settings section manages the **relationship mappings**
(from-entity → to-entity via a field, with a description) that
supervisor queries and the metadata views are built from. Both are
stored as configuration data with the dashboard state
(`relationships`, `ownershipConfig` on the save-layout payload);
until mappings are saved, the contract's declared relationships
apply.

**Supervisor saved views.** A supervisor writes queries for the
functions they need — an entity, an optional related entity pulled
in through a relationship mapping, an optional field/text filter,
an optional created-days-ago condition, an optional named SQL
view — and saves them as **saved views in the configuration data**
(`savedViews` on the same payload), NOT as panels. A saved view
opens as a view when needed (the Query window's Saved views list);
a supervisor may also **promote** a saved view to a permanent
panel, which carries the view's query spec plus the view's name as
provenance — the view itself stays in the configuration.
`canAuthorViews(caller)` gates authoring on the supervisor flag.

**The panel user dropdown.** Every row panel carries a user-scope
dropdown (`Panel.ownerScope`). It defaults to the signed-in user —
a non-supervisor's panel starts on their own records, a
supervisor's on **All users** — and the dropdown is open to every
signed-in user: anyone can toggle their panel to any other user or
to **All users**, and the panel then runs under exactly that scope
(`scopedCaller(caller, scope)` — a panel scoped to one user shows
precisely the ownership-filtered results that user would get,
whoever picked the scope). The scoped context is a view scope for
filtering rows only; authorization gates (saved-view authoring,
Ask updates) always read the real caller context, never a scoped
one.

**Export / import — between environments and between users.** The
relationship mappings, the filter configuration, and the saved
views travel together as one JSON file
(`buildViewsExport` / `parseViewsExport` / `mergeViewsImport` in
`src/mvc.ts`; the Settings section downloads and imports it). One
user can export and another import: on import the file's mappings
and filter configuration **replace** the current ones, and its
saved views are **added**, skipping names the importer already
has — each imported view keeps its original owner's name.

**Grid engines — Kendo with a regular-list fallback.** Every
row-rendering panel (table/lookup panels, query-result panels, and
the **Itinerary** panel — a panel type whose stops are
time + text entries) carries a grid-engine setting
(`Panel.gridEngine`): `"list"` — the regular list built into the
dashboard — or `"kendo"` — the third-party Telerik Kendo grid.
Kendo is a **host-registered renderer**: a host that has Kendo
installed and licensed registers its grid component once —

```ts
import { registerGridRenderer } from "@ojaskulkarni/dashboard-ui";
registerGridRenderer("kendo", MyKendoGrid); // receives { rows, columns }
```

— and panels set to Kendo render through it, the Itinerary panel
included. When Kendo is chosen but no renderer is registered (the
package not installed, or not licensed in that copy), the panel
**falls back to the regular list** and says so on the panel; the
rows are the same either way. The library itself never depends on
the Kendo packages.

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

### Deployment-time: role mappings & relationships in the library's structure

Roles, their table/form mappings, and the view/controller
relationships are **set up at deployment/integration time**, in the
structure the library declares — the integrator (ChatGPT, or the
developer) adds them; the library reads them:

- **Relationships** — one `ContractRelationship` per relationship
  (`{ from, to, via, description }`, `RELATIONSHIPS` in `src/mvc.ts`),
  served in the contract document at `GET /api/dashboard/contract`
  (§6b). Add an entry for every foreign-key-style relationship
  between the host's tables (e.g. an order's lines: `{ from: "order",
  to: "orderline", via: "orderId", … }`).
- **Role templates** — one `RoleTemplate` per role (`ROLE_TEMPLATES`
  in `src/mvc.ts`, also carried in the contract document as
  `roleTemplates`): `{ role, name, description, commonEntities,
  templateKey, sampleMasters }`. `commonEntities` names the role's
  most-used tables/forms by contract `kind`. **The mapping
  prioritizes — it never restricts:** by default every table, form,
  and view in the contract is accessible and customizable in the
  panel and the Settings layout, whatever the user's role.
  `sampleMasters` lists the sample entities applying the template
  creates (by name, idempotently) so the role's common forms can be
  tried immediately.
- **Reading the host's views & controllers** — the library reads all
  the host's views and controller relationships from that same
  contract document (service model + screen forms + relationships +
  role templates); anything declared there lights up in the tree,
  Lookup, Query window, and Settings with no library change.
- **Controller actions for Ask** — the contract document also
  declares the host's available controller actions (`agentMethods`).
  Ask works through exactly those declared actions: Ask is allowed
  to do all the actions that the views or the panels provide — and
  nothing outside the declaration. An action the host adds to its
  contract becomes available to Ask with no library change.

## 7a. Panel modes, layout profiles

- **Panel modes.** Every entity-bound panel carries a `mode`
  (`PANEL_MODES` in `src/mvc.ts`): `view` — the MVC view loaded from
  the controller's action, showing only what the view provides (it
  never opens relationship views); `lookup` — a dynamic search
  screen built from the entity's declared fields; `graph` —
  statistics over the entity's fields (pie chart or bars). The list
  is the extension point: a new mode is one entry, one `PanelMode`
  member, one renderer. In the entity-based modes (lookup / graph),
  an entity with declared relationships offers its related entities'
  panels directly — each opens as its own separate panel in the
  layout. The mode is stored on the panel, with the layout.
- **Layout profiles.** A layout profile is the whole layout state as
  one JSON file (`LayoutProfile`, `buildLayoutProfile` /
  `parseLayoutProfile` in `src/mvc.ts`): panels (modes + overlap
  geometry included), density, color scheme, background, layout
  mode, click target, tree and workspace state, entity groups.
  Settings exports and imports it (`Dashboard.ImportProfile`
  validates and applies it server-side), so profiles move between
  users as files today; the same shape is what a replicated profile
  table would store later.

## 8. Theming

The library styles itself with CSS custom properties on `:root`:
`--bg`, `--surface`, `--surface-alt`, `--text`, `--dim`, `--border`,
`--accent`, `--on-accent`, `--radius`. The dashboard's color scheme
(indigo/teal/amber/rose/slate) overrides `--accent`/`--on-accent` at
runtime. Hosts may restyle by redefining the tokens; do not fork the
components to change colors.

**CSS scoping rule**: the library's component styles live under its
own class namespace (the `bs-*` card classes, `window-panel` /
`window-titlebar` / `window-backdrop`, the `mvc-*` form classes,
and the `ui-*` UI-standard classes of §6e)
plus the tokens above. Those class names are internal, not a public
surface: a host must not depend on them, override them, or restyle
by reaching inside them — restyle through the documented tokens
only. Symmetrically, the library does not style the host's elements
outside its own root; if the host app carries global CSS, scope it
away from the dashboard root rather than forking library styles.

**Peer range**: the package declares `react` and `react-dom` at
`^18.3.1 || ^19.0.0` and `recharts` at `^3.0.0` — pin
the host inside those ranges.

## 9. Integration checklist (for the developer / GitHub Copilot Luna 6.0)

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
8. Pass the **caller context** (§6d): wherever the host calls the
   library's query, saved-view, or export/import methods, supply the
   logged-in user, their role, and the supervisor flag from the
   host's own sign-in/claims — together, as one `CallerContext`.
   Verify with two sign-ins: a non-supervisor sees only their own
   records (the created-by filter), a supervisor sees everything,
   can save views in the Query window, and can scope a panel to any
   user from its dropdown. If the host uses the Kendo grid, register
   its renderer once (`registerGridRenderer("kendo", …)`); panels
   set to Kendo without a registered renderer must fall back to the
   regular list.

## 10. Making it specific later

The package is intentionally generic at 0.3.0. To specialize it for a
team's work — rename entities in `SERVICE_MODEL`, bind panels to
entities, add panel types, predefine groups and roles — change the
library, bump the version, publish, and bump the pin in each consuming
app. The controller contract in §3 does not change.

## Host-side configuration & persistence rules

- **Open views in panels** is host-side configuration: set it once when the library is attached to the hosting MVC app. Off means entity views open full-page, like a browser window, while the panel framework keeps running in the background — the dashboard is exactly as the user left it when they return. (The demo app exposes the switch in Settings so the behavior can be tested; in a host it comes from the host's configuration.)
- **Persistence rule:** only windows opened in a panel are persisted — they are part of the saved layout/workspace state and are reloaded on startup for every new browser instance. Anything that opened as a browser window (a full-page view, a report) is never persisted as a window. Do not confuse the two: a new browser window follows the dashboard behavior in that browser by default.
- **Reports** open in a brand-new window (usually a printable PDF, opened by a JavaScript call). The library leaves that flow exactly as the host has it — reports are never redirected into panels.
- **Panel navigation** follows the host's existing MVC flow inside the panel: opening a view replaces/closes the current view in that panel (kept on the panel's history stack), and Back navigates within the same panel — it never leaves the panel. The pure helpers `navigateView` / `backInPanel` in the library implement the rule and are covered by tests.

## The settings file (no database on the desktop)

When the library runs on a desktop host there is no database for its settings, so the settings live in ONE JSON file on the client computer (`dashboard-settings.json`): the library loads it at startup — creating it once, with the start layout, when it does not exist — and the host writes it back whenever a setting changes. The file wraps the layout profile (`{ kind: "dashboard-settings", version, profile }`; `serializeSettingsFile` / `parseSettingsFile` in the library). The same file is shared with other users: they load it and their dashboard takes the same settings. A bare profile JSON parses too, so profiles shared before the wrapper existed still load.

---

# Integrator runbook — linking the library into an existing MVC app (for GitHub Copilot Luna 6.0)

Follow these steps in order. Do not improvise replacements: every name below is the name the library code looks for.

## Step 1 — Copy the code in

1. Copy `library/src/` into the host repo as the npm package `@ojaskulkarni/dashboard-ui` (or vendor the folder and point the host's bundler alias at it). Do not edit the copied files; host-specific code lives in the host.
2. Add `library/dotnet/OjasKulkarni.Dashboard/` to the host solution as a project reference from the MVC web project. It is source, not a DLL — it builds with the host. Do not compile it into a separate assembly. The project targets **net8.0**, so it links into a .NET 8 MVC host as-is, and equally into the settled .NET 10 LTS host (a net10.0 app consumes a net8.0 library unchanged). Do not retarget the library project without the owner's confirmation.
3. Copy `library/sample-host/` only as a reference for the host shape; do not ship it.

## Step 2 — Register and map (Program.cs)

In the host's `Program.cs`, in this order:

```csharp
var builder = WebApplication.CreateBuilder(args);
builder.Services.AddControllersWithViews();
builder.Services.AddDashboardUi();          // OjasKulkarni.Dashboard
var app = builder.Build();
app.UseStaticFiles();
app.UseRouting();
app.UseAuthentication();
app.UseAuthorization();
app.MapControllerRoute(name: "default", pattern: "{controller=Home}/{action=Index}/{id?}");
app.MapDashboardUi();                        // serves the dashboard page + SPA fallback
app.Run();
```

`AddDashboardUi` / `MapDashboardUi` are in `DashboardUi.cs`. The host's own menus, layout, and auth are untouched: the library adds exactly ONE menu — the Settings menu — and nothing else.

## Step 3 — Expose the contract endpoint

The dashboard reads everything it shows from ONE endpoint the host implements:

```
GET /api/dashboard/contract  →  ContractDocument (JSON)
```

Return: `entities` (each with `kind`, `table`, `label`, `fields[]` — field: `name`, `label`, `type`, `options?`, `section?`), `forms` (the `SCREEN_FORMS` equivalents: entity, `formClass`, `searchPanel: true`, fields), `relationships` (`from`, `to`, `via`, `label`), `roleTemplates` (role → `commonEntities`, `templateKey`, sample entities), and `agentMethods` (the controller actions Ask may call — Ask can do exactly what the views/panels offer, nothing more). Mirror the shapes in `Contract.cs` exactly; `parseContractDocument` in the library validates and fills defaults, so a host-added table lights up in the tree, Lookup, and Query window with no library change.

## Step 4 — Wire the settings file

There is no database for library settings on the desktop host. On startup the host reads `dashboard-settings.json` (creating it once, from the start layout, when missing) and passes the parsed profile to the dashboard; on every settings change the client posts the new profile and the host writes the file back. Use `serializeSettingsFile` / `parseSettingsFile` from the library — never hand-roll the JSON shape. The same file is shared with other users.

## Step 5 — Wire Ask (the agentic bridge)

Ask posts intents to the bridge dispatcher (`AskBridge.cs`): each intent names one of the contract's `agentMethods` (e.g. `Masters.Save`, `Forms.SearchPanel`, `Dashboard.ApplyRoleTemplate`). The bridge validates the method against the contract, checks the host's antiforgery token and the signed-in user's claims, then invokes the same controller action the panel would. Do not give Ask its own data path.

## Step 5a — Pass the caller context (from the host)

The library never works out who is calling. Wherever the host calls the library's query methods (Lookup and its variants, the table-row filters), the saved-view helpers, or the views export/import helpers, pass a `CallerContext` built from the host's own sign-in: `user` (the logged-in user), `role` (their role), and `supervisor` (the supervisor flag, additional to the role) — all three together, from the host's claims, on every call. The .NET mirror is the `CallerContext` record in `Contract.cs`. With it, a non-supervisor's query results default to their own ownership (the created-by field declared in every table's metadata); a supervisor's saved views live in the configuration data and can be promoted to panels; and each panel's user dropdown scopes that panel — it defaults to the signed-in user, and any signed-in user can toggle it to another user or to all users. See §6d.

## Step 6 — Verify before calling it done

1. `dotnet build` the host solution — zero errors.
2. `bun test` in the library folder — all suites pass.
3. Open the dashboard: the tree shows the host's tables; a record click opens its form in a panel (Overlap) with the Search panel at the top of the form; Settings → Windows lists open windows; reload the page — the layout, the active panel, and open panel windows return as left; a closed panel stays closed.
4. Run a report from a menu: it opens in its own new browser window (printable PDF) — never inside a panel. That is correct behavior, not a bug.

## Maintenance (also for GitHub Copilot Luna 6.0)

- **Add a table/entity:** add it to the contract endpoint (Step 3) with its fields and relationships. Nothing else changes — tree, Lookup, Query, panel modes, and Ask pick it up from the contract.
- **Add a field to a form:** add it to the form's field list in the contract (and the MVC view's model). The panel form, its Search panel, and the Query window all gain the field from the one declaration. Fields beyond the entity's own columns are stored as extended-profile lines in the record's detail — no schema migration.
- **Ownership & views:** the created-by ownership filter, the relationship mappings, and the saved views are user configuration (Settings → Relationships & filters; the Query window's Saved views), stored with the layout payload — never library code. They travel between environments and between users as one JSON export from that Settings section; do not hand-edit the exported file's shape (the library validates it on import).
- **Add a role:** add a `roleTemplates` entry (role name, its most-used entities, a template key, sample entities). Roles prioritize; they never restrict — every table stays accessible.
- **Upgrade the library:** replace `library/src/` and `library/dotnet/` with the new version, read `UPGRADING.md` for the version-marker notes, rebuild, re-run Step 6. Host code (contract endpoint, settings file, Program.cs wiring) does not change unless UPGRADING.md says so.
- **Never** fork the library files to fix a host problem: host behavior belongs in the contract endpoint or the host's controllers.
