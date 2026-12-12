// Plug-in tests: the six improvements for dropping the library into an
// existing standalone MVC app — one-call registration, a sample host,
// contract discovery (covered in contract.test.ts), auth pass-through,
// antiforgery parity for agent posts, and the version marker with
// upgrade notes. These pin the shipped notes and sample so the
// documented integration shape can't silently drift.

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { DASHBOARD_UI_VERSION } from "../src/index";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

describe("version marker & upgrade notes", () => {
  test("the JS marker matches package.json and the .NET marker", () => {
    const pkg = JSON.parse(read("../package.json")) as { version: string };
    expect(DASHBOARD_UI_VERSION).toBe(pkg.version);
    const csproj = read("../dotnet/OjasKulkarni.Dashboard/OjasKulkarni.Dashboard.csproj");
    expect(csproj).toContain(`<Version>${pkg.version}</Version>`);
    const dashboardUi = read("../dotnet/OjasKulkarni.Dashboard/DashboardUi.cs");
    expect(dashboardUi).toContain(`public const string Version = "${pkg.version}"`);
  });

  test("UPGRADING.md carries notes for the current version", () => {
    const upgrading = read("../UPGRADING.md");
    expect(upgrading).toContain(`## ${DASHBOARD_UI_VERSION}`);
    expect(upgrading.toLowerCase()).toContain("ships as");
  });
});

describe("one-call registration & the sample host", () => {
  test("the sample host's Program.cs makes exactly the two library calls", () => {
    const program = read("../sample-host/Program.cs");
    expect(program).toContain("builder.Services.AddDashboardUi();");
    expect(program).toContain("app.MapDashboardUi();");
    // …inside the standard host shape, which stays the host's own.
    expect(program).toContain("MapFallbackToFile");
    expect(program).toContain("MapControllerRoute");
  });

  test("the sample host references the .NET library as source, not a DLL", () => {
    const csproj = read("../sample-host/SampleHost.csproj");
    expect(csproj).toContain("ProjectReference");
    expect(csproj).toContain("OjasKulkarni.Dashboard.csproj");
    expect(csproj).not.toContain("PackageReference");
  });

  test("the registration source maps contract discovery at the known route", () => {
    const dashboardUi = read("../dotnet/OjasKulkarni.Dashboard/DashboardUi.cs");
    expect(dashboardUi).toContain('ContractRoute = "/api/dashboard/contract"');
    expect(dashboardUi).toContain("MapGet(DashboardUi.ContractRoute");
  });
});

describe("integration notes cover the plug-in contract", () => {
  const notes = read("../INTEGRATION.md");

  test("one-call registration, discovery, auth pass-through, antiforgery parity", () => {
    expect(notes).toContain("builder.Services.AddDashboardUi();");
    expect(notes).toContain("app.MapDashboardUi();");
    expect(notes).toContain("GET /api/dashboard/contract");
    expect(notes.toLowerCase()).toContain("auth pass-through");
    expect(notes.toLowerCase()).toContain("antiforgery");
    expect(notes).toContain("sample-host/");
  });

  test("how roles & settings load: one app, one table setting, adaptable loader", () => {
    expect(notes.toLowerCase()).toContain("single table setting");
    expect(notes.toLowerCase()).toContain("no separate store");
    expect(notes.toLowerCase()).toContain("does **not**");
    expect(notes.toLowerCase()).toContain("fork the library");
  });

  test("the created-five-days-ago worked example is documented", () => {
    expect(notes).toContain("give me the list of new small businesses created");
    expect(notes).toContain("createdDaysAgo=5");
  });

  test("query results as panels: chart/list toggle both ways, export from the panel", () => {
    expect(notes.toLowerCase()).toContain("grouped statistics");
    expect(notes.toLowerCase()).toContain("toggle both");
    expect(notes.toLowerCase()).toContain("export comes from that");
  });
});
