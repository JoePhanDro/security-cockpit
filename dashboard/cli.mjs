#!/usr/bin/env node
// CLI für Skripte, cron und opencode:
//   node dashboard/cli.mjs deadlines [--summary|--json]
//   node dashboard/cli.mjs kql <datei.md|datei.kql|-> [--timespan P7D] [--set name=wert …] [--json]
//   node dashboard/cli.mjs kql-tables          (Tabellen mit Daten im Workspace, letzte 30 Tage)
//   node dashboard/cli.mjs register [--json]   (führendes Excel-Risikoregister, nur lesend)
//   node dashboard/cli.mjs posture [--refresh] (Defender-for-Cloud-Posture via az graph query)
//   node dashboard/cli.mjs report-data [--month YYYY-MM]   (Kennzahlen für den Monatsbericht)
//   node dashboard/cli.mjs widget-fields | widget-check     (Felder für Widgets / Vorschläge validieren)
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
