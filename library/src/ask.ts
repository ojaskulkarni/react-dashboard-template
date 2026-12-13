// @ojaskulkarni/dashboard-ui — the Ask panel's command surface.
//
// The pure half of the agentic interface: the command recognizers,
// the form-walkthrough step machine, and the save-validation rule
// the Ask panel runs against an open form's declared fields, plus
// the declared voice surface. The panel itself (and its bridge to
// the MVC controllers) lives in the app; everything here is shared,
// host-independent, and covered by tests/ask-panel.test.ts.

// ------------------------------------------------------------ Ask surface
// The Ask panel's command surface as pure functions — the exact
// recognizers and rules the panel runs, factored out of the view so
// they are testable and so a host implementing its own Ask surface
// gets identical behavior:
//
// - Field navigation against an open form ("go to next line",
//   "add this text …") — the spoken entry commands that work a form
//   opened in a panel field by field.
// - The form walkthrough: name each field, dictate each value,
//   skip / save / stop — the step machine below decides each step.
// - Field filling by name ("set <field> to <value>", "type … in the
//   next text box", "make … selected"), resolved against the form's
//   DECLARED fields (name or label), never against the DOM.
// - Save through validation: a form saves through its own submit;
//   the required-field rule the submit enforces is
//   `missingRequiredFields` — a save with a required field empty
//   does not post, and the missing labels are what the user hears.
// - Tabular options: a query's results are offered as a list (the
//   table) or a chart; `parseResultView` reads which one was asked
//   for.
// - The voice surface: dictation (an icon-only microphone button —
//   no "Mic" word — writing into the prompt) and spoken replies
//   (the speaker toggle). Both are feature-detected browser APIs;
//   typing always works.

/** A declared form field, as the Ask surface needs it. */
export interface AskFormField {
  name: string;
  label: string;
  required?: boolean;
  type?: string;
}

/** Spoken field navigation on the open form. */
export type AskFieldNavigation = { kind: "next" } | { kind: "append"; text: string };

/**
 * "go to next line" / "next" advances to the next field of the open
 * form; "add this text: …" / "add … to the field" appends dictated
 * text to the current field. Anything else is not field navigation.
 */
export function parseFieldNavigation(text: string): AskFieldNavigation | null {
  const q = text.trim();
  if (/^(go to )?(the )?next (line|field|one)[.!]?$/i.test(q) || /^next[.!]?$/i.test(q)) return { kind: "next" };
  const m = q.match(/^(?:add|append)(?: this)? text[:\s]+(.+)$/i) ?? q.match(/^add (.+) to (?:the )?(?:field|line)[.!]?$/i);
  if (m?.[1]) return { kind: "append", text: m[1].trim() };
  return null;
}

export function isWalkthroughStart(text: string): boolean {
  const q = text.trim();
  return /^(walk me through|walk through|guide me through)( the| this)? form[.!]?$/i.test(q) || /^form walkthrough[.!]?$/i.test(q);
}

export function isWalkthroughStop(text: string): boolean {
  return /^(stop|cancel|end)( walkthrough)?[.!]?$/i.test(text.trim());
}

export function isWalkthroughSave(text: string): boolean {
  return /^(save|done|finish)( the form| it| now)?[.!]?$/i.test(text.trim());
}

export function isWalkthroughSkip(text: string): boolean {
  return /^(skip|next|pass|next (line|field)|go to (the )?next (line|field))[.!]?$/i.test(text.trim());
}

/** "set <field> to <value>" — the field is resolved by findFieldIndex. */
export function matchSetField(text: string): { field: string; value: string } | null {
  const m = text.trim().match(/^set (?:the )?(.+?) to (.+)$/i);
  return m?.[1] && m[2] ? { field: m[1].trim(), value: m[2].trim() } : null;
}

/** "type <value> in the next text box" — fills the next empty field. */
export function matchTypeInNextBox(text: string): string | null {
  const m = text.trim().match(/^type (.+?) in(?:to)? (?:the )?next(?: text)? ?box[.!]?$/i);
  return m?.[1]?.trim() ?? null;
}

/** "make <option> selected" — picks an option of the form's select field. */
export function matchMakeSelected(text: string): string | null {
  const m = text.trim().match(/^make (.+?) selected[.!]?$/i);
  return m?.[1]?.trim() ?? null;
}

/**
 * Resolve a spoken field name against the declared fields: exact
 * field name, exact label (a trailing "(…)" note ignored), or a
 * label containing the spoken words. Returns -1 when nothing
 * matches — the panel then names the form's fields back.
 */
export function findFieldIndex(fields: { name: string; label: string }[], spoken: string): number {
  const s = spoken
    .toLowerCase()
    .replace(/\s*(field|text ?box|box)$/, "")
    .trim();
  return fields.findIndex(
    (f) => f.name.toLowerCase() === s || f.label.toLowerCase().replace(/\s*\(.*\)$/, "") === s || f.label.toLowerCase().includes(s),
  );
}

/** The labels of required fields with no value yet — what blocks a save. */
export function missingRequiredFields(fields: AskFormField[], values: Record<string, string>): string[] {
  return fields.filter((f) => f.required && !(values[f.name] ?? "").trim()).map((f) => f.label);
}

/** Save-through-validation: the form's own submit posts only when
 * every required field carries a value. */
export function validateBeforeSave(fields: AskFormField[], values: Record<string, string>): { ok: boolean; missing: string[] } {
  const missing = missingRequiredFields(fields, values);
  return { ok: missing.length === 0, missing };
}

export type WalkthroughAction = "set" | "skip" | "save" | "stop";

/**
 * One step of the voice walkthrough. Any input that is not a
 * walkthrough command IS the current field's value ("set"); "skip"
 * advances without setting; "save" / "stop" end the walkthrough
 * (save posts through the form's own submit, stop leaves the
 * values in the form unsaved). `finished` is true when the step
 * moved past the last field.
 */
export function walkthroughStep(fieldCount: number, index: number, input: string): { action: WalkthroughAction; nextIndex: number; finished: boolean } {
  if (isWalkthroughStop(input)) return { action: "stop", nextIndex: index, finished: true };
  if (isWalkthroughSave(input)) return { action: "save", nextIndex: index, finished: true };
  const nextIndex = index + 1;
  if (isWalkthroughSkip(input)) return { action: "skip", nextIndex, finished: nextIndex >= fieldCount };
  return { action: "set", nextIndex, finished: nextIndex >= fieldCount };
}

/** Which presentation of a query's results was asked for: the list
 * (the table) or the chart. Null when the text doesn't say. */
export function parseResultView(text: string): "list" | "chart" | null {
  const q = text.trim().toLowerCase();
  if (q === "table" || q === "list" || /(as a|in a|show( it| that| them)? as a?) (table|list)\b/.test(q)) return "list";
  if (q === "chart" || q === "graph" || /(as a|in a|show( it| that| them)? as a?) (chart|graph)\b/.test(q)) return "chart";
  return null;
}

/**
 * The Ask panel's voice surface, declared so hosts and tests can
 * rely on it: dictation is an ICON-ONLY microphone button (there is
 * no "Mic" word on it) whose words land in the prompt box; the
 * speaker toggle reads each reply aloud. Both are feature-detected
 * — where the browser has no speech recognition, or the microphone
 * is blocked, the panel says so and typing still works.
 */
export const ASK_VOICE_SURFACE = [
  {
    id: "dictation",
    control: "microphone button",
    iconOnly: true,
    label: "Dictate with the microphone",
    engine: "SpeechRecognition (feature-detected)",
    behavior: "Dictated words (interim and final) land in the prompt box; Send treats them exactly like typed text.",
  },
  {
    id: "spoken-replies",
    control: "speaker toggle",
    iconOnly: false,
    label: "Speak replies aloud",
    engine: "speechSynthesis",
    behavior: "While on, each new reply is spoken as it arrives; turning it off cancels speech. A per-answer Speak button stays available either way.",
  },
] as const;

// ------------------------------------------------------------
// The Ask guardrail: query-only by default, supervisor override.
//
// Ask answers the queries the configuration specifies — the
// declared entity queries behind the master data view, plus the
// Ask-only queries declared below. It does NOT create, change, or
// delete anything: no new records, no renames, no field edits, no
// form filling or saving, no deletes. The one exception is
// supervisor mode: a supervisor sets the library flag
// (DASHBOARD_BEHAVIOR.supervisor, flag name "supervisorMode") in
// this library's config, and only then do the update commands
// work. The classifier below recognizes exactly the update
// commands the interpreter itself offers, so the gate and the
// interpreter can never drift apart silently — a command the
// classifier misses is still just a command the interpreter
// would have run, and the tests pin the pairs together.

/** Classify a text as an Ask UPDATE command, returning a short
 * label of what it would do, or null when it is a query /
 * navigation / anything else. Pure and shared: the panel gates on
 * this before the interpreter runs. */
export function parseAskUpdateIntent(text: string): string | null {
  const q = text.trim();
  if (!q) return null;
  if (isWalkthroughStart(q)) return "walk through a form";
  const nav = parseFieldNavigation(q);
  if (nav?.kind === "append") return "add text to a form field";
  if (nav?.kind === "next") return "fill in a form field by field";
  if (/^delete\s+(master|linked|transaction|activity)\s+/i.test(q)) return "delete a record";
  if (/^rename\s+.+\s+to\s+/i.test(q)) return "rename a record";
  if (/^set\s+status\s+of\s+/i.test(q)) return "change a record's status";
  if (/^set\s+amount\s+of\s+/i.test(q)) return "change a record's amount";
  if (
    /^(?:start|begin|open)(?:\s+a)?\s+new\s+(master|linked|transaction|activity)(?:\s+record|\s+entry)?\s+form/i.test(q) ||
    /^new\s+(master|linked|transaction|activity)\s+form/i.test(q) ||
    /^(?:start|begin)(?:\s+a)?\s+new\s+form/i.test(q)
  )
    return "start a new record form";
  if (/^add\s+(?:a\s+)?master(?:\s+record)?[:\s]+/i.test(q)) return "add a record";
  if (/^add\s+linked\s+/i.test(q)) return "add a record";
  if (/^add\s+(?:a\s+)?transaction[:\s]+/i.test(q)) return "add a record";
  if (/^add\s+(?:an\s+)?activity(?:\s+entry)?[:\s]+/i.test(q)) return "add a record";
  if (/^(?:apply|load|use)(?: the)? \w+ role template$/i.test(q) || /^role template (?:for (?:the )?)?\w+$/i.test(q)) return "apply a role template (it creates sample records)";
  if (matchSetField(q)) return "set a form field";
  if (matchTypeInNextBox(q) != null) return "type into a form field";
  if (matchMakeSelected(q) != null) return "select a form field value";
  if (isWalkthroughSave(q) || /^save\b/i.test(q)) return "save";
  return null;
}

/** The refusal Ask gives an update command while the supervisor
 * flag is off. It names what Ask CAN do (the specified queries)
 * and the exact flag a supervisor sets to enable updates. */
export function askQueryOnlyRefusal(intent: string): string {
  return (
    `I can't ${intent} — Ask is query-only in this dashboard. Ask answers the queries the configuration specifies: lookups and counts over the declared entities (the ones behind the master data view) and the Ask-only queries declared in the library config. ` +
    `Creating, changing, or deleting records — and filling or saving forms through Ask — is enabled only in supervisor mode, when a supervisor sets the “supervisorMode” flag in the library's internal config (DASHBOARD_BEHAVIOR.supervisor). It isn't set here. ` +
    `You can still make that change by hand in the record's own form; Ask will gladly look anything up for you.`
  );
}

// ------------------------------------------------------------
// Ask-only queries: query results declared in the library's query
// configuration that Ask can answer but that do NOT appear in the
// master data list and get no panel — for users who cannot or do
// not want to add a panel. Each entry is answered through the
// same declared Lookup machinery (here: the created-date
// condition over the entity's declared createdAt field). New
// prompts from the prompt log (below) are folded in by adding
// entries here — that is how the query set grows: configuration,
// reviewed by a supervisor, never improvised at runtime. Later
// this list can be read from a shared table behind the same
// shape, exactly like the SQL entity config.

export type AskEntityKind = "master" | "linked" | "transaction" | "activity";

export interface AskOnlyQuery {
  key: string;
  label: string;
  /** Phrases (lowercase) that ask for this query. */
  phrases: string[];
  kind: AskEntityKind;
  /** The created-date condition, in days ago (0 = today). */
  createdDaysAgo: number;
}

export const ASK_ONLY_QUERIES: AskOnlyQuery[] = [
  {
    key: "activity-last-7-days",
    label: "Activity in the last 7 days",
    phrases: ["activity in the last seven days", "activity in the last 7 days", "activity this week", "recent activity entries"],
    kind: "activity",
    createdDaysAgo: 7,
  },
  {
    key: "transactions-created-today",
    label: "Transactions created today",
    phrases: ["transactions created today", "transactions from today", "todays transactions", "today's transactions"],
    kind: "transaction",
    createdDaysAgo: 0,
  },
];

/** Find the Ask-only query a text is asking for, if any. */
export function matchAskOnlyQuery(text: string): AskOnlyQuery | null {
  const t = text.toLowerCase();
  return ASK_ONLY_QUERIES.find((q) => q.phrases.some((p) => t.includes(p))) ?? null;
}

// ------------------------------------------------------------
// The prompt log: prompts Ask could not answer from the
// specified queries, kept so a supervisor can fold them into
// the query configuration (a declared field/query, or an
// Ask-only query above). For now the log lives with the
// library's own configuration — the library cannot create a
// table in a host — so the app keeps the running log in the
// shared Ask session and shows it in the Ask panel; entries are
// meant to be copied into the config at review time. The shape
// is the contract a future table-backed log keeps.

export interface AskPromptCandidate {
  prompt: string;
  /** Why it was logged (e.g. "no answer in the specified queries"). */
  reason: string;
  /** ISO timestamp of the (latest) time it was asked. */
  at: string;
}

export const ASK_PROMPT_LOG_LIMIT = 50;

/** Append a candidate prompt to the log: trimmed, de-duplicated
 * by normalized text (a repeat updates the timestamp), capped
 * at ASK_PROMPT_LOG_LIMIT with the oldest dropped. Pure. */
export function appendPromptCandidate(log: AskPromptCandidate[], prompt: string, reason: string, atIso: string): AskPromptCandidate[] {
  const text = prompt.trim();
  if (!text) return log;
  const norm = text.toLowerCase();
  const rest = log.filter((e) => e.prompt.trim().toLowerCase() !== norm);
  return [...rest, { prompt: text, reason, at: atIso }].slice(-ASK_PROMPT_LOG_LIMIT);
}
