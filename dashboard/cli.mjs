#!/usr/bin/env node
// CLI für Skripte, cron und opencode:
//   node dashboard/cli.mjs deadlines [--summary|--json]
//   node dashboard/cli.mjs kql <datei.md|datei.kql|-> [--timespan P7D] [--set name=wert …] [--json]
//   node dashboard/cli.mjs kql-tables          (Tabellen mit Daten im Workspace, letzte 30 Tage)
//   node dashboard/cli.mjs register [--json]   (führendes Excel-Risikoregister, nur lesend)
//   node dashboard/cli.mjs posture [--refresh] (Defender-for-Cloud-Posture via az graph query)
//   node dashboard/cli.mjs report-data [--month YYYY-MM]   (Kennzahlen für den Monatsbericht)
//   node dashboard/cli.mjs widget-fields | widget-check     (Felder für Widgets / Vorschläge validieren)
//   node dashboard/cli.mjs lint [datei …] [--json]          (Notizen gegen Schema prüfen; Exit 1 bei Fehlern)
//   node dashboard/cli.mjs iocs <datei|-> [--json] [--write] [--private]   (IOCs extrahieren/defangen; --write: ins Incident-Frontmatter)
//   node dashboard/cli.mjs kql-suggest <incident.md>         (passende KQL-Queries mit befüllten Parametern)
//   node dashboard/cli.mjs fw-lint <change.md|regeln.csv|-> [--json] [--write] [--policy datei]   (Firewall-Regeln prüfen)
//   node dashboard/cli.mjs new <typ> --title "…" [--id ID] [--name kurz] [--set feld=wert …]   (Notiz-Gerüst aus Vorlage)
import fs from "node:fs";
import { loadConfig } from "./lib/config.mjs";
import { Vault, parseNote } from "./lib/vault.mjs";
import { KqlEngine, extractQuery, applyParams, toMarkdown } from "./lib/kql.mjs";

const argv = process.argv.slice(2);
const cmd = argv.shift();
const config = loadConfig();

function opt(name) {
  const i = argv.indexOf(name);
  if (i === -1) return null;
  const v = argv[i + 1];
  argv.splice(i, 2);
  return v;
}

if (cmd === "deadlines") {
  const d = new Vault(config).deadlines();
  const flag = argv[0];
  if (flag === "--json") console.log(JSON.stringify(d, null, 2));
  else if (flag === "--summary") {
    const n = d.overdue.length + d.dueToday.length;
    if (n) console.log(`${d.overdue.length} überfällig, ${d.dueToday.length} heute fällig\n${[...d.overdue, ...d.dueToday].slice(0, 3).map((i) => `• ${i.text}`).join("\n")}`);
  } else {
    for (const [label, list] of [["Überfällig", d.overdue], ["Heute", d.dueToday], ["7 Tage", d.next7], ["30 Tage", d.next30]]) {
      console.log(`\n## ${label} (${list.length})`);
      for (const i of list) console.log(`${i.date}  ${i.kind.padEnd(6)} ${i.text}  [${i.path}]`);
    }
  }
} else if (cmd === "report-data") {
  const { reportData } = await import("./lib/report.mjs");
  console.log(JSON.stringify(await reportData(config, opt("--month")), null, 2));
} else if (cmd === "posture") {
  const { Posture } = await import("./lib/posture.mjs");
  const p = new Posture(config);
  try { if (argv.includes("--refresh")) await p.fetch(); console.log(JSON.stringify(await p.summary(), null, 2)); }
  catch (e) { console.error(`Fehler: ${e.message}`); process.exit(1); }
} else if (cmd === "widget-fields") {
  const { Widgets } = await import("./lib/widgets.mjs");
  const { RiskRegister } = await import("./lib/register.mjs");
  const { Posture } = await import("./lib/posture.mjs");
  const ctx = { notes: new Vault(config).scan(true), register: await new RiskRegister(config).get(), posture: await new Posture(config).summary().catch(() => null) };
  console.log(JSON.stringify(new Widgets(config).fields(ctx), null, 2));
} else if (cmd === "widget-check") {
  const { Widgets } = await import("./lib/widgets.mjs");
  const ps = new Widgets(config).proposals();
  for (const p of ps) console.log(`${p.file}: ${p.errors.length ? "UNGÜLTIG – " + p.errors.join("; ") : "ok"}`);
  if (ps.some((p) => p.errors.length)) process.exit(1);
} else if (cmd === "new") {
  const { scaffold, parseSetValue } = await import("./lib/scaffold.mjs");
  const type = argv.shift();
  const title = opt("--title"), id = opt("--id"), name = opt("--name");
  const set = {};
  let kv;
  while ((kv = opt("--set"))) { const i = kv.indexOf("="); if (i > 0) set[kv.slice(0, i)] = parseSetValue(kv.slice(i + 1)); }
  try { console.log(JSON.stringify(scaffold(config.cockpitDir, type, { title, id, name, set }))); }
  catch (e) { console.error(`Fehler: ${e.message}`); process.exit(e.exists ? 3 : 1); }
} else if (cmd === "iocs" || cmd === "kql-suggest") {
  const { extractIocs, toFrontmatter } = await import("./lib/ioc.mjs");
  const { incidentIocs, writeIocs } = await import("./lib/incidents.mjs");
  const src = argv.find((a) => !a.startsWith("--"));
  if (!src) { console.error("Datei oder - angeben"); process.exit(2); }
  const vault = new Vault(config);
  const rel = src === "-" ? null : src.replace(/^vault\//, "").replace(new RegExp(`^${config.cockpitFolder}/`), "");
  if (rel && /^55-Incidents\//.test(rel)) {
    const r = incidentIocs(vault, rel, { includePrivate: argv.includes("--private") });
    if (cmd === "iocs" && argv.includes("--write")) {
      const w = writeIocs(vault, rel, toFrontmatter(r.iocs.filter((i) => !i.inFrontmatter)));
      console.log(JSON.stringify(w, null, 2));
    } else if (cmd === "kql-suggest" || argv.includes("--json")) console.log(JSON.stringify(cmd === "kql-suggest" ? r.suggestions : r.iocs, null, 2));
    else for (const i of r.iocs) console.log(`${i.inFrontmatter ? "✔" : "+"} ${i.type.padEnd(7)} ${i.defanged}${i.note ? `  (${i.note})` : ""}`);
  } else {
    const text = src === "-" ? fs.readFileSync(0, "utf8") : fs.readFileSync(src, "utf8");
    const list = extractIocs(text, { includePrivate: argv.includes("--private") });
    if (argv.includes("--json")) console.log(JSON.stringify(list, null, 2));
    else for (const i of list) console.log(`${i.type.padEnd(7)} ${i.defanged}${i.note ? `  (${i.note})` : ""}`);
  }
} else if (cmd === "fw-lint") {
  const { loadPolicy, parseRules, lintRules, toMarkdown, writeIntoNote } = await import("./lib/firewall.mjs");
  const src = argv.find((a) => !a.startsWith("--"));
  if (!src) { console.error("Change-Notiz, CSV oder - angeben"); process.exit(2); }
  const text = src === "-" ? fs.readFileSync(0, "utf8") : fs.readFileSync(src, "utf8");
  const policyFile = opt("--policy");
  const r = lintRules(parseRules(text), policyFile ? loadPolicy(policyFile) : loadPolicy());
  if (argv.includes("--write") && src !== "-") { fs.writeFileSync(src, writeIntoNote(text, toMarkdown(r))); console.error(`Prüfung in ${src} geschrieben`); }
  if (argv.includes("--json")) console.log(JSON.stringify(r, null, 2));
  else console.log(toMarkdown(r).replace(/<!--.*?-->\n?/g, ""));
  process.exit(r.verdict === "blockiert" ? 1 : 0);
} else if (cmd === "lint") {
  const { lintVault } = await import("./lib/schema.mjs");
  const files = argv.filter((a) => !a.startsWith("--")).map((f) => f.replace(/^vault\//, "").replace(new RegExp(`^${config.cockpitFolder}/`), ""));
  const r = lintVault(new Vault(config).scan(true), { only: files.length ? files : null });
  if (argv.includes("--json")) console.log(JSON.stringify(r, null, 2));
  else {
    for (const i of r.issues) console.log(`${i.level === "error" ? "✘" : "⚠"} ${i.path}: ${i.msg}`);
    console.log(`\n${r.checked} Notizen geprüft · ${r.errors} Fehler · ${r.warnings} Warnungen`);
  }
  process.exit(r.errors ? 1 : 0);
} else if (cmd === "register") {
  const { RiskRegister } = await import("./lib/register.mjs");
  const r = await new RiskRegister(config).get(true);
  if (!r.configured || r.error) { console.error(r.error || "riskRegister.path nicht gesetzt"); process.exit(1); }
  if (argv.includes("--json")) console.log(JSON.stringify(r.risks, null, 2));
  else {
    console.log(`_${r.open} offene Risiken · ${r.file} · Blatt ${r.sheet}_\n`);
    console.log("| ID | Titel | System | L×K | Niveau | Rest | Restniveau | Behandlung | Owner | Review |\n|---|---|---|---|---|---|---|---|---|---|");
    for (const x of r.risks) console.log(`| ${x.id} | ${(x.title || "").replace(/\|/g, "/")} | ${x.system || ""} | ${x.likelihood ?? "?"}×${x.consequence ?? "?"} | ${x.level || ""} | ${x.residual_score ?? ""}${x.residual_computed ? "*" : ""} | ${x.residual_level || ""} | ${x.treatment || ""} | ${x.owner || ""} | ${x.review_date || ""} |`);
    if (r.risks.some((x) => x.residual_computed)) console.log("\n\* berechnet aus Wahrscheinlichkeit × Auswirkung (Formelwert fehlte)");
  }
} else if (cmd === "kql-tables") {
  try {
    const r = await new KqlEngine(config).tables(true);
    console.log("| Tabelle | MB (30 T) | zuletzt |\n|---|---|---|\n" + r.tables.map((t) => `| ${t.name} | ${t.mb} | ${String(t.lastSeen).slice(0, 10)} |`).join("\n"));
  } catch (e) { console.error(`Fehler: ${e.message}`); process.exit(1); }
} else if (cmd === "kql") {
  const engine = opt("--engine");
  const timespan = opt("--timespan");
  const overrides = {};
  let s;
  while ((s = opt("--set"))) { const i = s.indexOf("="); if (i > 0) overrides[s.slice(0, i)] = s.slice(i + 1); }
  const json = argv.includes("--json");
  const src = argv.find((a) => !a.startsWith("--"));
  if (!src) { console.error("Query-Datei angeben"); process.exit(2); }
  const text = src === "-" ? fs.readFileSync(0, "utf8") : fs.readFileSync(src, "utf8");
  const { fm } = parseNote(text);
  const k = new KqlEngine(config);
  const query = applyParams(extractQuery(text), overrides);
  try {
    const r = await k.execute({ query, engine: engine || k.engineFor(fm), timespan });
    if (json) console.log(JSON.stringify(r, null, 2));
    else console.log(`_${r.total} Zeilen · ${r.engine} · ${r.timespan} · ${r.ms} ms_\n\n${toMarkdown(r, 50)}`);
  } catch (e) {
    console.error(`Fehler: ${e.message}`);
    process.exit(1);
  }
} else {
  console.log("Verwendung:\n  node dashboard/cli.mjs deadlines [--summary|--json]\n  node dashboard/cli.mjs kql <datei|-> [--engine hunting|loganalytics] [--timespan P7D] [--set name=wert] [--json]");
  process.exit(cmd ? 1 : 0);
}
