// @ojaskulkarni/dashboard-ui — the Ask panel's command surface.
//
// The pure half of the agentic interface: the command recognizers,
// the form-walkthrough step machine, and the save-validation rule
// the Ask panel runs against an open form's declared fields, plus
// the declared voice surface. The panel itself (and its bridge to
// the MVC controllers) lives in the app; everything here is shared,
// host-independent, and covered by tests/ask-panel.test.ts.

/**
 * Dictation patience (library 0.6.0): how long the microphone keeps
 * listening through silence before it stops on its own. Recognition
 * runs CONTINUOUSLY and, when the browser ends a session by itself,
 * the panel restarts it while the user has not tapped stop and the
 * silence since the last heard words is under `silenceToleranceMs` —
 * a speaker pausing mid-thought is not cut off. The stop control is
 * unchanged: tapping the microphone button again ends dictation at
 * once, whatever the tolerance says.
 */
export const ASK_DICTATION = {
  continuous: true,
  silenceToleranceMs: 10000,
} as const;

/**
 * The confirmation rule (library 0.6.0) — a firm rule of the Ask
 * surface, not a supervisor-only behavior: a command that would SAVE
 * or UPDATE data (create / edit / delete a record, save a form —
 * staged draft or open form — apply a role template) NEVER runs on
 * the command alone. Ask first states what will change and on which
 * record, and runs the command only after the user confirms (the
 * Confirm control in the panel, or a spoken/typed "yes"). Read-only
 * commands — queries, lookups, counts, navigation, panel and layout
 * arrangement — run immediately, as before. The supervisor guardrail
 * is separate and still applies first: where updates are not allowed
 * at all, the command is refused, never confirmed.
 */
export const ASK_CONFIRMATION = {
  requiredForUpdates: true,
  /** The exact sentence frame Ask answers with when a command is
   * held for confirmation — the summary names the change and the
   * record it lands on. */
  prompt: (summary: string) =>
    `Before I do that, please confirm: ${summary} Nothing has changed yet — confirm with the Confirm button below, or say “yes” to go ahead and “no” to cancel.`,
  cancelled: "Cancelled — nothing was changed.",
} as const;

/** A reply to a pending confirmation: "yes" / "confirm" / "go ahead"
 * confirms; "no" / "cancel" / "stop" cancels; anything else is a new
 * command (the pending confirmation stays until it is answered or
 * replaced). */
export function parseAskConfirmationReply(text: string): "confirm" | "cancel" | null {
  const q = text.trim().toLowerCase().replace(/[.!]+$/, "");
  if (["yes", "confirm", "go ahead", "yes confirm", "do it", "proceed"].includes(q)) return "confirm";
  if (["no", "cancel", "stop", "never mind", "nevermind", "don't", "do not"].includes(q)) return "cancel";
  return null;
}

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

// ------------------------------------------------------------
// Field changes on the open / active panel's form.
//
// "Change the date from December 2 to December 3" is the natural
// way to ask for a field change — but the interpreter historically
// only understood "set <field> to <value>", and it applied the
// value verbatim, so a spoken date ("December 3") never landed in
// a date control (which stores ISO) or matched the value it was
// meant to replace. The helpers below close that gap:
//
// - `parseFieldChange` recognizes change / update / set phrasings,
//   with or without the "from <old value>" part, and the pronoun
//   form ("change it to …").
// - `parseSpokenDate` reads a spoken/written date (month names,
//   ISO, or numeric) into its parts.
// - `resolveFieldChangeValue` turns the spoken target value into
//   the value the FIELD stores: ISO for a date-typed field, the
//   field's own current format otherwise (a text field showing
//   "December 2" gets "December 3").
// - `findFieldChangeTarget` resolves which field the change hits:
//   the named declared field, or — for "it" — the field whose
//   current value matches the "from" value, else the form's date
//   field.

/** A field change asked for in words: which field (null for the
 * pronoun "it"), the value it should change FROM (when named),
 * and the value it should change TO (as spoken). */
export interface FieldChange {
  field: string | null;
  fromValue: string | null;
  toValue: string;
}

/** Parse "change the date from December 2 to December 3",
 * "change the date to December 3", "update <field> to <value>",
 * "change it to December 3", and the plain "set … to …" form. */
export function parseFieldChange(text: string): FieldChange | null {
  const q = text.trim().replace(/[.!?]+$/, "");
  let m = q.match(/^(?:change|update|set)\s+(?:the\s+)?(.+?)\s+from\s+(.+?)\s+to\s+(.+)$/i);
  if (m?.[1] && m[2] && m[3]) return { field: m[1].trim(), fromValue: m[2].trim(), toValue: m[3].trim() };
  m = q.match(/^(?:change|update)\s+it\s+to\s+(.+)$/i);
  if (m?.[1]) return { field: null, fromValue: null, toValue: m[1].trim() };
  m = q.match(/^(?:change|update)\s+(?:the\s+)?(.+?)\s+to\s+(.+)$/i);
  if (m?.[1] && m[2]) return { field: m[1].trim(), fromValue: null, toValue: m[2].trim() };
  const set = matchSetField(q);
  if (set) return { field: set.field, fromValue: null, toValue: set.value };
  return null;
}

const MONTHS: Record<string, number> = {
  january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4, may: 5, june: 6, jun: 6,
  july: 7, jul: 7, august: 8, aug: 8, september: 9, sep: 9, sept: 9, october: 10, oct: 10, november: 11, nov: 11, december: 12, dec: 12,
};
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Read a date out of spoken/written text: "December 3",
 * "Dec 3, 2026", "3 December 2026", "2026-12-03", "12/3/2026".
 * Returns its parts (year only when stated), or null. */
export function parseSpokenDate(text: string): { year: number | null; month: number; day: number } | null {
  const t = text.trim().replace(/,/g, " ").replace(/\s+/g, " ");
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
  m = t.match(/^([A-Za-z]+)\.?\s+(\d{1,2})(?:\s+(\d{4}))?$/);
  if (m && MONTHS[m[1]!.toLowerCase()]) return { year: m[3] ? Number(m[3]) : null, month: MONTHS[m[1]!.toLowerCase()]!, day: Number(m[2]) };
  m = t.match(/^(\d{1,2})\s+([A-Za-z]+)\.?(?:\s+(\d{4}))?$/);
  if (m && MONTHS[m[2]!.toLowerCase()]) return { year: m[3] ? Number(m[3]) : null, month: MONTHS[m[2]!.toLowerCase()]!, day: Number(m[1]) };
  m = t.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/);
  if (m) return { year: m[3] ? Number(m[3]) : null, month: Number(m[1]), day: Number(m[2]) };
  return null;
}

const isoOf = (year: number, month: number, day: number): string =>
  `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

/** The value a field change should write into the field: when the
 * spoken target is a date, it is written the way the field stores
 * dates — ISO (`YYYY-MM-DD`) for a date-typed field or an ISO
 * current value; the "Month D" style when the current value is in
 * that style (a text date field); the year comes from the spoken
 * date, else from the current value, else the current year.
 * Non-date targets pass through as spoken. */
export function resolveFieldChangeValue(
  field: { name: string; label: string; type?: string },
  currentValue: string,
  spoken: string,
  now: Date = new Date(),
): string {
  const target = parseSpokenDate(spoken);
  if (!target) return spoken.trim();
  const current = parseSpokenDate(currentValue.trim());
  const year = target.year ?? current?.year ?? now.getFullYear();
  if (field.type === "date" || /^\d{4}-\d{1,2}-\d{1,2}$/.test(currentValue.trim())) return isoOf(year, target.month, target.day);
  if (/^[A-Za-z]+\.?\s+\d{1,2}/.test(currentValue.trim())) {
    const name = MONTH_NAMES[target.month - 1]!;
    return current?.year != null || target.year != null ? `${name} ${target.day}, ${year}` : `${name} ${target.day}`;
  }
  return spoken.trim();
}

/** Which declared field a field change hits: the named field
 * (by name/label, via findFieldIndex); for the pronoun form, the
 * field whose current value IS the "from" value (dates compared
 * as dates, so "December 2" matches a stored "2026-12-02"); else
 * the form's first date field. -1 when nothing matches. */
export function findFieldChangeTarget(
  fields: { name: string; label: string; type?: string }[],
  values: Record<string, string>,
  change: FieldChange,
): number {
  if (change.field) {
    const named = findFieldIndex(fields, change.field);
    if (named !== -1) return named;
  }
  if (change.fromValue) {
    const fromDate = parseSpokenDate(change.fromValue);
    const hit = fields.findIndex((f) => {
      const v = (values[f.name] ?? "").trim();
      if (!v) return false;
      if (v.toLowerCase() === change.fromValue!.toLowerCase()) return true;
      const vd = parseSpokenDate(v);
      return !!(fromDate && vd && vd.month === fromDate.month && vd.day === fromDate.day && (fromDate.year == null || vd.year == null || vd.year === fromDate.year));
    });
    if (hit !== -1) return hit;
  }
  if (!change.field) {
    const dateHit = fields.findIndex(
      (f) => f.type === "date" || /date|when/i.test(f.name) || /date|when/i.test(f.label),
    );
    if (dateHit !== -1) return dateHit;
  }
  return -1;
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
    behavior:
      "Dictated words (interim and final) land in the prompt box; Send treats them exactly like typed text. Listening is patient: it runs continuously and tolerates a mid-thought pause (see ASK_DICTATION) — tapping the microphone again is the stop control.",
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
  if (parseFieldChange(q) && !matchSetField(q)) return "change a field on the open panel";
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

// ------------------------------------------------------------
// The standard task set: the common tasks every host gets with
// Ask, the way a standard library ships common functions. Each
// task is DECLARED here and in the contract's agent methods
// (AGENT_METHODS in ./mvc) — a host controls which are available
// by listing (or omitting) the task's method in its contract
// document's agentMethods, exactly like every other Ask method.
// A task the host does not declare is not offered, and Ask says
// so when it is asked for.

export type AskTaskGate = "none" | "online" | "supervisor-for-updates";

export interface AskStandardTask {
  id: string;
  label: string;
  /** The contract method that declares this task (AGENT_METHODS). */
  method: string;
  /** What must hold before the task runs. "online" tasks run only
   * while the client reports a connection; when it doesn't, Ask
   * answers that the task needs a connection instead of guessing. */
  gate: AskTaskGate;
  description: string;
}

export const ASK_STANDARD_TASKS: AskStandardTask[] = [
  {
    id: "web-search",
    label: "Search the internet",
    method: "Ask.WebSearch",
    gate: "online",
    description:
      "“search the web for …” / “look up … on the web”: searches the internet for the topic and answers from the results, with their sources. Online only — while offline Ask says so and does not invent results. Results are cached on the client, so a repeat search within the hour is served from the cache.",
  },
  {
    id: "form-handling",
    label: "Form handling",
    method: "Ask.FormHandling",
    gate: "supervisor-for-updates",
    description:
      "Work an open form by voice or typing: set fields by name, change a field from one value to another, go to the next line, add dictated text, walk through the form field by field, and save through the form's own validation and submit. Filling and saving are update commands — the supervisor gate applies to them exactly as to every other update.",
  },
  {
    id: "dictation",
    label: "Dictation",
    method: "Ask.Dictation",
    gate: "none",
    description:
      "The icon-only microphone button: dictated words (and pasted text) land in the prompt box and Send treats them exactly like typed text. Spoken replies are the other half of the voice surface (ASK_VOICE_SURFACE).",
  },
  {
    id: "export",
    label: "Export",
    method: "Ask.Export",
    gate: "none",
    description:
      "“export <entity>” / “export all data”: generates the Excel export of a table's Lookup results, or of everything; every answer also carries its own Export button, and query panels export their results the same way.",
  },
  {
    id: "image-paste",
    label: "Pasted image questions",
    method: "Ask.ReadPastedImage",
    gate: "none",
    description:
      "Paste an image (e.g. a screenshot) into the prompt: it attaches to the prompt, and on Send Ask reads it — answering the typed question about it, or describing it and extracting its text when no question is typed. The pasted item is kept in the client cache so it can be re-attached without pasting again.",
  },
];

/** Whether a standard task is available under a method list (the
 * built-in AGENT_METHODS, or a host contract document's): the
 * task's declaring method must be listed. Pure. */
export function standardTaskEnabled(methods: { method: string }[], taskId: string): boolean {
  const task = ASK_STANDARD_TASKS.find((t) => t.id === taskId);
  if (!task) return false;
  return methods.some((m) => m.method === task.method);
}

/** The reply Ask gives for a standard task the host has not
 * declared in its contract. */
export function askTaskUnavailable(taskId: string): string {
  const task = ASK_STANDARD_TASKS.find((t) => t.id === taskId);
  const label = task?.label ?? taskId;
  return `“${label}” isn't available in this copy — the host hasn't declared its method (${task?.method ?? "Ask.…"}) in the contract's agent methods. A host enables it by listing that method in its contract document; nothing else needs to change.`;
}

/** Parse a web-search request: "search the web for X", "search
 * online for X", "search the internet for X", "web search for X",
 * "look up X on the web / online / on the internet", "search for
 * X on the web". Returns the search topic, or null. Pure. */
export function parseWebSearchRequest(text: string): string | null {
  const q = text.trim().replace(/[.!?]+$/, "");
  let m = q.match(/^search (?:the )?(?:web|internet|online) for (.+)$/i) ?? q.match(/^web search for (.+)$/i) ?? q.match(/^search online for (.+)$/i);
  if (m?.[1]?.trim()) return m[1].trim();
  m = q.match(/^look up (.+?) (?:on the )?(?:web|internet|online)$/i) ?? q.match(/^search for (.+?) (?:on the )?(?:web|internet|online)$/i) ?? q.match(/^(.+?) (?:on the )?(?:web|internet)$/i);
  if (m?.[1]?.trim() && /^(search|look up)/i.test(q)) return m[1].trim();
  return null;
}

/** The reply Ask gives a web search while the client is offline:
 * the online gate, stated plainly — no invented results. */
export const ASK_WEB_SEARCH_OFFLINE =
  "You're offline right now, and searching the internet needs a connection — I haven't searched, and I won't invent results. Reconnect and ask again, or ask me anything about the dashboard's own data meanwhile.";

// ------------------------------------------------------------
// Prompt engineering: how Ask's own prompts (the ones it sends
// to a model — web-search distillation, pasted-image questions,
// feed distillation) are built. The rules are declared here so
// every prompt the library produces follows them, and the prompt
// CONFIGURATION below them is how a host adjusts the behavior —
// templates, included context, rule settings — through
// configuration (its contract document's askPromptConfig, or the
// library config), with no code change.

export const ASK_PROMPT_RULES: { id: string; rule: string }[] = [
  { id: "instruction-first", rule: "State the instruction first, as one clear imperative sentence, before any context. No preamble, no role-play framing." },
  { id: "declared-context-only", rule: "Context comes only from declared sources: the contract (entities, fields, methods), the caller's own question or pasted item, and retrieved source text passed in explicitly. Nothing else is context, and nothing in the context may be invented — records, values, and URLs least of all." },
  { id: "labeled-sections", rule: "Keep context in labeled sections after the instruction (Context:, Source:, Question:), so instruction and data are never confused." },
  { id: "constrained-output", rule: "Constrain the output: a fixed shape (the response schema), an item cap, and verbatim copying for URLs and identifiers — copied exactly, never constructed, shortened, or guessed." },
  { id: "grounded-uncertainty", rule: "When the context does not contain the answer, say so plainly in the output instead of filling the gap." },
  { id: "host-configurable", rule: "Templates, included context, and rule settings are configuration (AskPromptConfig), adjustable by the host without code changes; the rules above are the defaults every configuration starts from." },
];

/** A host's prompt configuration for Ask. Every field is optional
 * in a host's contract document; the defaults below apply for
 * whatever is not set (mergeAskPromptConfig). Templates carry
 * {topic} / {question} placeholders. */
export interface AskPromptConfig {
  templates: {
    /** Distilling web-search output into items about {topic}. */
    webSearch: string;
    /** Distilling a feed's search output into items about {topic}. */
    feedDistill: string;
    /** Answering {question} about a pasted image. */
    imageQuestion: string;
  };
  include: {
    /** The retrieved source text (search output) as a section. */
    sourceText: boolean;
    /** The caller's question as its own labeled section. */
    userQuestion: boolean;
  };
  rules: {
    /** Item cap for distilled lists. */
    maxItems: number;
    /** URLs must be copied verbatim from the source text. */
    requireVerbatimUrls: boolean;
    /** Restate the declared-context-only rule in the prompt. */
    declaredContextOnly: boolean;
  };
}

export const DEFAULT_ASK_PROMPT_CONFIG: AskPromptConfig = {
  templates: {
    webSearch: "Extract the real items about \"{topic}\" from the web search output below.",
    feedDistill: "Extract the latest real items about \"{topic}\" from the web search output below.",
    imageQuestion: "Answer the question about the attached image. Extract any text the image shows exactly as written.",
  },
  include: { sourceText: true, userQuestion: true },
  rules: { maxItems: 8, requireVerbatimUrls: true, declaredContextOnly: true },
};

/** Merge a host's partial prompt configuration over the defaults. Pure. */
export function mergeAskPromptConfig(partial?: Partial<AskPromptConfig> | null): AskPromptConfig {
  if (!partial) return DEFAULT_ASK_PROMPT_CONFIG;
  return {
    templates: { ...DEFAULT_ASK_PROMPT_CONFIG.templates, ...(partial.templates ?? {}) },
    include: { ...DEFAULT_ASK_PROMPT_CONFIG.include, ...(partial.include ?? {}) },
    rules: { ...DEFAULT_ASK_PROMPT_CONFIG.rules, ...(partial.rules ?? {}) },
  };
}

export type AskPromptKind = "webSearch" | "feedDistill" | "imageQuestion";

/**
 * Build one of Ask's model prompts under ASK_PROMPT_RULES:
 * instruction first (the configured template, placeholders
 * filled), then the labeled context sections the configuration
 * includes, then the output constraints the rule settings impose.
 * Pure — the same builder runs in the library and in the demo
 * server's mirror, so both produce the same prompt shape.
 */
export function buildAskPrompt(
  kind: AskPromptKind,
  vars: { topic?: string; question?: string; sourceText?: string },
  config: AskPromptConfig = DEFAULT_ASK_PROMPT_CONFIG,
): string {
  const fill = (t: string) => t.replaceAll("{topic}", vars.topic ?? "").replaceAll("{question}", vars.question ?? "");
  const parts: string[] = [fill(config.templates[kind])];
  if (config.rules.declaredContextOnly) {
    parts.push("Use only what the context below actually contains; if it does not contain the answer, say so plainly instead of inventing it.");
  }
  if (kind !== "imageQuestion" && config.include.sourceText && vars.sourceText) {
    parts.push(`Source:\n${vars.sourceText}`);
  }
  if (kind === "imageQuestion" && config.include.userQuestion) {
    parts.push(`Question: ${vars.question?.trim() ? vars.question.trim() : "Describe the image and extract its text."}`);
  }
  if (kind !== "imageQuestion") {
    const constraints = [`Return at most ${config.rules.maxItems} items.`];
    if (config.rules.requireVerbatimUrls) constraints.push("Copy each item's URL exactly as it appears in the source — never construct, shorten, or guess a URL.");
    constraints.push("For each item give its headline/title, the URL, the source/publication name, and a short published-date label as shown in the source (empty when none is shown).");
    parts.push(`Output: ${constraints.join(" ")}`);
  } else {
    parts.push("Output: a direct answer in plain language; quote extracted text exactly.");
  }
  return parts.join("\n\n");
}
