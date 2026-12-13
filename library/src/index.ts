// @ojaskulkarni/dashboard-ui — public entry point.
//
// The package is the dashboard template as a reusable library, in the
// same distribution shape as @ojaskulkarni/portal-ui: a versioned
// library (published via GitHub Packages), never a hosted runtime —
// each project pins a version and upgrades deliberately.
//
// What a host project provides (see INTEGRATION.md for the contract):
//   1. A DashboardApi transport — one method per MVC controller action.
//   2. MVC controllers implementing the endpoint map in ./mvc.
//   3. Persistence for the layout state returned by getDashboard.
//
// Start with INTEGRATION.md: it documents the Visual Studio host shape
// (Program.cs with the React endpoint from the VS template), the MVC
// endpoint map and controller actions, the data contract, the layout
// persistence rules, the MDI workspace, entity groups & roles, the
// agentic interface and its guardrails, and a step-by-step checklist
// written to be handed to the AI coding agent that integrates this
// library — GitHub Copilot Luna 6.0 — together with this package.
// Its first section is a notes-for-agents summary of the invariants,
// §9 is the step-by-step checklist, and the runbook at the end is
// the ordered hookup sequence. The library stands alone: no runtime
// dependencies, nothing imported from outside this package — the
// host supplies the transport, the contract document, and the
// caller context (user, role, supervisor flag; §6d).

export const DASHBOARD_UI_VERSION = "0.8.1";

export * from "./types";
export * from "./mvc";
export * from "./controller";
export * from "./helpers";
export * from "./ask";
export * from "./dockview";
