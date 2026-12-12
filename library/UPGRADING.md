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
