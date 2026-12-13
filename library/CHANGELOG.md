# Changelog — @ojaskulkarni/dashboard-ui

## 0.3.2 — 2026-12-13

Compile-time optimization and integration diagrams. No behavior
change: the emitted `dist` output is byte-identical to 0.3.1.

- **Faster library builds**: the shipped `tsconfig.json` now sets
  `types: []` (no ambient `@types` auto-inclusion — the check was
  parsing 126k lines of definitions for a library that imports
  none of them), drops the DOM lib (the sources use no DOM APIs),
  and turns on `incremental` (repeat builds re-check only what
  changed). Full typecheck ~2.8 s → ~1.6 s cold / ~1.2 s warm;
  emit build ~3.1 s → ~1.8 s cold / ~1.0 s warm.
- **Faster host builds**: the .NET project ships with the SDK
  analyzers off for this project (contract + metadata only; the
  analyzers only produced diagnostics, so the emitted code is
  unchanged), and INTEGRATION.md's new Build performance note
  tells integrators to consume the built package — or keep the
  sources under the shipped tsconfig — instead of folding `src/`
  into the host app's program.
- **Diagrams in INTEGRATION.md**: an integration architecture
  diagram (host MVC app, the two `Program.cs` calls, contract
  discovery, fallback serving, package consumption) and a
  detailed UI flow diagram (contract load, caller context, tree,
  panel modes and the user-scope dropdown, record forms, the
  Query window and saved views, Ask and its supervisor
  guardrail, layout persistence) — both as Mermaid sources in
  the Packaging section, next to the build-performance note.

## 0.3.1 — 2026-12-13

The panel user-scope dropdown is open to everyone.

- **User-scope toggle for non-supervisors**: every row panel's
  user dropdown still DEFAULTS to the signed-in user — a
  non-supervisor's panel starts on their own records — but it is
  no longer locked to them. Any signed-in user can toggle a panel
  to any other user or to All users, and the panel runs exactly
  that scope (`scopedCaller` now honors the selection for every
  caller; previously it was inert for non-supervisors). The
  scoped context is a view scope for filtering rows only —
  saved-view authoring and Ask update gates still read the real
  caller, so opening the toggle grants no supervisor capability.

## 0.3.0 — 2026-12-13

Ownership, supervisor views, and the Kendo seam.

- **Caller context**: the library's query, saved-view, and
  export/import methods take the logged-in user, the role, and the
  supervisor flag together — passed from the host MVC app, which
  supplies them from its own sign-in and claims; the library
  receives them and never determines them itself (`CallerContext`
  in `src/types.ts` / `Contract.cs`).
- **Ownership default**: non-supervisor query results default to
  the caller's own ownership — the created-by field, declared in
  every demo table's metadata and carried by the mock data so the
  filter is testable as shipped. Configurable per entity (another
  field, or no filter) in Settings → Relationships & filters;
  supervisors are never filtered; unrecorded-creator records stay
  visible to everyone.
- **Supervisor saved views**: supervisors write queries (entity,
  related entity through a relationship mapping, filters) and save
  them as views in the configuration data — not panels. A view
  opens when needed and can be promoted to a permanent panel.
- **Relationship mappings in Settings**: the mappings and the
  per-entity filter configuration are managed in one Settings
  section and stored with the layout payload; contract defaults
  apply until mappings are saved.
- **Export/import**: mappings, filter configuration, and saved
  views travel as one JSON file — between environments and between
  users (mappings/config replace; views merge-add by name, keeping
  their original owner).
- **Panel user dropdown**: every row panel carries a user-scope
  dropdown defaulting to the signed-in user; a supervisor can
  scope the panel to any one user or all users.
- **Kendo grid for all panels, with fallback**: panels (including
  the new **Itinerary** panel) choose the regular list or the
  Telerik Kendo grid; Kendo renders through a host-registered
  renderer, and without one the panel falls back to the regular
  list and says so. The library takes no Kendo dependency.
- **Standalone**: verified this round — no runtime dependencies,
  no imports outside the package, the .NET project references only
  the ASP.NET Core framework. 141 library tests pass (16 new).

## 0.2.0 — 2026-12-13

The corrected-layout release.

- **Layout model**: the Data Tree is a thin dock on the left (not a
  panel, and nothing is titled a "preview"); panels open on the
  desktop on the right; the Query View is a default panel of its own
  with its own View-menu toggle; every open panel carries its own
  Close, and Close on a form always returns to the dashboard. Layout
  modes are Docked / Stacked / Desktop / **Overlap** — in Overlap,
  panels and windows float on the desktop at their saved geometry
  (drag by the title, resize by the corner, click to bring to front),
  and Maximize/Restore toggles between full screen and the exact
  previous overlap position and size.
- **Roles & the Ask guardrail**: a normal user is read-only on the
  queries they are allowed (charts included). Ask is query-only by
  default — it answers the specified queries (the declared entity
  queries behind the master data view, plus declared **Ask-only
  queries**) and refuses update commands. The library's supervisor
  flag (`DASHBOARD_BEHAVIOR.supervisor`, `supervisorMode`) is the
  one role switch: on, the master data view shows every entity with
  its relations, panels show the table and fields behind their
  view, and Ask's update commands are enabled (strictly through
  that role; off by default). The master data view otherwise shows
  only the entities configured to show (`showInMasterView`; the
  demo's Activity is configured out of the view but stays fully
  queryable). Ask keeps a **prompt log** of questions the specified
  queries couldn't answer, shown in the Ask panel, for a supervisor
  to fold into the query config.
- **Panel modes** are the panel's contract — View / Lookup / Graph /
  Search — labeled and switchable on the panel itself, including in
  the maximized overlay's fixed header. Search covers every declared
  field; Lookup and Search results show the record's declared
  fields, not just its name.
- **Table-only and SQL-configured entities**: the generic table
  endpoint (`queryEntityTable`) resolves the entity from the
  contract's master list, validates the field (and the view key)
  against the declaration, and runs the entity's predefined SQL
  server-side (`:text` / `:limit` bound as parameters). Multiple
  named views drive an automatic view selector; `printUrl` in the
  config makes the Print button appear beside Open; **Graph mode can
  declare its own query** (`sqlQuery.graph`, with its own views) and
  falls back to the entity's base query when it doesn't. The SQL
  config stays a JSON of its own, separate from the dashboard
  settings JSON, read server-side through one accessor
  (`sqlQueryFor`) so a shared config table can replace the file
  later without restructuring.
- **Per-entity form URL templates** with `{id}` / `{key}`
  substitution, open-in-panel or open-in-window, plus an optional
  print URL template; when a form opens in a panel, Ask works
  through it by voice ("go to next line", "add this text …").
- **Ask**: one shared conversation + activity state across the main
  Ask panel and the compact Ask prompt inside the Data Tree dock;
  the dock's activity feed mirrors everything the app does (menu
  clicks, panels and windows opening and closing, layout switches,
  records opening) and what is open and active. The mic is icon-only;
  dictation and spoken replies are functional.
- **Robustness**: the workspace-window save cap that failed saves
  ("at most six items") is raised to 24; table-backed panels and the
  Query panel show loading and error states with Retry; keyboard
  shortcuts (`?`, Alt+1…4, Alt+T, Alt+Q, Esc); a print stylesheet.
- **Internal behavior rules** (overlap cascade, restore returns to
  the saved geometry, close cascades to linked panels) live in the
  library's internal config (`DASHBOARD_BEHAVIOR`), not in Settings.

## 0.1.0 — first versioned source release

The full contract: MVC endpoint map, dashboard actions, declared
form metadata, the agentic interface, one-call registration for
standalone MVC hosts, contract discovery, and the sample host. See
UPGRADING.md for the per-version notes.
