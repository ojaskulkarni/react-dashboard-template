# Upgrading @ojaskulkarni/dashboard-ui

The library ships as **source**, not as a compiled package: upgrading
means copying the new source over the old in your repo (the JS package
source and `dotnet/OjasKulkarni.Dashboard/`), then rebuilding. Because
there is no binary compatibility promise to lean on, the version
marker is how you know what you have:

- JS: `DASHBOARD_UI_VERSION` in `src/index.ts`.
- .NET: `DashboardUi.Version` in `dotnet/OjasKulkarni.Dashboard/DashboardUi.cs`,
  mirrored by the `Version` in the `.csproj`.

The two markers always match. Check this file for the notes on your
version jump before rebuilding; contract changes are called out
explicitly, and anything not mentioned here is additive or internal.

## 0.8.6 — Shell fill, maximize = shell box, resize recompute, saved-view delete

The library ships as source, as before; copy the new source over
the old and rebuild. What changes for a host:

- **Stretch the engine shell to its container**: the app
  layout must give the Dockview wrapper the desktop region's
  full box — a flex height chain (page root `flex min-h-screen
  flex-col`, main `flex-1 min-h-0`, the tree/desktop row
  stretched, the desktop section a flex column, the engine
  wrapper `flex-1 min-h-0`). A fixed pixel height on the
  wrapper (the pre-0.8.6 layout) leaves the shell occupying
  only part of the region, and no maximize geometry can fill a
  box the shell itself does not fill. Keep the old height as a
  `minHeight` if short viewports should grow-and-scroll
  instead of shrinking the desktop.
- **Maximize targets the shell box; the 0.8.5 two-box
  measurement retires**: with the shell filling its container,
  measure ONE box (the shell) and build the request with
  `maximizedRequestGeometry(shell, shell)`; run the correction
  loop (`nextMaximizeCorrection`) against that same box. A
  host still carrying the 0.8.5 visible-area target should
  drop it — against a filling shell the two boxes are the
  same, and targeting anything else reopens the bottom-edge
  shortfall.
- **Hold the maximize as a session and re-apply on resize**:
  capture with `floatingMaximizeSession(panelId, restore,
  area)`; observe the desktop-area element with a
  ResizeObserver and, while a session is live, re-anchor with
  `remaximizedRequest(session, shell, shell)` whenever the
  shell's size changes (track the last-applied size so the
  observer's initial fire is a no-op), then run the correction
  loop as usual. Restore with `sessionRestoreGeometry(session,
  area)` — exact at the capture size, clamped only when the
  area's size changed. Hosts that skip the observer keep the
  pre-0.8.6 defect: a maximized panel frozen at its
  maximize-time size when the container resizes.
- **Saved-view delete**: `removeSavedView(savedViews, id)` is
  the pure rule behind Settings' new per-view Delete (two-step
  confirmation, persisted through the normal savedViews
  layout save). Hosts rendering their own Settings should
  offer the same control; the Query window's supervisor-only
  delete is unchanged.

## 0.8.5 — Maximize top edge, scope line, dialog layer, save-query refresh

The library ships as source, as before; copy the new source over
the old and rebuild. What changes for a host:

- **Maximize targets the visible desktop area, correction
  loops**: measure BOTH boxes — the engine shell (the
  coordinate space requests convert through, as in 0.8.4) and
  the visible desktop element (the box the maximized panel
  must fill). Build the request with
  `maximizedRequestGeometry(visibleArea, engineArea)` and run
  the correction as a bounded loop: measure the live overlay,
  step with `nextMaximizeCorrection(requested, live,
  visibleArea)` (null = every edge within a pixel, stop),
  re-anchor, re-measure next frame, at most four steps. A host
  that targeted the shell box alone keeps the demo's defect:
  top edge exactly one title-bar height too high.
- **Scope line from the effective caller**: render the panel
  Scope line with `ownerScopeLine(caller, panel.ownerScope)`
  and the dropdown value with
  `effectiveOwnerScopeValue(caller, panel.ownerScope)`, where
  `caller` is the same effective caller context the header /
  counts read (demo override included). Subscribe the scope
  component itself to your supervisor-toggle signal so it
  flips live in every hosting (portal, workspace, stacked).
- **Dialog layering**: floating panels sit at z 400 + 2 per
  panel. Put modal dialogs/sheets above that layer (the demo
  wiring uses 1500; Ask 600), below the app menus (backdrop
  1990, open-menu header 2000). A z-50 dialog renders behind
  floating panels.
- **Save query in one save**: the builder's save callback now
  carries spec + named view together; persist the panel list
  and the saved-views list in ONE layout mutation and update
  the client cache optimistically, so the panel re-filters in
  the same interaction. Two back-to-back saves race.
- **Default startup layout (new)**: `DASHBOARD_BEHAVIOR.startup`
  declares what a fresh dashboard (no saved layout) opens with —
  Docked mode, four chart panels — with per-role overrides in
  `byRole`, resolved from the host's `CallerContext` by the new
  `defaultStartupFor` / `resolveStartupLayout` rules (exact role
  match → `"supervisor"` entry for supervisor callers → base
  default; unknown roles fall back to the base). Apply it only
  when creating state: a saved layout is returned untouched and
  always wins. See INTEGRATION.md §5a, "Default startup layout".
- **`QuerySpec.conditions` is required** (was optional): every
  construction site already sets it; a host object literal
  omitting it now fails typecheck — add `conditions: []`.
  Runtime behavior is unchanged; the `conditions ?? []` port
  deviation is no longer needed.

## 0.8.4 — Maximize self-correction, sub-view persistence, Esc, context-menu layer, query builder, front rule

The library ships as source, as before; copy the new source over
the old and rebuild. What changes for a host:

- **Measure the engine's shell for floating geometry**: the
  desktop area a host measures for cascade / maximize / restore
  must be the box of the element the engine positions overlays
  against (the shell element), not a wrapper around it — under
  host chrome the two boxes differ, and geometry converted
  against the wrapper lands off the real area (0.8.3's demo
  failure). The demo wiring queries the shell inside the desktop
  element and falls back to the element itself. Hosts should
  also apply the new self-correction: after a maximize
  re-anchor, measure the live overlay against the area on the
  next frame and apply `correctedFloatingGeometry` once if any
  edge is off — it is the identity when the first attempt was
  exact.
- **Form panel descriptors gain `subView`** ("layout" | "form",
  optional): a host that renders record panels with layout/form
  sub-views should persist the current sub-view on the
  descriptor (it travels in the v3 envelope via
  `sanitizeFormPanels`) and restore it on load. Absent keeps the
  pre-0.8.4 landing behavior; old payloads are unaffected.
- **Escape rule changed**: `escapeClosesPanel` now takes
  `{ overlayOpen, askOpen, activePanelId }` — the `typing` veto
  is gone. A host's keyboard layer should pass whether a menu /
  dialog / engine popover is open (those take Escape first) and
  close the active panel otherwise, whatever field has focus.
- **Context-menu layer**: a host using the dashboard theme gets
  the tab context menu above floating panels from the theme's
  `.dv-popover-anchor > div` rule; a host with its own theme
  must raise the popover wrapper above its floating layer the
  same way (the popup service sets the wrapper's z-index inline
  at the overlay base, so the raise needs `!important`).
- **Query values are keyed by declared field names**: hosts
  building row values for conditions must key core columns by
  the declared names (`dateLabel`, `timeLabel`, `masterId`, …),
  never display aliases, and parse detail extras through
  `parseDetailFieldValues` with every label a field is known
  by. `savedViewFromQuery` builds the named view a builder
  "Save query" persists; `parseViewsExport` now preserves a
  view's `conditions` (imports previously dropped them).
- **Opened panels come to the front**: hosts implementing the
  facade should apply `bringPanelToFront` semantics on open /
  focus / restore — the opened panel is front-most and active;
  a restore puts the saved active panel in front.
- **Menu dropdowns** in the demo cap their height and
  wheel-scroll (`overflow-y-auto` + `overscroll-contain`); a
  host's own menus should do the same. Close-all / close-others
  and settings persistence are unchanged.

## 0.8.3 — Desktop-area geometry, exact restore, menus above panels

The library ships as source, as before; copy the new source over
the old and rebuild. What changes for a host:

- **Measure the desktop area; never assume its origin**: the
  engine module's new desktop-area rules (`DesktopArea` and the
  `…InArea` geometry functions in the engine module) take the
  desktop element's measured bounding box — position AND size, in
  page coordinates — and compute cascade slots, clamping,
  maximize fill, and restore against that box. A host whose
  chrome offsets the desktop from the page origin (a top bar, a
  sidebar) MUST route floating geometry through these rules (or
  convert with `desktopSpaceGeometry` / `pageSpaceGeometry` at
  the boundary): the 0.8.2 width/height-only rules silently
  assume the area starts at the page's 0,0, which placed panels
  under the top bar and ended maximized panels short of the
  desktop's bottom on the hosted demo. The 0.8.2 functions are
  unchanged for area-relative callers.
- **Capture restore geometry from the live element**: a floating
  panel's pre-maximize geometry should be read from its rendered
  overlay element measured against the desktop area at the
  moment of maximizing, and handed back unchanged on restore —
  not reconstructed from the engine's serialized arrangement.
- **Panel layer vs menus**: the dashboard bounds the
  floating-panel layer by overriding `--dv-overlay-z-index` to
  400 on the engine's SHELL element (`.dv-shell`, with higher
  specificity than the theme's own rule): the engine's theme
  declares the variable as 999 on the shell, the overlay host
  hangs off the shell, and custom properties inherit from the
  nearest declaring ancestor — so declaring the variable on the
  theme class or a wrapper further up has no effect on the
  overlays. The host's open menus must then render above that
  layer — noting that a menu's own z-index is capped by any
  ancestor stacking context (the demo's sticky header), so the
  demo lifts the HEADER to z-2000 while a menu is open (above
  the engine layer even at its unpinned 999 base). A host
  with its own chrome should do the same, or its dropdown items
  under a floating panel will not be clickable.
- **"Cascade panels"** also appears in the View menu (it remains
  in Settings). Close-all / close-others behavior is unchanged
  from 0.8.2.

## 0.8.2 — Overlap fullscreen fix + close-all panels

The library ships as source, as before; copy the new source over
the old and rebuild. What changes for a host:

- **Floating (Overlap) maximize is the dashboard's own now**: the
  pinned Dockview 7.0.4 maximizes grid groups only, so a host that
  floats panels must not rely on the engine's maximize for them.
  The engine module's new pure geometry rules
  (`maximizedFloatingGeometry`, `restoredFloatingGeometry`,
  `clampFloatingGeometry`) define the pair — fill the visible area;
  restore to the exact held geometry, clamped if the area shrank —
  and the demo wiring holds the pre-maximize geometry per panel
  and re-anchors the group through `addFloatingGroup`. Hosts with
  their own floating chrome should do the same; grid maximize is
  unchanged.
- **Cascade clamps to the viewport**: `cascadeFloatingGroups`
  takes optional `viewportWidth` / `viewportHeight` on
  `CascadeOptions`; pass the desktop area's live size and every
  cascaded group lands fully inside it. Omitting the viewport
  keeps the pre-0.8.2 slot math exactly.
- **Bulk closes on the facade**: `PanelEngineFacade` gains
  `closeAllPanels()` and `closeOtherPanels(keepPanelId)`, each
  closing through `closePanel` (never a bulk removal), with the
  target sets exported as `panelIdsForCloseAll` /
  `panelIdsForCloseOthers`. Hosts implementing the facade add the
  two methods; the demo wires them to the View menu's "Close all
  panels", the Data Tree's "Open forms" Close all, and the tab
  context menu (`getTabContextMenuItems`: "Close others" /
  "Close all", dashboard-wide). No contract, payload, or settings
  changes; the pinned Dockview peers are unchanged.

## 0.8.1 — Dead-code removal (CI typecheck fix)

The library ships as source, as before; copy the new source over
the old and rebuild. Nothing changes for a host: this patch only
removes an unused helper (`descriptorForLegacyScreen`) and its
sole-purpose type alias from the client app, so the repo's client
typecheck (`noUnusedLocals`) passes. No API, contract, or behavior
changes.

## 0.8.0 — Workspace windows onto Dockview

The library ships as source, as before; copy the new source over
the old and rebuild. What changes for a host:

- **Second engine removal**: the hand-rolled MDI workspace-window
  manager is gone. Forms (record forms, declared forms such as the
  Example form, Settings, Query views) open as Dockview panels in
  the same engine instance as the dashboard panels, through the
  engine's `formPanel` content component. A form is exactly one
  panel with one title bar — the old per-view ViewFrame bar no
  longer exists. Hosts with their own workspace-window chrome
  should delete it and open forms through the form-panel API
  (`formPanelForRecord` / `formPanelForForm` / `formPanelForSettings`
  + `formPanelAction`) instead.
- **Layout payload v3**: `DockviewLayoutEnvelope.version` is now
  3 and the envelope carries `formPanels`. `serializeDockviewLayout`
  takes the form-panel list as its third argument. v2 and v1
  payloads migrate on read (arrangement and active panel carry
  over); corrupt or future-version payloads reset gracefully, as
  before. Hosts that persist the envelope opaquely need no change.
- **Legacy workspace state migrates once**: a host still holding
  pre-0.8.0 `workspaceState` folds it in on first load with
  `migrateWorkspaceToFormPanels` (open windows only, de-duplicated
  by content-derived panel id), saves the result into the v3
  envelope, and clears the legacy state. The `workspaceState`
  field remains in the contract as the migration source; new
  writes should leave it empty.
- **Panel API otherwise unchanged**: the facade, the contract
  types, and the pinned Dockview peers (7.0.4, MIT core only) are
  exactly as in 0.7.0. No new settings; form-window behavior is
  internal config (`DASHBOARD_BEHAVIOR.ui.formsOnDockview`,
  `ui.singleTitleBarPerForm`, `panelEngine.layoutPayloadVersion: 3`).

## 0.7.0 — Dockview panel engine

The library ships as source, as before; copy the new source over
the old and rebuild. What changes for a host:

- **New pinned peers**: the host's UI layer now needs `dockview`
  and `dockview-react` at EXACTLY **7.0.4** (declared as peers in
  the library's package.json; the demo's root package.json carries
  the same pins as direct dependencies). MIT core only — do not
  add dockview-enterprise. Engine bumps are deliberate: a new
  Dockview version is adopted only after the full library test
  suite passes against it.
- **Layout payloads are versioned (v2)**: the panel list your host
  persists (through `saveLayout`) is written as a v2 envelope, and
  `saveLayout` accepts a new optional field, `dockviewLayout` —
  the engine's serialized arrangement (opaque JSON string,
  arrangement only). Hosts that persist layout state opaquely need
  no change: v1 payloads migrate on read, and a missing
  `dockviewLayout` simply means the arrangement is rebuilt from
  the panels. `DashboardData.dockviewLayout` is optional in the
  contract for the same reason.
- **Panel API is unchanged**: the facade (`PanelEngineFacade`,
  the dashboard's open / focus / close operations, the contract
  types) is exactly as in 0.6.0 — Dockview never appears in it.
  Hosts with their own panel chrome should move their controls
  into the framework's header-action slots and drop hand-rolled
  drag / resize / z-order code, as the demo did.
- **Behavior notes**: the renderer must be configured
  always-mounted (`defaultRenderer: "always"`) or form state will
  be lost on panel switches; maximize/restore and close are the
  framework's own; cascade is the facade routine
  (`cascadeFloatingGroups`), not a framework feature. Mobile is
  dropped for this release — the engine round is desktop-first,
  and a separate mobile portal is the later route.

## 0.6.0 — Usability refinement round

The library ships as source, as before; copy the new source over
the old and rebuild. What changes for a host:

- **Settings surface**: the demo's Settings sheet is restructured
  into an everyday surface plus one "Advanced & configuration"
  disclosure. No setting was removed and no persisted key changed
  — hosts that render their own Settings can keep their layout;
  hosts mirroring the demo's should adopt the split (INTEGRATION.md
  documents which sections moved).
- **Ask behavior change (visible)**: save/update commands from Ask
  now require an explicit confirmation before they run
  (`ASK_CONFIRMATION`). Hosts with their own Ask surface must park
  mutations the same way; read-only commands are unaffected. The
  supervisor guardrail still refuses first where updates are not
  allowed.
- **Contract tightening**: `Panel.span` is `1 | 2` everywhere —
  the demo server schema now validates the union instead of any
  number. Hosts persisting spans outside 1–2 (none are known)
  would fail validation.
- **Package entry point**: `exports` / `main` / `module` point at
  `./dist/index.js`. If your copy already carries the CI fix, this
  matches it; nothing to do.
- **Additive**: new helpers (`panelIsPlaced`,
  `overlapPanelGeometry`, `bringPanelToFrontPatch`,
  `openFormEntries`, `pushPanelSnapshot`, `popPanelSnapshot`),
  `ASK_DICTATION`, and the `DASHBOARD_BEHAVIOR.ui` behavior block.
  No endpoint, DTO, or persistence changes.

## 0.5.0 — Recharts v3; library typecheck fix

One breaking change: **the recharts peer range is now `^3.0.0`**
(Recharts 2.x is end-of-line). Upgrade the host's recharts to a
3.x release before rebuilding; the chart panels use only
`PieChart` / `Pie` / `Cell` / `Tooltip`, which carry over
unchanged, so no host chart code changes are expected.

- **Library typecheck**: `src/mvc.ts` no longer relies on ambient
  DOM types for `localStorage` — it compiles under the package's
  own lean tsconfig on a clean machine. No behavior change, no
  contract change.

## 0.4.1 — Prompt configuration in Settings; Ask panel on the window standard

Additive; no breaking changes. Copy the new source over and rebuild.

- **New action (demo hosts)**: `saveAskPromptConfig` persists the
  `AskPromptConfig` with the dashboard state (the demo stores it in
  a new `ask_prompt_config` column — migration 0019); the server's
  prompt builder reads the stored configuration for every prompt.
  Hosts that configure prompts only through the contract document
  do not need the action.
- **Ask panel chrome**: the panel renders with the standard window
  classes; no contract change.

## 0.4.0 — UI standards, the standard task set, paste, the client cache, prompt configuration

Additive; no breaking changes. Copy the new source over and rebuild.

- **New contract surface (all optional)**: the `Ask.*` agent
  methods (omit any from your contract document's `agentMethods`
  to withhold that standard task) and the contract document's
  `askPromptConfig` (partial; merged over the defaults by
  `parseContractDocument`). Hosts that serve the demo's action
  names add `askWebSearch` / `askAboutImage` routes for the two
  server-side tasks, or omit their methods instead.
- **New exports**: `ASK_STANDARD_TASKS`, `standardTaskEnabled`,
  `askTaskUnavailable`, `parseWebSearchRequest`,
  `ASK_WEB_SEARCH_OFFLINE`, `ASK_PROMPT_RULES`,
  `AskPromptConfig`, `DEFAULT_ASK_PROMPT_CONFIG`,
  `mergeAskPromptConfig`, `buildAskPrompt` (all from `src/ask.ts`).
- **Styling**: the demo app's theme gains the `ui-*` standard
  classes; hosts restyle through tokens as before (§8's scoping
  rule now names the `ui-*` namespace).

## 0.3.2 — compile-time optimization and diagrams

No behavior or contract changes — copy the new source over and
rebuild. The emitted JS/declarations are byte-identical to 0.3.1.

- **Take the new `tsconfig.json` with the sources.** It adds
  `types: []`, drops the DOM lib, and enables `incremental`. If
  your copy of the library sources carries files of your own that
  use DOM APIs or ambient `@types`, keep them out of the library
  folder's program (or extend a copy of the config for them) —
  the shipped config intentionally covers the library's sources
  only.
- **The .NET project now disables SDK analyzers for itself**
  (two properties in the `.csproj`). Host builds get faster;
  nothing about the compiled output changes. Delete the two
  properties if you want analyzer diagnostics for the library
  project.
- **INTEGRATION.md gained** a Build performance note and two
  Mermaid diagrams (integration architecture; UI flow) in the
  Packaging section — orientation for the next integrator, no
  action required.

## 0.3.1 — the user-scope dropdown opens to every caller

A behavior change only — no contract, payload, or host-code
changes; copy the new source over and rebuild:

- **`scopedCaller` honors the panel scope for every caller.**
  In 0.3.0 the panel user dropdown was locked for
  non-supervisors (their scope selection was inert). In 0.3.1
  the dropdown still defaults to the signed-in user, but any
  signed-in user can toggle a panel to another user or to all
  users, and the panel runs that ownership scope. Hosts that
  implemented their own scope handling to the 0.3.0 rule should
  drop it and use `scopedCaller` as shipped. Authorization is
  unchanged: saved-view authoring and Ask updates still gate on
  the REAL caller's supervisor flag — never pass a scoped
  context to those gates.

## 0.3.0 — caller context, ownership, saved views, Kendo seam

0.3.0 ships as **additive contract changes only** — no removed
actions, no renamed fields; a 0.2.0 host upgrades by copying the new
source over and rebuilding:

- **Caller context (host action required).** The query methods
  (`entityController.lookup` / `lookupField` / `lookupCreated`), the
  saved-view helpers, and the views export/import helpers now take a
  `CallerContext` — `{ user, role, supervisor }` — passed by the
  host MVC app from its own sign-in and claims. The library never
  determines the caller. Hosts calling the lookup methods directly
  must add the argument (the .NET mirror is the `CallerContext`
  record in `Contract.cs`). See INTEGRATION.md §6d.
- **Ownership default.** A non-supervisor caller's query results
  now default to their own ownership — the records whose created-by
  field names them. `createdBy` is declared in every demo table's
  metadata (entity fields + every record form) and carried by the
  mock data. The filter is configurable per entity in Settings →
  Relationships & filters (`ownershipConfig` on the save-layout
  payload) and removable per entity; supervisors are never
  filtered, and records with no creator recorded stay visible.
- **Relationship mappings & saved views are configuration data.**
  `relationships` and `savedViews` join the save-layout payload
  (both optional; absent = contract defaults / no views). Saved
  views open as views from the Query window and can be promoted to
  permanent panels. The three travel together as one JSON
  export/import (Settings → Relationships & filters), between
  environments and between users.
- **Panels gain two optional fields:** `ownerScope` (the panel's
  user dropdown: a supervisor scopes the panel to one user or all
  users; it defaults to the signed-in user) and `gridEngine`
  (`"list"` | `"kendo"`). A new panel type, `itinerary`, renders
  time + text stops. Query specs gain optional `related` and
  `savedView` provenance fields.
- **Kendo is a host seam, not a dependency.** The library declares
  no Kendo dependency: a host with Kendo installed and licensed
  registers its grid via `registerGridRenderer("kendo", …)`;
  panels set to Kendo without a registered renderer fall back to
  the regular list. The package still declares **no runtime
  dependencies** — the library stands alone, pluggable into any
  MVC app through the contract.

## 0.2.0 — corrected layout, SQL entities, shared Ask

- **Additive contract changes only** — no removed actions, no renamed
  fields; a 0.1.0 host upgrades by copying the new source over and
  rebuilding:
  - `LayoutMode` gains `"overlap"`. Panels already carried overlap
    geometry (`posX`/`posY`/`winWidth`/`winHeight`/`z`); the Overlap
    layout now renders it. Maximize is an overlay state and never
    writes the saved geometry, so Restore returns a panel/window to
    its exact previous overlap position and size.
  - `SqlEntityConfig` gains optional `graph` — Graph mode's own
    query (SQL + views). The generic table endpoint accepts
    `purpose: "lookup" | "graph"` and `view`, returns
    `views` / `activeView`, and `DashboardApi.queryEntityTable`
    matches. Without a `graph` config, Graph uses the base query.
  - The workspace-state window cap is 24 (was 6 — the old cap failed
    saves with "the layout window must have at most six items").
- **Behavior rules moved in-house**: how the dashboard itself
  behaves (overlap cascade origin/step, restore semantics, close
  cascading to linked panels) is the library's internal config,
  `DASHBOARD_BEHAVIOR` in `src/mvc.ts` — not a Settings surface and
  not part of the settings JSON. Hosts do not expose it.
- **Ask**: the conversation and the activity feed are one shared
  store across the Ask panel and the Data Tree dock prompt. A host
  embedding the tree gets the dock prompt by passing `onAskSubmit`
  to the tree; the activity feed is fed through `pushActivity`.

## 0.1.0 — first versioned source release

- The full contract: MVC endpoint map (one controller per entity —
  Index / Details / Create / Edit / Delete / Lookup), dashboard actions
  (getDashboard / saveLayout / …), declared form metadata
  (SCREEN_FORMS), and the agentic interface (AGENT_METHODS + the
  Ask-panel bridge).
- The contract declares the client app's tables and their fields,
  including `createdAt` on master records, transactions, and activity
  entries: anything declared is queryable through the Query window and
  the API controller's Lookup, including created-date conditions
  (`createdDaysAgo`).
- Query results can be delivered as panels in the layout (panel type
  `query`, with a persisted `querySpec`): a filtered list and a
  grouped-statistics chart that toggle both ways; the export comes
  from the panel.
- One-call registration for standalone MVC hosts
  (`AddDashboardUi` / `MapDashboardUi`), contract discovery at
  `GET /api/dashboard/contract`, auth pass-through (the host's own
  sign-in and claims), and antiforgery/validation parity for agent
  posts. A sample host project lives in `sample-host/`.
- Settings — including the user → role table, entity groups, and
  assignments — load from a single table setting in the host app
  itself. Role loading is an integration seam: adapt it in the host at
  integration time (for example, read the role from the host's claims)
  without forking the library.
