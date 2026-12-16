// Notiz-Schema und Prüfer ("lint"): fängt Formatfehler ab, bevor sie sich im Vault verteilen.
import { linkNames, toDateStr } from "./vault.mjs";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Je Typ: Pflichtfelder, Datumsfelder, erlaubte Werte, ID-Muster, Felder mit Systemlinks. */
export const SCHEMAS = {
  incident: {
    required: ["id", "title", "severity", "status"],
    dates: ["due", "created"],
    enums: { severity: ["low", "medium", "high", "critical"], status: ["new", "triage", "containment", "eradication", "recovery", "closed"], reporting: ["none", "prüfen", "pruefen", "DSGVO", "NIS2", "DSGVO+NIS2", "NIS2+DSGVO"] },
    id: /^INC-\d{4}-\d{3,}$/,
    links: ["systems"],
    lists: ["systems", "iocs", "mitre"],
  },
  risk: {
    required: ["title", "status"],
    dates: ["review_date", "created", "accepted_on"],
    enums: { approach: ["event-based", "asset-based"], treatment: ["modify", "retain", "avoid", "share"], status: ["identified", "analysed", "in-treatment", "accepted", "closed"] },
    ints: { likelihood: [1, 5], consequence: [1, 5], residual_likelihood: [1, 5], residual_consequence: [1, 5] },
    id: /^R-\d{4}-\d{3,}$/,
    links: ["systems"],
    lists: ["cia", "annex_a", "systems"],
  },
  exception: {
    required: ["id", "title", "requirement", "status", "valid_until"],
    dates: ["valid_until", "approved_on", "created"],
    enums: { status: ["beantragt", "genehmigt", "abgelehnt", "expired", "revoked"] },
    id: /^EX-\d{4}-\d{3,}$/,
    links: ["systems"],
    lists: ["systems", "compensating_controls"],
  },
  system: {
    required: ["title"],
    dates: ["review_date"],
    enums: { criticality: ["niedrig", "mittel", "hoch", "kritisch"], status: ["geplant", "aufbau", "produktiv", "abkündigung"] },
    lists: ["data_classes", "hosting", "azure_subscriptions", "aws_accounts", "interfaces", "register_ids"],
    patterns: { azure_subscriptions: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, aws_accounts: /^\d{12}$/ },
  },
  kql: {
    required: ["title", "product", "status"],
    dates: ["tested", "created"],
    enums: { product: ["sentinel", "defender-xdr", "log-analytics"], status: ["draft", "tested", "production"], use_case: ["hunting", "detection", "troubleshooting", "reporting", "enrichment"], engine: ["hunting", "loganalytics"] },
    lists: ["tables", "mitre", "ioc_types"],
    patterns: { mitre: /^T\d{4}(\.\d{3})?$/ },
    body: [{ re: /```kql[\s\S]*?```/i, msg: "kein ```kql-Block" }],
  },
  threatmodel: {
    required: ["system", "status"],
    dates: ["review_date", "created"],
    enums: { status: ["draft", "review", "approved"], tmbom_status: ["best-effort", "referenz-konform"] },
  },
  adr: { required: ["id", "title", "status"], dates: ["date"], enums: { status: ["proposed", "accepted", "superseded", "rejected"] }, id: /^ADR-\d{4}$/ },
  assessment: { required: ["id", "title", "status"], dates: ["due", "created"], enums: { status: ["angelegt", "eingaben", "bewertet", "freigegeben", "exportiert"] }, id: /^RA-\d{4}-\d{3,}$/, links: ["systems"] },
  change: { required: ["title", "kind", "status"], dates: ["due", "created"], enums: { kind: ["firewall", "cloud", "iam", "other"], status: ["draft", "ready", "submitted", "done"] }, links: ["systems"] },
  review: { required: ["title", "status"], dates: ["date"], enums: { status: ["draft", "final"] }, links: ["systems"] },
  requirements: { required: ["project", "status"], enums: { status: ["entwurf", "abgestimmt", "gate-1", "gate-2", "abgenommen"] }, links: ["systems"] },
};

const KNOWN_TYPES = new Set([...Object.keys(SCHEMAS), "daily", "project", "idea", "note", "context", "dashboard", "report", "joblog", "cloud-check"]);
const FOLDER_TYPES = { "55-Incidents": "incident", "57-Ausnahmen": "exception", "15-Systeme": "system", "70-KQL": "kql", "30-ADRs": "adr", "65-ThreatModels": "threatmodel" };

function rawDate(v) {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return v == null || v === "" ? null : String(v).trim();
}

/** Prüft eine Notiz. ctx: { systemNames:Set, idIndex:Map<id,[paths]> } */
export function lintNote(n, ctx = {}) {
  const issues = [];
  const add = (level, msg) => issues.push({ path: n.path, level, msg });
  if (n.fm._frontmatterError) { add("error", "Frontmatter ist kein gültiges YAML"); return issues; }
  const type = n.fm.type;
  const expected = FOLDER_TYPES[n.folder];
  if (!type) {
    if (expected) add("error", `type fehlt (erwartet: ${expected})`);
    else if (n.folder !== "00-Inbox") add("warn", "kein Frontmatter-Feld type");
    return issues;
  }
  if (!KNOWN_TYPES.has(type)) add("warn", `unbekannter type: ${type}`);
  if (expected && type !== expected) add("warn", `type „${type}“ in Ordner ${n.folder} (erwartet: ${expected})`);
  if (!/^[a-z0-9][a-z0-9._-]*\.md$/i.test(n.path.split("/").pop()) || /[äöüß\s]/i.test(n.path.split("/").pop())) add("warn", "Dateiname enthält Leerzeichen/Umlaute");
  const s = SCHEMAS[type];
  if (!s) return issues;

  for (const f of s.required || []) {
    const v = n.fm[f];
    if (v == null || v === "" || (Array.isArray(v) && !v.length)) add("error", `Pflichtfeld fehlt: ${f}`);
  }
  for (const f of s.dates || []) {
    const v = rawDate(n.fm[f]);
    if (v && !DATE.test(v.slice(0, 10))) add("error", `${f}: kein Datum im Format YYYY-MM-DD („${v}“)`);
    else if (v && Number.isNaN(Date.parse(v.slice(0, 10)))) add("error", `${f}: ungültiges Datum`);
  }
  for (const [f, allowed] of Object.entries(s.enums || {})) {
    const v = n.fm[f];
    if (v == null || v === "") continue;
    if (!allowed.map((x) => x.toLowerCase()).includes(String(v).toLowerCase())) add("error", `${f}: „${v}“ nicht erlaubt (${allowed.join(" | ")})`);
  }
  for (const [f, [lo, hi]] of Object.entries(s.ints || {})) {
    const v = n.fm[f];
    if (v == null || v === "") continue;
    if (!Number.isInteger(v) || v < lo || v > hi) add("error", `${f}: muss ganze Zahl ${lo}–${hi} sein`);
  }
  for (const f of s.lists || []) {
    const v = n.fm[f];
    if (v != null && v !== "" && !Array.isArray(v)) add("warn", `${f}: sollte eine Liste sein ([…])`);
  }
  for (const [f, re] of Object.entries(s.patterns || {})) {
    for (const v of [].concat(n.fm[f] ?? [])) if (v !== "" && !re.test(String(v))) add("error", `${f}: „${v}“ hat falsches Format`);
  }
  if (s.id && n.fm.id != null && n.fm.id !== "") {
    if (!s.id.test(String(n.fm.id))) add("error", `id „${n.fm.id}“ passt nicht zum Muster`);
    else if (!n.path.includes(String(n.fm.id)) && type !== "assessment") add("warn", `id ${n.fm.id} steht nicht im Dateinamen`);
    const dup = ctx.idIndex?.get(String(n.fm.id));
    if (dup && dup.length > 1) add("error", `id ${n.fm.id} mehrfach vergeben: ${dup.join(", ")}`);
  }
  if (ctx.systemNames) {
    for (const f of s.links || []) {
      for (const raw of [].concat(n.fm[f] ?? [])) {
        const str = String(raw);
        if (!str.includes("[[")) continue; // Freitext (z. B. „Entra ID“) ist erlaubt
        for (const name of linkNames(str)) if (!ctx.systemNames.has(name.toLowerCase())) add("warn", `${f}: [[${name}]] hat keinen System-Steckbrief`);
      }
    }
  }
  if (type === "risk") {
    const l = n.fm.likelihood, c = n.fm.consequence;
    if (Number.isInteger(l) && Number.isInteger(c) && n.fm.score != null && n.fm.score !== "" && Number(n.fm.score) !== l * c) add("warn", `score ${n.fm.score} ≠ ${l}×${c}`);
    if (n.fm.status === "accepted" && !n.fm.accepted_by) add("error", "status accepted ohne accepted_by");
  }
  if (type === "exception" && ctx.msIds && n.fm.requirement && !ctx.msIds.has(String(n.fm.requirement).trim().toUpperCase().replace(/[_ ]/g, "-"))) add("warn", `requirement „${n.fm.requirement}“ nicht im Mindeststandard-Index`);
  if (type === "exception" && n.fm.valid_until) {
    const v = toDateStr(n.fm.valid_until), created = toDateStr(n.fm.created || n.fm.approved_on);
    if (v && created && (Date.parse(v) - Date.parse(created)) / 864e5 > 370) add("warn", "Gültigkeit über 12 Monate");
  }
  for (const b of s.body || []) if (!b.re.test(n.fulltext || "")) add("warn", b.msg);
  return issues;
}

export function lintVault(notes, { only = null, msIds = null } = {}) {
  const systemNames = new Set(notes.filter((n) => n.fm.type === "system").map((n) => n.name.toLowerCase()));
  const idIndex = new Map();
  for (const n of notes) if (n.fm.id) { const k = String(n.fm.id); idIndex.set(k, [...(idIndex.get(k) || []), n.path]); }
  const targets = only ? notes.filter((n) => only.includes(n.path)) : notes;
  const issues = targets.flatMap((n) => lintNote(n, { systemNames, idIndex, msIds }));
  return { checked: targets.length, errors: issues.filter((i) => i.level === "error").length, warnings: issues.filter((i) => i.level === "warn").length, issues };
}
