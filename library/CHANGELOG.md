# Changelog — @ojaskulkarni/dashboard-ui

## 0.8.6 — 2026-12-13

Patch release from the diagnosis pass on the live demo
(0.8.5, 1648x1080, DOM-geometry diagnosis of the maximize-fill
defect that had failed three live rounds). Everything verified
working in 0.8.4 / 0.8.5 — settings persistence, close-all,
sub-view restore, Esc, menus, panel-to-front, the docked
suite, the startup default, the scope line, dialog layering,
save-query refresh — is unchanged. Three maximize fixes and
one Settings addition.

- **The shell fills the desktop region**: the structural
  cause of the maximize-fill failures was in the app layout,
  not the geometry rules. The page was plain document flow —
  the app root was `min-h-screen` only, `<main>` a centered
  block, the tree/desktop row `items-start` — and the Dockview
  wrapper carried a fixed pixel height (640, or the
  content-derived overlap height). Nothing stretched the
  engine shell to the desktop region's full box: on the demo
  the region ran y 84–1080 while the shell occupied only
  y ~118–820, with the page continuing beneath it. The layout
  is now a flex height chain (root flex column → main flex-1 →
  row stretched → desktop section flex column → engine wrapper
  flex-1); the old fixed height survives only as a minimum for
  short viewports. The shell box now equals its container box
  on all four edges.
- **Maximize = the shell box exactly**: with the shell
  filling its container, the maximized floating panel targets
  the shell box itself — the 0.8.5 split between a "visible
  area" target and an "engine area" conversion is gone (the
  fill is `maximizedRequestGeometry(shell, shell)`, the plain
  {0, 0, width, height} fill of the shell), and the correction
  loop compares the live overlay against the shell box, bottom
  edge included (the panel previously stopped ~30px short of
  the shell's bottom, measured against the wrapper element
  while the visible card ran on below it). Restore-exact
  behavior is unchanged.
- **Maximize recomputes on container resize**: a floating
  maximize is now a session (`FloatingMaximizeSession` /
  `floatingMaximizeSession`, held exactly as before), and
  while it is live every container resize re-derives the fill
  from the current shell box (`remaximizedRequest`) — closing
  the data tree beside a maximized panel widens the panel with
  the shell (the demo measured it stuck at ~1250 against a
  ~1563 shell). The host drives this from a ResizeObserver on
  the desktop-area element. Restore still returns the exact
  pre-maximize geometry (`sessionRestoreGeometry`): resizes
  re-apply the fill only, never the held restore geometry,
  which is clamped into the area only when the area's size at
  restore differs from its size at capture.
- **Saved-view delete in Settings**: the Relationships &
  filters section now lists the saved views with a Delete
  control per view, using the same two-step confirmation as
  the template delete (Delete → Confirm delete / Keep). The
  confirmed delete goes through the pure rule
  `removeSavedView` and persists through the normal savedViews
  layout save, so the view leaves the persisted configuration
  and the Query window's list. (The Query window's own
  supervisor-only delete is unchanged.)

Tests: 268 passing (8 new — the resize-session suite against
the diagnosis geometry, the shell-fill / resize / delete
wiring pins, and the removeSavedView persistence test).

## 0.8.5 — 2026-12-13

Patch release from the live demo e2e retest (0.8.4 on
demo.ojas.here, viewport 1289x850). Settings persistence,
close-all, sub-view restore, Esc-in-field, menu scroll,
panel-to-front, docked four-panel behavior, query
displayed-value matching, and Save query naming/persistence
were verified working and are unchanged. Four defects fixed,
plus one type alignment.

- **Maximize top edge**: the maximized floating panel's left /
  right / bottom landed within 1px of the desktop area, but
  its top sat exactly 24px above the area top (height 24px
  over, bottom flush). The fill targeted the engine shell's
  box — which extends 24px above the visible desktop area on
  the demo — and the 0.8.4 correction compared the live
  overlay against that same shell box, saw an exact match, and
  never moved the top. Maximize now targets the VISIBLE
  desktop-area box: the request is that box converted through
  the engine area's origin (`maximizedRequestGeometry`, so it
  starts 24px down inside the shell), and the self-correction
  is a bounded LOOP (`nextMaximizeCorrection` /
  `floatingGeometryMatchesArea`) that re-measures and
  re-anchors until every edge — top included, checked exactly
  like the other three — is within a pixel. Restore still
  returns the exact pre-maximize geometry. Tests reproduce the
  −24px top error against a harness whose overlay origin sits
  above the desktop area (the demo's exact measurements), then
  assert the fix lands exactly on the area top, and that the
  loop converges under a title-bar-height growth mapping.
- **Query View Scope line follows the supervisor override**:
  the line read "your own records (signed in as owner)" with
  the View → TESTING supervisor toggle both On and Off, even
  after reload, while the panel header, tree note, and result
  counts followed it. The line now derives from the same
  effective caller those surfaces read, via the pure rules
  `effectiveOwnerScopeValue` / `ownerScopeLine`, and the scope
  component (plus the query builder's Filter line and the
  Query window's status line) subscribes to the
  supervisor-toggle signal itself, so it flips live wherever
  the panel is hosted. With an explicit panel scope the line
  keeps naming that scope's filtering and also names the
  supervisor state, so the text changes with the toggle
  either way. Tests flip the override and assert the scope
  text changes in both directions.
- **Query-builder dialog above floating panels**: the dialog
  (z-50) rendered BEHIND floating panels (z 400 + 2 per
  panel), its value field covered until panels were moved or
  closed. Modal dialogs/sheets — query builder, Query window,
  Settings sheets, maximized Data Tree — now sit at z 1500,
  Ask panel/launcher at 600, below the app menus (backdrop
  1990, open-menu header 2000) and consistent with the tab
  context menu's layer. A layering pin test covers it.
- **Save query updates the panel immediately**: saving fired
  two back-to-back layout saves (saved views carrying the old
  panel list, then the panel save) that raced, so the panel
  kept showing the old count until a refresh. The builder now
  hands spec + named view to one callback; the caller persists
  panels + saved views in ONE mutation and updates the
  dashboard cache optimistically in the same interaction, so
  the panel's filtering and count change at once. Engine-hosted
  panel contents also re-render whenever the dashboard data
  changes (a panel-content change signal the app fires on every
  data change): portal bodies read through a bridge and do not
  re-render with the app, which alone would have kept the old
  count on screen even with the cache already updated.
- **Default startup layout (new, integrator-configured)**: a
  fresh dashboard (no saved layout yet) opens in Docked mode
  with four chart panels loaded — declared in the new
  `DASHBOARD_BEHAVIOR.startup` config with per-role overrides
  (`byRole`: exact role match, then the `"supervisor"` entry
  for supervisor callers, then the base default; unknown roles
  fall back to the base), resolved from the host's caller
  context by the new `defaultStartupFor` /
  `resolveStartupLayout` rules. It applies only when there is
  no saved layout — a saved layout always wins. Tests cover
  the base default, a role override, saved-layout precedence,
  and the unknown-role fallback.
- **Type alignment**: `QuerySpec.conditions` is now required
  in the library types, matching the space's panel spec —
  every construction site sets it, so porting the app code no
  longer needs the `conditions: draft.conditions ?? []`
  deviation. Runtime behavior unchanged.

Note: the earlier "Category contains Food returns 0" finding
was a misdiagnosis — the records' Category field is empty and
"Food & Beverage" is the Meta field; Meta contains "Food"
matches correctly. No change there.

## 0.8.4 — 2026-12-13

Patch release from the detailed live e2e on the hosted demo
(0.8.3: settings persistence all passed; close-all passed;
cascade passed — none of those behaviors change here), plus one
item from live use. Seven fixes, no other behavior changes.

- **Maximize fill, measured against the engine's own space —
  and self-correcting**: 0.8.3's fill was exact in the space
  preview and still wrong on the hosted demo (top edge ~24px
  above the desktop area, ~142px short of its bottom): the demo
  wiring measured a WRAPPER element as the desktop area, but the
  engine positions its overlays against its shell element, and
  the two boxes differ under the demo's chrome. The demo wiring
  now measures the shell element itself (the element Dockview
  positions overlays against; the desktop element is the
  fallback before the shell renders), so the measured area IS
  the engine's coordinate space on any host. And the maximize
  now verifies itself: on the next frame it measures the LIVE
  overlay against the freshly measured area and, if any edge is
  off by more than a pixel, applies one corrected re-anchor
  computed by the new pure rule `correctedFloatingGeometry` —
  closing the loop on the rendered result instead of trusting
  the conversion. Tests model a demo-like harness (app top bar,
  data tree docked left, two viewport sizes, tree open and
  closed) with the live mapping error reproduced: the first
  attempt shows the symptom, the correction lands on the area
  box exactly; an already-exact attempt is left untouched, and
  restore still returns the exact pre-maximize geometry.
- **Form panel sub-view persistence**: a record panel's
  descriptor in the layout envelope gains `subView` ("layout" |
  "form"). Opening a record panel's edit form records it, and a
  reload restores the panel to the sub-view it was left in —
  previously a panel showing its form came back on the layout
  sub-view ("Open the form"). Panels saved before this field
  existed land by the usual rule (the entity click target).
- **Escape closes the active panel from inside form fields**:
  the keyboard rule (`escapeClosesPanel`) no longer treats
  typing as a veto — Escape closes the active panel regardless
  of which field inside it has focus. Only Ask (when open) and
  an open overlay (a menu, a dialog, or the engine's own
  context-menu popover) take Escape first.
- **Tab context menu renders above floating panels**: the
  engine's tab right-click menu opens in a popover whose wrapper
  the popup service z-indexes at the floating layer's BASE —
  below every floating overlay past the first, so the menu was
  unusable wherever a floating panel covered it. The dashboard
  theme raises the popover wrapper a full layer above the
  overlay base (`.dv-popover-anchor > div`, `!important` against
  the service's inline style), like the app menus fixed in
  0.8.3.
- **Query builder — conditions match the displayed values**:
  the row builder now keys every value by its DECLARED field
  name — a transaction's date is `dateLabel`, an activity
  entry's when is `timeLabel`, a linked record's master is
  `masterId` (the pre-0.8.4 builder used the display aliases
  "date" / "time" / "master", so conditions on those fields
  matched nothing) — and extended-profile values are parsed out
  of the detail by the new `parseDetailFieldValues` rule under
  EVERY label a field is known by (the contract's and the
  form's — the form's "Meta line" is the contract's "Meta"), so
  a condition evaluates against exactly the value the record's
  form displays: Category contains "Food" now matches the
  record displaying "Food & Beverage".
- **Query builder — "Save query" persists a named saved view**:
  saving now asks for a name (an unnamed or duplicate name is
  called out in the builder and nothing is saved), builds the
  view from the query via the new `savedViewFromQuery` rule —
  the view IS the query: entity, conditions, created window,
  relationship, SQL view — persists it in the configuration
  data (it appears in Settings' saved views), and binds the
  panel to it under that name, so the panel keeps filtering by
  it across a refresh. `parseViewsExport` also carries a view's
  conditions now: an imported view previously lost them and
  opened unfiltered.
- **Menus wheel-scroll; the scope line follows the supervisor
  toggle**: app menu dropdowns cap at a max height
  (`min(75dvh, 36rem)`) with vertical overflow and overscroll
  containment — a long menu's lower items are reachable by
  wheel at any viewport. And the Query View panel's "Scope:"
  line now reflects the demo supervisor override the moment it
  flips: panel contents re-render on the toggle's change signal
  (they render through the engine's portals, outside the app's
  render pass), and the all-users line names the supervisor
  scope, matching the query editor's filter line.
- **A newly opened panel comes to the front**: opening or
  focusing a panel — a record from the tree, a reopened panel, a
  form — brings it to the FRONT of the floating z-order and
  makes it the active panel (the facade's `bringPanelToFront`
  rule); it never opens behind a panel that was already open.
  The wiring activates panels added after the restore pass, and
  activation cycles through another panel when the target is
  already active, because the engine raises a floating overlay
  only on an active CHANGE. Restore applies the same rule: the
  saved active panel is the front panel after a reload. In
  Docked mode the opened panel is its group's selected tab.
- **Docked-view test coverage**: new library tests pin the
  four-panel docked arrangement — serialize/restore with all
  four panels exactly once in their docked positions; all four
  simultaneously visible (none hidden, none floating) after
  restore and a simulated reload; closing one leaves the other
  three docked and visible; maximizing one and restoring
  returns it to its docked slot with the others intact; and
  Overlap → Docked → Overlap → Docked keeps the same four-panel
  docked arrangement.
- Tests: the full library suite passes (248 tests), with new
  coverage for every fix above. Close-all / close-others and
  settings persistence are unchanged from 0.8.2 / 0.8.3.

## 0.8.3 — 2026-12-13

Patch release from live verification of 0.8.2 on the hosted demo:
the close-all half passed completely (unchanged here); the
cascade / fullscreen half failed on geometry origin. Four fixes,
no other behavior changes.

- **Floating geometry is computed against the measured desktop
  area**: 0.8.2's cascade / clamp / maximize rules took a bare
  width / height and treated the origin as the page's 0,0. On the
  hosted demo — whose chrome offsets the desktop area from the
  page origin, unlike the space preview — Cascade placed the
  first floating panel above the desktop area, overlapping the
  app top bar with its controls obscured, and a maximized panel
  started at the page top and ended well short of the desktop
  bottom. The engine module gains desktop-area rules
  (`DesktopArea`, `cascadeFloatingGroupsInArea`,
  `clampFloatingGeometryToArea`, `maximizedFloatingGeometryInArea`,
  `restoredFloatingGeometryInArea`, plus the
  `desktopSpaceGeometry` / `pageSpaceGeometry` conversions): the
  area is a MEASURED bounding box (the desktop element's
  `getBoundingClientRect`, taken at the moment of the operation),
  cascade slots start at the area's own top-left corner and clamp
  inside its box, and maximize fill IS the area box — top edge at
  the area's top, bottom edge exactly at the area's bottom. The
  demo wiring measures the desktop element for placement,
  cascade, maximize, and restore alike; the engine's reported
  size survives only as an unmeasured fallback.
- **Restore is exact**: the pre-maximize geometry is now captured
  from the panel's LIVE overlay element measured against the
  desktop area (the serialized arrangement's anchor semantics
  restored to a position ~185px below the cascade slot), held in
  desktop-area space with the area's size at capture. Restore
  hands it back unchanged; only an area that changed size while
  maximized re-clamps it.
- **Menus render above floating panels**: the engine assigns
  floating overlays z-indexes from `--dv-overlay-z-index`
  (default 999), which painted them over the app's dropdown
  menus — and the menu's own z-index could not fix it, because
  the sticky header's stacking context (z-30) caps everything
  inside it. The dashboard pins the panel layer's base to 400
  (`--dv-overlay-z-index` overridden on the engine's shell
  element, whose theme declaration of 999 is the overlays'
  nearest declaring ancestor), and while a menu is open the
  header itself rises to z-2000 — above the engine layer even
  at its unpinned 999 base — carrying the menu with it —
  View and Settings menu items under a floating panel are
  clickable again. With no menu open the header keeps its usual
  layer, so sheets and dialogs cover it exactly as before.
- **"Cascade panels" is in the View menu**, with the other layout
  commands (it also remains in the Settings menu, where it was
  the only place it lived).
- Tests: the full library suite passes (224 tests), with new
  coverage in `tests/dockview-engine.test.ts` modeling a desktop
  area offset from the page origin (non-zero top/left) for
  cascade clamping, maximize fill, and restore-exactness.

## 0.8.2 — 2026-12-13

Patch release from hands-on testing of the live demo ("full screen
on cascade mode has issue; hard to close all tabs"). Two fixes, no
other behavior changes.

- **Fullscreen in Cascade (Overlap) mode works**: the pinned
  engine's maximize covers grid groups only — for a floating group
  it silently does nothing — so in Overlap the Maximize button was
  dead. A floating panel's maximize / restore is now the
  dashboard's own geometry pair, built on the facade's new pure
  rules (`maximizedFloatingGeometry` / `restoredFloatingGeometry`
  / `clampFloatingGeometry` in the engine module): maximize
  re-anchors the floating group to fill the whole dashboard area —
  header and close control at the area's top, always reachable —
  and Restore re-anchors it to the exact position and size it had,
  the pre-maximize geometry held aside for the duration (the pair
  never writes the panel's saved geometry). The saved maximized
  panel id is written exactly as for a grid maximize, so a
  maximized floating panel comes back maximized on reload.
- **Cascade brings every floating panel fully into view**:
  `cascadeFloatingGroups` accepts a viewport
  (`viewportWidth` / `viewportHeight` on `CascadeOptions`) and
  clamps each cascaded position so the whole group lies inside
  the visible dashboard area — sizes are still never changed.
  Floating placement (Overlap) applies the same clamp, and the
  Cascade rebuild now reads the cascaded panel list itself, so
  the clamped positions are what the engine actually gets (it
  previously rebuilt from the pre-cascade list and left off-view
  panels where they were).
- **Close all panels**: three new entry points, all closing
  through the same close path as a panel's own close control
  (same activity entries, same state cleanup — a form panel
  through its close path, a dashboard panel to `visible: false`,
  so the Open forms list empties by construction): "Close all
  panels" in the View menu; a "Close all" control on the Data
  Tree's "Open forms" header; and a tab right-click context menu
  (the engine's `getTabContextMenuItems`) with "Close others" and
  "Close all" — dashboard-wide, not just the tab's group, which
  in Overlap is a single panel. The facade gains
  `closeAllPanels` / `closeOtherPanels`, with the target sets as
  pure rules (`panelIdsForCloseAll` / `panelIdsForCloseOthers`).
- Tests: the full library suite passes (217 tests), with new
  coverage in `tests/dockview-engine.test.ts` for the
  maximize/restore geometry, the cascade clamping at a ~1200px
  viewport, and the close-all / close-others target sets and
  facade behavior (every bulk close goes through `closePanel`;
  the Open forms list empties).

## 0.8.1 — 2026-12-13

Patch release: dead-code removal so the repo's CI typecheck stage
passes. No behavior change.

- **Removed the unused `descriptorForLegacyScreen` helper** from the
  demo/space client (`client/src/App.tsx`), along with the
  `WorkspaceScreen` type alias that existed only to type its
  parameter. The helper had no call sites — saved legacy workspace
  state migrates through `migrateWorkspaceToFormPanels` — but the
  repo's client tsconfig enables `noUnusedLocals`, so the dead
  declaration failed `tsc --noEmit` with TS6133 and blocked CI.
  The client now typechecks clean under the stricter settings.

## 0.8.0 — 2026-12-13

The workspace-windows round: the forms that used to open into the
hand-rolled MDI workspace windows (the transaction form, the
Example form, every entity form) now run on Dockview too, so the
whole surface — desktop panels AND form windows — runs on exactly
one panel engine. The hand-rolled workspace-window manager is
removed, the same way the hand-rolled panel manager was removed
in 0.7.0: no dual code paths left behind.

- **One engine, one panel per form**: a form maps to exactly one
  Dockview panel (the engine's second content component,
  `formPanel`), with ONE title bar and ONE set of header controls.
  The duplicate per-view title bar (outer workspace window bar +
  inner ViewFrame bar) is gone — form content renders no window
  bar of its own; the hierarchy breadcrumb (entity › record, each
  level clickable) is a nav row inside the content, as on
  dashboard panels. `formPanelHeaderCount` states the rule as
  data: every form panel has exactly one header.
- **Duplicates cannot show**: form-panel identity is deterministic
  and shares the dashboard identity space — a record's form panel
  IS its record panel (`formPanelIdForRecord` = `recordPanelId`);
  declared forms are `form-<entity>-<action>` (the Example form is
  `form-example`); Settings is `form-settings`. Every open path —
  data tree, list click-through, hierarchy breadcrumb, Ask, the
  tree's open-forms list — resolves through `formPanelAction`:
  opening an already-open form focuses + refreshes the existing
  panel, never a second copy.
- **Everything the workspace windows provided survives on the
  framework**: multiple views are Dockview tabs/groups (not nested
  window chrome), maximize/restore and close are the framework's,
  Back walks a visit stack of previously-active panels, and
  closing a master record's form panel still closes its linked
  records' form panels.
- **Layout payload v3**: the `DockviewLayoutEnvelope` gains
  `formPanels` (the form-panel descriptors — the content source of
  truth for form panels). Parsers accept v1 (migrate), v2
  (migrate: arrangement + active panel carry over, form panels
  start empty and the caller folds in legacy workspace state), and
  v3; corrupt or future-version payloads reset gracefully.
- **Workspace-state migration**: on first load, open legacy
  workspace windows migrate through `migrateWorkspaceToFormPanels`
  — each screen maps to a form panel by its CONTENT
  (`formPanelForLegacyScreen`), so a record open in two windows
  becomes one panel; closed and empty windows contribute nothing
  (no empty panels). The migrated set is saved into the v3
  envelope and the legacy workspace state is cleared, so the
  migration runs exactly once. The `workspaceState` column stays
  as the migration source only.
- **Standing rules held**: facade unchanged for hosts, renderer
  always-mounted (form state survives tab/group switches), no
  empty windows rendered, no new user settings (behavior stays in
  `DASHBOARD_BEHAVIOR` — `ui.formsOnDockview`,
  `ui.singleTitleBarPerForm`), desktop-first, library stays
  downloadable with the pinned npm dependencies only.
- Tests: the full library suite passes, with new behavior coverage
  in `tests/dockview-engine.test.ts` for the migration — one panel
  per form, duplicate-open focus from each path, single title bar
  per form window, the workspace-state persistence round-trip
  including an old-format (v2 + legacy workspace) payload, and
  form state surviving tab/group switches.

## 0.7.0 — 2026-12-13

The Dockview engine round: the panel/desktop engine is re-platformed
onto Dockview, and the hand-rolled panel mechanics (HTML5 drag-dock,
pointer drag/resize, custom z-order) are retired. Everything else —
contract, Ask, query, forms, the settings model — is as shipped in
0.6.0.

- **Panel engine: Dockview** (pinned EXACTLY: `dockview` +
  `dockview-react` **7.0.4**, MIT core only — the commercial
  dockview-enterprise edition is not, and must never become, a
  dependency). Docking, floating groups (Overlap mode), drag /
  resize, z-order, and maximize / restore are the framework's; the
  deep event handling (pointer / drag, focus, resize, active-panel)
  rides its events — the active panel comes from
  `onDidActivePanelChange`, and Ask's highlight activates the panel
  through the engine. New module `src/dockview.ts` carries the
  engine's pure core and the facade types.
- **Facade, unchanged contract**: hosts and integrators keep calling
  the library's own panel operations (`PanelEngineFacade`:
  open / focus / close / cascade / serialize / restore). No Dockview
  type appears in the public contract; Dockview is an internal
  implementation detail of the panel layer, recorded as internal
  config (`DASHBOARD_BEHAVIOR.panelEngine`), never a setting.
- **Always-mounted renderer**: the integration configures
  `defaultRenderer: "always"` — hidden / inactive panels never
  unmount, so form state is never lost on a switch.
- **Versioned layout payloads (v2)**: saved panel layouts are now
  stored as `{ v: 2, engine: "dockview", panels }`, and the engine's
  serialized arrangement travels alongside as `dockviewLayout`
  (a `DockviewLayoutEnvelope`: arrangement only — the panel list
  stays the content source of truth). Pre-Dockview (v1) payloads
  migrate on read: their panels load exactly as before and the
  arrangement is built from them; corrupt or future-version
  payloads reset the arrangement gracefully instead of wedging the
  dashboard. `parseDockviewLayout` / `parsePanelListPayload` /
  `serializeDockviewLayout` in `src/dockview.ts`.
- **Panel reuse on the engine's identity**: every open path derives
  the same record panel id (`recordPanelId`), so opening an
  already-open record focuses + refreshes the existing panel
  (`recordPanelAction`) — never a duplicate, never a panel nested
  inside another panel.
- **Cascade as a routine**: not a framework built-in — the facade's
  `cascadeFloatingGroups` staggers floating-group positions from the
  origin at their restored sizes (sizes are never changed), wrapping
  so a long cascade stays on the desktop; the View/Settings menu's
  new "Cascade panels" item runs it over the engine's floating
  groups, next to the existing windows cascade.
- **Standard chrome**: panels use Dockview's own tab chrome, close,
  and group maximize / restore. The library's controls (Back, dock
  left / right, undock-to-floating-group, query, refresh, export)
  render in the framework's header-action slot — no bolted-on custom
  chrome. The old floating-chip PanelCard is gone.
- **Clickable hierarchy title for forms**: a form panel's header
  shows its hierarchy — entity › record (`formHierarchy`) — as
  clickable segments: the entity level opens that entity as its own
  panel, the record level brings the form forward. Entity-bound
  dashboard panels carry the same breadcrumb above their body.
- **Keyboard layer**: Escape closes the engine's active panel when
  Ask is closed and the user isn't typing (`escapeClosesPanel`);
  focus order is the panels' own order, riding the framework's
  focus events.
- **Desktop-first**: mobile is dropped for this release (a separate
  mobile portal is the later route); no phone layout work in this
  round.
- **No empty windows**: a window with nothing in it never renders
  on the desktop — windows appear when they hold a view (or when
  the user explicitly opens one and puts a view in it), and a
  window whose last view closes goes away instead of lingering as
  a labeled empty box.
- **No new settings**: every engine parameter (cascade offsets,
  floating-group behavior, header actions, keyboard behavior) is
  internal behavior configuration (`DASHBOARD_BEHAVIOR.panelEngine`
  and the existing behavior rules) — the user-facing Settings
  surface stays at the 0.6.0 minimum.
- 198 library tests (23 net new in `tests/dockview-engine.test.ts` — two pre-engine bring-to-front patch tests retired with the helper they covered:
  the pin, the facade rule, payload round-trip / migration / reset,
  panel reuse, cascade geometry, hierarchy, Escape rule; the
  standalone-independence test now expects the two Dockview peers).

## 0.6.0 — 2026-12-13

The usability refinement round: the dashboard learned from a
hands-on test of the live demo. Form-first flow, a Settings
surface an end user can face, an Ask that shows its work and asks
before it writes, and two regressions (Overlap cascade, internal
captions) fixed at the root.

- **Overlap actually cascades (regression fix)**: panels that have
  not been placed yet render at a cascade slot — origin plus one
  step per panel, at their saved size — instead of stacking at the
  origin and reading as docked. Clicking a panel brings it forward
  AND pins the slot it was shown at, so it comes forward where it
  sits instead of snapping to the origin (raising z alone used to
  end the "unplaced" state). The active panel/window is visibly
  highlighted. New pure helpers in `helpers.ts`:
  `panelIsPlaced`, `overlapPanelGeometry`,
  `bringPanelToFrontPatch`.
- **Internal captions removed (regression fix)**: panel headers no
  longer render the internal annotation line (panel type, "wide",
  height, data source, mode), maximized views no longer carry a
  "— maximized" suffix or a caption strip, and the dashboard header
  no longer labels the template "Active template". Metadata still
  drives layout; it just does not print. The rule is recorded in
  `DASHBOARD_BEHAVIOR.ui.internalCaptionsRender: false`.
- **Back in every panel header**: each panel header carries a Back
  link beside Maximize/Restore/Close. A panel remembers the view
  it showed before a mode switch or query edit
  (`pushPanelSnapshot` / `popPanelSnapshot`); Back restores exactly
  that view. Windows gained the same Back link over their view
  history.
- **View → Search**: the menu bar follows the Microsoft pattern —
  the record search lives in the View menu under the plain name
  "Search" (and the top-level menu is renamed from "Lookup" to
  "Search").
- **Open forms in the data tree**: the tree lists the forms and
  record views currently open ("Open forms · N", from
  `openFormEntries`), each with its entity/record; clicking one
  brings that window forward with the form active and highlighted.
  The tree also states plainly that a picked record's form opens
  on the right, beside the tree.
- **Settings, drastically reduced**: the Settings surface now shows
  only what an end user changes — panels on the dashboard, layout,
  click target, background, color scheme, density, windows,
  templates, reset. Everything technical moved behind ONE
  "Advanced & configuration" disclosure inside the same sheet:
  keyboard shortcuts, window-panel appearance, interface
  standards, the Ask prompt configuration, entity form URLs,
  relationships & filters, panel data sources, entity groups &
  roles, role templates, layout profiles, forms & fields, the
  .NET service section, library, and deployment. Nothing was
  deleted; it is one deliberate click deeper. INTEGRATION.md
  documents the split.
- **Query builder**: the per-panel query editor is now a large,
  near-full surface (conditions, a relationship pull-in, and a
  live results preview side by side), reachable from chart, list,
  and other entity panels — not only from the Query view — and
  the Query window itself carries the relationship pull-in in
  plain terms ("also pull in …"), so configuring a relationship
  happens inside the query flow, not only in Settings. Maximizing
  the builder hides every other panel; restoring brings them all
  back exactly as they were (positions, sizes, open state are
  never touched). The rules live in
  `DASHBOARD_BEHAVIOR.ui.queryBuilderShowsRelationships` and
  `queryBuilderMaximizeHidesOthers`.
- **Ask highlights its target**: when Ask toggles, maximizes,
  re-modes, or creates the panel it is acting on, that panel
  flashes — accent ring, shadow, and an "Ask is working here" tag
  — so the user sees what is being touched.
- **Ask confirms before it writes (firm rule)**: any Ask command
  that would save or update data — create, rename, set status or
  amount, delete, save a form (draft, open form, walkthrough), or
  apply a role template — is parked behind a confirmation that
  states what will change and on which record, and runs only on
  Confirm (the card's button, or a typed/spoken "yes"). Read-only
  commands run immediately. The supervisor guardrail still applies
  first: where updates are not allowed, the command is refused,
  never confirmed. Contract: `ASK_CONFIRMATION` and
  `parseAskConfirmationReply` in `ask.ts`.
- **Ask input clears after a run**: once a command has run, the
  prompt box is empty and ready for the next command; the run
  command stays in the prompt history and the conversation.
- **Patient dictation**: dictation is continuous
  (`ASK_DICTATION`: `continuous: true`, `silenceToleranceMs:
  10000`) and restarts itself through shorter pauses, so a
  dictated command is not cut off mid-thought. The microphone
  button remains the stop control.
- **Panels respond at any level**: clicking a view inside a
  window makes it that window's active view (nested bring-to-front,
  `DASHBOARD_BEHAVIOR.ui.bringToFrontAtEveryLevel`); panel headers
  carry visible dock controls (dock left / dock right / undock)
  beside the resize drag handle, which now works in docked layouts
  too (drag past the threshold to grow/shrink span and height).
- **No panel-in-panel (regression fix)**: a record always opens as
  a top-level panel/window on the desktop
  (`DASHBOARD_BEHAVIOR.ui.recordsOpenTopLevel`). Clicks from a
  panel hosted inside a window, from a window's query view, or
  from a window's tree previously navigated/opened the record
  INSIDE that window; they now open the one top-level record
  window, like a tree click on the dashboard.
- **One record, one panel**: opening a record that is already open
  — from the tree, a list, search, Ask, or the tree's open-forms
  list — brings the existing window forward with fresh data
  instead of opening a duplicate
  (`DASHBOARD_BEHAVIOR.ui.reuseOpenRecordPanel`). Ask's "open in a
  window" path, which could add a second copy of an already-open
  record to another window, now dedupes the same way the tree and
  list paths always did.
- **Package entry point (source fix)**: `package.json`
  `exports["."].import`, `main`, and `module` now point at
  `./dist/index.js` — the file the build actually produces. The
  repo copy carried this fix from the CI work (run #7); it is now
  in the library source so future source deliveries cannot revert
  it. `types` stays `./dist/index.d.ts`.
- **Panel.span typing aligned**: the library contract's
  `span: 1 | 2` wins over the demo server schema's looser
  `number`; the server schema now validates the same union
  (`z.literal(1) | z.literal(2)`), so a span outside 1–2 is
  rejected at the boundary instead of flowing through.
- **Planned direction — Dockview**: the panel/window engine will
  be re-platformed onto Dockview in a follow-on round. The
  behavior requirements recorded this round (cascade,
  bring-to-front at every level, dock controls, resize in every
  layout, no nested panels, panel reuse) are binding on that
  round; this round implements them on the current manager only
  to the extent it allows without deep rework.

## 0.5.0 — 2026-12-13

Recharts moves to v3, and the library typechecks on a clean
machine again.

- **Recharts v3**: the chart panels (Breakdown, the chart view,
  the query and record-page pies) now run on Recharts 3 (the demo
  pins 3.11.3). The declared peer range narrows from
  `^2.15.0 || ^3.0.0` to `^3.0.0` — Recharts 2.x is end-of-line
  and no longer supported. The chart code itself needed no
  migration changes: the panels use only `PieChart` / `Pie` /
  `Cell` / `Tooltip`, whose props and tooltip formatter carry
  over unchanged, verified by the client typecheck against the
  v3 types and by the rendered charts.
- **Library typecheck fix (CI)**: `library/src/mvc.ts` read the
  demo supervisor toggle from `globalThis.localStorage`, which
  fails under the library's own lean tsconfig (ES2022 lib only,
  no DOM lib, no ambient @types) with TS7017 on a clean machine —
  the ambient DOM types in a developer's node_modules had been
  masking it. The three accesses now go through a locally typed
  `demoStorage()` accessor with a minimal storage interface;
  behavior is unchanged (same key, same in-memory fallback when
  storage throws). The full library suite (160 tests) passes and
  the library typechecks from a clean `dist`.

## 0.4.1 — 2026-12-13

The prompt feature is configurable in the app, and the Ask panel
takes the standard window chrome.

- **Prompt configuration in Settings**: the demo's Settings gains
  an "Ask — standard tasks & prompt configuration" section — the
  standard task set with each task's availability in the copy, the
  declared prompt rules, and the full `AskPromptConfig` as an
  editable form (the three templates, the include toggles, the
  verbatim-URL and declared-context rules, the item cap). Saving
  persists it server-side (the new `saveAskPromptConfig` action,
  stored with the dashboard state) and every prompt the server
  builds — web search, pasted image, feed distillation — is built
  from it. Reset restores the declared defaults. A deployed host
  can still supply the same configuration through its contract
  document instead; the two paths write the same shape.
- **Ask panel on the window standard**: the Ask panel now uses
  the same window chrome as every other window (`.window-panel`
  body, `.window-titlebar` + `ui-titlebar` header, standard dots),
  its speaker and microphone toggles are the standard icon button,
  its per-answer Copy / Export / Speak tools are the standard
  small secondary action, and its draft-form fields are the
  standard field box. The panel also gains a "Standard tasks &
  prompt rules" section listing the task set with availability,
  the prompt rules, and the configuration currently in force.

## 0.4.0 — 2026-12-13

UI standards for similar surfaces, the Ask standard task set,
paste, the client cache, and configurable prompt engineering.

- **UI standards**: one standard for every similar surface,
  defined as `ui-*` component classes in the theme — one primary
  and one secondary action, ghost/danger variants, one icon
  button, one field box (`ui-input`) for inputs/selects/textareas,
  one toggle pill (`ui-chip`), one micro-label (`ui-label`), one
  toolbar bar, one section card, and one window title bar
  (standard dots + icon-only Maximize/Close) shared by sheets,
  the Query window, the query builder, workspace windows, views,
  and the Ask panel. Settings carries a live "Interface
  standards" specimen section.
- **The standard task set** (`ASK_STANDARD_TASKS`, declared in
  `AGENT_METHODS`): web search (`Ask.WebSearch`, online-gated,
  sources shown, repeats within the hour served from the client
  cache), form handling (`Ask.FormHandling`, supervisor gate on
  updates), dictation (`Ask.Dictation`), export (`Ask.Export`),
  and pasted image questions (`Ask.ReadPastedImage`). A host
  controls availability by listing or omitting each method in
  its contract document.
- **Paste**: the Ask prompt accepts pasted text (into the box)
  and pasted images (attached, downscaled, read on Send).
- **The client cache**: prompt history, pasted items, and recent
  results in the browser's local storage, on the device only —
  reusable from the panel's cache section, ↑ / ↓ walks history.
- **Prompt engineering, declared and configurable**:
  `ASK_PROMPT_RULES` (instruction first, declared context only,
  labeled sections, constrained output, grounded uncertainty)
  and `buildAskPrompt`; a host adjusts templates, included
  context, and rule settings through its contract document's
  `askPromptConfig` (`AskPromptConfig`, merged over the
  defaults) — no code change. INTEGRATION.md §6e documents the
  set.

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
