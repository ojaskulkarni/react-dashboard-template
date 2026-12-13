// Ask panel tests: the agentic interface gets the same coverage as
// the panels. These run the Ask command surface (src/ask.ts — the
// exact recognizers and rules the panel's interpreter uses) against
// the declared form metadata: commands alongside an open form, field
// filling by name and by dictation, the voice walkthrough, save
// through validation, the tabular options for query results, and
// the declared voice surface (icon-only mic + speaker toggle). The
// form-fill flow is exercised against a stub open-form handle with
// the same shape as the app's open-form bridge (getFields /
// getValues / setValue / save), whose save posts only when the
// shared validation rule passes — the form's own submit semantics.

import { describe, expect, test } from "bun:test";
import {
  ASK_ONLY_QUERIES,
  ASK_PROMPT_LOG_LIMIT,
  ASK_PROMPT_RULES,
  ASK_STANDARD_TASKS,
  ASK_VOICE_SURFACE,
  ASK_WEB_SEARCH_OFFLINE,
  askTaskUnavailable,
  buildAskPrompt,
  DEFAULT_ASK_PROMPT_CONFIG,
  mergeAskPromptConfig,
  parseWebSearchRequest,
  standardTaskEnabled,
  appendPromptCandidate,
  askQueryOnlyRefusal,
  findFieldChangeTarget,
  matchAskOnlyQuery,
  parseAskUpdateIntent,
  parseFieldChange,
  parseSpokenDate,
  resolveFieldChangeValue,
  type AskPromptCandidate,
  findFieldIndex,
  isWalkthroughSave,
  isWalkthroughSkip,
  isWalkthroughStart,
  isWalkthroughStop,
  matchMakeSelected,
  matchSetField,
  matchTypeInNextBox,
  missingRequiredFields,
  parseFieldNavigation,
  parseResultView,
  validateBeforeSave,
  walkthroughStep,
  type AskFormField,
} from "../src/ask";
import { createDashboardController, type DashboardApi } from "../src/controller";
import { DASHBOARD_ACTIONS, DASHBOARD_BEHAVIOR } from "../src/mvc";
import { AGENT_METHODS, entityShowsInMasterView, parseContractDocument, screenFormFor, SERVICE_MODEL, supervisorModeEnabled } from "../src/mvc";

const example = screenFormFor("ExampleForm")!;
const fields: AskFormField[] = example.fields.map((f) => ({ name: f.name, label: f.label, required: f.required, type: f.type }));

describe("Ask — field navigation alongside an open form", () => {
  test("'go to next line' and 'next' advance; other text does not navigate", () => {
    expect(parseFieldNavigation("go to next line")).toEqual({ kind: "next" });
    expect(parseFieldNavigation("go to the next field")).toEqual({ kind: "next" });
    expect(parseFieldNavigation("next")).toEqual({ kind: "next" });
    expect(parseFieldNavigation("open the master records")).toBeNull();
    expect(parseFieldNavigation("set name to Acme")).toBeNull();
  });

  test("'add this text …' appends dictated text to the current field", () => {
    expect(parseFieldNavigation("add this text: 42 Wallaby Way")).toEqual({ kind: "append", text: "42 Wallaby Way" });
    expect(parseFieldNavigation("append text urgent delivery")).toEqual({ kind: "append", text: "urgent delivery" });
    expect(parseFieldNavigation("add 42 Wallaby Way to the field")).toEqual({ kind: "append", text: "42 Wallaby Way" });
  });
});

describe("Ask — field filling against the declared fields", () => {
  test("'set <field> to <value>' parses, and the spoken name resolves by name or label", () => {
    const cmd = matchSetField("set email to alex@example.com");
    expect(cmd).toEqual({ field: "email", value: "alex@example.com" });
    expect(findFieldIndex(fields, cmd!.field)).toBe(fields.findIndex((f) => f.name === "email"));
    expect(findFieldIndex(fields, "full name")).toBe(0);
    expect(findFieldIndex(fields, "budget")).toBe(fields.findIndex((f) => f.name === "budget"));
    expect(findFieldIndex(fields, "no such field")).toBe(-1);
  });

  test("'type … in the next text box' and 'make … selected' parse", () => {
    expect(matchTypeInNextBox("type Morgan Bakery in the next text box")).toBe("Morgan Bakery");
    expect(matchTypeInNextBox("type 42 into the next box")).toBe("42");
    expect(matchMakeSelected("make Active selected")).toBe("Active");
    expect(matchMakeSelected("make it so")).toBeNull();
  });

  test("commands fill an open form through its bridge — and save goes through validation", async () => {
    // A stub of the app's open-form bridge: the same four members
    // the panel works through, with the form's own submit semantics
    // (validate required fields, then post).
    const values: Record<string, string> = {};
    let posted: Record<string, string> | null = null;
    const form = {
      getFields: () => fields,
      getValues: () => ({ ...values }),
      setValue: (name: string, value: string) => {
        values[name] = value;
      },
      save: async (): Promise<string> => {
        const check = validateBeforeSave(fields, values);
        if (!check.ok) throw new Error(`Required fields are empty: ${check.missing.join(", ")}`);
        posted = { ...values };
        return "saved through the form's own submit";
      },
    };

    // Dictated navigation + filling, the way the panel applies it:
    // "set … to …" fills by declared field; "add this text" appends
    // to the field the walkthrough is on.
    const setCmd = matchSetField("set full name to Alex Morgan");
    const idx = findFieldIndex(form.getFields(), setCmd!.field);
    expect(idx).toBe(0);
    form.setValue(fields[idx]!.name, setCmd!.value);
    const nav = parseFieldNavigation("add this text: and Sons");
    expect(nav?.kind).toBe("append");
    if (nav?.kind === "append") {
      const cur = form.getValues()[fields[0]!.name] ?? "";
      form.setValue(fields[0]!.name, [cur, nav.text].filter(Boolean).join(" "));
    }
    expect(form.getValues()["fullName"]).toBe("Alex Morgan and Sons");

    // Save is refused while a required field (Email) is empty, and
    // the refusal names it — nothing posts.
    await expect(form.save()).rejects.toThrow("Email");
    expect(posted).toBeNull();

    // Fill the missing field by voice command and the same save posts.
    const emailCmd = matchSetField("set email to alex@example.com");
    form.setValue(fields[findFieldIndex(fields, emailCmd!.field)]!.name, emailCmd!.value);
    await expect(form.save()).resolves.toContain("saved");
    expect(posted).toEqual({ fullName: "Alex Morgan and Sons", email: "alex@example.com" });
  });
});

describe("Ask — the voice walkthrough", () => {
  test("the start / skip / save / stop commands are recognized", () => {
    expect(isWalkthroughStart("walk me through the form")).toBe(true);
    expect(isWalkthroughStart("form walkthrough")).toBe(true);
    expect(isWalkthroughStart("show the form")).toBe(false);
    expect(isWalkthroughSkip("skip")).toBe(true);
    expect(isWalkthroughSkip("go to next line")).toBe(true);
    expect(isWalkthroughSave("save the form")).toBe(true);
    expect(isWalkthroughSave("done")).toBe(true);
    expect(isWalkthroughStop("stop")).toBe(true);
    expect(isWalkthroughStop("cancel walkthrough")).toBe(true);
  });

  test("the step machine sets values, skips, and finishes at the last field", () => {
    const n = fields.length;
    expect(walkthroughStep(n, 0, "Alex Morgan")).toEqual({ action: "set", nextIndex: 1, finished: false });
    expect(walkthroughStep(n, 0, "skip")).toEqual({ action: "skip", nextIndex: 1, finished: false });
    expect(walkthroughStep(n, n - 1, "last value")).toEqual({ action: "set", nextIndex: n, finished: true });
    expect(walkthroughStep(n, n - 1, "skip")).toEqual({ action: "skip", nextIndex: n, finished: true });
    expect(walkthroughStep(n, 3, "save")).toEqual({ action: "save", nextIndex: 3, finished: true });
    expect(walkthroughStep(n, 3, "stop")).toEqual({ action: "stop", nextIndex: 3, finished: true });
    // A dictated value that merely contains a command word is a value.
    expect(walkthroughStep(n, 0, "Next Day Delivery LLC").action).toBe("set");
  });

  test("required-field validation names exactly the empty required fields", () => {
    expect(missingRequiredFields(fields, {})).toEqual(["Full name", "Email"]);
    expect(missingRequiredFields(fields, { fullName: "Alex" })).toEqual(["Email"]);
    expect(validateBeforeSave(fields, { fullName: "Alex", email: "a@b.c" })).toEqual({ ok: true, missing: [] });
  });
});

describe("Ask — tabular options for query results", () => {
  test("results can be asked for as a table (list) or a chart", () => {
    expect(parseResultView("show the transactions as a table")).toBe("list");
    expect(parseResultView("show it as a list")).toBe("list");
    expect(parseResultView("show it as a chart")).toBe("chart");
    expect(parseResultView("as a graph")).toBe("chart");
    expect(parseResultView("show me the transactions")).toBeNull();
  });

  test("the agent's Lookup method declares the table delivery", () => {
    const lookup = AGENT_METHODS.find((m) => m.method === "Api.Lookup");
    expect(lookup).toBeDefined();
    expect(lookup!.description).toContain("table");
    // And the per-entity form actions Ask fills forms through exist.
    for (const controller of ["MasterRecords", "LinkedRecords", "Transactions", "Activity"]) {
      expect(AGENT_METHODS.some((m) => m.method === `${controller}.Create`)).toBe(true);
      expect(AGENT_METHODS.some((m) => m.method === `${controller}.Edit`)).toBe(true);
    }
    expect(AGENT_METHODS.some((m) => m.method === "Forms.SearchPanel")).toBe(true);
  });
});

describe("Ask — the voice surface (mic + speaker, present and wired)", () => {
  test("dictation is an icon-only microphone; spoken replies ride the speaker toggle", () => {
    const dictation = ASK_VOICE_SURFACE.find((v) => v.id === "dictation")!;
    expect(dictation.iconOnly).toBe(true);
    expect(dictation.control).toContain("microphone");
    // Icon-only means the button carries no "Mic" word — its label
    // is the accessible name only, and it is a full sentence, not
    // the word "Mic".
    expect(dictation.label).toBe("Dictate with the microphone");
    expect(dictation.engine).toContain("SpeechRecognition");
    const speaker = ASK_VOICE_SURFACE.find((v) => v.id === "spoken-replies")!;
    expect(speaker.engine).toBe("speechSynthesis");
    expect(speaker.behavior).toContain("spoken as it arrives");
  });
});

describe("Ask — the generic table endpoint through the controller", () => {
  test("queryEntityTable forwards entity, field, text, view, and purpose untouched", async () => {
    const seen: unknown[] = [];
    const api = {
      queryEntityTable: async (args: unknown) => {
        seen.push(args);
        return { entity: "activity", table: "activity_entries", source: "table" as const, total: 0, views: [{ key: "all", label: "All entries, newest first" }], activeView: "all", rows: [] };
      },
    } as unknown as DashboardApi;
    const dashboard = createDashboardController(api);
    const res = await dashboard.queryEntityTable({ entity: "activity", field: "text", text: "order", view: "all", purpose: "graph" });
    expect(seen).toEqual([{ entity: "activity", field: "text", text: "order", view: "all", purpose: "graph" }]);
    expect(res.views).toEqual([{ key: "all", label: "All entries, newest first" }]);
    expect(res.activeView).toBe("all");
  });
});

describe("Ask — the query-only guardrail and the supervisor role", () => {
  test("supervisor mode is OFF by default in the library config — so Ask cannot update", () => {
    expect(DASHBOARD_BEHAVIOR.supervisor.enabled).toBe(false);
    expect(DASHBOARD_BEHAVIOR.supervisor.flag).toBe("supervisorMode");
    expect(supervisorModeEnabled()).toBe(false);
  });

  test("every update command the interpreter offers is classified as an update", () => {
    const updates: [string, string][] = [
      ["delete master Clients", "delete a record"],
      ["rename Acme Corp to Acme LLC", "rename a record"],
      ["set status of Order #1042 to Paid", "change a record's status"],
      ["set amount of Order #1042 to 500", "change a record's amount"],
      ["add master: New Bakery", "add a record"],
      ["add linked Contacts to Clients", "add a record"],
      ["add transaction: Office rent", "add a record"],
      ["add activity: Called the vendor", "add a record"],
      ["start a new master form", "start a new record form"],
      ["new transaction form", "start a new record form"],
      ["set name to Morgan Bakery", "set a form field"],
      ["type Morgan Bakery in the next text box", "type into a form field"],
      ["make Active selected", "select a form field value"],
      ["add this text: urgent", "add text to a form field"],
      ["go to next line", "fill in a form field by field"],
      ["walk me through the form", "walk through a form"],
      ["save the form", "save"],
      ["apply the admin role template", "apply a role template (it creates sample records)"],
    ];
    for (const [text, label] of updates) expect(parseAskUpdateIntent(text)).toBe(label);
  });

  test("queries, lookups, and navigation are NOT updates — the gate leaves them alone", () => {
    for (const text of [
      "how many master records are there",
      "show me the transactions",
      "give me the list of new small businesses created five days ago",
      "open the master record Clients",
      "what panels are open",
      "activity this week",
      "look up orders with status paid",
      "switch the layout to overlap",
      "close panel Activity Log",
      "methods",
    ]) {
      expect(parseAskUpdateIntent(text)).toBeNull();
    }
  });

  test("the refusal names the query-only rule and the supervisor flag", () => {
    const refusal = askQueryOnlyRefusal("delete a record");
    expect(refusal).toContain("query-only");
    expect(refusal).toContain("supervisorMode");
    expect(refusal).toContain("DASHBOARD_BEHAVIOR.supervisor");
  });
});

describe("Ask — the query configuration: Ask-only queries and the prompt log", () => {
  test("Ask-only queries are declared in the config, over declared entities, and match their phrases", () => {
    expect(ASK_ONLY_QUERIES.length).toBeGreaterThanOrEqual(2);
    for (const q of ASK_ONLY_QUERIES) {
      expect(["master", "linked", "transaction", "activity"]).toContain(q.kind);
      expect(q.phrases.length).toBeGreaterThan(0);
      expect(q.createdDaysAgo).toBeGreaterThanOrEqual(0);
      expect(matchAskOnlyQuery(q.phrases[0]!)).toBe(q);
    }
    expect(matchAskOnlyQuery("show me activity this week")?.key).toBe("activity-last-7-days");
    expect(matchAskOnlyQuery("how many master records are there")).toBeNull();
    // An Ask-only query is answered by Ask but is not a panel and
    // not part of the master data list — its entity may even be
    // configured out of the master view (activity is).
    expect(entityShowsInMasterView("activity")).toBe(false);
  });

  test("the prompt log trims, de-duplicates by normalized text, and caps", () => {
    let log: AskPromptCandidate[] = [];
    log = appendPromptCandidate(log, "  Which vendors are late? ", "no answer in the specified queries", "2026-12-13T00:00:00.000Z");
    expect(log).toEqual([{ prompt: "Which vendors are late?", reason: "no answer in the specified queries", at: "2026-12-13T00:00:00.000Z" }]);
    log = appendPromptCandidate(log, "which vendors are late?", "no answer in the specified queries", "2026-12-13T01:00:00.000Z");
    expect(log.length).toBe(1);
    expect(log[0]!.at).toBe("2026-12-13T01:00:00.000Z");
    for (let i = 0; i < 60; i++) log = appendPromptCandidate(log, `question ${i}`, "no answer in the specified queries", "2026-12-13T02:00:00.000Z");
    expect(log.length).toBe(ASK_PROMPT_LOG_LIMIT);
    expect(appendPromptCandidate(log, "   ", "x", "2026-12-13T02:00:00.000Z")).toBe(log);
  });
});

describe("Ask — field changes on the open / active panel", () => {
  test("'change the date from December 2 to December 3' parses as a field change", () => {
    expect(parseFieldChange("change the date from December 2 to December 3")).toEqual({
      field: "date",
      fromValue: "December 2",
      toValue: "December 3",
    });
    expect(parseFieldChange("change the date to December 3")).toEqual({ field: "date", fromValue: null, toValue: "December 3" });
    expect(parseFieldChange("change it to December 3")).toEqual({ field: null, fromValue: null, toValue: "December 3" });
    expect(parseFieldChange("update the due date to December 3")).toEqual({ field: "due date", fromValue: null, toValue: "December 3" });
    expect(parseFieldChange("how many master records are there")).toBeNull();
    // And the guardrail classifier recognizes it as an update intent.
    expect(parseAskUpdateIntent("change the date from December 2 to December 3")).toBe("change a field on the open panel");
  });

  test("spoken dates parse, and the written value matches how the field stores dates", () => {
    expect(parseSpokenDate("December 3")).toEqual({ year: null, month: 12, day: 3 });
    expect(parseSpokenDate("Dec 3, 2026")).toEqual({ year: 2026, month: 12, day: 3 });
    expect(parseSpokenDate("2026-12-03")).toEqual({ year: 2026, month: 12, day: 3 });
    const now = new Date(2026, 11, 2);
    // A date-typed field stores ISO: December 3 takes the current value's year.
    expect(resolveFieldChangeValue({ name: "dueDate", label: "Due date", type: "date" }, "2026-12-02", "December 3", now)).toBe("2026-12-03");
    // A text field showing "December 2" gets "December 3" in the same style.
    expect(resolveFieldChangeValue({ name: "dateLabel", label: "Date", type: "text" }, "December 2", "December 3", now)).toBe("December 3");
    // Non-date values pass through untouched.
    expect(resolveFieldChangeValue({ name: "status", label: "Status", type: "text" }, "Pending", "Cleared", now)).toBe("Cleared");
  });

  test("change the date from December 2 to December 3 on the open panel — applied through the form's own controls", () => {
    // The open panel's form, as the bridge exposes it: a declared
    // date field currently showing December 2 (stored as ISO).
    const formFields: AskFormField[] = [
      { name: "label", label: "Label", type: "text" },
      { name: "dueDate", label: "Due date", type: "date" },
      { name: "startDate", label: "Start date", type: "date" },
    ];
    const values: Record<string, string> = { label: "Quarterly review", dueDate: "2026-12-02", startDate: "2026-11-01" };
    const form = {
      getFields: () => formFields,
      getValues: () => ({ ...values }),
      setValue: (name: string, value: string) => {
        values[name] = value;
      },
    };
    const change = parseFieldChange("change the date from December 2 to December 3")!;
    const idx = findFieldChangeTarget(form.getFields(), form.getValues(), change);
    // "the date" + the from-value December 2 resolve to the Due date
    // field — the one actually showing December 2, not Start date.
    expect(idx).toBe(1);
    const field = formFields[idx]!;
    const written = resolveFieldChangeValue(field, form.getValues()[field.name] ?? "", change.toValue, new Date(2026, 11, 2));
    form.setValue(field.name, written);
    expect(form.getValues()["dueDate"]).toBe("2026-12-03");
    expect(form.getValues()["startDate"]).toBe("2026-11-01");
  });

  test("the pronoun form targets the field showing the from-value, else the date field", () => {
    const formFields: AskFormField[] = [
      { name: "label", label: "Label", type: "text" },
      { name: "dateLabel", label: "Date", type: "text" },
    ];
    const values = { label: "Entry", dateLabel: "December 2" };
    const change = parseFieldChange("change it to December 3")!;
    const idx = findFieldChangeTarget(formFields, values, { ...change, fromValue: "December 2" });
    expect(idx).toBe(1);
    expect(resolveFieldChangeValue(formFields[idx]!, values.dateLabel, change.toValue, new Date(2026, 11, 2))).toBe("December 3");
    expect(findFieldChangeTarget(formFields, values, change)).toBe(1);
    expect(findFieldChangeTarget(formFields, values, { field: "nope", fromValue: null, toValue: "x" })).toBe(-1);
  });
});

describe("master data view visibility (supervisor sees all)", () => {
  test("entities show per their query configuration; Activity is configured out of the master view", () => {
    expect(SERVICE_MODEL.find((m) => m.kind === "activity")!.showInMasterView).toBe(false);
    expect(entityShowsInMasterView("master")).toBe(true);
    expect(entityShowsInMasterView("linked")).toBe(true);
    expect(entityShowsInMasterView("transaction")).toBe(true);
    expect(entityShowsInMasterView("activity")).toBe(false);
    // Hidden from the view is not hidden from queries: the entity
    // stays in the contract, table-only endpoint and all.
    const activity = SERVICE_MODEL.find((m) => m.kind === "activity")!;
    expect(activity.tableOnly).toBe(true);
    expect(activity.fields.length).toBeGreaterThan(0);
  });
});

describe("the standard task set (declared in the contract)", () => {
  test("every standard task is declared with its contract method and gate", () => {
    expect(ASK_STANDARD_TASKS.map((t) => t.id)).toEqual(["web-search", "form-handling", "dictation", "export", "image-paste"]);
    for (const t of ASK_STANDARD_TASKS) {
      expect(AGENT_METHODS.some((m) => m.method === t.method)).toBe(true);
    }
    expect(ASK_STANDARD_TASKS.find((t) => t.id === "web-search")!.gate).toBe("online");
    expect(ASK_STANDARD_TASKS.find((t) => t.id === "form-handling")!.gate).toBe("supervisor-for-updates");
  });

  test("a task is available only when the host's method list declares it", () => {
    expect(standardTaskEnabled(AGENT_METHODS, "web-search")).toBe(true);
    const hostMethods = AGENT_METHODS.filter((m) => m.method !== "Ask.WebSearch");
    expect(standardTaskEnabled(hostMethods, "web-search")).toBe(false);
    expect(standardTaskEnabled(hostMethods, "export")).toBe(true);
    expect(standardTaskEnabled(AGENT_METHODS, "no-such-task")).toBe(false);
    expect(askTaskUnavailable("web-search")).toContain("Ask.WebSearch");
  });

  test("web-search requests parse to their topic, and only those", () => {
    expect(parseWebSearchRequest("search the web for ohio food recalls")).toBe("ohio food recalls");
    expect(parseWebSearchRequest("search online for best angular books")).toBe("best angular books");
    expect(parseWebSearchRequest("look up visa bulletin dates on the web")).toBe("visa bulletin dates");
    expect(parseWebSearchRequest("search the web for")).toBeNull();
    expect(parseWebSearchRequest("search transactions")).toBeNull();
    expect(parseWebSearchRequest("find north market")).toBeNull();
    expect(ASK_WEB_SEARCH_OFFLINE).toContain("offline");
  });
});

describe("prompt engineering rules and the host prompt configuration", () => {
  test("the rules are declared: instruction-first, declared context only, constrained output", () => {
    const ids = ASK_PROMPT_RULES.map((r) => r.id);
    expect(ids).toContain("instruction-first");
    expect(ids).toContain("declared-context-only");
    expect(ids).toContain("constrained-output");
    expect(ids).toContain("host-configurable");
  });

  test("buildAskPrompt puts the instruction first, then labeled context, then the output constraints", () => {
    const prompt = buildAskPrompt("webSearch", { topic: "ohio recalls", sourceText: "RESULT one https://example.com/a" });
    const lines = prompt.split("\n");
    expect(lines[0]).toContain("ohio recalls");
    expect(prompt).toContain("Source:\nRESULT one https://example.com/a");
    expect(prompt).toContain("Return at most 8 items");
    expect(prompt).toContain("exactly as it appears");
    expect(prompt.indexOf("Source:")).toBeGreaterThan(0);
    expect(prompt.indexOf("Output:")).toBeGreaterThan(prompt.indexOf("Source:"));
  });

  test("the host configuration changes templates, included context, and rule settings — no code change", () => {
    const config = mergeAskPromptConfig({
      templates: { webSearch: "Host instruction about {topic}.", feedDistill: "x", imageQuestion: "y" },
      include: { sourceText: false, userQuestion: true },
      rules: { maxItems: 3, requireVerbatimUrls: false, declaredContextOnly: false },
    });
    const prompt = buildAskPrompt("webSearch", { topic: "topic A", sourceText: "SHOULD NOT APPEAR" }, config);
    expect(prompt.split("\n")[0]).toBe("Host instruction about topic A.");
    expect(prompt).not.toContain("SHOULD NOT APPEAR");
    expect(prompt).toContain("Return at most 3 items");
    expect(prompt).not.toContain("exactly as it appears");
    // Partial configuration merges over the defaults.
    const partial = mergeAskPromptConfig({ rules: { maxItems: 5, requireVerbatimUrls: true, declaredContextOnly: true } });
    expect(partial.templates.webSearch).toBe(DEFAULT_ASK_PROMPT_CONFIG.templates.webSearch);
    expect(partial.rules.maxItems).toBe(5);
    // The contract document carries the merged configuration.
    const doc = parseContractDocument({ askPromptConfig: { rules: { maxItems: 4 } } });
    expect(doc.askPromptConfig.rules.maxItems).toBe(4);
    expect(doc.askPromptConfig.templates.imageQuestion).toContain("attached image");
  });

  test("the prompt configuration is persistable: the save action is declared in the action catalog (0.4.1)", () => {
    const save = DASHBOARD_ACTIONS.find((a) => a.action === "saveAskPromptConfig");
    expect(save).toBeDefined();
    expect(save!.purpose).toContain("AskPromptConfig");
    // The configuration the action persists is the same shape the
    // builder consumes: a merged config round-trips through the
    // builder unchanged in shape.
    const merged = mergeAskPromptConfig({ rules: { maxItems: 6, requireVerbatimUrls: true, declaredContextOnly: true } });
    const prompt = buildAskPrompt("feedDistill", { topic: "recalls", sourceText: "S" }, merged);
    expect(prompt).toContain("Return at most 6 items");
  });

  test("the image prompt carries the caller's question as its own section", () => {
    const prompt = buildAskPrompt("imageQuestion", { question: "What is the total?" });
    expect(prompt).toContain("Question: What is the total?");
    const bare = buildAskPrompt("imageQuestion", { question: "" });
    expect(bare).toContain("Describe the image and extract its text.");
  });
});
